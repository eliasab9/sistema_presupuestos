import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { customers } from '@/lib/db/schema';
import { and, eq, isNull, or } from 'drizzle-orm';
import { companyIdFromQuery, companyIdRequired } from '@/lib/api/company-scope';
import { parseJsonBody } from '@/lib/api/validation';
import { customerUpdateSchema } from '../schema';
import type { CompanyId } from '@/types/budget';

/**
 * Un cliente con `company_id` NULL es compartido (legacy) y lo ven las dos
 * empresas: es la misma regla que usa la lista en `/api/customers`. Lo que ya
 * no se puede es leer, editar o borrar un cliente anclado a la OTRA empresa.
 */
function visibleTo(companyId: CompanyId) {
  return or(eq(customers.companyId, companyId), isNull(customers.companyId));
}

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const companyId = companyIdFromQuery(req.url);
  if (!companyId) return companyIdRequired();

  const { id } = await params;
  const [customer] = await db
    .select()
    .from(customers)
    .where(and(eq(customers.id, id), visibleTo(companyId)));
  if (!customer) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json(customer);
}

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const scope = companyIdFromQuery(request.url);
  if (!scope) return companyIdRequired();

  const parsed = await parseJsonBody(request, customerUpdateSchema);
  if (!parsed.ok) return parsed.response;

  const { id } = await params;
  const { name, attention, attentionTitle, email, phone, cuit, address, locality, province, notes, companyId } =
    parsed.data;

  const [customer] = await db
    .update(customers)
    .set({ name, attention, attentionTitle, email, phone, cuit, address, locality, province, notes, companyId, updatedAt: new Date() })
    .where(and(eq(customers.id, id), visibleTo(scope)))
    .returning();

  if (!customer) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json(customer);
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const companyId = companyIdFromQuery(req.url);
  if (!companyId) return companyIdRequired();

  const { id } = await params;
  await db.delete(customers).where(and(eq(customers.id, id), visibleTo(companyId)));
  return NextResponse.json({ success: true });
}
