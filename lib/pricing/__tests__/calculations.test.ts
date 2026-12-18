import { describe, it, expect } from 'vitest';
import {
  detectLaborType,
  generateSuggestedLabor,
  mergeSuggestedLabor,
  calculateLaborPrice,
  repriceSuggestedLabor,
  validateBudgetPricing,
  calculateIvaBreakdown,
  calculateNewEquipmentIvaBreakdown,
  resolveIvaMode,
  IVA_CONDITION_REDUCED,
  IVA_CONDITION_GENERAL,
  IVA_CONDITION_SPLIT,
} from '../calculations';
import type { Budget, LaborItem } from '@/types/budget';

const work = (description: string) => ({ description, affectsCalculation: true });

describe('detectLaborType', () => {
  it('cobra fabricación sólo cuando el trabajo la nombra', () => {
    expect(detectLaborType('Fabricación de bobinado nuevo del motor.')).toBe('winding');
    expect(detectLaborType('Rebobinado del estator.')).toBe('winding');
  });

  it('no cobra fabricación por trabajos que apenas mencionan el bobinado', () => {
    expect(detectLaborType('Limpieza de bobinado con solvente dieléctrico.')).toBeNull();
    expect(detectLaborType('Barnizado estator (aislación clase F).')).toBeNull();
  });

  it('asigna el mantenimiento según el equipo que se desarma', () => {
    expect(detectLaborType('Desarme general del motor eléctrico.')).toBe('motor_maintenance');
    expect(detectLaborType('Desarme general de la bomba centrífuga.')).toBe('pump_maintenance');
    expect(detectLaborType('Desarme general del reductor.')).toBe('reducer_maintenance');
  });
});

describe('generateSuggestedLabor', () => {
  it('no agrega bobinado al desarmar un motor', () => {
    const items = generateSuggestedLabor(
      [work('Desarme general del motor eléctrico.'), work('Limpieza de bobinado con solvente dieléctrico.')],
      'motor_electrico',
      5,
      1000
    );
    expect(items.map(i => i.laborType)).toEqual(['motor_maintenance']);
  });

  it('no cobra mantenimiento aparte cuando hay fabricación de bobinado', () => {
    const items = generateSuggestedLabor(
      [work('Desarme general del motor eléctrico.'), work('Fabricación de bobinado nuevo del motor.')],
      'motor_electrico',
      5,
      1000
    );
    expect(items.map(i => i.laborType)).toEqual(['winding']);
  });

  it('escribe la potencia del equipo en la descripción', () => {
    const items = generateSuggestedLabor([work('Desarme general del motor eléctrico.')], 'motor_electrico', 5.5, 1000);
    expect(items[0].description).toBe('Mantenimiento motor — 5.5 HP');
  });
});

describe('mergeSuggestedLabor', () => {
  const suggestion = (laborType: LaborItem['laborType'], priceARS: number): LaborItem => ({
    id: `new-${laborType}`, description: String(laborType), priceARS, isManual: false, laborType,
  });

  it('no duplica al recalcular', () => {
    const first = [suggestion('winding', 100)];
    const merged = mergeSuggestedLabor(first, [suggestion('winding', 100)]);
    expect(merged).toHaveLength(1);
  });

  it('respeta el precio editado a mano', () => {
    const edited: LaborItem = { ...suggestion('winding', 999), priceOverridden: true };
    const merged = mergeSuggestedLabor([edited], [suggestion('winding', 100)]);
    expect(merged).toHaveLength(1);
    expect(merged[0].priceARS).toBe(999);
  });

  it('reescribe la descripción al cambiar de potencia', () => {
    const previous: LaborItem = {
      id: 'x', description: 'Mantenimiento motor — 1 HP', priceARS: 100,
      isManual: false, laborType: 'motor_maintenance',
    };
    const nueva = { ...previous, id: 'new', description: 'Mantenimiento motor — 5.5 HP', priceARS: 200 };
    const merged = mergeSuggestedLabor([previous], [nueva]);
    expect(merged[0].description).toBe('Mantenimiento motor — 5.5 HP');
    expect(merged[0].priceARS).toBe(200);
  });

  it('respeta la descripción que el vendedor editó a mano', () => {
    const previous: LaborItem = {
      id: 'x', description: 'Mantenimiento a convenir', priceARS: 100,
      isManual: false, laborType: 'motor_maintenance', descriptionOverridden: true,
    };
    const nueva = { ...previous, id: 'new', description: 'Mantenimiento motor — 5.5 HP', priceARS: 200 };
    const merged = mergeSuggestedLabor([previous], [nueva]);
    expect(merged[0].description).toBe('Mantenimiento a convenir');
    expect(merged[0].priceARS).toBe(200);
  });

  it('conserva los ítems manuales y saca los sugeridos que ya no aplican', () => {
    const manual: LaborItem = { id: 'm1', description: 'Flete', priceARS: 50, isManual: true };
    const merged = mergeSuggestedLabor([suggestion('winding', 100), manual], []);
    expect(merged).toEqual([manual]);
  });

  it('no duplica ítems viejos que no tienen laborType', () => {
    const legacy: LaborItem = {
      id: 'old', description: 'Fabricación de bobinado — motor 5 HP', priceARS: 777, isManual: false,
    };
    const merged = mergeSuggestedLabor([legacy], [suggestion('winding', 100)]);
    expect(merged).toHaveLength(1);
    expect(merged[0].priceARS).toBe(777);
  });
});

describe('resolveIvaMode', () => {
  it('mapea cada chip a su modo', () => {
    expect(resolveIvaMode(IVA_CONDITION_REDUCED)).toBe('reduced');
    expect(resolveIvaMode(IVA_CONDITION_GENERAL)).toBe('general');
    expect(resolveIvaMode(IVA_CONDITION_SPLIT)).toBe('split');
  });

  it('devuelve null sin chip elegido', () => {
    expect(resolveIvaMode(undefined)).toBeNull();
    expect(resolveIvaMode('')).toBeNull();
  });

  it('devuelve null con una condición escrita a mano', () => {
    expect(resolveIvaMode('exento')).toBeNull();
    expect(resolveIvaMode('10,5% sobre todo menos repuestos')).toBeNull();
  });
});

describe('calculateIvaBreakdown', () => {
  // 1000 de bobinado + 500 de mantenimiento + 300 + 200 = 2000 netos
  const sections = [
    {
      labor: [
        { id: 'a', description: 'Bobinado', priceARS: 1000, isManual: false, laborType: 'winding' as const },
        { id: 'b', description: 'Mantenimiento', priceARS: 500, isManual: false, laborType: 'motor_maintenance' as const },
      ],
      bearings: [{ subtotalARS: 300 } as never],
      spareParts: [{ subtotalARS: 200 } as never],
      machining: [],
    },
  ];

  it('con "Ambos" manda el bobinado al 10,5% y el resto al 21%', () => {
    const iva = calculateIvaBreakdown(sections, IVA_CONDITION_SPLIT)!;

    expect(iva.lines).toHaveLength(2);
    expect(iva.lines[0]).toMatchObject({ base: 1000, iva: 105 });
    expect(iva.lines[1]).toMatchObject({ base: 1000, iva: 210 });
    expect(iva.net).toBe(2000);
    expect(iva.ivaTotal).toBe(315);
    expect(iva.gross).toBe(2315);
  });

  it('con "21%" grava todo al 21% en una sola fila', () => {
    const iva = calculateIvaBreakdown(sections, IVA_CONDITION_GENERAL)!;

    expect(iva.lines).toHaveLength(1);
    expect(iva.lines[0]).toMatchObject({ base: 2000, iva: 420 });
    expect(iva.gross).toBe(2420);
  });

  it('con "10,5%" grava todo al 10,5% en una sola fila', () => {
    const iva = calculateIvaBreakdown(sections, IVA_CONDITION_REDUCED)!;

    expect(iva.lines).toHaveLength(1);
    expect(iva.lines[0]).toMatchObject({ base: 2000, iva: 210 });
    expect(iva.gross).toBe(2210);
  });

  it('devuelve null sin condición elegida: no se inventa una alícuota', () => {
    expect(calculateIvaBreakdown(sections, undefined)).toBeNull();
    expect(calculateIvaBreakdown(sections, '')).toBeNull();
    expect(calculateIvaBreakdown(sections, 'exento')).toBeNull();
  });

  it('devuelve todo en cero con un presupuesto vacío', () => {
    const iva = calculateIvaBreakdown([], IVA_CONDITION_SPLIT)!;
    expect(iva.net).toBe(0);
    expect(iva.gross).toBe(0);
  });
});

describe('calculateNewEquipmentIvaBreakdown', () => {
  /** Un equipo que hereda la alícuota del chip. */
  const equipo = (subtotalARS: number) => ({ subtotalARS });

  it('aplica el 21% en una sola fila', () => {
    const iva = calculateNewEquipmentIvaBreakdown([equipo(1_000_000)], IVA_CONDITION_GENERAL)!;
    expect(iva.lines).toEqual([{ label: 'Total — 21%', base: 1_000_000, iva: 210_000 }]);
    expect(iva.gross).toBe(1_210_000);
  });

  it('aplica el 10,5% en una sola fila', () => {
    const iva = calculateNewEquipmentIvaBreakdown([equipo(1_000_000)], IVA_CONDITION_REDUCED)!;
    expect(iva.lines).toEqual([{ label: 'Total — 10,5%', base: 1_000_000, iva: 105_000 }]);
    expect(iva.gross).toBe(1_105_000);
  });

  it('suma varios equipos que heredan la misma alícuota en una fila', () => {
    const iva = calculateNewEquipmentIvaBreakdown(
      [equipo(600_000), equipo(400_000)], IVA_CONDITION_GENERAL
    )!;
    expect(iva.lines).toEqual([{ label: 'Total — 21%', base: 1_000_000, iva: 210_000 }]);
  });

  it('agrupa en dos filas cuando los equipos mezclan alícuotas', () => {
    const iva = calculateNewEquipmentIvaBreakdown(
      [{ subtotalARS: 1_000_000, ivaRate: 10.5 }, { subtotalARS: 500_000, ivaRate: 21 }],
      IVA_CONDITION_GENERAL
    )!;
    expect(iva.lines).toEqual([
      { label: 'Equipos al 10,5%', base: 1_000_000, iva: 105_000 },
      { label: 'Equipos al 21%',   base:   500_000, iva: 105_000 },
    ]);
    expect(iva.net).toBe(1_500_000);
    expect(iva.ivaTotal).toBe(210_000);
    expect(iva.gross).toBe(1_710_000);
  });

  it('ordena siempre 10,5% antes que 21%, sin importar el orden de carga', () => {
    const iva = calculateNewEquipmentIvaBreakdown(
      [{ subtotalARS: 500_000, ivaRate: 21 }, { subtotalARS: 1_000_000, ivaRate: 10.5 }],
      undefined
    )!;
    expect(iva.lines.map((l) => l.label)).toEqual(['Equipos al 10,5%', 'Equipos al 21%']);
  });

  it('el ivaRate del equipo pisa el chip global', () => {
    const iva = calculateNewEquipmentIvaBreakdown(
      [{ subtotalARS: 1_000_000, ivaRate: 10.5 }], IVA_CONDITION_GENERAL
    )!;
    expect(iva.lines).toEqual([{ label: 'Total — 10,5%', base: 1_000_000, iva: 105_000 }]);
  });

  it('el chip combinado no da alícuota por defecto: es de reparación', () => {
    expect(calculateNewEquipmentIvaBreakdown([equipo(1_000_000)], IVA_CONDITION_SPLIT)).toBeNull();
  });

  it('con todos los equipos marcados a mano no hace falta el chip', () => {
    const iva = calculateNewEquipmentIvaBreakdown(
      [{ subtotalARS: 1_000_000, ivaRate: 21 }], undefined
    )!;
    expect(iva.lines).toEqual([{ label: 'Total — 21%', base: 1_000_000, iva: 210_000 }]);
  });

  it('devuelve null si algún equipo queda sin alícuota: la tabla no cerraría', () => {
    expect(calculateNewEquipmentIvaBreakdown(
      [{ subtotalARS: 1_000_000, ivaRate: 21 }, equipo(500_000)], undefined
    )).toBeNull();
  });

  it('devuelve null sin alícuota elegida', () => {
    expect(calculateNewEquipmentIvaBreakdown([equipo(1_000_000)], undefined)).toBeNull();
    expect(calculateNewEquipmentIvaBreakdown([equipo(1_000_000)], '')).toBeNull();
    expect(calculateNewEquipmentIvaBreakdown([equipo(1_000_000)], 'exento')).toBeNull();
  });

  it('devuelve null sin equipos cargados', () => {
    expect(calculateNewEquipmentIvaBreakdown([], IVA_CONDITION_GENERAL)).toBeNull();
  });
});

describe('detectLaborType — bobinado', () => {
  it('reconoce "fabricación de bobina" igual que "de bobinado"', () => {
    expect(detectLaborType('Fabricación de bobina')).toBe('winding');
    expect(detectLaborType('Fabricación de bobinado')).toBe('winding');
  });

  it('no cobra bobinado por sólo nombrarlo', () => {
    expect(detectLaborType('Limpieza de bobinado')).not.toBe('winding');
  });
});

// ─── Lista de precios de motores (18/12/2026) ───────────────────────────────

describe('calculateLaborPrice — lista de motores', () => {
  // 2 CV: lista 850 → 850 × 0,2 / 0,7 = 242,857…
  it.each([
    ['motor_maintenance', 72857],  // × 0,3
    ['pump_maintenance', 97143],   // × 0,4
    ['winding', 145714],           // × 0,6
  ] as const)('2 HP %s con TC 1000 = %d', (type, expected) => {
    expect(calculateLaborPrice('motor_electrico', 2, type, 1000).priceARS).toBe(expected);
  });

  it('guarda el precio en dólares sin redondear', () => {
    const { unitPriceUSD } = calculateLaborPrice('motor_electrico', 2, 'motor_maintenance', 1000);
    expect(unitPriceUSD).toBeCloseTo(72.857142, 5);
  });

  it('no aplica el factor 0,65 de los repuestos', () => {
    // 10 HP: 2290 × 0,2 / 0,7 × 0,3 = 196,2857 → × 1450
    expect(calculateLaborPrice('motor_electrico', 10, 'motor_maintenance', 1450).priceARS).toBe(284614);
  });

  it.each([
    [50, 11508],     // la fila elegida entre las dos de 50 CV
    [12.5, 2917],    // interpolada
    [0.25, 476],     // interpolada
    [0.5, 505],      // interpolada
    [35, 6243],      // sin fila: toma la inferior (30 CV)
    [270, 44551],
    [400, 44551],    // por encima de la lista: la última
  ])('%s HP usa la lista de %d', (hp, list) => {
    const price = calculateLaborPrice('motor_electrico', hp, 'motor_maintenance', 1).unitPriceUSD!;
    expect(price).toBeCloseTo((list * 0.2 / 0.7) * 0.3, 6);
  });

  it('con el TC en 0 da 0 (y la validación lo frena)', () => {
    expect(calculateLaborPrice('motor_electrico', 2, 'motor_maintenance', 0).priceARS).toBe(0);
  });

  it('reductor, balanceo y aceite siguen en pesos fijos', () => {
    expect(calculateLaborPrice('reductor', 2, 'reducer_maintenance', 1000)).toMatchObject({ priceARS: 179049 });
    expect(calculateLaborPrice('reductor', 2, 'reducer_maintenance', 1000).unitPriceUSD).toBeUndefined();
    expect(calculateLaborPrice('motor_electrico', 2, 'balancing', 1000).priceARS).toBe(169000);
  });
});

describe('repriceSuggestedLabor', () => {
  const equipment = { type: 'motor_electrico' as const, power: 2 };
  const item = (over: Partial<LaborItem>): LaborItem => ({
    id: 'x', description: 'Mantenimiento motor — 2 HP', priceARS: 1, isManual: false,
    laborType: 'motor_maintenance', ...over,
  });

  it('cotiza con el TC nuevo', () => {
    expect(repriceSuggestedLabor([item({})], equipment, 2000)[0].priceARS).toBe(145714);
  });

  it('respeta el precio editado a mano, los manuales y los viejos sin tipo', () => {
    const kept = [
      item({ priceOverridden: true, priceARS: 5 }),
      item({ isManual: true, laborType: undefined, priceARS: 6 }),
      item({ laborType: undefined, priceARS: 7 }),
    ];
    expect(repriceSuggestedLabor(kept, equipment, 2000).map(i => i.priceARS)).toEqual([5, 6, 7]);
  });
});

describe('validateBudgetPricing — mano de obra en dólares', () => {
  it('frena el envío si hay mano de obra de lista y el TC es 0', () => {
    const budget = {
      meta: { exchangeRate: 0 },
      subtotalGeneral: 0,
      labor: [{ id: 'x', description: 'm', priceARS: 0, isManual: false, laborType: 'motor_maintenance', unitPriceUSD: 72 }],
      bearings: [], spareParts: [], machining: [], allSections: [],
    } as unknown as Budget;
    expect(validateBudgetPricing(budget).join(' ')).toMatch(/tipo de cambio es 0/);
  });
});
