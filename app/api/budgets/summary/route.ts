import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { budgets } from '@/lib/db/schema';
import { and, eq, ne, desc } from 'drizzle-orm';
import { companyIdFromQuery, companyIdRequired } from '@/lib/api/company-scope';
import type { BudgetSummary } from '@/lib/dashboard/stats';

/**
 * GET /api/budgets/summary?companyId=bemec|bamore
 *
 * Cabecera de los presupuestos enviados de UNA empresa, para el dashboard. No
 * trae `all_sections` ni `items`: con cientos de presupuestos el detalle pesa
 * varios MB y el dashboard sólo cuenta y suma.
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
      customerSnapshot: budgets.customerSnapshot,
      subtotalItems: budgets.subtotalItems,
      totalFinal: budgets.totalFinal,
      driveWebViewLink: budgets.driveWebViewLink,
    })
    .from(budgets)
    .where(and(eq(budgets.companyId, companyId), ne(budgets.status, 'draft')))
    .orderBy(desc(budgets.sentAt));

  const result: BudgetSummary[] = rows.map((r) => {
    const customer = (r.customerSnapshot ?? {}) as { name?: unknown };
    const totalFinal = Number(r.totalFinal ?? 0);
    return {
      id: r.id,
      companyId,
      budgetType: r.budgetType === 'equipo_nuevo' ? 'equipo_nuevo' : 'reparacion',
      status: r.status === 'approved' ? 'approved' : 'pending',
      number: r.number,
      sentAt: (r.sentAt ?? parseDate(r.date) ?? r.createdAt).toISOString(),
      customerName: typeof customer.name === 'string' ? customer.name : '',
      currency: r.currency === 'USD' ? 'USD' : 'ARS',
      // Equipo nuevo viejo podía guardar el total sólo en subtotal_items.
      total: totalFinal || Number(r.subtotalItems ?? 0),
      driveWebViewLink: r.driveWebViewLink,
    };
  });

  return NextResponse.json(result);
}

function parseDate(value: string | null): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}
