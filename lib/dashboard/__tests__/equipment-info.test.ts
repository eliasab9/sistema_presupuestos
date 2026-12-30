import { describe, expect, it } from 'vitest';
import { extractEquipment } from '../equipment-info';

describe('extractEquipment', () => {
  it('reparación: un equipo por sección, con su potencia', () => {
    expect(
      extractEquipment(
        'reparacion',
        [
          { equipment: { type: 'motor_electrico', power: 15 } },
          { equipment: { type: 'otro', customTypeLabel: ' Soplador ', power: 0 } },
          { equipment: { type: '', power: 2 } },
        ],
        []
      )
    ).toEqual([
      { label: 'Motor eléctrico', power: 15 },
      { label: 'Soplador', power: null },
      { label: 'Sin tipo', power: 2 },
    ]);
  });

  it('equipo nuevo: agrupa por tipo y no trae potencia', () => {
    expect(
      extractEquipment('equipo_nuevo', [], [{ type: 'variador_frecuencia' }, { type: 'otro', customDescription: 'Tablero' }])
    ).toEqual([
      { label: 'Variador de Frecuencia', power: null },
      { label: 'Otro', power: null },
    ]);
  });

  it('tolera datos rotos o vacíos', () => {
    expect(extractEquipment('reparacion', null, null)).toEqual([]);
    expect(extractEquipment('reparacion', [null, {}, { equipment: { type: 'toString', power: 'x' } }], [])).toEqual([
      { label: 'Sin tipo', power: null },
      { label: 'Sin tipo', power: null },
      { label: 'Sin tipo', power: null },
    ]);
    expect(extractEquipment('equipo_nuevo', [], 'x')).toEqual([]);
  });
});
