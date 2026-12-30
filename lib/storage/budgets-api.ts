// Client-side helpers for the /api/budgets endpoints. Used in tandem with the
// localStorage helpers in `./budgets.ts`: localStorage is the local cache, the
// API is the source of truth shared across devices.

import type { Budget, BudgetStatus, CompanyId, LossReason, NewEquipmentBudget } from '@/types/budget';
import type { BudgetSummary, CustomerContact } from '@/lib/dashboard/stats';

/** Shape returned by GET /api/budgets — Budget plus Drive file metadata. */
export type SentBudgetDTO = Budget & {
  driveFileId: string | null;
  driveWebViewLink: string | null;
  fileName: string | null;
  fileFormat: 'pdf' | 'docx' | null;
  budgetType: 'reparacion' | 'equipo_nuevo';
};

export async function fetchSentBudgets(companyId: CompanyId): Promise<SentBudgetDTO[]> {
  const res = await fetch(`/api/budgets?companyId=${encodeURIComponent(companyId)}&onlySent=true`, {
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`fetchSentBudgets ${res.status}`);
  return res.json();
}

/**
 * Las rutas de un presupuesto suelto exigen la empresa: filtran por id Y por
 * empresa, así que sin `companyId` responden 400 y con el de la otra empresa,
 * 404. Es lo que evita que BEMEC lea o borre presupuestos de BAMORE.
 */
function scopedPath(id: string, companyId: CompanyId): string {
  return `/api/budgets/${encodeURIComponent(id)}?companyId=${encodeURIComponent(companyId)}`;
}

/**
 * Fetch a single budget by id. Returns the raw DB row (snake_case column names
 * mapped by Drizzle to camelCase), which carries everything needed to rehydrate
 * either a reparación or equipo_nuevo budget for editing.
 */
export async function fetchBudgetById(
  id: string,
  companyId: CompanyId
): Promise<Record<string, unknown> | null> {
  const res = await fetch(scopedPath(id, companyId), { cache: 'no-store' });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`fetchBudgetById ${res.status}`);
  return res.json();
}

interface SyncOptions {
  budgetType: 'reparacion' | 'equipo_nuevo';
  status?: BudgetStatus;
  sentAt?: string;
  driveFileId?: string;
  driveWebViewLink?: string;
  fileName?: string;
  fileFormat?: 'pdf' | 'docx';
  /** Hilo al que se respondió, para que los reenvíos caigan en la misma conversación. */
  emailThreadId?: string;
  emailMessageId?: string;
  emailReferences?: string;
}

/**
 * Upsert a sent budget into the DB.
 *
 * NO es fire-and-forget: es el único lugar donde queda el detalle de un
 * presupuesto ya enviado al cliente. Si falla y el formulario se limpia, el
 * presupuesto se pierde salvo que esté en el localStorage de esa máquina. Hay
 * que esperarla y avisar.
 */
export async function syncSentBudgetToDb(
  budget: Budget | NewEquipmentBudget | Record<string, unknown>,
  opts: SyncOptions
): Promise<void> {
  const payload = {
    ...budget,
    budgetType: opts.budgetType,
    status: opts.status ?? 'pending',
    sentAt: opts.sentAt ?? new Date().toISOString(),
    driveFileId: opts.driveFileId,
    driveWebViewLink: opts.driveWebViewLink,
    fileName: opts.fileName,
    fileFormat: opts.fileFormat,
    emailThreadId: opts.emailThreadId,
    emailMessageId: opts.emailMessageId,
    emailReferences: opts.emailReferences,
  };
  const res = await fetch('/api/budgets', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    // Un redirect no es un guardado: si la sesión venció y el proxy manda a
    // /login, seguirlo devuelve el HTML del login con 200 y `res.ok` da true.
    // `manual` lo deja como respuesta opaca y acá abajo se detecta.
    redirect: 'manual',
    body: JSON.stringify(payload),
  });
  if (res.type === 'opaqueredirect') throw new Error('syncSentBudgetToDb redirect (sesión vencida)');
  if (!res.ok) throw new Error(`syncSentBudgetToDb ${res.status}`);
}

export async function updateBudgetStatusInDb(
  id: string,
  status: BudgetStatus,
  companyId: CompanyId,
  /** Motivo del rechazo; sólo se usa con `status: 'rejected'`. */
  lossReason?: LossReason | null
): Promise<void> {
  const res = await fetch(scopedPath(id, companyId), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(status === 'rejected' ? { status, lossReason: lossReason ?? null } : { status }),
  });
  if (!res.ok) throw new Error(`updateBudgetStatusInDb ${res.status}`);
}

export async function deleteBudgetFromDb(id: string, companyId: CompanyId): Promise<void> {
  const res = await fetch(scopedPath(id, companyId), { method: 'DELETE' });
  if (!res.ok) throw new Error(`deleteBudgetFromDb ${res.status}`);
}

/** Cabeceras de los presupuestos enviados de una empresa, para el dashboard. */
export async function fetchBudgetSummaries(companyId: CompanyId): Promise<BudgetSummary[]> {
  const res = await fetch(`/api/budgets/summary?companyId=${encodeURIComponent(companyId)}`, {
    cache: 'no-store',
    // Igual que al guardar: un redirect a /login no es una lista vacía.
    redirect: 'manual',
  });
  if (res.type === 'opaqueredirect') throw new Error('fetchBudgetSummaries redirect (sesión vencida)');
  if (!res.ok) throw new Error(`fetchBudgetSummaries ${res.status}`);
  return res.json();
}

/**
 * Guarda la nota de seguimiento de un presupuesto (vacía = borrarla). Devuelve
 * el mensaje del servidor en el error para poder mostrarlo.
 */
export async function saveBudgetNote(id: string, companyId: CompanyId, note: string): Promise<void> {
  const res = await fetch(
    `/api/budgets/${encodeURIComponent(id)}/note?companyId=${encodeURIComponent(companyId)}`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'manual',
      body: JSON.stringify({ note }),
    }
  );
  if (res.type === 'opaqueredirect') throw new Error('Sesión vencida. Volvé a iniciar sesión.');
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { message?: string } | null;
    throw new Error(body?.message || `No se pudo guardar la nota (${res.status}).`);
  }
}

/** Manda ahora el resumen semanal de una empresa. Devuelve los destinatarios. */
export async function sendWeeklyReportNow(companyId: CompanyId): Promise<string[]> {
  const res = await fetch(`/api/reports/weekly?companyId=${encodeURIComponent(companyId)}`, {
    method: 'POST',
    redirect: 'manual',
  });
  if (res.type === 'opaqueredirect') throw new Error('Sesión vencida. Volvé a iniciar sesión.');
  const body = (await res.json().catch(() => null)) as { ok?: boolean; to?: string[]; error?: string; message?: string } | null;
  if (!res.ok || !body?.ok) {
    throw new Error(body?.error || body?.message || `No se pudo enviar el resumen (${res.status}).`);
  }
  return body.to ?? [];
}

/**
 * Marcas de "cliente contactado" de una empresa. Si falla devuelve una lista
 * vacía: el dashboard no depende de esto para cargar.
 */
export async function fetchCustomerContacts(companyId: CompanyId): Promise<CustomerContact[]> {
  try {
    const res = await fetch(`/api/dashboard/contacts?companyId=${encodeURIComponent(companyId)}`, {
      cache: 'no-store',
      redirect: 'manual',
    });
    return res.ok ? await res.json() : [];
  } catch {
    return [];
  }
}

/** Marca o desmarca a un cliente como contactado. Devuelve la fecha (o `null`). */
export async function setCustomerContacted(
  companyId: CompanyId,
  customerName: string,
  contacted: boolean
): Promise<string | null> {
  const res = await fetch(`/api/dashboard/contacts?companyId=${encodeURIComponent(companyId)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    redirect: 'manual',
    body: JSON.stringify({ customerName, contacted }),
  });
  if (res.type === 'opaqueredirect') throw new Error('Sesión vencida. Volvé a iniciar sesión.');
  const body = (await res.json().catch(() => null)) as { contactedAt?: string | null; message?: string } | null;
  if (!res.ok) throw new Error(body?.message || `No se pudo guardar (${res.status}).`);
  return body?.contactedAt ?? null;
}
