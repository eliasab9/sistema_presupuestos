// Company types
export type CompanyId = 'bemec' | 'bamore';

export interface Company {
  id: CompanyId;
  name: string;
  subtitle: string;
  logo: string;
  primaryColor: string;
  secondaryColor: string;
  driveFolderId: string; // Google Drive root folder ID for repair budgets
  driveNewEquipmentFolderId?: string; // Google Drive root folder ID for new equipment budgets (optional, falls back to driveFolderId)
}

export const COMPANIES: Record<CompanyId, Company> = {
  bemec: {
    id: 'bemec',
    name: 'BEMEC',
    subtitle: 'Servicios Electromecánicos',
    logo: '/images/bemec-logo.jpg',
    primaryColor: '#1a9a8a',
    secondaryColor: '#147a6d',
    driveFolderId: '18PU28MW37lIQNJBSPRxEBIzO2EgOi5oP',
  },
  bamore: {
    id: 'bamore',
    name: 'BAMORE S.R.L.',
    subtitle: 'Motores y Reductores',
    logo: '/images/bamore-logo.jpg',
    primaryColor: '#1e3a5f',
    secondaryColor: '#2c5282',
    driveFolderId: '1PtfMbCySFAIVNI9QIw790AN_sJkcp6E6',
    driveNewEquipmentFolderId: '1TPlACqvDMS8aobGaCjKIvGhhMMzbHd57',
  },
};

// Customer types
export interface Customer {
  id: string;
  name: string;
  attention?: string;
  // Tratamiento para el saludo del correo. Lo elige el vendedor: no se deduce
  // del nombre. Sin valor el saludo sale neutro ("Estimado/a").
  attentionTitle?: 'sr' | 'sra';
  email?: string;
  phone?: string;
  cuit?: string;
  address?: string;
  locality?: string;
  province?: string;
  notes?: string;
  companyId?: CompanyId; // Empresa a la que pertenece el cliente. Undefined = visible en todas (legacy/soft-migration).
  createdAt: string;
  updatedAt: string;
}

// Equipment types
export type EquipmentType =
  | 'motor_electrico'
  | 'electrobomba_centrifuga'
  | 'electrobomba_sumergible'
  | 'bomba_centrifuga'
  | 'bomba_vacio'
  | 'motovibrador'
  | 'reductor'
  | 'estator'
  | 'eje_balancear'
  | 'bowl_balancear'
  | 'otro';

export interface Equipment {
  // '' = todavía no se eligió. El tipo condiciona los trabajos sugeridos y el
  // encabezado del presupuesto, así que tiene que elegirlo el vendedor.
  type: EquipmentType | '';
  subtype?: string;
  customTypeLabel?: string; // Set when a custom DB type is selected (type='otro')
  power: number; // HP
  rpm?: number;
  quantity: number;
  brand?: string;
  model?: string;
  serial?: string;
  failureReason?: string; // Motivo de la falla
  notes?: string;
}

// Work items
export interface WorkItem {
  id: string;
  description: string;
  affectsCalculation: boolean;
  order: number;
}

// Bearing items
export interface BearingItem {
  id: string;
  code: string;
  description?: string;
  quantity: number;
  unitCostUSD: number;
  formula?: string;
  subtotalARS: number;
  notes?: string;
}

// Spare part items
export interface SparePartItem {
  id: string;
  description: string;
  quantity: number;
  unitPriceUSD: number;
  formula?: string;
  subtotalARS: number;
  notes?: string;
}

// Machining items
export interface MachiningItem {
  id: string;
  description: string;
  quantity: number;
  unitPriceARS: number;
  /**
   * Precio de catálogo en dólares, cuando el mecanizado salió de la lista
   * (rellenado de eje / encamisado de tapas). Es lo único que permite
   * repreciarlo al cambiar el TC: sin esto, cambiar el tipo de cambio dejaba el
   * presupuesto con dos tipos de cambio adentro. Si el precio en pesos se edita
   * a mano se borra — ese número ya no deriva del dólar.
   */
  unitPriceUSD?: number;
  subtotalARS: number;
  notes?: string;
}

// Tipos de mano de obra con precio tarifado por potencia.
export type LaborWorkType =
  | 'winding'
  | 'motor_maintenance'
  | 'pump_maintenance'
  | 'reducer_maintenance'
  | 'balancing'
  | 'oil_change';

// Labor items
export interface LaborItem {
  id: string;
  description: string;
  priceARS: number;
  formula?: string;
  // true = lo escribió a mano el vendedor. Los sugeridos nunca pasan a true:
  // marcarlos así los duplicaba en cada recálculo.
  isManual: boolean;
  // Presente sólo en los ítems sugeridos. Es la identidad estable que permite
  // recalcular sin duplicar ni perder los precios que el vendedor retocó.
  laborType?: LaborWorkType;
  // El vendedor editó el precio a mano: el recálculo respeta su valor.
  priceOverridden?: boolean;
  // Idem con el texto: si no lo tocó, el recálculo reescribe la descripción
  // para que la potencia que se lee sea la del equipo actual.
  descriptionOverridden?: boolean;
  // Precio en dólares de los que salen de la lista de motores (bobinado y
  // mantenimiento de motor y bomba): con esto se reprecian al cambiar el TC.
  unitPriceUSD?: number;
  notes?: string;
}

// Tax line
export interface TaxLine {
  id: string;
  description: string;
  percentage: number;
  baseAmount: number;
  amount: number;
}

// Budget metadata
export interface BudgetMeta {
  number: string;
  date: string;
  validUntil: string;
  exchangeRate: number;
  currency: 'ARS' | 'USD';
  paymentTerms?: string;
  commercialValidity?: string;
  deliveryTime?: string; // Plazo de entrega del equipo / la reparación
  generalNotes?: string;
  ivaCondition?: string; // Condición de IVA seleccionada por chip
  pideNumber?: string; // Nº PIDE del equipo a presupuestar
  responsable?: string; // Quien realiza el presupuesto
  sellerId?: string; // ID del vendedor en DB (para guardar cambios en la firma)
  sellerSignature?: string; // Firma del vendedor, se agrega automáticamente al email
  sellerSignatureFileName?: string; // Nombre del archivo adjunto a la firma
  sellerSignatureFileBase64?: string; // Contenido base64 del archivo adjunto a la firma
}

// Repair section — one per equipment item in a multi-equipment budget
export interface RepairSection {
  id: string;
  label: string;
  equipment: Equipment;
  workItems: WorkItem[];
  bearings: BearingItem[];
  spareParts: SparePartItem[];
  machining: MachiningItem[];
  labor: LaborItem[];
}

// Complete budget
export interface Budget {
  id: string;
  companyId: CompanyId;
  meta: BudgetMeta;
  customer: Partial<Customer>;
  // Active section data (flat, for form binding)
  equipment: Equipment;
  workItems: WorkItem[];
  bearings: BearingItem[];
  spareParts: SparePartItem[];
  machining: MachiningItem[];
  labor: LaborItem[];
  // Multi-section support
  allSections: RepairSection[];
  activeSectionIdx: number;
  taxes: TaxLine[];
  subtotalLabor: number;
  subtotalBearings: number;
  subtotalSpareParts: number;
  subtotalMachining: number;
  subtotalGeneral: number;
  totalTax: number;
  totalFinal: number;
  status?: BudgetStatus; // Estado del presupuesto enviado: pendiente, aprobado o rechazado.
  sentAt?: string;       // ISO timestamp del último envío exitoso.
  createdAt: string;
  updatedAt: string;
}

export type BudgetStatus = 'pending' | 'approved' | 'rejected';

/**
 * Por qué se perdió un presupuesto rechazado. La clave es lo que se guarda; el
 * texto se puede cambiar sin tocar los datos. El detalle va en la nota.
 */
export const LOSS_REASONS = {
  price: 'Precio',
  delivery: 'Plazo de entrega',
  competitor: 'Lo hizo otro proveedor',
  not_done: 'El cliente no hizo el trabajo',
  other: 'Otro motivo',
} as const;

export type LossReason = keyof typeof LOSS_REASONS;

export function isLossReason(value: unknown): value is LossReason {
  return typeof value === 'string' && Object.hasOwn(LOSS_REASONS, value);
}

// Pricing types
export interface LaborPricing {
  powerHP: number;
  motorNewUSD: number;
  windingARS: number;
  motorMaintenanceARS: number;
  pumpMaintenanceARS: number;
  reducerMaintenanceARS: number;
  balancingARS: number;
  oilChangeARS: number;
}

export interface BearingPricing {
  code: string;
  priceUSD: number;
}

export interface SealPricing {
  diameter: number;
  type: 'ceramic_compact' | 'ceramic_straight' | 'ceramic_conical' | 'ceramic_double' |
        'silicon_compact' | 'silicon_straight' | 'silicon_conical' | 'silicon_double';
  priceUSD: number;
}

export interface CapacitorPricing {
  microfarads: number;
  priceUSD: number;
}

export interface ShaftFillingPricing {
  diameter: number;
  bearing: string;
  priceARS: number;
  priceUSD: number;
}

export interface CoverSleevePricing {
  diameter: number;
  bearing: string;
  priceARS: number;
  priceUSD: number;
}

export interface MotorPartPricing {
  description: string;
  carcasa: string;
  priceUSD: number;
}

// Work items grouped by equipment type
export const WORK_ITEMS_BY_EQUIPMENT_TYPE: Record<EquipmentType, string[]> = {
  motor_electrico: [
    'Recepción e inspección inicial del equipo.',
    'Desarme general del motor eléctrico.',
    'Fabricación de bobinado nuevo del motor.',
    'Barnizado estator (aislación clase F).',
    'Limpieza de bobinado con solvente dieléctrico.',
    'Aplicación de barniz rojo de terminación.',
    'Reemplazo de rodamientos.',
    'Cambio de estator.',
    'Mecanizado de eje.',
    'Rellenado de eje.',
    'Encamisado de tapas.',
    'Cambio de capacitor.',
    'Balanceo dinámico.',
    'Armado, verificación y ensayo final de funcionamiento.',
  ],
  electrobomba_centrifuga: [
    'Recepción e inspección inicial del equipo.',
    'Desarme general de la bomba centrífuga.',
    'Desarme general del motor eléctrico.',
    'Fabricación de bobinado nuevo del motor.',
    'Barnizado estator (aislación clase F).',
    'Limpieza de bobinado con solvente dieléctrico.',
    'Reemplazo de rodamientos.',
    'Reemplazo de sello mecánico.',
    'Mecanizado de eje.',
    'Rellenado de eje.',
    'Armado, verificación y ensayo final de funcionamiento.',
  ],
  electrobomba_sumergible: [
    'Recepción e inspección inicial del equipo.',
    'Desarme general de la electrobomba sumergible.',
    'Desarme general del motor eléctrico.',
    'Fabricación de bobinado nuevo del motor.',
    'Barnizado estator (aislación clase F).',
    'Reemplazo de rodamientos.',
    'Reemplazo de sello mecánico.',
    'Mecanizado de eje.',
    'Armado, verificación y ensayo final de funcionamiento.',
  ],
  bomba_centrifuga: [
    'Recepción e inspección inicial del equipo.',
    'Desarme general de la bomba centrífuga.',
    'Reemplazo de rodamientos.',
    'Reemplazo de sello mecánico.',
    'Mecanizado de eje.',
    'Rellenado de eje.',
    'Armado, verificación y ensayo final de funcionamiento.',
  ],
  bomba_vacio: [
    'Recepción e inspección inicial del equipo.',
    'Desarme general de la bomba de vacío.',
    'Reemplazo de rodamientos.',
    'Reemplazo de sello mecánico.',
    'Mecanizado de eje.',
    'Armado, verificación y ensayo final de funcionamiento.',
  ],
  motovibrador: [
    'Recepción e inspección inicial del equipo.',
    'Desarme general del motor eléctrico.',
    'Fabricación de bobinado nuevo del motor.',
    'Barnizado estator (aislación clase F).',
    'Reemplazo de rodamientos.',
    'Balanceo dinámico.',
    'Armado, verificación y ensayo final de funcionamiento.',
  ],
  reductor: [
    'Recepción e inspección inicial del equipo.',
    'Desarme general del reductor.',
    'Reemplazo de rodamientos.',
    'Cambio de aceite.',
    'Balanceo dinámico.',
    'Armado, verificación y ensayo final de funcionamiento.',
  ],
  estator: [
    'Recepción e inspección inicial del equipo.',
    'Fabricación de bobinado nuevo del motor.',
    'Barnizado estator (aislación clase F).',
    'Limpieza de bobinado con solvente dieléctrico.',
    'Aplicación de barniz rojo de terminación.',
    'Cambio de estator.',
  ],
  eje_balancear: [
    'Recepción e inspección inicial del equipo.',
    'Mecanizado de eje.',
    'Balanceo dinámico.',
    'Armado, verificación y ensayo final de funcionamiento.',
  ],
  bowl_balancear: [
    'Recepción e inspección inicial del equipo.',
    'Balanceo dinámico.',
    'Armado, verificación y ensayo final de funcionamiento.',
  ],
  otro: [
    'Recepción e inspección inicial del equipo.',
    'Desarme general de la bomba centrífuga.',
    'Desarme general del motor eléctrico.',
    'Fabricación de bobinado nuevo del motor.',
    'Barnizado estator (aislación clase F).',
    'Limpieza de bobinado con solvente dieléctrico.',
    'Aplicación de barniz rojo de terminación.',
    'Reemplazo de rodamientos.',
    'Reemplazo de sello mecánico.',
    'Cambio de estator.',
    'Mecanizado de eje.',
    'Rellenado de eje.',
    'Encamisado de tapas.',
    'Cambio de capacitor.',
    'Balanceo dinámico.',
    'Cambio de aceite.',
    'Armado, verificación y ensayo final de funcionamiento.',
  ],
};

// Common work items for checklist (kept for backwards compatibility)
export const COMMON_WORK_ITEMS = WORK_ITEMS_BY_EQUIPMENT_TYPE.otro;

/**
 * Escenarios de trabajo: combinaciones típicas para no tener que ir tildando
 * trabajo por trabajo. Cada escenario se arma con los trabajos que ya tiene
 * cargados ese tipo de equipo en WORK_ITEMS_BY_EQUIPMENT_TYPE.
 */
export interface WorkScenario {
  id: string;
  label: string;
  items: string[];
}

// Atajos para no repetir las descripciones largas (y que un typo no pase
// desapercibido: el test compara cada escenario contra el catálogo del equipo).
const W = {
  recepcion: 'Recepción e inspección inicial del equipo.',
  desarmeMotor: 'Desarme general del motor eléctrico.',
  desarmeBomba: 'Desarme general de la bomba centrífuga.',
  desarmeSumergible: 'Desarme general de la electrobomba sumergible.',
  desarmeVacio: 'Desarme general de la bomba de vacío.',
  desarmeReductor: 'Desarme general del reductor.',
  bobinado: 'Fabricación de bobinado nuevo del motor.',
  barnizado: 'Barnizado estator (aislación clase F).',
  limpieza: 'Limpieza de bobinado con solvente dieléctrico.',
  barnizRojo: 'Aplicación de barniz rojo de terminación.',
  rodamientos: 'Reemplazo de rodamientos.',
  sello: 'Reemplazo de sello mecánico.',
  cambioEstator: 'Cambio de estator.',
  mecanizadoEje: 'Mecanizado de eje.',
  balanceo: 'Balanceo dinámico.',
  aceite: 'Cambio de aceite.',
  armado: 'Armado, verificación y ensayo final de funcionamiento.',
} as const;

export const WORK_SCENARIOS_BY_EQUIPMENT_TYPE: Record<EquipmentType, WorkScenario[]> = {
  motor_electrico: [
    { id: 'mantenimiento', label: 'Mantenimiento', items: [
      W.recepcion, W.desarmeMotor, W.limpieza, W.barnizRojo, W.rodamientos, W.armado,
    ]},
    { id: 'mantenimiento_balanceo', label: 'Mantenimiento + balanceo', items: [
      W.recepcion, W.desarmeMotor, W.limpieza, W.barnizRojo, W.rodamientos, W.balanceo, W.armado,
    ]},
    { id: 'bobinado', label: 'Reparación con bobinado', items: [
      W.recepcion, W.desarmeMotor, W.bobinado, W.barnizado, W.barnizRojo, W.rodamientos, W.armado,
    ]},
    { id: 'bobinado_balanceo', label: 'Mantenimiento + balanceo + bobinado', items: [
      W.recepcion, W.desarmeMotor, W.bobinado, W.barnizado, W.barnizRojo, W.rodamientos, W.balanceo, W.armado,
    ]},
  ],
  electrobomba_centrifuga: [
    { id: 'mantenimiento', label: 'Mantenimiento', items: [
      W.recepcion, W.desarmeBomba, W.desarmeMotor, W.limpieza, W.rodamientos, W.sello, W.armado,
    ]},
    { id: 'bobinado', label: 'Reparación con bobinado', items: [
      W.recepcion, W.desarmeBomba, W.desarmeMotor, W.bobinado, W.barnizado, W.rodamientos, W.sello, W.armado,
    ]},
    { id: 'mantenimiento_eje', label: 'Mantenimiento + mecanizado de eje', items: [
      W.recepcion, W.desarmeBomba, W.desarmeMotor, W.limpieza, W.rodamientos, W.sello, W.mecanizadoEje, W.armado,
    ]},
  ],
  electrobomba_sumergible: [
    { id: 'mantenimiento', label: 'Mantenimiento', items: [
      W.recepcion, W.desarmeSumergible, W.desarmeMotor, W.rodamientos, W.sello, W.armado,
    ]},
    { id: 'bobinado', label: 'Reparación con bobinado', items: [
      W.recepcion, W.desarmeSumergible, W.desarmeMotor, W.bobinado, W.barnizado, W.rodamientos, W.sello, W.armado,
    ]},
    { id: 'mantenimiento_eje', label: 'Mantenimiento + mecanizado de eje', items: [
      W.recepcion, W.desarmeSumergible, W.desarmeMotor, W.rodamientos, W.sello, W.mecanizadoEje, W.armado,
    ]},
  ],
  bomba_centrifuga: [
    { id: 'mantenimiento', label: 'Mantenimiento', items: [
      W.recepcion, W.desarmeBomba, W.rodamientos, W.sello, W.armado,
    ]},
    { id: 'mantenimiento_eje', label: 'Mantenimiento + mecanizado de eje', items: [
      W.recepcion, W.desarmeBomba, W.rodamientos, W.sello, W.mecanizadoEje, W.armado,
    ]},
  ],
  bomba_vacio: [
    { id: 'mantenimiento', label: 'Mantenimiento', items: [
      W.recepcion, W.desarmeVacio, W.rodamientos, W.sello, W.armado,
    ]},
    { id: 'mantenimiento_eje', label: 'Mantenimiento + mecanizado de eje', items: [
      W.recepcion, W.desarmeVacio, W.rodamientos, W.sello, W.mecanizadoEje, W.armado,
    ]},
  ],
  motovibrador: [
    { id: 'mantenimiento', label: 'Mantenimiento', items: [
      W.recepcion, W.desarmeMotor, W.rodamientos, W.armado,
    ]},
    { id: 'mantenimiento_balanceo', label: 'Mantenimiento + balanceo', items: [
      W.recepcion, W.desarmeMotor, W.rodamientos, W.balanceo, W.armado,
    ]},
    { id: 'bobinado', label: 'Reparación con bobinado', items: [
      W.recepcion, W.desarmeMotor, W.bobinado, W.barnizado, W.rodamientos, W.armado,
    ]},
    { id: 'bobinado_balanceo', label: 'Mantenimiento + balanceo + bobinado', items: [
      W.recepcion, W.desarmeMotor, W.bobinado, W.barnizado, W.rodamientos, W.balanceo, W.armado,
    ]},
  ],
  reductor: [
    { id: 'mantenimiento', label: 'Mantenimiento', items: [
      W.recepcion, W.desarmeReductor, W.rodamientos, W.aceite, W.armado,
    ]},
    { id: 'mantenimiento_balanceo', label: 'Mantenimiento + balanceo', items: [
      W.recepcion, W.desarmeReductor, W.rodamientos, W.aceite, W.balanceo, W.armado,
    ]},
  ],
  estator: [
    { id: 'mantenimiento', label: 'Limpieza y barnizado', items: [
      W.recepcion, W.limpieza, W.barnizRojo,
    ]},
    { id: 'bobinado', label: 'Rebobinado', items: [
      W.recepcion, W.bobinado, W.barnizado, W.barnizRojo,
    ]},
    { id: 'cambio', label: 'Cambio de estator', items: [
      W.recepcion, W.cambioEstator,
    ]},
  ],
  eje_balancear: [
    { id: 'balanceo', label: 'Balanceo', items: [
      W.recepcion, W.balanceo, W.armado,
    ]},
    { id: 'mecanizado_balanceo', label: 'Mecanizado + balanceo', items: [
      W.recepcion, W.mecanizadoEje, W.balanceo, W.armado,
    ]},
  ],
  bowl_balancear: [
    { id: 'balanceo', label: 'Balanceo', items: [
      W.recepcion, W.balanceo, W.armado,
    ]},
  ],
  otro: [
    { id: 'mantenimiento', label: 'Mantenimiento', items: [
      W.recepcion, W.desarmeMotor, W.limpieza, W.barnizRojo, W.rodamientos, W.armado,
    ]},
    { id: 'mantenimiento_balanceo', label: 'Mantenimiento + balanceo', items: [
      W.recepcion, W.desarmeMotor, W.limpieza, W.barnizRojo, W.rodamientos, W.balanceo, W.armado,
    ]},
    { id: 'bobinado', label: 'Reparación con bobinado', items: [
      W.recepcion, W.desarmeMotor, W.bobinado, W.barnizado, W.barnizRojo, W.rodamientos, W.armado,
    ]},
    { id: 'bobinado_balanceo', label: 'Mantenimiento + balanceo + bobinado', items: [
      W.recepcion, W.desarmeMotor, W.bobinado, W.barnizado, W.barnizRojo, W.rodamientos, W.balanceo, W.armado,
    ]},
  ],
};

export const EQUIPMENT_TYPE_LABELS: Record<EquipmentType, string> = {
  motor_electrico: 'Motor eléctrico',
  electrobomba_centrifuga: 'Electrobomba centrífuga',
  electrobomba_sumergible: 'Electrobomba sumergible',
  bomba_centrifuga: 'Bomba centrífuga',
  bomba_vacio: 'Bomba de vacío',
  motovibrador: 'Motovibrador',
  reductor: 'Reductor',
  estator: 'Estator',
  eje_balancear: 'Eje para balancear',
  bowl_balancear: 'Bowl para balancear',
  otro: 'Otro',
};

// Budget type (repair or new equipment sale)
export type BudgetType = 'reparacion' | 'equipo_nuevo';

// New Equipment types for sales
export type NewEquipmentType =
  | 'motor_electrico'
  | 'bomba_centrifuga'
  | 'bomba_vacio'
  | 'reductor_velocidad'
  | 'variador_frecuencia'
  | 'otro';

export const NEW_EQUIPMENT_TYPE_LABELS: Record<NewEquipmentType, string> = {
  motor_electrico: 'Motor Eléctrico',
  bomba_centrifuga: 'Bomba Centrífuga',
  bomba_vacio: 'Bomba de Vacío',
  reductor_velocidad: 'Reductor de Velocidad',
  variador_frecuencia: 'Variador de Frecuencia',
  otro: 'Otro',
};

/**
 * Alícuota de IVA de un equipo, en porcentaje.
 *
 * Un presupuesto puede mezclar equipos al 10,5 % con equipos al 21 %, así que la
 * alícuota vive en el ítem y no en la cabecera.
 */
export type NewEquipmentIvaRate = 10.5 | 21;

// New Equipment item for sales budgets
export interface NewEquipmentItem {
  id: string;
  type: NewEquipmentType;
  // Common fields
  brand: string;
  model: string;
  quantity: number;
  unitPriceARS: number;
  subtotalARS: number;
  /**
   * Alícuota del equipo, elegida en su tarjeta del formulario. Sin valor el
   * equipo no entra en la discriminación de IVA (los presupuestos viejos, que
   * la elegían con el chip de Condiciones Comerciales, caen en ese chip).
   */
  ivaRate?: NewEquipmentIvaRate;
  notes?: string;
  
  // Motor eléctrico / Bomba centrífuga fields
  rpm?: number;
  formaConstructiva?: string; // IEC frame, NEMA, etc.
  voltaje?: string; // 220V, 380V, 440V, etc.
  potencia?: string; // HP or kW
  
  // Reductor de velocidad fields
  relacionTransmision?: string; // e.g. "10:1", "20:1"
  
  // Variador de frecuencia fields
  voltajeEntrada?: string;
  potenciaKW?: string;
  
  // Otro - custom fields
  customDescription?: string;
  customSpecs?: string;
}

/**
 * Nombre visible de un ítem de equipo nuevo.
 *
 * Los tipos que no están en NEW_EQUIPMENT_TYPE_LABELS (los chips personalizados
 * de la empresa) se cargan como `otro` + `customDescription`. Usar `item.type`
 * directo imprime "otro" en el presupuesto, la planilla y el correo.
 */
export function newEquipmentLabel(
  item: Pick<NewEquipmentItem, 'type' | 'customDescription'>
): string {
  const custom = item.customDescription?.trim();
  if (item.type === 'otro' && custom) return custom;
  return NEW_EQUIPMENT_TYPE_LABELS[item.type];
}

/**
 * Importe de un presupuesto de equipo nuevo, en la moneda elegida.
 *
 * El precio se carga directo en esa moneda y el TC del encabezado es sólo una
 * referencia para el cliente: acá NO se convierte nada. (La conversión por TC
 * es cosa de los repuestos de una reparación, ver `lib/pricing/parts.ts`.)
 */
export function formatBudgetMoney(amount: number, currency: BudgetMeta['currency'] | undefined): string {
  if (currency === 'USD') {
    return `U$S ${new Intl.NumberFormat('es-AR', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(amount)}`;
  }
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
}

/**
 * Redondea un importe a la precisión con la que se va a imprimir.
 *
 * `formatBudgetMoney` imprime ARS sin decimales y USD con dos. Si el número
 * guardado tiene más precisión que eso, las líneas del PDF no suman el SUBTOTAL
 * del PDF: 3 equipos de $ 1.000,33 salían en `$ 1.000` cada uno y el subtotal en
 * `$ 3.001`. El cliente suma la columna y no le cierra.
 */
export function roundBudgetMoney(
  amount: number,
  currency: BudgetMeta['currency'] | undefined
): number {
  if (currency === 'USD') return Math.round(amount * 100) / 100;
  return Math.round(amount);
}

// New Equipment Budget (for sales)
export interface NewEquipmentBudget {
  id: string;
  companyId: CompanyId;
  meta: BudgetMeta;
  customer: Partial<Customer>;
  items: NewEquipmentItem[];
  subtotalItems: number;
  taxes: TaxLine[];
  totalTax: number;
  totalFinal: number;
  showTotal: boolean; // Whether to display the subtotal row in the budget document
  // ISO timestamp del último envío exitoso. Si está, el presupuesto ya tomó
  // número y fila en la planilla: reenviarlo no debe pedir uno nuevo.
  sentAt?: string;
  createdAt: string;
  updatedAt: string;
}
