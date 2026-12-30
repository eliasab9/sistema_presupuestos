import { NextResponse } from 'next/server';
import { companyIdFromQuery, companyIdRequired } from '@/lib/api/company-scope';
import { loadBudgetSummaries } from '@/lib/dashboard/load-summaries';

/**
 * GET /api/budgets/summary?companyId=bemec|bamore
 *
 * Cabecera de los presupuestos enviados de UNA empresa, para el dashboard.
 * "Ambas empresas" se resuelve en el cliente con dos pedidos: ninguna ruta
 * devuelve filas sin filtrar por empresa.
 */
export async function GET(request: Request) {
  const companyId = companyIdFromQuery(request.url);
  if (!companyId) return companyIdRequired();
  return NextResponse.json(await loadBudgetSummaries(companyId));
}
