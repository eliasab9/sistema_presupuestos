import { 
  LABOR_PRICING, 
  MOTOR_LIST_PRICE_USD,
  LIST_PRICE_SHARE,
  LIST_PRICE_DIVISOR,
  LIST_PRICE_FACTORS,
  BEARING_PRICING, 
  CAPACITOR_PRICING, 
  CERAMIC_SEAL_COMPACT_PRICE_USD,
  USD_FACTOR,
} from './data';
import type {
  Budget,
  Equipment,
  EquipmentType,
  LaborItem,
  LaborWorkType,
  BearingItem,
  SparePartItem,
  RepairSection,
  NewEquipmentIvaRate,
} from '@/types/budget';

/** `0,65`: el markup se imprime con coma, como lo lee el cliente. */
const USD_FACTOR_LABEL = USD_FACTOR.toString().replace('.', ',');

/**
 * Cotiza un precio en dólares a pesos: `(USD / USD_FACTOR) × TC × cantidad`.
 *
 * Es el ÚNICO lugar donde vive la fórmula. El `0.65` estaba escrito a mano en
 * cinco archivos (rodamientos, repuestos, mecanizados y el repricing del TC),
 * así que actualizar el markup habría dejado precios distintos según si el ítem
 * se acababa de agregar o se había editado — en el mismo presupuesto.
 */
export function priceFromUSD(
  unitPriceUSD: number,
  exchangeRate: number,
  quantity: number
): { subtotalARS: number; formula: string } {
  return {
    subtotalARS: Math.round((unitPriceUSD / USD_FACTOR) * exchangeRate * quantity),
    formula: `U$S ${unitPriceUSD.toFixed(2)} / ${USD_FACTOR_LABEL} × TC ${exchangeRate} × ${quantity}`,
  };
}

/** ¿Hay algún ítem cuyo precio derive del dólar? */
function hasUSDPricedItems(budget: Budget): boolean {
  // El equipo activo todavía no está volcado a `allSections`, así que hay que
  // mirar los dos lados. Para un booleano no molesta que se repitan.
  const anyUSD = (g: Partial<RepairSection>) =>
    (g.bearings ?? []).some(b => b.unitCostUSD > 0) ||
    (g.spareParts ?? []).some(s => s.unitPriceUSD > 0) ||
    (g.machining ?? []).some(m => (m.unitPriceUSD ?? 0) > 0) ||
    (g.labor ?? []).some(l => (l.unitPriceUSD ?? 0) > 0 && !l.priceOverridden);

  const active = {
    bearings: budget.bearings,
    spareParts: budget.spareParts,
    machining: budget.machining,
    labor: budget.labor,
  };
  return anyUSD(active) || budget.allSections.some(anyUSD);
}

/**
 * Errores de precio que tienen que frenar un envío.
 *
 * `validateDeliverySettings` valida nombre de archivo, mail, asunto, cuerpo y
 * carpeta — nunca la plata. Y el TC arranca en 0: agregar un rodamiento antes de
 * tipearlo lo cotiza en $ 0 y el renglón sale en cero en el PDF que firma el
 * cliente. Un presupuesto de reparación sin importe no es un caso de uso.
 */
export function validateBudgetPricing(budget: Budget): string[] {
  const errors: string[] = [];

  if (hasUSDPricedItems(budget) && budget.meta.exchangeRate <= 0) {
    errors.push(
      'El tipo de cambio es 0 y hay ítems cotizados en dólares: se imprimirían en $ 0'
    );
  }
  if (budget.subtotalGeneral <= 0) {
    errors.push('El presupuesto no tiene importe: revisá los precios antes de enviarlo');
  }

  return errors;
}

/**
 * Find the closest labor pricing for a given HP
 */
export function findLaborPricing(powerHP: number) {
  // Find exact match or closest lower value
  const sorted = [...LABOR_PRICING].sort((a, b) => a.powerHP - b.powerHP);
  
  let closest = sorted[0];
  for (const pricing of sorted) {
    if (pricing.powerHP <= powerHP) {
      closest = pricing;
    } else {
      break;
    }
  }
  
  return closest;
}

/** Fila de la lista de precios: la exacta o la inmediata inferior. */
export function findMotorListPrice(powerHP: number) {
  let closest = MOTOR_LIST_PRICE_USD[0];
  for (const row of MOTOR_LIST_PRICE_USD) {
    if (row.powerHP <= powerHP) closest = row;
    else break;
  }
  return closest;
}

const formatUsdAmount = (n: number) =>
  n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const formatFactor = (n: number) => n.toString().replace('.', ',');

/**
 * Precio de mano de obra según el trabajo y la potencia.
 *
 * Bobinado y mantenimiento de motor y bomba salen de la lista de precios de
 * motores, en dólares, y se pasan a pesos con el TC del presupuesto
 * (`unitPriceUSD` queda en el ítem para repreciarlo si cambia el TC). Con el TC
 * en 0 el precio da 0 y `validateBudgetPricing` no deja enviarlo. El resto
 * (reductor, balanceo, aceite) sigue en pesos fijos.
 */
export function calculateLaborPrice(
  equipmentType: EquipmentType | '',
  powerHP: number,
  workType: LaborWorkType,
  exchangeRate: number
): { priceARS: number; formula: string; unitPriceUSD?: number } {
  const factor = LIST_PRICE_FACTORS[workType];
  if (factor !== undefined) {
    const row = findMotorListPrice(powerHP);
    const unitPriceUSD = ((row.listPriceUSD * LIST_PRICE_SHARE) / LIST_PRICE_DIVISOR) * factor;
    const tc = exchangeRate > 0 ? exchangeRate : 0;
    return {
      unitPriceUSD,
      priceARS: Math.round(unitPriceUSD * tc),
      formula:
        `Lista ${row.powerHP} HP U$S ${row.listPriceUSD} × ${formatFactor(LIST_PRICE_SHARE)} / ` +
        `${formatFactor(LIST_PRICE_DIVISOR)} × ${formatFactor(factor)} = U$S ${formatUsdAmount(unitPriceUSD)} × TC ${tc}`,
    };
  }

  const pricing = findLaborPricing(powerHP);
  
  let priceARS = 0;
  let formula = '';
  
  switch (workType) {
    case 'winding':
      priceARS = pricing.windingARS;
      formula = `Bobinado según potencia ${pricing.powerHP} HP`;
      break;
    case 'motor_maintenance':
      priceARS = pricing.motorMaintenanceARS;
      formula = `Mantenimiento motor según potencia ${pricing.powerHP} HP`;
      break;
    case 'pump_maintenance':
      priceARS = pricing.pumpMaintenanceARS;
      formula = `Mantenimiento bomba según potencia ${pricing.powerHP} HP`;
      break;
    case 'reducer_maintenance':
      priceARS = pricing.reducerMaintenanceARS;
      formula = `Mantenimiento reductor según potencia ${pricing.powerHP} HP`;
      break;
    case 'balancing':
      priceARS = pricing.balancingARS;
      formula = `Balanceo según potencia ${pricing.powerHP} HP`;
      break;
    case 'oil_change':
      priceARS = pricing.oilChangeARS;
      formula = `Cambio de aceite`;
      break;
  }
  
  return { priceARS, formula };
}

/**
 * Get bearing price in USD
 */
export function getBearingPriceUSD(code: string): number {
  const bearing = BEARING_PRICING.find(b => b.code.toLowerCase() === code.toLowerCase());
  return bearing?.priceUSD || 0;
}

/**
 * Calculate bearing price in ARS
 */
export function calculateBearingPrice(
  code: string,
  quantity: number,
  exchangeRate: number
): { unitCostUSD: number; subtotalARS: number; formula: string } {
  const unitCostUSD = getBearingPriceUSD(code);
  return { unitCostUSD, ...priceFromUSD(unitCostUSD, exchangeRate, quantity) };
}

/**
 * Calculate seal price in ARS
 */
export function calculateSealPrice(
  diameterMM: number,
  sealType: string,
  quantity: number,
  exchangeRate: number
): { unitPriceUSD: number; subtotalARS: number; formula: string } {
  // For now, all ceramic compact seals have the same price
  const unitPriceUSD = CERAMIC_SEAL_COMPACT_PRICE_USD;
  return { unitPriceUSD, ...priceFromUSD(unitPriceUSD, exchangeRate, quantity) };
}

/**
 * Calculate capacitor price in ARS
 */
export function calculateCapacitorPrice(
  microfarads: number,
  quantity: number,
  exchangeRate: number
): { unitPriceUSD: number; subtotalARS: number; formula: string } {
  const capacitor = CAPACITOR_PRICING.find(c => c.microfarads === microfarads);
  const unitPriceUSD = capacitor?.priceUSD || 10; // Default to $10 USD
  return { unitPriceUSD, ...priceFromUSD(unitPriceUSD, exchangeRate, quantity) };
}

/**
 * Format currency in ARS
 */
export function formatARS(amount: number): string {
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
}

/**
 * Format currency in USD
 */
export function formatUSD(amount: number): string {
  return `U$S ${amount.toFixed(2)}`;
}

/**
 * Calculate subtotals for a budget
 */
export function calculateSubtotals(
  labor: LaborItem[],
  bearings: BearingItem[],
  spareParts: SparePartItem[],
  machining: { subtotalARS: number }[]
): {
  subtotalLabor: number;
  subtotalBearings: number;
  subtotalSpareParts: number;
  subtotalMachining: number;
  subtotalGeneral: number;
} {
  const subtotalLabor = labor.reduce((sum, item) => sum + item.priceARS, 0);
  const subtotalBearings = bearings.reduce((sum, item) => sum + item.subtotalARS, 0);
  const subtotalSpareParts = spareParts.reduce((sum, item) => sum + item.subtotalARS, 0);
  const subtotalMachining = machining.reduce((sum, item) => sum + item.subtotalARS, 0);
  const subtotalGeneral = subtotalLabor + subtotalBearings + subtotalSpareParts + subtotalMachining;
  
  return {
    subtotalLabor,
    subtotalBearings,
    subtotalSpareParts,
    subtotalMachining,
    subtotalGeneral,
  };
}

/** Minúsculas y sin acentos, para que el matching no dependa de la tilde. */
function normalize(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/**
 * ¿Qué mano de obra tarifada implica este trabajo?
 *
 * El matching es por intención, no por palabra suelta. Antes alcanzaba con que
 * la descripción dijera "bobinado" para cobrar una fabricación completa: eso
 * hacía que "Limpieza de bobinado con solvente" o "Barnizado estator" cotizaran
 * como bobinado nuevo. La fabricación sólo entra si el trabajo la nombra.
 */
export function detectLaborType(description: string): LaborWorkType | null {
  const desc = normalize(description);

  // "fabricación de bobina" y "de bobinado" son el mismo trabajo.
  if (/fabricacion de bobina|fabricar bobina|bobinado nuevo|rebobinad/.test(desc)) {
    return 'winding';
  }
  if (desc.includes('balanceo')) return 'balancing';
  if (desc.includes('cambio de aceite')) return 'oil_change';

  // Desarme/armado: el mantenimiento se cobra según el equipo que se abre.
  const isDisassembly = desc.includes('desarme') || desc.includes('armado');
  if (isDisassembly) {
    if (desc.includes('reductor')) return 'reducer_maintenance';
    if (desc.includes('bomba')) return 'pump_maintenance';
    if (desc.includes('motor')) return 'motor_maintenance';
  }

  return null;
}

const MAINTENANCE_TYPES: LaborWorkType[] = [
  'motor_maintenance',
  'pump_maintenance',
  'reducer_maintenance',
];

const LABOR_TYPE_DESCRIPTIONS: Record<LaborWorkType, (powerHP: number) => string> = {
  winding:             (hp) => `Fabricación de bobinado — motor ${hp} HP`,
  motor_maintenance:   (hp) => `Mantenimiento motor — ${hp} HP`,
  pump_maintenance:    (hp) => `Mantenimiento bomba — ${hp} HP`,
  reducer_maintenance: (hp) => `Mantenimiento reductor — ${hp} HP`,
  balancing:           ()   => 'Balanceo dinámico',
  oil_change:          ()   => 'Cambio de aceite',
};

/**
 * Generate suggested labor items based on work items and equipment
 */
export function generateSuggestedLabor(
  workItems: { description: string; affectsCalculation: boolean }[],
  equipmentType: EquipmentType | '',
  powerHP: number,
  exchangeRate: number
): LaborItem[] {
  const detected: LaborWorkType[] = [];

  for (const item of workItems) {
    if (!item.affectsCalculation) continue;
    const laborType = detectLaborType(item.description);
    if (!laborType || detected.includes(laborType)) continue;
    detected.push(laborType);
  }

  // La fabricación de bobinado ya incluye desarmar y armar el equipo: si el
  // trabajo la contempla, el mantenimiento no se cobra aparte.
  const types = detected.includes('winding')
    ? detected.filter((t) => !MAINTENANCE_TYPES.includes(t))
    : detected;

  return types.map((laborType) => {
    const { priceARS, formula, unitPriceUSD } = calculateLaborPrice(equipmentType, powerHP, laborType, exchangeRate);
    return {
      id: crypto.randomUUID(),
      description: LABOR_TYPE_DESCRIPTIONS[laborType](powerHP),
      priceARS,
      formula,
      ...(unitPriceUSD !== undefined ? { unitPriceUSD } : {}),
      isManual: false,
      laborType,
    };
  });
}

/**
 * Funde las sugerencias nuevas con la mano de obra que ya está cargada.
 *
 * Cada sugerido se identifica por `laborType`, no por su posición ni por el
 * flag `isManual`. Antes el recálculo concatenaba sugerencias + ítems manuales,
 * y como editar un precio marcaba el ítem como manual, el mismo trabajo quedaba
 * dos veces y el total se inflaba.
 *
 * Reglas: se conservan los ítems manuales, los precios retocados a mano no se
 * pisan, y un sugerido cuyo trabajo ya no está seleccionado desaparece.
 */
export function mergeSuggestedLabor(
  existing: LaborItem[],
  suggestions: LaborItem[]
): LaborItem[] {
  const previousByType = new Map<LaborWorkType, LaborItem>();
  for (const item of existing) {
    if (item.isManual) continue;
    // Los presupuestos guardados antes de que existiera `laborType` sólo tienen
    // la descripción. Se deduce de ahí para no duplicar el ítem al recalcular,
    // y se respeta el precio con el que se cotizaron.
    const type = item.laborType ?? inferLaborTypeFromLabel(item.description);
    if (!type) continue;
    previousByType.set(
      type,
      item.laborType ? item : { ...item, priceOverridden: true, descriptionOverridden: true }
    );
  }

  const merged = suggestions.map((suggestion) => {
    const previous = previousByType.get(suggestion.laborType!);
    if (!previous) return suggestion;
    return {
      ...suggestion,
      id: previous.id,
      // La descripción sugerida lleva la potencia adentro ("Mantenimiento motor
      // — 5.5 HP"): si se conserva siempre la anterior, al cambiar de potencia
      // el precio se recalcula pero el texto sigue diciendo la vieja.
      ...(previous.descriptionOverridden
        ? { description: previous.description, descriptionOverridden: true }
        : {}),
      ...(previous.priceOverridden
        ? { priceARS: previous.priceARS, priceOverridden: true }
        : {}),
    };
  });

  return [...merged, ...existing.filter((item) => item.isManual)];
}

/**
 * Vuelve a cotizar la mano de obra sugerida con los precios y el TC actuales.
 *
 * Se usa al cambiar el TC y al abrir un presupuesto (también los ya enviados:
 * lo pidió el usuario). Sólo toca los sugeridos con `laborType` y sin precio
 * retocado a mano. Los manuales y los viejos sin `laborType` quedan como están.
 */
export function repriceSuggestedLabor(
  labor: LaborItem[],
  equipment: Pick<Equipment, 'type' | 'power'>,
  exchangeRate: number
): LaborItem[] {
  return labor.map((item) => {
    if (item.isManual || !item.laborType || item.priceOverridden) return item;
    const { priceARS, formula, unitPriceUSD } = calculateLaborPrice(
      equipment.type,
      equipment.power,
      item.laborType,
      exchangeRate
    );
    const { unitPriceUSD: _old, ...rest } = item;
    return { ...rest, priceARS, formula, ...(unitPriceUSD !== undefined ? { unitPriceUSD } : {}) };
  });
}

/** Deduce el tipo desde la descripción que generó una versión anterior. */
function inferLaborTypeFromLabel(description: string): LaborWorkType | null {
  const desc = normalize(description);
  if (desc.startsWith('fabricacion de bobina')) return 'winding';
  if (desc.startsWith('mantenimiento motor')) return 'motor_maintenance';
  if (desc.startsWith('mantenimiento bomba')) return 'pump_maintenance';
  if (desc.startsWith('mantenimiento reductor')) return 'reducer_maintenance';
  if (desc.startsWith('balanceo dinamico')) return 'balancing';
  if (desc.startsWith('cambio de aceite')) return 'oil_change';
  return null;
}

// ── Discriminación de IVA ────────────────────────────────────────────────────
// La alícuota la decide el usuario con los chips de Condiciones Comerciales.
// Sin chip elegido no se discrimina nada: el presupuesto sale sólo con el neto.

export const IVA_RATE_WINDING = 0.105;
export const IVA_RATE_GENERAL = 0.21;

/** Valores exactos de los chips de IVA. Son también el texto que se imprime. */
export const IVA_CONDITION_REDUCED = '10,5%';
export const IVA_CONDITION_GENERAL = '21%';
export const IVA_CONDITION_SPLIT = '21% materiales y mantenimiento — 10,5% fabricación de bobinado';

/** Cómo repartir el neto. `null` = el usuario no eligió, no se discrimina. */
export type IvaMode = 'reduced' | 'general' | 'split';

/**
 * Traduce el chip elegido a un modo de cálculo. La comparación es exacta: si el
 * usuario escribió una condición propia en el campo de texto no podemos deducir
 * la alícuota, así que devolvemos `null` y el desglose no se muestra.
 */
export function resolveIvaMode(ivaCondition: string | undefined): IvaMode | null {
  switch (ivaCondition?.trim()) {
    case IVA_CONDITION_REDUCED: return 'reduced';
    case IVA_CONDITION_GENERAL: return 'general';
    case IVA_CONDITION_SPLIT:   return 'split';
    default: return null;
  }
}

export interface IvaLine {
  /** Texto de la fila, ya con la alícuota. */
  label: string;
  base: number;
  iva: number;
}

export interface IvaBreakdown {
  /** Una fila por alícuota aplicada: dos en modo `split`, una en los otros. */
  lines: IvaLine[];
  net: number;
  ivaTotal: number;
  gross: number;
}

/** ¿Este ítem de mano de obra es fabricación de bobinado? */
export function isWindingLabor(item: LaborItem): boolean {
  const type = item.laborType ?? inferLaborTypeFromLabel(item.description);
  return type === 'winding';
}

interface IvaSection {
  labor: LaborItem[];
  bearings: BearingItem[];
  spareParts: SparePartItem[];
  machining: { subtotalARS: number }[];
}

/**
 * Reparte el neto del presupuesto según la condición de IVA elegida.
 * Recorre todas las secciones: el desglose es del presupuesto completo.
 *
 * Devuelve `null` cuando no hay chip elegido — el presupuesto se cotiza neto y
 * no nos corresponde inventar una alícuota.
 */
export function calculateIvaBreakdown(
  sections: IvaSection[],
  ivaCondition: string | undefined
): IvaBreakdown | null {
  const mode = resolveIvaMode(ivaCondition);
  if (!mode) return null;

  let winding = 0;
  let general = 0;

  for (const section of sections) {
    for (const item of section.labor) {
      // En modo `split` la fabricación de bobinado va al 10,5 %; en los demás
      // modos hay una sola alícuota y la distinción no se usa.
      if (mode === 'split' && isWindingLabor(item)) winding += item.priceARS;
      else general += item.priceARS;
    }
    general += section.bearings.reduce((sum, i) => sum + i.subtotalARS, 0);
    general += section.spareParts.reduce((sum, i) => sum + i.subtotalARS, 0);
    general += section.machining.reduce((sum, i) => sum + i.subtotalARS, 0);
  }

  const net = winding + general;
  const lines: IvaLine[] =
    mode === 'reduced'
      ? [{ label: 'Total — 10,5%', base: net, iva: Math.round(net * IVA_RATE_WINDING) }]
      : mode === 'general'
      ? [{ label: 'Total — 21%', base: net, iva: Math.round(net * IVA_RATE_GENERAL) }]
      : [
          { label: 'Fabricación de bobinado — 10,5%', base: winding, iva: Math.round(winding * IVA_RATE_WINDING) },
          { label: 'Materiales y mantenimiento — 21%', base: general, iva: Math.round(general * IVA_RATE_GENERAL) },
        ];

  const ivaTotal = lines.reduce((sum, l) => sum + l.iva, 0);

  return { lines, net, ivaTotal, gross: net + ivaTotal };
}

/** Lo que el desglose de equipo nuevo necesita de cada ítem. */
interface IvaNewEquipmentItem {
  subtotalARS: number;
  ivaRate?: NewEquipmentIvaRate;
}

/**
 * Alícuota del chip de Condiciones Comerciales.
 *
 * El formulario de equipo nuevo ya no muestra ese chip (la alícuota se elige
 * equipo por equipo), pero los presupuestos viejos la tienen en la cabecera:
 * sigue siendo el fallback de los ítems sin `ivaRate`. `null` si no hay chip.
 */
function defaultNewEquipmentRate(ivaCondition: string | undefined): NewEquipmentIvaRate | null {
  const mode = resolveIvaMode(ivaCondition);
  // El modo `split` es de reparación: reparte por tipo de trabajo, no por equipo.
  if (mode === 'reduced') return 10.5;
  if (mode === 'general') return 21;
  return null;
}

/**
 * Desglose de IVA de un presupuesto de equipo nuevo.
 *
 * Un presupuesto puede mezclar alícuotas: cada equipo usa su `ivaRate` y, si no
 * tiene, la del chip de cabecera de los presupuestos viejos. Devuelve una fila
 * por alícuota efectivamente usada (dos como máximo).
 *
 * Devuelve `null` si algún equipo queda sin alícuota — no nos corresponde
 * inventarla, y una tabla parcial no cerraría con el SUBTOTAL.
 */
export function calculateNewEquipmentIvaBreakdown(
  items: IvaNewEquipmentItem[],
  ivaCondition: string | undefined
): IvaBreakdown | null {
  const fallback = defaultNewEquipmentRate(ivaCondition);

  const bases = new Map<NewEquipmentIvaRate, number>();
  for (const item of items) {
    const rate = item.ivaRate ?? fallback;
    if (rate === null) return null;
    bases.set(rate, (bases.get(rate) ?? 0) + item.subtotalARS);
  }
  if (bases.size === 0) return null;

  // Una sola alícuota se rotula como el total; con dos hay que distinguirlas.
  const single = bases.size === 1;
  const lines: IvaLine[] = [10.5 as const, 21 as const]
    .filter((rate) => bases.has(rate))
    .map((rate) => {
      const base = bases.get(rate)!;
      const pct = rate === 10.5 ? '10,5%' : '21%';
      return {
        label: single ? `Total — ${pct}` : `Equipos al ${pct}`,
        base,
        iva: Math.round(base * (rate === 10.5 ? IVA_RATE_WINDING : IVA_RATE_GENERAL)),
      };
    });

  const net = lines.reduce((sum, l) => sum + l.base, 0);
  const ivaTotal = lines.reduce((sum, l) => sum + l.iva, 0);

  return { lines, net, ivaTotal, gross: net + ivaTotal };
}

/**
 * Generate next budget number
 */
export function generateBudgetNumber(lastNumber?: string): string {
  if (!lastNumber) {
    return '7143'; // Starting from the example
  }
  
  const num = parseInt(lastNumber, 10);
  if (isNaN(num)) {
    return '7143';
  }
  
  return String(num + 1);
}

/**
 * Calculate date + days
 */
export function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

/**
 * Format date to DD/MM/YYYY
 */
export function formatDate(date: Date): string {
  return date.toLocaleDateString('es-AR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}
