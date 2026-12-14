'use client';

import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import type {
  CompanyId,
  NewEquipmentBudget,
  NewEquipmentItem,
  NewEquipmentType,
  BudgetMeta,
  Customer,
  TaxLine,
} from '@/types/budget';
import { roundBudgetMoney } from '@/types/budget';
import { fetchNextBudgetNumber } from '@/lib/delivery/sheets-service';

interface NewEquipmentContextType {
  budget: NewEquipmentBudget;
  isLoadingNumber: boolean;
  setCompany: (companyId: CompanyId) => void;
  setMeta: (meta: Partial<BudgetMeta>) => void;
  setCustomer: (customer: Partial<Customer>) => void;
  setShowTotal: (show: boolean) => void;
  addItem: (type: NewEquipmentType) => void;
  addCustomItem: (label: string) => void;
  updateItem: (id: string, updates: Partial<NewEquipmentItem>) => void;
  removeItem: (id: string) => void;
  resetBudget: () => void;
  refreshBudgetNumber: () => void;
  loadBudget: (budget: NewEquipmentBudget) => void;
}

const NewEquipmentContext = createContext<NewEquipmentContextType | undefined>(undefined);

function createEmptyItem(type: NewEquipmentType): NewEquipmentItem {
  return {
    id: crypto.randomUUID(),
    type,
    brand: '',
    model: '',
    quantity: 1,
    unitPriceARS: 0,
    subtotalARS: 0,
  };
}

function createEmptyBudget(): NewEquipmentBudget {
  const today = new Date();
  const validUntil = new Date(today);
  validUntil.setDate(validUntil.getDate() + 7);

  return {
    id: crypto.randomUUID(),
    companyId: 'bemec',
    meta: {
      // Se completa con el número tentativo que devuelve Sheets al montar y se
      // fija con el número reservado al enviar. Nunca inventar uno acá.
      number: '',
      date: today.toLocaleDateString('es-AR'),
      validUntil: validUntil.toLocaleDateString('es-AR'),
      exchangeRate: 0,
      currency: 'ARS',
      paymentTerms: '',
      commercialValidity: '',
      deliveryTime: '',
      generalNotes: '',
    },
    customer: {},
    items: [],
    subtotalItems: 0,
    taxes: [],
    totalTax: 0,
    totalFinal: 0,
    showTotal: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export function NewEquipmentProvider({ children }: { children: React.ReactNode }) {
  const [budget, setBudget] = useState<NewEquipmentBudget>(createEmptyBudget);
  const [isLoadingNumber, setIsLoadingNumber] = useState(false);
  const didInitRef = useRef(false);

  // Al montar, traer el siguiente Nº de presupuesto desde Sheets
  useEffect(() => {
    if (didInitRef.current) return;
    didInitRef.current = true;
    setIsLoadingNumber(true);
    fetchNextBudgetNumber('bemec')
      .then((next) => {
        if (next) setBudget(prev => ({ ...prev, meta: { ...prev.meta, number: next } }));
      })
      .finally(() => setIsLoadingNumber(false));
  }, []);

  // Recalculate totals when items change
  useEffect(() => {
    const subtotalItems = budget.items.reduce((sum, item) => sum + item.subtotalARS, 0);
    
    if (subtotalItems !== budget.subtotalItems) {
      setBudget(prev => ({
        ...prev,
        subtotalItems,
        totalFinal: subtotalItems + prev.totalTax,
        updatedAt: new Date().toISOString(),
      }));
    }
  }, [budget.items, budget.subtotalItems, budget.totalTax]);

  const refreshBudgetNumber = useCallback((companyId?: CompanyId) => {
    const id = companyId ?? budget.companyId;
    setIsLoadingNumber(true);
    fetchNextBudgetNumber(id)
      .then((next) => {
        if (next) setBudget(prev => ({ ...prev, meta: { ...prev.meta, number: next } }));
      })
      .finally(() => setIsLoadingNumber(false));
  }, [budget.companyId]);

  const setCompany = useCallback((companyId: CompanyId) => {
    setBudget(prev => ({ ...prev, companyId, updatedAt: new Date().toISOString() }));
    refreshBudgetNumber(companyId);
  }, [refreshBudgetNumber]);

  const setMeta = useCallback((meta: Partial<BudgetMeta>) => {
    setBudget(prev => {
      const next = { ...prev.meta, ...meta };
      // ARS se imprime sin decimales y USD con dos: pasar de una moneda a la
      // otra con precios ya cargados dejaría líneas que no suman el subtotal.
      const items =
        next.currency === prev.meta.currency
          ? prev.items
          : prev.items.map(item => {
              const unitPriceARS = roundBudgetMoney(item.unitPriceARS, next.currency);
              return {
                ...item,
                unitPriceARS,
                subtotalARS: roundBudgetMoney(unitPriceARS * item.quantity, next.currency),
              };
            });

      return { ...prev, meta: next, items, updatedAt: new Date().toISOString() };
    });
  }, []);

  const setCustomer = useCallback((customer: Partial<Customer>) => {
    setBudget(prev => ({
      ...prev,
      customer: { ...prev.customer, ...customer },
      updatedAt: new Date().toISOString(),
    }));
  }, []);

  const setShowTotal = useCallback((show: boolean) => {
    setBudget(prev => ({ ...prev, showTotal: show, updatedAt: new Date().toISOString() }));
  }, []);

  const addItem = useCallback((type: NewEquipmentType) => {
    const newItem = createEmptyItem(type);
    setBudget(prev => ({
      ...prev,
      items: [...prev.items, newItem],
      updatedAt: new Date().toISOString(),
    }));
  }, []);

  const addCustomItem = useCallback((label: string) => {
    const newItem: NewEquipmentItem = { ...createEmptyItem('otro'), customDescription: label };
    setBudget(prev => ({
      ...prev,
      items: [...prev.items, newItem],
      updatedAt: new Date().toISOString(),
    }));
  }, []);

  const updateItem = useCallback((id: string, updates: Partial<NewEquipmentItem>) => {
    setBudget(prev => {
      const items = prev.items.map(item => {
        if (item.id !== id) return item;
        
        const updated = { ...item, ...updates };
        // El precio se guarda con la precisión con la que se imprime, y el
        // subtotal es la multiplicación exacta de eso. Sin esto, la columna de
        // P. Unit. no multiplicaba por la cantidad y las líneas no sumaban el
        // SUBTOTAL — en el PDF que firma el cliente.
        updated.unitPriceARS = roundBudgetMoney(updated.unitPriceARS, prev.meta.currency);
        updated.subtotalARS = roundBudgetMoney(
          updated.unitPriceARS * updated.quantity,
          prev.meta.currency
        );
        return updated;
      });
      
      return {
        ...prev,
        items,
        updatedAt: new Date().toISOString(),
      };
    });
  }, []);

  const removeItem = useCallback((id: string) => {
    setBudget(prev => ({
      ...prev,
      items: prev.items.filter(item => item.id !== id),
      updatedAt: new Date().toISOString(),
    }));
  }, []);

  const resetBudget = useCallback(() => {
    // Arranca vacío pero en la MISMA empresa: `createEmptyBudget` nace en bemec
    // y cambiarla acá movería también el numerador y la carpeta de Drive.
    setBudget({ ...createEmptyBudget(), companyId: budget.companyId });
    refreshBudgetNumber(budget.companyId);
  }, [budget.companyId, refreshBudgetNumber]);

  const loadBudget = useCallback((newBudget: NewEquipmentBudget) => {
    setBudget(newBudget);
  }, []);

  return (
    <NewEquipmentContext.Provider value={{
      budget,
      isLoadingNumber,
      setCompany,
      setMeta,
      setCustomer,
      addItem,
      addCustomItem,
      setShowTotal,
      updateItem,
      removeItem,
      resetBudget,
      refreshBudgetNumber,
      loadBudget,
    }}>
      {children}
    </NewEquipmentContext.Provider>
  );
}

export function useNewEquipment() {
  const context = useContext(NewEquipmentContext);
  if (!context) {
    throw new Error('useNewEquipment must be used within a NewEquipmentProvider');
  }
  return context;
}
