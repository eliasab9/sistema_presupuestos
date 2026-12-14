import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { budgets } from '@/lib/db/schema';
import { and, eq } from 'drizzle-orm';
import { companyIdFromQuery, companyIdRequired } from '@/lib/api/company-scope';
import { parseJsonBody } from '@/lib/api/validation';
import { budgetPatchSchema } from '../schema';

/**
 * Las tres operaciones filtran por `id` **y** por empresa: un presupuesto de la
 * otra empresa responde 404 en vez de dejarse leer, pisar o borrar.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const companyId = companyIdFromQuery(req.url);
  if (!companyId) return companyIdRequired();

  const { id } = await params;
  const [row] = await db
    .select()
    .from(budgets)
    .where(and(eq(budgets.id, id), eq(budgets.companyId, companyId)));
  if (!row) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json(row);
}

/**
 * PATCH: partial update. Currently used for status changes (pending/approved)
 * and to attach Drive metadata when those become available.
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const companyId = companyIdFromQuery(request.url);
  if (!companyId) return companyIdRequired();

  const parsed = await parseJsonBody(request, budgetPatchSchema);
  if (!parsed.ok) return parsed.response;

  const { id } = await params;
  // Las claves que no vinieron quedan `undefined` y Drizzle las saltea del SET,
  // así que el campo se queda como estaba.
  const { sentAt, ...rest } = parsed.data;

  const [row] = await db
    .update(budgets)
    .set({
      ...rest,
      ...(sentAt !== undefined && { sentAt: sentAt ? new Date(sentAt) : null }),
      updatedAt: new Date(),
    })
    .where(and(eq(budgets.id, id), eq(budgets.companyId, companyId)))
    .returning();

  if (!row) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json(row);
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const companyId = companyIdFromQuery(req.url);
  if (!companyId) return companyIdRequired();

  const { id } = await params;
  // Si el id es de la otra empresa no borra nada. Sigue respondiendo éxito a
  // propósito: el historial borra también de localStorage y hay presupuestos
  // viejos que nunca llegaron a la base, así que "no había fila" no es un error.
  await db.delete(budgets).where(and(eq(budgets.id, id), eq(budgets.companyId, companyId)));
  return NextResponse.json({ success: true });
}
