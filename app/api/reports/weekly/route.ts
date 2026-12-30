import { NextResponse } from 'next/server';
import { companyIdFromQuery, companyIdRequired } from '@/lib/api/company-scope';
import { sendWeeklyReport } from '@/lib/dashboard/send-weekly-report';

export const maxDuration = 60;

/**
 * POST /api/reports/weekly?companyId=bemec|bamore
 *
 * Manda ahora el resumen semanal de una empresa, a pedido desde el dashboard
 * (para probarlo sin esperar al lunes). Va detrás del login, como el resto.
 */
export async function POST(request: Request) {
  const companyId = companyIdFromQuery(request.url);
  if (!companyId) return companyIdRequired();

  const result = await sendWeeklyReport(companyId);
  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}
