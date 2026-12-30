import { describe, expect, it } from 'vitest';
import { BUDGET_NOTE_MAX_LENGTH, budgetNotePutSchema } from '../schema';

describe('budgetNotePutSchema', () => {
  it('recorta los espacios y acepta la nota vacía (borrar)', () => {
    expect(budgetNotePutSchema.parse({ note: '  precio alto \n' })).toEqual({ note: 'precio alto' });
    expect(budgetNotePutSchema.parse({ note: '   ' })).toEqual({ note: '' });
  });

  it('rechaza lo que no es texto o es demasiado largo', () => {
    expect(budgetNotePutSchema.safeParse({}).success).toBe(false);
    expect(budgetNotePutSchema.safeParse({ note: 5 }).success).toBe(false);
    expect(budgetNotePutSchema.safeParse({ note: 'x'.repeat(BUDGET_NOTE_MAX_LENGTH + 1) }).success).toBe(false);
    expect(budgetNotePutSchema.safeParse({ note: 'x'.repeat(BUDGET_NOTE_MAX_LENGTH) }).success).toBe(true);
  });
});

describe('budgetPatchSchema: rechazo', () => {
  it('acepta el estado rechazado con o sin motivo', async () => {
    const { budgetPatchSchema } = await import('../schema');
    expect(budgetPatchSchema.parse({ status: 'rejected', lossReason: 'price' })).toEqual({
      status: 'rejected',
      lossReason: 'price',
    });
    expect(budgetPatchSchema.safeParse({ status: 'rejected' }).success).toBe(true);
    expect(budgetPatchSchema.safeParse({ status: 'rejected', lossReason: null }).success).toBe(true);
  });

  it('rechaza un motivo que no existe', async () => {
    const { budgetPatchSchema } = await import('../schema');
    expect(budgetPatchSchema.safeParse({ status: 'rejected', lossReason: 'porque sí' }).success).toBe(false);
    expect(budgetPatchSchema.safeParse({ status: 'perdido' }).success).toBe(false);
  });
});
