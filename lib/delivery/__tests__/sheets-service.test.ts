import { describe, it, expect, vi, afterEach } from 'vitest';
import { registerRepairBudgetInSheets } from '../sheets-service';
import type { Budget } from '@/types/budget';

/**
 * El registro en la planilla se tragaba TODO: hacía `await fetch(...)` dentro de
 * un try que sólo logueaba, y como `fetch` no rechaza por un 500, un
 * `invalid_grant` o un rechazo de Zod se descartaban sin dejar rastro. La fila
 * quedaba con el número reservado y las columnas B–I vacías para siempre.
 * Estos tests fijan que ahora cada forma de fallo se propaga.
 */

const budget = {
  companyId: 'bemec',
  meta: { number: '7143', date: '01/08/2026', pideNumber: '11650', responsable: 'Pablo' },
  customer: { name: 'Cliente SA' },
  equipment: { type: 'motor_trifasico' },
} as unknown as Budget;

/** Respuesta mínima: sólo lo que mira `postSheetRegistration`. */
const response = (init: { ok: boolean; status: number; body?: unknown; type?: string }) =>
  ({
    ok: init.ok,
    status: init.status,
    type: init.type ?? 'basic',
    json: async () => {
      if (init.body === undefined) throw new Error('respuesta sin JSON');
      return init.body;
    },
  }) as Response;

const stubFetch = (res: Response) => {
  const fetchMock = vi.fn().mockResolvedValue(res);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('registerRepairBudgetInSheets', () => {
  it('resuelve cuando la planilla confirma el registro', async () => {
    const fetchMock = stubFetch(response({ ok: true, status: 200, body: { success: true, rowNumber: 4 } }));

    await expect(registerRepairBudgetInSheets(budget)).resolves.toBeUndefined();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/sheets/register');
    expect(JSON.parse(options.body)).toMatchObject({
      companyId: 'bemec',
      budgetNumber: '7143',
      clientName: 'Cliente SA',
      pideNumber: '11650',
      responsable: 'Pablo',
    });
  });

  it('lanza con el error de la planilla cuando responde 500', async () => {
    stubFetch(response({ ok: false, status: 500, body: { success: false, error: 'invalid_grant' } }));

    await expect(registerRepairBudgetInSheets(budget)).rejects.toThrow('invalid_grant');
  });

  it('lanza cuando la config de Sheets falta (503)', async () => {
    stubFetch(response({ ok: false, status: 503, body: { success: false, error: 'falta SPREADSHEET_ID' } }));

    await expect(registerRepairBudgetInSheets(budget)).rejects.toThrow('falta SPREADSHEET_ID');
  });

  it('lanza aunque el status sea 200 si la planilla dice success:false', async () => {
    stubFetch(response({ ok: true, status: 200, body: { success: false, error: 'fila ocupada' } }));

    await expect(registerRepairBudgetInSheets(budget)).rejects.toThrow('fila ocupada');
  });

  it('lanza con el status cuando el cuerpo no es JSON', async () => {
    stubFetch(response({ ok: false, status: 502 }));

    await expect(registerRepairBudgetInSheets(budget)).rejects.toThrow('La planilla respondió 502');
  });

  it('detecta la sesión vencida: un redirect a /login no es un registro', async () => {
    // Con `redirect: 'manual'` la respuesta es opaca: ok=false y status=0. Sin
    // eso, seguir el 307 devolvía el HTML del login con 200 y parecía éxito.
    stubFetch(response({ ok: false, status: 0, type: 'opaqueredirect' }));

    await expect(registerRepairBudgetInSheets(budget)).rejects.toThrow('Sesión vencida');
  });

  it('propaga el error de red', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('Failed to fetch'));
    vi.stubGlobal('fetch', fetchMock);

    await expect(registerRepairBudgetInSheets(budget)).rejects.toThrow('Failed to fetch');
  });
});
