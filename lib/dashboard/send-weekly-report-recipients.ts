/**
 * Destinatarios del resumen. Por defecto la propia casilla de cotizaciones de
 * la empresa (la misma cuenta que manda los presupuestos); `WEEKLY_REPORT_TO_*`
 * permite poner otras, separadas por coma.
 */
export function weeklyReportRecipients(override: string | undefined, fallback: string): string[] {
  const list = (override ?? '')
    .split(',')
    .map((e) => e.trim())
    .filter(Boolean);
  return list.length > 0 ? list : [fallback];
}
