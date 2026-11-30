import { describe, it, expect } from 'vitest';
import { formatBudgetMoney, newEquipmentLabel } from '../budget';

describe('newEquipmentLabel', () => {
  it('usa la etiqueta del catálogo para los tipos estándar', () => {
    expect(newEquipmentLabel({ type: 'motor_electrico' })).toBe('Motor Eléctrico');
    expect(newEquipmentLabel({ type: 'variador_frecuencia' })).toBe('Variador de Frecuencia');
  });

  it('usa la descripción personalizada en vez de imprimir "otro"', () => {
    // Los chips de tipos propios de la empresa se cargan así.
    expect(newEquipmentLabel({ type: 'otro', customDescription: 'Tablero eléctrico' }))
      .toBe('Tablero eléctrico');
  });

  it('cae en "Otro" si el tipo personalizado quedó sin descripción', () => {
    expect(newEquipmentLabel({ type: 'otro' })).toBe('Otro');
    expect(newEquipmentLabel({ type: 'otro', customDescription: '   ' })).toBe('Otro');
  });
});

describe('formatBudgetMoney', () => {
  it('imprime pesos sin decimales', () => {
    expect(formatBudgetMoney(1_234_567, 'ARS')).toBe(`$${'\u00a0'}1.234.567`);
  });

  it('sin moneda asume pesos', () => {
    expect(formatBudgetMoney(4000, undefined)).toBe(`$${'\u00a0'}4.000`);
  });

  it('imprime el importe en USD tal como se cargó: no lo convierte por TC', () => {
    // El TC del encabezado es sólo una referencia para el cliente.
    expect(formatBudgetMoney(1250, 'USD')).toBe('U$S 1.250');
    expect(formatBudgetMoney(1250.5, 'USD')).toBe('U$S 1.250,5');
  });
});
