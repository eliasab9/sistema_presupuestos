import { describe, expect, it } from 'vitest';
import { repairBudgetTotal, repairSectionTotal } from '../repair-total';

const section = (labor: number[], bearings: number[] = [], spareParts: number[] = [], machining: number[] = []) => ({
  labor: labor.map((priceARS) => ({ priceARS })),
  bearings: bearings.map((subtotalARS) => ({ subtotalARS })),
  spareParts: spareParts.map((subtotalARS) => ({ subtotalARS })),
  machining: machining.map((subtotalARS) => ({ subtotalARS })),
});

describe('repairSectionTotal', () => {
  it('suma mano de obra, rodamientos, repuestos y mecanizados', () => {
    expect(repairSectionTotal(section([100, 50], [20], [5, 5], [10]))).toBe(190);
  });

  it('tolera secciones incompletas o con datos rotos', () => {
    expect(repairSectionTotal(null)).toBe(0);
    expect(repairSectionTotal({ labor: 'x' })).toBe(0);
    expect(repairSectionTotal({ labor: [{ priceARS: '300' }, { priceARS: null }, {}, null] })).toBe(300);
  });
});

describe('repairBudgetTotal', () => {
  it('suma todos los equipos, no sólo el que quedó en total_final', () => {
    // total_final guardó el equipo activo (400); el presupuesto vale 1000.
    expect(repairBudgetTotal([section([400]), section([350], [250])], 400)).toBe(1000);
  });

  it('con un solo equipo coincide con lo guardado', () => {
    expect(repairBudgetTotal([section([400])], 400)).toBe(400);
  });

  it('sin secciones guardadas usa el total registrado', () => {
    expect(repairBudgetTotal([], 750)).toBe(750);
    expect(repairBudgetTotal(null, 750)).toBe(750);
    expect(repairBudgetTotal('roto', 750)).toBe(750);
  });

  it('sin total registrado suma las secciones', () => {
    expect(repairBudgetTotal([section([100]), section([50])], 0)).toBe(150);
    expect(repairBudgetTotal([section([100])], Number.NaN)).toBe(100);
  });

  describe('copia vieja del equipo abierto (ninguna sección coincide con lo registrado)', () => {
    it('un solo equipo: vale lo registrado', () => {
      expect(repairBudgetTotal([section([], [15])], 140)).toBe(140);
      expect(repairBudgetTotal([section([])], 500)).toBe(500);
    });

    it('equipo recién agregado que quedó en cero: se reemplaza por lo registrado', () => {
      expect(repairBudgetTotal([section([200]), section([311]), section([])], 717)).toBe(200 + 311 + 717);
    });

    it('sin sección en cero: reemplaza la de importe más parecido', () => {
      // 431 es la versión anterior del equipo que terminó en 480.
      expect(repairBudgetTotal([section([232]), section([321]), section([431])], 480)).toBe(232 + 321 + 480);
    });
  });
});
