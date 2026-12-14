import type { Customer, CompanyId } from '@/types/budget';

// Migration flag — prevents re-migrating existing localStorage data on every load
const LS_MIGRATED_KEY = 'bemec_customers_migrated_v1';
const LS_LEGACY_KEY = 'bemec_customers';

// UUIDs of the original mock customers that should NOT be migrated
const MOCK_IDS = new Set(['1', '2', '3']);

async function migrateFromLocalStorage(companyId: CompanyId): Promise<void> {
  if (typeof window === 'undefined') return;
  if (localStorage.getItem(LS_MIGRATED_KEY)) return;

  localStorage.setItem(LS_MIGRATED_KEY, '1'); // mark before async ops to avoid races

  const raw = localStorage.getItem(LS_LEGACY_KEY);
  if (!raw) return;

  try {
    const all: Customer[] = JSON.parse(raw);
    const real = all.filter((c) => !MOCK_IDS.has(c.id));
    await Promise.all(
      real.map((c) =>
        fetch('/api/customers', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...c, companyId: c.companyId ?? companyId }),
        })
      )
    );
  } catch {
    // Non-fatal: migration best-effort only
  }
}

/**
 * `companyId` obligatorio: la ruta responde 400 sin él. Era opcional y entonces
 * la lista traía los clientes de las dos empresas mezclados.
 */
export async function getAllCustomers(companyId: CompanyId): Promise<Customer[]> {
  const params = new URLSearchParams({ companyId });

  const res = await fetch(`/api/customers?${params}`);
  if (!res.ok) return [];
  const data: Customer[] = await res.json();

  // One-time migration: if DB is empty for this company and localStorage has real customers
  if (data.length === 0) {
    await migrateFromLocalStorage(companyId);
    const res2 = await fetch(`/api/customers?${params}`);
    if (res2.ok) return res2.json();
  }

  return data;
}

export async function searchCustomers(query: string, companyId: CompanyId): Promise<Customer[]> {
  if (!query.trim()) return getAllCustomers(companyId);
  const params = new URLSearchParams({ companyId, q: query });
  const res = await fetch(`/api/customers?${params}`);
  if (!res.ok) return [];
  return res.json();
}

export async function saveCustomer(
  customer: Omit<Customer, 'id' | 'createdAt' | 'updatedAt'>
): Promise<Customer> {
  const res = await fetch('/api/customers', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(customer),
  });
  return res.json();
}

/**
 * Las rutas de un cliente suelto filtran por id Y por empresa (los clientes
 * legacy con `companyId` nulo siguen siendo compartidos). Sin la empresa
 * responden 400, y con la de la otra empresa, 404: es lo que evita editar o
 * borrar un cliente de BAMORE desde BEMEC.
 */
function scopedPath(id: string, companyId: CompanyId): string {
  return `/api/customers/${encodeURIComponent(id)}?companyId=${encodeURIComponent(companyId)}`;
}

export async function updateCustomer(
  id: string,
  // `companyId` obligatorio: va en la query para el filtro, y en el cuerpo es
  // lo que ancla a la empresa actual un cliente legacy compartido.
  updates: Partial<Customer> & { companyId: CompanyId }
): Promise<Customer | undefined> {
  const res = await fetch(scopedPath(id, updates.companyId), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
  if (!res.ok) return undefined;
  return res.json();
}

export async function deleteCustomer(id: string, companyId: CompanyId): Promise<boolean> {
  const res = await fetch(scopedPath(id, companyId), { method: 'DELETE' });
  return res.ok;
}

export async function getCustomerById(
  id: string,
  companyId: CompanyId
): Promise<Customer | undefined> {
  const res = await fetch(scopedPath(id, companyId));
  if (!res.ok) return undefined;
  return res.json();
}
