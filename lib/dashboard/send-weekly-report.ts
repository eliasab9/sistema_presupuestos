import { env } from '@/lib/config';
import { createLogger } from '@/lib/logger';
import { createCompanyTransport, getCompanyMailConfig } from '@/lib/delivery/mail-config';
import { COMPANIES, type CompanyId } from '@/types/budget';
import { loadBudgetSummaries } from './load-summaries';
import { loadCustomerContacts } from './load-contacts';
import { recentlyContactedKeys } from './stats';
import { weeklyReportRecipients } from './send-weekly-report-recipients';
import { buildWeeklyReportData, buildWeeklyReportEmail } from './weekly-report';

const log = createLogger('weekly-report');

export interface WeeklyReportResult {
  companyId: CompanyId;
  ok: boolean;
  /** A quién se mandó (si salió). */
  to?: string[];
  error?: string;
}

/**
 * Dirección de la app para el enlace del correo. Si `NEXT_PUBLIC_APP_URL` no
 * está cargada en Vercel se usa el dominio de producción que Vercel informa,
 * para no mandar un enlace a localhost.
 */
function appUrl(): string {
  if (process.env.NEXT_PUBLIC_APP_URL) return process.env.NEXT_PUBLIC_APP_URL;
  const vercelHost = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return vercelHost ? `https://${vercelHost}` : env.NEXT_PUBLIC_APP_URL;
}

/** Arma y manda el resumen semanal de una empresa. No lanza: devuelve el resultado. */
export async function sendWeeklyReport(companyId: CompanyId, now = new Date()): Promise<WeeklyReportResult> {
  try {
    const config = getCompanyMailConfig(companyId);
    if (!config) {
      return { companyId, ok: false, error: `Falta configurar el correo de ${COMPANIES[companyId].name}.` };
    }

    const [summaries, contacts] = await Promise.all([
      loadBudgetSummaries(companyId),
      loadCustomerContacts(companyId),
    ]);
    const email = buildWeeklyReportEmail(
      COMPANIES[companyId].name,
      buildWeeklyReportData(summaries, now, recentlyContactedKeys(contacts, now)),
      now,
      appUrl()
    );

    const override = companyId === 'bemec' ? env.WEEKLY_REPORT_TO_BEMEC : env.WEEKLY_REPORT_TO_BAMORE;
    const to = weeklyReportRecipients(override, config.user);

    const info = await createCompanyTransport(config).sendMail({
      from: `"${config.fromName}" <${config.user}>`,
      to,
      subject: email.subject,
      text: email.text,
      html: email.html,
    });

    log.info('Weekly report sent', { companyId, recipients: to.length, messageId: info.messageId });
    return { companyId, ok: true, to };
  } catch (e) {
    log.error('Weekly report failed', { companyId, error: String(e) });
    return { companyId, ok: false, error: e instanceof Error ? e.message : 'Error interno' };
  }
}
