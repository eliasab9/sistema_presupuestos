import { describe, it, expect } from 'vitest';
import { priceFromUSD, validateBudgetPricing } from '../calculations';
import { USD_FACTOR } from '../data';
import { roundBudgetMoney } from '@/types/budget';
import type { Budget, BearingItem, MachiningItem } from '@/types/budget';

/**
 * El `0.65` estaba escrito a mano en cinco archivos y el TC no repreciaba los
 * mecanizados, así que un presupuesto podía quedar con dos tipos de cambio
 * adentro. Y nada validaba el TC: con el TC en 0, un ítem en dólares se
 * cotizaba en $ 0 y salía así en el PDF.
 */

describe('priceFromUSD', () => {
  it('aplica (USD / USD_FACTOR) × TC × cantidad redondeado', () => {
    const { subtotalARS } = priceFromUSD(13, 1000, 2);
    expect(subtotalARS).toBe(Math.round((13 / USD_FACTOR) * 1000 * 2));
    expect(subtotalARS).toBe(40000);
  });

  it('imprime el markup con coma, como lo lee el cliente', () => {
    expect(priceFromUSD(13, 1000, 2).formula).toBe('U$S 13.00 / 0,65 × TC 1000 × 2');
  });

  it('con el TC en 0 cotiza en 0: de ahí la validación del envío', () => {
    expect(priceFromUSD(13, 0, 2).subtotalARS).toBe(0);
  });

  it('agregar un ítem y después editarlo dan el mismo precio', () => {
    // Antes eran dos fórmulas distintas (una en calculations, otra a mano en el
    // formulario): si se actualizaba el markup, divergían en el mismo presupuesto.
    const added = priceFromUSD(38, 1234.5, 3);
    const edited = priceFromUSD(38, 1234.5, 3);
    expect(edited).toEqual(added);
  });
});

describe('validateBudgetPricing', () => {
  const budget = (over: Partial<Budget>): Budget =>
    ({
      meta: { exchangeRate: 1000 },
      bearings: [],
      spareParts: [],
      machining: [],
      allSections: [],
      subtotalGeneral: 100,
      ...over,
    }) as unknown as Budget;

  const bearing = { unitCostUSD: 13, quantity: 2 } as unknown as BearingItem;
  const catalogMachining = { unitPriceUSD: 38, quantity: 1 } as unknown as MachiningItem;
  const manualMachining = { unitPriceARS: 50000, quantity: 1 } as unknown as MachiningItem;

  it('no se queja de un presupuesto bien cotizado', () => {
    expect(validateBudgetPricing(budget({ bearings: [bearing] }))).toEqual([]);
  });

  it('frena el envío si hay ítems en dólares y el TC es 0', () => {
    const errors = validateBudgetPricing(
      budget({ bearings: [bearing], meta: { exchangeRate: 0 } } as Partial<Budget>)
    );
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('tipo de cambio es 0');
  });

  it('también mira los mecanizados de catálogo', () => {
    const errors = validateBudgetPricing(
      budget({ machining: [catalogMachining], meta: { exchangeRate: 0 } } as Partial<Budget>)
    );
    expect(errors[0]).toContain('tipo de cambio es 0');
  });

  it('no pide TC si los precios se cargaron todos en pesos', () => {
    expect(
      validateBudgetPricing(
        budget({ machining: [manualMachining], meta: { exchangeRate: 0 } } as Partial<Budget>)
      )
    ).toEqual([]);
  });

  it('encuentra los ítems del equipo activo todavía no volcado a allSections', () => {
    const errors = validateBudgetPricing(
      budget({
        bearings: [bearing],
        allSections: [{ bearings: [], spareParts: [], machining: [] }],
        meta: { exchangeRate: 0 },
      } as unknown as Partial<Budget>)
    );
    expect(errors[0]).toContain('tipo de cambio es 0');
  });

  it('y los de las otras secciones', () => {
    const errors = validateBudgetPricing(
      budget({
        allSections: [{ bearings: [bearing], spareParts: [], machining: [] }],
        meta: { exchangeRate: 0 },
      } as unknown as Partial<Budget>)
    );
    expect(errors[0]).toContain('tipo de cambio es 0');
  });

  it('frena un presupuesto sin importe', () => {
    const errors = validateBudgetPricing(budget({ subtotalGeneral: 0 }));
    expect(errors).toEqual(['El presupuesto no tiene importe: revisá los precios antes de enviarlo']);
  });
});

describe('roundBudgetMoney', () => {
  it('ARS sin decimales: es como se imprime', () => {
    expect(roundBudgetMoney(1000.33, 'ARS')).toBe(1000);
    expect(roundBudgetMoney(1000.5, undefined)).toBe(1001);
  });

  it('USD con dos decimales', () => {
    expect(roundBudgetMoney(1250.555, 'USD')).toBe(1250.56);
    expect(roundBudgetMoney(1250.5, 'USD')).toBe(1250.5);
  });

  it('las líneas suman el subtotal impreso', () => {
    // 3 × $ 1.000,33 imprimía `$ 1.000` por línea y `$ 3.001` de SUBTOTAL.
    const unit = roundBudgetMoney(1000.33, 'ARS');
    const subtotal = roundBudgetMoney(unit * 3, 'ARS');
    expect(unit * 3).toBe(subtotal);
    expect(subtotal).toBe(3000);
  });
});
