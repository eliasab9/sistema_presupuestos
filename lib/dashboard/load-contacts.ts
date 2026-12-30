import { db } from '@/lib/db';
import { customerContacts } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import type { CompanyId } from '@/types/budget';
import type { CustomerContact } from './stats';

/**
 * Marcas de "cliente contactado" de una empresa. Tolerante: si la tabla
 * todavía no existe (migración 0008 sin aplicar) devuelve una lista vacía.
 */
export async function loadCustomerContacts(companyId: CompanyId): Promise<CustomerContact[]> {
  try {
    const rows = await db
      .select({ customerKey: customerContacts.customerKey, contactedAt: customerContacts.contactedAt })
      .from(customerContacts)
      .where(eq(customerContacts.companyId, companyId));
    return rows.map((r) => ({ customerKey: r.customerKey, contactedAt: r.contactedAt.toISOString() }));
  } catch (e) {
    console.error('No se pudieron leer los contactos de clientes (¿falta la migración 0008?):', e);
    return [];
  }
}
