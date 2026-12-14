import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { customers } from '@/lib/db/schema';
import { eq, or, isNull, asc } from 'drizzle-orm';
import { companyIdFromQuery, companyIdRequired } from '@/lib/api/company-scope';
import { parseJsonBody } from '@/lib/api/validation';
import { customerBodySchema } from './schema';

/**
 * La empresa es **obligatoria**. Antes, sin `?companyId=` el WHERE quedaba en
 * `undefined` y la lista devolvía los clientes de las DOS empresas mezclados.
 * `companyId` nulo sigue siendo "cliente compartido/legacy" y entra en las dos.
 */
export async function GET(request: Request) {
  const companyId = companyIdFromQuery(request.url);
  if (!companyId) return companyIdRequired();

  const q = new URL(request.url).searchParams.get('q')?.toLowerCase();

  const rows = await db
    .select()
    .from(customers)
    .where(or(eq(customers.companyId, companyId), isNull(customers.companyId)))
    .orderBy(asc(customers.name));

  const results = q
    ? rows.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.email?.toLowerCase().includes(q) ||
          c.cuit?.toLowerCase().includes(q) ||
          c.attention?.toLowerCase().includes(q)
      )
    : rows;

  return NextResponse.json(results);
}

export async function POST(request: Request) {
  const parsed = await parseJsonBody(request, customerBodySchema);
  if (!parsed.ok) return parsed.response;

  const { name, attention, attentionTitle, email, phone, cuit, address, locality, province, notes, companyId } =
    parsed.data;

  const [customer] = await db
    .insert(customers)
    .values({ name, attention, attentionTitle, email, phone, cuit, address, locality, province, notes, companyId })
    .returning();

  return NextResponse.json(customer, { status: 201 });
}
