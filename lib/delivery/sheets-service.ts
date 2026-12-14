/**
 * Sheets Service — integración con Google Sheets
 *
 * fetchNextBudgetNumber : obtiene el siguiente Nº de presupuesto desde la hoja
 * registerBudgetInSheets: registra una fila cuando se genera un presupuesto
 */

import type { Budget } from '@/types/budget';
import { EQUIPMENT_TYPE_LABELS, newEquipmentLabel } from '@/types/budget';
import type { NewEquipmentBudget, NewEquipmentItem } from '@/types/budget';

/**
 * Obtiene el siguiente número de presupuesto para una empresa.
 * Devuelve null si el servicio no está disponible (no bloquea la UI).
 */
export async function fetchNextBudgetNumber(
  companyId: string
): Promise<string | null> {
  try {
    const res = await fetch(`/api/sheets/next-number?companyId=${companyId}`);
    const data = (await res.json()) as { success: boolean; nextNumber?: string; error?: string };
    if (data.success && data.nextNumber) return data.nextNumber;
    console.warn('[Sheets] fetchNextBudgetNumber falló:', data.error);
    return null;
  } catch (e) {
    console.warn('[Sheets] fetchNextBudgetNumber error de red:', e);
    return null;
  }
}

/**
 * Reserva atómicamente el siguiente número de presupuesto (read + write en un solo request).
 * Escribe el número en la columna A de la próxima fila disponible para reclamarla.
 * Devuelve el número reservado, o null si el servicio no está disponible.
 */
export async function reserveBudgetNumber(companyId: string): Promise<string | null> {
  try {
    const res = await fetch('/api/sheets/reserve-number', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyId }),
    });
    const data = (await res.json()) as { success: boolean; reservedNumber?: string; error?: string };
    if (data.success && data.reservedNumber) return data.reservedNumber;
    console.warn('[Sheets] reserveBudgetNumber falló:', data.error);
    return null;
  } catch (e) {
    console.warn('[Sheets] reserveBudgetNumber error de red:', e);
    return null;
  }
}

/**
 * Construye el texto de "Mercadería Cotizada" para un presupuesto de reparación.
 */
function buildRepairMerchandise(budget: Budget): string {
  const { type, customTypeLabel } = budget.equipment;
  const label = customTypeLabel ?? (type ? EQUIPMENT_TYPE_LABELS[type] : 'equipo');
  return `Reparación de ${label}`;
}

/**
 * Construye el texto de "Mercadería Cotizada" para un presupuesto de equipo nuevo.
 */
function buildNewEquipmentMerchandise(budget: NewEquipmentBudget): string {
  if (!budget.items.length) return 'Equipo nuevo';
  return budget.items
    .map((item: NewEquipmentItem) => {
      const parts: string[] = [];
      if (item.brand) parts.push(item.brand);
      if (item.model) parts.push(item.model);
      const detail = parts.join(' ');
      const label = newEquipmentLabel(item);
      return item.quantity > 1
        ? `${item.quantity}x ${label}${detail ? ' - ' + detail : ''}`
        : `${label}${detail ? ' - ' + detail : ''}`;
    })
    .join(' / ');
}

/**
 * POST a /api/sheets/register, mirando la respuesta.
 *
 * Antes cada registro hacía `await fetch(...)` dentro de un try que sólo
 * logueaba: como `fetch` no rechaza por un 500, un `invalid_grant` o un rechazo
 * de Zod se descartaban **sin una sola línea en la consola**. La fila quedaba
 * con el número reservado en la columna A y las columnas B–I vacías para
 * siempre, y nadie se enteraba. Si la planilla rechaza el registro, se lanza:
 * qué hacer con eso lo decide quien llama, no esta función.
 */
async function postSheetRegistration(payload: {
  companyId:    string;
  budgetNumber: string;
  clientName:   string;
  budgetDate:   string;
  pideNumber:   string;
  merchandise:  string;
  responsable:  string;
}): Promise<void> {
  const res = await fetch('/api/sheets/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    // Un redirect a /login responde 200 y `res.ok` daría true.
    redirect: 'manual',
    body: JSON.stringify(payload),
  });
  if (res.type === 'opaqueredirect') {
    throw new Error('Sesión vencida al registrar en la planilla');
  }
  const data = (await res.json().catch(() => null)) as { success?: boolean; error?: string } | null;
  if (!res.ok || !data?.success) {
    throw new Error(data?.error ?? `La planilla respondió ${res.status}`);
  }
}

/**
 * Registra un presupuesto de REPARACIÓN en la hoja de cálculo.
 * Lanza si la planilla rechaza el registro.
 */
export async function registerRepairBudgetInSheets(budget: Budget): Promise<void> {
  await postSheetRegistration({
    companyId:    budget.companyId,
    budgetNumber: budget.meta.number,
    clientName:   budget.customer.name ?? '',
    budgetDate:   budget.meta.date ?? '',
    pideNumber:   budget.meta.pideNumber ?? '',
    merchandise:  buildRepairMerchandise(budget),
    responsable:  budget.meta.responsable ?? 'Elías',
  });
}

/**
 * Registra un presupuesto de EQUIPO NUEVO en la hoja de cálculo.
 * Lanza si la planilla rechaza el registro.
 */
export async function registerNewEquipmentBudgetInSheets(
  budget: NewEquipmentBudget
): Promise<void> {
  await postSheetRegistration({
    companyId:    budget.companyId,
    budgetNumber: budget.meta.number,
    clientName:   budget.customer.name ?? '',
    budgetDate:   budget.meta.date ?? '',
    pideNumber:   budget.meta.pideNumber ?? '',
    merchandise:  buildNewEquipmentMerchandise(budget),
    responsable:  budget.meta.responsable ?? 'Elías',
  });
}
