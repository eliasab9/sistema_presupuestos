import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { customerContacts } from '@/lib/db/schema';
import { and, eq } from 'drizzle-orm';
import { companyIdFromQuery, companyIdRequired } from '@/lib/api/company-scope';
import { parseJsonBody } from '@/lib/api/validation';
import { loadCustomerContacts } from '@/lib/dashboard/load-contacts';
import { customerKey } from '@/lib/dashboard/stats';

/** GET /api/dashboard/contacts?companyId= — marcas de "cliente contactado". */
export async function GET(request: Request) {
  const companyId = companyIdFromQuery(request.url);
  if (!companyId) return companyIdRequired();
  return NextResponse.json(await loadCustomerContacts(companyId));
}

const contactPutSchema = z.object({
  /** Nombre del cliente; acá se normaliza igual que en el dashboard. */
  customerName: z.string().trim().min(1).max(300),
  contacted: z.boolean(),
});

/**
 * PUT /api/dashboard/contacts?companyId=   { customerName, contacted }
 * Marca al cliente como contactado hoy, o le saca la marca.
 */
export async function PUT(request: Request) {
  const companyId = companyIdFromQuery(request.url);
  if (!companyId) return companyIdRequired();

  const parsed = await parseJsonBody(request, contactPutSchema);
  if (!parsed.ok) return parsed.response;

  const key = customerKey(parsed.data.customerName);
  if (!key) {
    return NextResponse.json({ error: 'Invalid body', message: 'Falta el nombre del cliente.' }, { status: 400 });
  }

  try {
    if (!parsed.data.contacted) {
      await db
        .delete(customerContacts)
        .where(and(eq(customerContacts.companyId, companyId), eq(customerContacts.customerKey, key)));
      return NextResponse.json({ customerKey: key, contactedAt: null });
    }
    const contactedAt = new Date();
    await db
      .insert(customerContacts)
      .values({ companyId, customerKey: key, contactedAt })
      .onConflictDoUpdate({
        target: [customerContacts.companyId, customerContacts.customerKey],
        set: { contactedAt },
      });
    return NextResponse.json({ customerKey: key, contactedAt: contactedAt.toISOString() });
  } catch (e) {
    console.error('No se pudo guardar el contacto del cliente:', e);
    return NextResponse.json(
      {
        error: 'contacts_unavailable',
        message: 'No se pudo guardar. Falta aplicar la migración 0008 (tabla customer_contacts).',
      },
      { status: 503 }
    );
  }
}
