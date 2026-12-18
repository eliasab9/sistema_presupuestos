'use client';

import { createContext, useContext, useReducer, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type {
  Budget,
  BudgetMeta,
  Customer,
  Equipment,
  WorkItem,
  BearingItem,
  SparePartItem,
  MachiningItem,
  LaborItem,
  TaxLine,
  EquipmentType,
  CompanyId,
  RepairSection,
} from '@/types/budget';
import { generateBudgetNumber, formatDate, addDays, calculateSubtotals, priceFromUSD, repriceSuggestedLabor } from '@/lib/pricing/calculations';
import { getLastBudgetNumber, saveDraft, loadDraft } from '@/lib/storage/budgets';
import { fetchNextBudgetNumber } from '@/lib/delivery/sheets-service';

// Helper: save active flat arrays into allSections[activeSectionIdx]
function syncActiveSection(state: Budget): RepairSection[] {
  const active = {
    equipment: state.equipment, workItems: state.workItems, bearings: state.bearings,
    spareParts: state.spareParts, machining: state.machining, labor: state.labor,
  };
  // Los presupuestos guardados antes de este arreglo llegan con `allSections: []`
  // y todo el detalle en los arrays planos. Sin materializar la sección, el `map`
  // devolvería [] y al volver a guardarlos se perderían otra vez.
  if (state.allSections.length === 0) {
    return [{ id: crypto.randomUUID(), label: 'Equipo 1', ...active }];
  }
  // Un índice fuera de rango dejaría el equipo editado sin volcar a ninguna sección.
  const activeIdx = Math.min(Math.max(0, state.activeSectionIdx ?? 0), state.allSections.length - 1);
  return state.allSections.map((s, i) => (i === activeIdx ? { ...s, ...active } : s));
}

/**
 * Devuelve el presupuesto con `allSections` al día.
 *
 * Las ediciones del equipo activo viven en los arrays planos (`workItems`,
 * `bearings`, …) y recién se vuelcan a `allSections` al cambiar de sección.
 * Persistir el estado crudo hacía que un presupuesto de un solo equipo se
 * guardara con la sección vacía: al reabrirlo para editar no quedaba nada.
 * Hay que llamar a esto en todo punto donde el presupuesto sale del editor.
 */
export function withSyncedSections(budget: Budget): Budget {
  return { ...budget, allSections: syncActiveSection(budget) };
}

// Sin tipo ni potencia preseleccionados: si vienen puestos, un descuido cotiza
// una bomba centrífuga de 1 HP que nadie eligió.
const DEFAULT_EQUIPMENT: Equipment = { type: '', power: 0, quantity: 1 };

function makeSection(label: string, equipment?: Equipment): RepairSection {
  return { id: crypto.randomUUID(), label, equipment: equipment ?? { ...DEFAULT_EQUIPMENT }, workItems: [], bearings: [], spareParts: [], machining: [], labor: [] };
}

// Initial empty budget state
function createInitialBudget(): Budget {
  const today = new Date();
  const lastNumber = typeof window !== 'undefined' ? getLastBudgetNumber() : '7142';
  const initialEquipment: Equipment = { ...DEFAULT_EQUIPMENT };
  const initialSection = makeSection('Equipo 1', initialEquipment);

  return {
    id: crypto.randomUUID(),
    companyId: 'bemec' as CompanyId,
    meta: {
      number: generateBudgetNumber(lastNumber),
      date: formatDate(today),
      validUntil: formatDate(addDays(today, 7)),
      exchangeRate: 0,
      currency: 'ARS',
      paymentTerms: '',
      commercialValidity: '',
      deliveryTime: '',
      generalNotes: '',
      ivaCondition: '',
      responsable: 'Elías',
    },
    customer: {},
    equipment: initialEquipment,
    workItems: [],
    bearings: [],
    spareParts: [],
    machining: [],
    labor: [],
    allSections: [initialSection],
    activeSectionIdx: 0,
    taxes: [],
    subtotalLabor: 0,
    subtotalBearings: 0,
    subtotalSpareParts: 0,
    subtotalMachining: 0,
    subtotalGeneral: 0,
    totalTax: 0,
    totalFinal: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

// Action types
type BudgetAction =
  | { type: 'SET_COMPANY'; payload: CompanyId }
  | { type: 'SET_META'; payload: Partial<BudgetMeta> }
  | { type: 'SET_CUSTOMER'; payload: Partial<Customer> }
  | { type: 'SET_EQUIPMENT'; payload: Partial<Equipment> }
  | { type: 'ADD_WORK_ITEM'; payload: WorkItem }
  | { type: 'UPDATE_WORK_ITEM'; payload: { id: string; updates: Partial<WorkItem> } }
  | { type: 'REMOVE_WORK_ITEM'; payload: string }
  | { type: 'REORDER_WORK_ITEMS'; payload: WorkItem[] }
  | { type: 'ADD_BEARING'; payload: BearingItem }
  | { type: 'UPDATE_BEARING'; payload: { id: string; updates: Partial<BearingItem> } }
  | { type: 'REMOVE_BEARING'; payload: string }
  | { type: 'ADD_SPARE_PART'; payload: SparePartItem }
  | { type: 'UPDATE_SPARE_PART'; payload: { id: string; updates: Partial<SparePartItem> } }
  | { type: 'REMOVE_SPARE_PART'; payload: string }
  | { type: 'ADD_MACHINING'; payload: MachiningItem }
  | { type: 'UPDATE_MACHINING'; payload: { id: string; updates: Partial<MachiningItem> } }
  | { type: 'REMOVE_MACHINING'; payload: string }
  | { type: 'ADD_LABOR'; payload: LaborItem }
  | { type: 'UPDATE_LABOR'; payload: { id: string; updates: Partial<LaborItem> } }
  | { type: 'REMOVE_LABOR'; payload: string }
  | { type: 'SET_LABOR'; payload: LaborItem[] }
  | { type: 'RECALCULATE_TOTALS' }
  | { type: 'SET_SUBTOTALS'; payload: { subtotalLabor: number; subtotalBearings: number; subtotalSpareParts: number; subtotalMachining: number; subtotalGeneral: number } }
  | { type: 'SET_BUDGET'; payload: Budget }
  | { type: 'RESET'; payload?: CompanyId }
  // Section management
  | { type: 'ADD_SECTION' }
  | { type: 'SWITCH_SECTION'; payload: number }
  | { type: 'REMOVE_SECTION'; payload: number }
  | { type: 'UPDATE_SECTION_LABEL'; payload: { idx: number; label: string } };

// Reducer
/**
 * Cotiza de nuevo la mano de obra sugerida de todos los equipos con el TC del
 * presupuesto. Cada sección con su propia potencia; la activa vive en los
 * arrays planos, así que se reprecian los dos lados.
 */
function withRepricedLabor(budget: Budget): Budget {
  const tc = budget.meta?.exchangeRate ?? 0;
  return {
    ...budget,
    labor: repriceSuggestedLabor(budget.labor ?? [], budget.equipment, tc),
    allSections: (budget.allSections ?? []).map((section, i) => {
      const equipment = i === budget.activeSectionIdx ? budget.equipment : section.equipment;
      return { ...section, labor: repriceSuggestedLabor(section.labor ?? [], equipment, tc) };
    }),
  };
}

function budgetReducer(state: Budget, action: BudgetAction): Budget {
  switch (action.type) {
    case 'SET_COMPANY':
      return {
        ...state,
        companyId: action.payload,
        updatedAt: new Date().toISOString(),
      };
    
    case 'SET_META': {
      const newMeta = { ...state.meta, ...action.payload };
      const tcChanged =
        action.payload.exchangeRate !== undefined &&
        action.payload.exchangeRate !== state.meta.exchangeRate &&
        action.payload.exchangeRate > 0;

      if (!tcChanged) {
        return { ...state, meta: newMeta, updatedAt: new Date().toISOString() };
      }

      // Recalculate USD-based items in flat arrays (active section)
      const tc = action.payload.exchangeRate!;
      const recalcBearings = (bs: BearingItem[]) =>
        bs.map(b => ({ ...b, ...priceFromUSD(b.unitCostUSD, tc, b.quantity) }));
      const recalcSpareParts = (sp: SparePartItem[]) =>
        sp.map(s => ({ ...s, ...priceFromUSD(s.unitPriceUSD, tc, s.quantity) }));
      // Los mecanizados de catálogo también se cotizan en dólares. Antes no se
      // repreciaban, así que cambiar el TC dejaba el presupuesto con dos tipos
      // de cambio adentro — y los agregados con el TC en 0 quedaban en $ 0 para
      // siempre. Los de precio tipeado a mano no tienen `unitPriceUSD` y no se
      // tocan.
      const recalcMachining = (ms: MachiningItem[]) =>
        ms.map(m => {
          if (!m.unitPriceUSD) return m;
          const unitPriceARS = priceFromUSD(m.unitPriceUSD, tc, 1).subtotalARS;
          return { ...m, unitPriceARS, subtotalARS: unitPriceARS * m.quantity };
        });

      // Also recalculate all stored sections
      const recalcedSections = state.allSections.map((section, i) => {
        // Active section: use the current flat arrays (will be synced below)
        const src = i === state.activeSectionIdx ? state : section;
        return {
          ...section,
          bearings: recalcBearings(src.bearings),
          spareParts: recalcSpareParts(src.spareParts),
          machining: recalcMachining(src.machining),
        };
      });

      // La mano de obra de la lista de motores también está en dólares.
      return withRepricedLabor({
        ...state,
        meta: newMeta,
        bearings: recalcBearings(state.bearings),
        spareParts: recalcSpareParts(state.spareParts),
        machining: recalcMachining(state.machining),
        allSections: recalcedSections,
        updatedAt: new Date().toISOString(),
      });
    }
    
    case 'SET_CUSTOMER':
      return {
        ...state,
        customer: { ...state.customer, ...action.payload },
        updatedAt: new Date().toISOString(),
      };
    
    case 'SET_EQUIPMENT':
      return {
        ...state,
        equipment: { ...state.equipment, ...action.payload },
        updatedAt: new Date().toISOString(),
      };
    
    case 'ADD_WORK_ITEM':
      return {
        ...state,
        workItems: [...state.workItems, action.payload],
        updatedAt: new Date().toISOString(),
      };
    
    case 'UPDATE_WORK_ITEM':
      return {
        ...state,
        workItems: state.workItems.map(item =>
          item.id === action.payload.id
            ? { ...item, ...action.payload.updates }
            : item
        ),
        updatedAt: new Date().toISOString(),
      };
    
    case 'REMOVE_WORK_ITEM':
      return {
        ...state,
        workItems: state.workItems.filter(item => item.id !== action.payload),
        updatedAt: new Date().toISOString(),
      };
    
    case 'REORDER_WORK_ITEMS':
      return {
        ...state,
        workItems: action.payload,
        updatedAt: new Date().toISOString(),
      };
    
    case 'ADD_BEARING':
      return {
        ...state,
        bearings: [...state.bearings, action.payload],
        updatedAt: new Date().toISOString(),
      };
    
    case 'UPDATE_BEARING':
      return {
        ...state,
        bearings: state.bearings.map(item =>
          item.id === action.payload.id
            ? { ...item, ...action.payload.updates }
            : item
        ),
        updatedAt: new Date().toISOString(),
      };
    
    case 'REMOVE_BEARING':
      return {
        ...state,
        bearings: state.bearings.filter(item => item.id !== action.payload),
        updatedAt: new Date().toISOString(),
      };
    
    case 'ADD_SPARE_PART':
      return {
        ...state,
        spareParts: [...state.spareParts, action.payload],
        updatedAt: new Date().toISOString(),
      };
    
    case 'UPDATE_SPARE_PART':
      return {
        ...state,
        spareParts: state.spareParts.map(item =>
          item.id === action.payload.id
            ? { ...item, ...action.payload.updates }
            : item
        ),
        updatedAt: new Date().toISOString(),
      };
    
    case 'REMOVE_SPARE_PART':
      return {
        ...state,
        spareParts: state.spareParts.filter(item => item.id !== action.payload),
        updatedAt: new Date().toISOString(),
      };
    
    case 'ADD_MACHINING':
      return {
        ...state,
        machining: [...state.machining, action.payload],
        updatedAt: new Date().toISOString(),
      };
    
    case 'UPDATE_MACHINING':
      return {
        ...state,
        machining: state.machining.map(item =>
          item.id === action.payload.id
            ? { ...item, ...action.payload.updates }
            : item
        ),
        updatedAt: new Date().toISOString(),
      };
    
    case 'REMOVE_MACHINING':
      return {
        ...state,
        machining: state.machining.filter(item => item.id !== action.payload),
        updatedAt: new Date().toISOString(),
      };
    
    case 'ADD_LABOR':
      return {
        ...state,
        labor: [...state.labor, action.payload],
        updatedAt: new Date().toISOString(),
      };
    
    case 'UPDATE_LABOR':
      return {
        ...state,
        labor: state.labor.map(item =>
          item.id === action.payload.id
            ? { ...item, ...action.payload.updates }
            : item
        ),
        updatedAt: new Date().toISOString(),
      };
    
    case 'REMOVE_LABOR':
      return {
        ...state,
        labor: state.labor.filter(item => item.id !== action.payload),
        updatedAt: new Date().toISOString(),
      };
    
    case 'SET_LABOR':
      return {
        ...state,
        labor: action.payload,
        updatedAt: new Date().toISOString(),
      };
    
    case 'SET_SUBTOTALS':
      return {
        ...state,
        ...action.payload,
        // Los presupuestos se cotizan netos: el IVA va como condición comercial,
        // no como línea. totalTax es 0 salvo que se carguen líneas en taxes.
        totalFinal: action.payload.subtotalGeneral + state.totalTax,
        updatedAt: new Date().toISOString(),
      };
    
    case 'SET_BUDGET': {
      const incoming = action.payload;
      // Migrate old budgets that don't have sections
      if (!incoming.allSections || incoming.allSections.length === 0) {
        const migrated = makeSection('Equipo 1', incoming.equipment);
        migrated.workItems = incoming.workItems ?? [];
        migrated.bearings = incoming.bearings ?? [];
        migrated.spareParts = incoming.spareParts ?? [];
        migrated.machining = incoming.machining ?? [];
        migrated.labor = incoming.labor ?? [];
        return withRepricedLabor({ ...incoming, allSections: [migrated], activeSectionIdx: 0 });
      }
      // Al abrir un presupuesto, también uno ya enviado, la mano de obra
      // sugerida se cotiza con los precios vigentes (lo pidió el usuario).
      return withRepricedLabor(incoming);
    }

    case 'RESET': {
      const fresh = createInitialBudget();
      return action.payload ? { ...fresh, companyId: action.payload } : fresh;
    }

    case 'ADD_SECTION': {
      const savedSections = syncActiveSection(state);
      const newSection = makeSection(`Equipo ${savedSections.length + 1}`);
      return {
        ...state,
        equipment: { ...DEFAULT_EQUIPMENT },
        workItems: [],
        bearings: [],
        spareParts: [],
        machining: [],
        labor: [],
        subtotalLabor: 0,
        subtotalBearings: 0,
        subtotalSpareParts: 0,
        subtotalMachining: 0,
        subtotalGeneral: 0,
        allSections: [...savedSections, newSection],
        activeSectionIdx: savedSections.length,
        updatedAt: new Date().toISOString(),
      };
    }

    case 'SWITCH_SECTION': {
      const newIdx = action.payload;
      if (newIdx === state.activeSectionIdx) return state;
      const savedSections = syncActiveSection(state);
      const target = savedSections[newIdx];
      return {
        ...state,
        equipment: target.equipment,
        workItems: target.workItems,
        bearings: target.bearings,
        spareParts: target.spareParts,
        machining: target.machining,
        labor: target.labor,
        allSections: savedSections,
        activeSectionIdx: newIdx,
        updatedAt: new Date().toISOString(),
      };
    }

    case 'REMOVE_SECTION': {
      if (state.allSections.length <= 1) return state;
      const idxToRemove = action.payload;
      const savedSections = syncActiveSection(state);
      const newSections = savedSections.filter((_, i) => i !== idxToRemove);
      const newIdx = Math.min(
        idxToRemove === state.activeSectionIdx
          ? Math.max(0, idxToRemove - 1)
          : idxToRemove < state.activeSectionIdx
          ? state.activeSectionIdx - 1
          : state.activeSectionIdx,
        newSections.length - 1
      );
      const target = newSections[newIdx];
      return {
        ...state,
        equipment: target.equipment,
        workItems: target.workItems,
        bearings: target.bearings,
        spareParts: target.spareParts,
        machining: target.machining,
        labor: target.labor,
        allSections: newSections,
        activeSectionIdx: newIdx,
        updatedAt: new Date().toISOString(),
      };
    }

    case 'UPDATE_SECTION_LABEL': {
      return {
        ...state,
        allSections: state.allSections.map((s, i) =>
          i === action.payload.idx ? { ...s, label: action.payload.label } : s
        ),
        updatedAt: new Date().toISOString(),
      };
    }

    default:
      return state;
  }
}

// Context type
interface BudgetContextType {
  budget: Budget;
  isLoadingNumber: boolean;
  setCompany: (companyId: CompanyId) => void;
  setMeta: (meta: Partial<BudgetMeta>) => void;
  setCustomer: (customer: Partial<Customer>) => void;
  setEquipment: (equipment: Partial<Equipment>) => void;
  addWorkItem: (item: WorkItem) => void;
  updateWorkItem: (id: string, updates: Partial<WorkItem>) => void;
  removeWorkItem: (id: string) => void;
  reorderWorkItems: (items: WorkItem[]) => void;
  addBearing: (item: BearingItem) => void;
  updateBearing: (id: string, updates: Partial<BearingItem>) => void;
  removeBearing: (id: string) => void;
  addSparePart: (item: SparePartItem) => void;
  updateSparePart: (id: string, updates: Partial<SparePartItem>) => void;
  removeSparePart: (id: string) => void;
  addMachining: (item: MachiningItem) => void;
  updateMachining: (id: string, updates: Partial<MachiningItem>) => void;
  removeMachining: (id: string) => void;
  addLabor: (item: LaborItem) => void;
  updateLabor: (id: string, updates: Partial<LaborItem>) => void;
  removeLabor: (id: string) => void;
  setLabor: (items: LaborItem[]) => void;
  recalculateTotals: () => void;
  resetBudget: () => void;
  refreshBudgetNumber: () => void;
  loadBudget: (budget: Budget) => void;
  // Section management
  addSection: () => void;
  switchSection: (idx: number) => void;
  removeSection: (idx: number) => void;
  updateSectionLabel: (idx: number, label: string) => void;
  effectiveSections: RepairSection[];
}

const BudgetContext = createContext<BudgetContextType | null>(null);

export function BudgetProvider({ children }: { children: ReactNode }) {
  const [budget, dispatch] = useReducer(budgetReducer, null, createInitialBudget);
  const [isLoadingNumber, setIsLoadingNumber] = useState(false);
  // Prevents double-invocation in React StrictMode (dev)
  const fetchedOnMount = useRef(false);

  // Sync company font on body (BEMEC → Changa, BAMORE → system font)
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.body.dataset.company = budget.companyId;
    }
  }, [budget.companyId]);

  // Auto-save draft — sync allSections before saving so multi-section data is never stale
  //
  // Un presupuesto ya enviado NO es un borrador: vive en la DB y en el historial.
  // Guardarlo acá hacía que abrir uno para editar lo dejara pegado como borrador
  // y volviera a aparecer —con su `id`, su número y su `sentAt`— la próxima vez
  // que se quería arrancar uno nuevo. El borrador sólo recupera trabajo sin enviar.
  useEffect(() => {
    if (budget.sentAt) return;
    const timeout = setTimeout(() => {
      const syncedSections = syncActiveSection(budget);
      saveDraft({ ...budget, allSections: syncedSections });
    }, 1000);
    return () => clearTimeout(timeout);
  }, [budget]);

  // Load draft on mount; always refresh number + date from Sheets (run once, StrictMode-safe)
  useEffect(() => {
    if (fetchedOnMount.current) return;
    fetchedOnMount.current = true;

    const draft = loadDraft();
    const companyId = draft?.companyId ?? 'bemec';
    // `sentAt` descarta los borradores que dejó escritos la versión anterior:
    // eran presupuestos ya enviados que se habían abierto para editar.
    if (draft && draft.id && !draft.sentAt) {
      dispatch({ type: 'SET_BUDGET', payload: draft as Budget });
    }

    // Reset date to today and fetch current budget number from spreadsheet
    const today = new Date();
    dispatch({ type: 'SET_META', payload: { date: formatDate(today), validUntil: formatDate(addDays(today, 7)) } });
    setIsLoadingNumber(true);
    fetchNextBudgetNumber(companyId)
      .then((next) => {
        if (next) dispatch({ type: 'SET_META', payload: { number: next } });
      })
      .finally(() => setIsLoadingNumber(false));
  }, []);

  const recalculateTotals = useCallback(() => {
    const totals = calculateSubtotals(
      budget.labor,
      budget.bearings,
      budget.spareParts,
      budget.machining
    );
    dispatch({ type: 'SET_SUBTOTALS', payload: totals });
  }, [budget.labor, budget.bearings, budget.spareParts, budget.machining]);

  // Recalculate totals when items change
  useEffect(() => {
    recalculateTotals();
  }, [budget.labor, budget.bearings, budget.spareParts, budget.machining, recalculateTotals]);

  const setCompany = useCallback((companyId: CompanyId) => {
    dispatch({ type: 'SET_COMPANY', payload: companyId });
    const today = new Date();
    dispatch({ type: 'SET_META', payload: { date: formatDate(today), validUntil: formatDate(addDays(today, 7)) } });
    setIsLoadingNumber(true);
    fetchNextBudgetNumber(companyId)
      .then((next) => {
        if (next) dispatch({ type: 'SET_META', payload: { number: next } });
      })
      .finally(() => setIsLoadingNumber(false));
  }, []);

  const refreshBudgetNumber = useCallback((companyId?: string) => {
    const id = companyId ?? budget.companyId;
    setIsLoadingNumber(true);
    fetchNextBudgetNumber(id)
      .then((next) => {
        if (next) dispatch({ type: 'SET_META', payload: { number: next } });
      })
      .finally(() => setIsLoadingNumber(false));
  }, [budget.companyId]);

  const resetBudget = useCallback(() => {
    dispatch({ type: 'RESET', payload: budget.companyId });
    const today = new Date();
    dispatch({ type: 'SET_META', payload: { date: formatDate(today), validUntil: formatDate(addDays(today, 7)) } });
    refreshBudgetNumber(budget.companyId);
  }, [budget.companyId, refreshBudgetNumber]);

  // Effective sections: active section always uses the current flat arrays (in case of unsaved edits)
  const effectiveSections: RepairSection[] = budget.allSections.map((s, i) =>
    i === budget.activeSectionIdx
      ? { ...s, equipment: budget.equipment, workItems: budget.workItems, bearings: budget.bearings, spareParts: budget.spareParts, machining: budget.machining, labor: budget.labor }
      : s
  );

  const contextValue: BudgetContextType = {
    budget,
    isLoadingNumber,
    setCompany,
    setMeta: (meta) => dispatch({ type: 'SET_META', payload: meta }),
    setCustomer: (customer) => dispatch({ type: 'SET_CUSTOMER', payload: customer }),
    setEquipment: (equipment) => dispatch({ type: 'SET_EQUIPMENT', payload: equipment }),
    addWorkItem: (item) => dispatch({ type: 'ADD_WORK_ITEM', payload: item }),
    updateWorkItem: (id, updates) => dispatch({ type: 'UPDATE_WORK_ITEM', payload: { id, updates } }),
    removeWorkItem: (id) => dispatch({ type: 'REMOVE_WORK_ITEM', payload: id }),
    reorderWorkItems: (items) => dispatch({ type: 'REORDER_WORK_ITEMS', payload: items }),
    addBearing: (item) => dispatch({ type: 'ADD_BEARING', payload: item }),
    updateBearing: (id, updates) => dispatch({ type: 'UPDATE_BEARING', payload: { id, updates } }),
    removeBearing: (id) => dispatch({ type: 'REMOVE_BEARING', payload: id }),
    addSparePart: (item) => dispatch({ type: 'ADD_SPARE_PART', payload: item }),
    updateSparePart: (id, updates) => dispatch({ type: 'UPDATE_SPARE_PART', payload: { id, updates } }),
    removeSparePart: (id) => dispatch({ type: 'REMOVE_SPARE_PART', payload: id }),
    addMachining: (item) => dispatch({ type: 'ADD_MACHINING', payload: item }),
    updateMachining: (id, updates) => dispatch({ type: 'UPDATE_MACHINING', payload: { id, updates } }),
    removeMachining: (id) => dispatch({ type: 'REMOVE_MACHINING', payload: id }),
    addLabor: (item) => dispatch({ type: 'ADD_LABOR', payload: item }),
    updateLabor: (id, updates) => dispatch({ type: 'UPDATE_LABOR', payload: { id, updates } }),
    removeLabor: (id) => dispatch({ type: 'REMOVE_LABOR', payload: id }),
    setLabor: (items) => dispatch({ type: 'SET_LABOR', payload: items }),
    recalculateTotals,
    resetBudget,
    refreshBudgetNumber,
    loadBudget: (newBudget) => dispatch({ type: 'SET_BUDGET', payload: newBudget }),
    addSection: () => dispatch({ type: 'ADD_SECTION' }),
    switchSection: (idx) => dispatch({ type: 'SWITCH_SECTION', payload: idx }),
    removeSection: (idx) => dispatch({ type: 'REMOVE_SECTION', payload: idx }),
    updateSectionLabel: (idx, label) => dispatch({ type: 'UPDATE_SECTION_LABEL', payload: { idx, label } }),
    effectiveSections,
  };

  return (
    <BudgetContext.Provider value={contextValue}>
      {children}
    </BudgetContext.Provider>
  );
}

export function useBudget() {
  const context = useContext(BudgetContext);
  if (!context) {
    throw new Error('useBudget must be used within a BudgetProvider');
  }
  return context;
}
