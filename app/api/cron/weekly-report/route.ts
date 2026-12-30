import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { env } from '@/lib/config';
import { sendWeeklyReport } from '@/lib/dashboard/send-weekly-report';
import { COMPANIES, type CompanyId } from '@/types/budget';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

/**
 * GET /api/cron/weekly-report
 *
 * Lo llama el cron de Vercel (ver vercel.json) los lunes y manda el resumen
 * semanal de cada empresa. No pasa por el login de la app (`proxy.ts` deja
 * pasar `/api/cron/`), así que se protege sola: Vercel manda
 * `Authorization: Bearer <CRON_SECRET>` y sin ese secreto configurado la ruta
 * no hace nada. Cerrada por defecto.
 */
export async function GET(request: Request) {
  const secret = env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json(
      { error: 'cron_not_configured', message: 'Falta la variable CRON_SECRET.' },
      { status: 503 }
    );
  }
  if (!sameSecret(request.headers.get('authorization') ?? '', `Bearer ${secret}`)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const now = new Date();
  const results = [];
  for (const companyId of Object.keys(COMPANIES) as CompanyId[]) {
    results.push(await sendWeeklyReport(companyId, now));
  }

  // Un 500 deja el fallo a la vista en los logs del cron de Vercel.
  const ok = results.every((r) => r.ok);
  return NextResponse.json({ ok, results }, { status: ok ? 200 : 500 });
}

/** Comparación en tiempo constante: no filtra el secreto por tiempo de respuesta. */
function sameSecret(received: string, expected: string): boolean {
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
