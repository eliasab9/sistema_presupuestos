import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { budgets, budgetNotes, budgetOutcomes } from '@/lib/db/schema';
import { and, eq, ne, desc } from 'drizzle-orm';
import { companyIdFromQuery, companyIdRequired } from '@/lib/api/company-scope';
import { repairBudgetTotal } from '@/lib/pricing/repair-total';
import type { BudgetSummary } from '@/lib/dashboard/stats';
import { isLossReason } from '@/types/budget';

/**
 * GET /api/budgets/summary?companyId=bemec|bamore
 *
 * Cabecera de los presupuestos enviados de UNA empresa, para el dashboard. Al
 * cliente no le manda el detalle (`all_sections`, `items`): con cientos de
 * presupuestos pesa varios MB y el dashboard sólo cuenta y suma.
 *
 * `all_sections` sí se lee acá, para calcular el importe: `total_final` guarda
 * el de un solo equipo y en los presupuestos con varios quedaba corto.
 *
 * "Ambas empresas" se resuelve en el cliente con dos pedidos: ninguna ruta
 * devuelve filas sin filtrar por empresa.
 */
export async function GET(request: Request) {
  const companyId = companyIdFromQuery(request.url);
  if (!companyId) return companyIdRequired();

  const rows = await db
    .select({
      id: budgets.id,
      budgetType: budgets.budgetType,
      status: budgets.status,
      number: budgets.number,
      date: budgets.date,
      sentAt: budgets.sentAt,
      createdAt: budgets.createdAt,
      currency: budgets.currency,
      exchangeRate: budgets.exchangeRate,
      allSections: budgets.allSections,
      customerSnapshot: budgets.customerSnapshot,
      subtotalItems: budgets.subtotalItems,
      totalFinal: budgets.totalFinal,
      driveWebViewLink: budgets.driveWebViewLink,
    })
    .from(budgets)
    .where(and(eq(budgets.companyId, companyId), ne(budgets.status, 'draft')))
    .orderBy(desc(budgets.sentAt));

  // Las notas van en un pedido aparte y tolerante: si la tabla todavía no
  // existe (migración 0006 sin aplicar) el dashboard carga igual, sin notas.
  const notes = new Map<string, string>();
  try {
    const noteRows = await db
      .select({ budgetId: budgetNotes.budgetId, note: budgetNotes.note })
      .from(budgetNotes)
      .where(eq(budgetNotes.companyId, companyId));
    for (const n of noteRows) notes.set(n.budgetId, n.note);
  } catch (e) {
    console.error('No se pudieron leer las notas de presupuestos (¿falta la migración 0006?):', e);
  }

  // Igual de tolerante con el resultado (migración 0007): sin la tabla no hay
  // fecha de aprobación ni motivo de rechazo, pero el dashboard carga.
  const outcomes = new Map<string, { status: string; decidedAt: Date; lossReason: string | null }>();
  try {
    const outcomeRows = await db
      .select({
        budgetId: budgetOutcomes.budgetId,
        status: budgetOutcomes.status,
        decidedAt: budgetOutcomes.decidedAt,
        lossReason: budgetOutcomes.lossReason,
      })
      .from(budgetOutcomes)
      .where(eq(budgetOutcomes.companyId, companyId));
    for (const o of outcomeRows) outcomes.set(o.budgetId, o);
  } catch (e) {
    console.error('No se pudieron leer los resultados de presupuestos (¿falta la migración 0007?):', e);
  }

  const result: BudgetSummary[] = rows.map((r) => {
    const customer = (r.customerSnapshot ?? {}) as { name?: unknown };
    const totalFinal = Number(r.totalFinal ?? 0);
    const isNewEquipment = r.budgetType === 'equipo_nuevo';
    const exchangeRate = Number(r.exchangeRate ?? 0);

    let currency: BudgetSummary['currency'];
    let total: number;
    if (isNewEquipment) {
      // Equipo nuevo cotiza directo en su moneda, sin pasar por el tipo de
      // cambio. Los viejos podían guardar el total sólo en subtotal_items.
      currency = r.currency === 'USD' ? 'USD' : 'ARS';
      total = totalFinal || Number(r.subtotalItems ?? 0);
    } else {
      // Reparación: los ítems están siempre en pesos. Si el presupuesto se
      // emitió en dólares, el documento divide por el tipo de cambio.
      const totalARS = repairBudgetTotal(r.allSections, totalFinal);
      const inUSD = r.currency === 'USD' && exchangeRate > 0;
      currency = inUSD ? 'USD' : 'ARS';
      total = inUSD ? totalARS / exchangeRate : totalARS;
    }
    const status: BudgetSummary['status'] =
      r.status === 'approved' ? 'approved' : r.status === 'rejected' ? 'rejected' : 'pending';
    // El resultado sólo vale si es del estado actual: si el presupuesto volvió a
    // pendiente por otro camino (un reenvío), la fila vieja no cuenta.
    const outcome = outcomes.get(r.id);
    const current = outcome && outcome.status === status ? outcome : null;

    return {
      id: r.id,
      companyId,
      budgetType: isNewEquipment ? 'equipo_nuevo' : 'reparacion',
      status,
      decidedAt: current ? current.decidedAt.toISOString() : null,
      lossReason: status === 'rejected' && isLossReason(current?.lossReason) ? current.lossReason : null,
      number: r.number,
      sentAt: (r.sentAt ?? parseDate(r.date) ?? r.createdAt).toISOString(),
      customerName: typeof customer.name === 'string' ? customer.name : '',
      currency,
      total,
      driveWebViewLink: r.driveWebViewLink,
      note: notes.get(r.id) ?? '',
    };
  });

  return NextResponse.json(result);
}

function parseDate(value: string | null): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}
