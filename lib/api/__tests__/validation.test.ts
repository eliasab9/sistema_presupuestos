import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import { companyIdSchema, parseJsonBody } from '../validation';
import { budgetPatchSchema, budgetPostSchema } from '@/app/api/budgets/schema';
import { customerBodySchema, customerUpdateSchema } from '@/app/api/customers/schema';

/** Un Request con el cuerpo ya serializado, como el que arma `fetch`. */
function jsonRequest(body: unknown): Request {
  return new Request('http://x/api/cosas', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('parseJsonBody', () => {
  const schema = z.object({ name: z.string().min(1) });

  it('devuelve el cuerpo parseado cuando está bien', async () => {
    const parsed = await parseJsonBody(jsonRequest({ name: 'Elías' }), schema);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.data.name).toBe('Elías');
  });

  it('descarta las claves de más en vez de rechazar el pedido', async () => {
    // La migración de clientes desde localStorage manda el registro completo
    // (id, createdAt, …) y tiene que seguir entrando.
    const parsed = await parseJsonBody(jsonRequest({ name: 'Elías', sobra: 1 }), schema);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.data).toEqual({ name: 'Elías' });
  });

  it('responde 400 si el cuerpo no es JSON', async () => {
    const req = new Request('http://x/api/cosas', { method: 'POST', body: 'no soy json' });
    const parsed = await parseJsonBody(req, schema);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.response.status).toBe(400);
  });

  it('responde 400 y dice qué campo falló', async () => {
    const parsed = await parseJsonBody(jsonRequest({ name: '' }), schema);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.response.status).toBe(400);
      await expect(parsed.response.json()).resolves.toMatchObject({
        error: 'Invalid body',
        details: ['name: String must contain at least 1 character(s)'],
      });
    }
  });
});

describe('companyIdSchema', () => {
  it('acepta las dos empresas', () => {
    expect(companyIdSchema.safeParse('bemec').success).toBe(true);
    expect(companyIdSchema.safeParse('bamore').success).toBe(true);
  });

  it('rechaza una empresa que no existe', () => {
    expect(companyIdSchema.safeParse('otra').success).toBe(false);
  });

  it('rechaza que falte', () => {
    expect(companyIdSchema.safeParse(undefined).success).toBe(false);
    expect(companyIdSchema.safeParse(null).success).toBe(false);
  });
});

describe('budgetPostSchema', () => {
  const valido = {
    id: '11111111-1111-4111-8111-111111111111',
    companyId: 'bemec',
    budgetType: 'reparacion',
    status: 'pending',
    sentAt: '2026-12-14T10:00:00.000Z',
  };

  it('acepta un presupuesto bien formado', () => {
    expect(budgetPostSchema.safeParse(valido).success).toBe(true);
  });

  it('deja pasar el resto del cuerpo sin tocarlo', () => {
    // `clientBudgetToRow` lee meta, customer y los subtotales de acá.
    const parsed = budgetPostSchema.parse({
      ...valido,
      meta: { number: '7143', exchangeRate: 1200 },
      customer: { name: 'ACME' },
      subtotalGeneral: 4000,
    });
    expect(parsed.meta).toEqual({ number: '7143', exchangeRate: 1200 });
    expect(parsed.subtotalGeneral).toBe(4000);
  });

  it('rechaza una empresa que no existe', () => {
    // La columna es NOT NULL y es lo único que separa a BEMEC de BAMORE.
    expect(budgetPostSchema.safeParse({ ...valido, companyId: 'otra' }).success).toBe(false);
    const sinEmpresa: Record<string, unknown> = { ...valido };
    delete sinEmpresa.companyId;
    expect(budgetPostSchema.safeParse(sinEmpresa).success).toBe(false);
  });

  it('exige un id UUID', () => {
    // Es el target del upsert: sin id no hay conflicto que detectar y cada
    // reenvío dejaría una fila nueva.
    expect(budgetPostSchema.safeParse({ ...valido, id: 'abc' }).success).toBe(false);
    const sinId: Record<string, unknown> = { ...valido };
    delete sinId.id;
    expect(budgetPostSchema.safeParse(sinId).success).toBe(false);
  });

  it('rechaza una fecha de envío que no se puede interpretar', () => {
    expect(budgetPostSchema.safeParse({ ...valido, sentAt: 'ayer' }).success).toBe(false);
  });

  it('rechaza secciones que no son un array', () => {
    // Van a una columna jsonb: un string se guardaría igual y el presupuesto
    // reventaría recién al reabrirlo.
    expect(budgetPostSchema.safeParse({ ...valido, allSections: 'nada' }).success).toBe(false);
    expect(budgetPostSchema.safeParse({ ...valido, items: {} }).success).toBe(false);
  });
});

describe('budgetPatchSchema', () => {
  it('acepta sólo el estado, que es lo que manda el historial', () => {
    expect(budgetPatchSchema.parse({ status: 'approved' })).toMatchObject({ status: 'approved' });
  });

  it('rechaza un estado inventado', () => {
    expect(budgetPatchSchema.safeParse({ status: 'aprobadisimo' }).success).toBe(false);
  });

  it('ignora los campos que no están en la whitelist', () => {
    // El schema ES la whitelist: así no se puede pisar el número ni la empresa.
    const parsed = budgetPatchSchema.parse({ status: 'approved', companyId: 'bamore', number: '1' });
    expect(parsed).toEqual({ status: 'approved' });
  });
});

describe('customerBodySchema', () => {
  it('exige el nombre', () => {
    expect(customerBodySchema.safeParse({ name: '' }).success).toBe(false);
    expect(customerBodySchema.safeParse({}).success).toBe(false);
  });

  it('acepta un cliente sin empresa (compartido/legacy)', () => {
    expect(customerBodySchema.safeParse({ name: 'ACME', companyId: null }).success).toBe(true);
    expect(customerBodySchema.safeParse({ name: 'ACME' }).success).toBe(true);
  });

  it('rechaza una empresa que no existe', () => {
    expect(customerBodySchema.safeParse({ name: 'ACME', companyId: 'otra' }).success).toBe(false);
  });

  it('acepta el tratamiento y normaliza el vacío de las fichas viejas', () => {
    expect(customerBodySchema.parse({ name: 'ACME', attentionTitle: 'sra' })).toMatchObject({
      attentionTitle: 'sra',
    });
    expect(customerBodySchema.parse({ name: 'ACME', attentionTitle: '' })).toMatchObject({
      attentionTitle: null,
    });
    expect(customerBodySchema.safeParse({ name: 'ACME', attentionTitle: 'ing' }).success).toBe(
      false
    );
  });

  it('no valida el formato del email', () => {
    // A propósito: en la ficha conviven direcciones incompletas y dos
    // destinatarios separados por coma.
    expect(customerBodySchema.safeParse({ name: 'ACME', email: 'a@x.com, b@y.com' }).success).toBe(
      true
    );
  });
});

describe('customerUpdateSchema', () => {
  it('deja mandar sólo los campos que cambiaron', () => {
    expect(customerUpdateSchema.parse({ phone: '261' })).toEqual({ phone: '261' });
  });

  it('sigue rechazando un nombre vacío si viene', () => {
    expect(customerUpdateSchema.safeParse({ name: '' }).success).toBe(false);
  });
});
