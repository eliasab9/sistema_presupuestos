// Resumen semanal por correo. Todo puro (recibe los presupuestos y `now`): el
// envío vive en send-weekly-report.ts.

import {
  computeKpis,
  customerStats,
  daysSince,
  dormantCustomers,
  unansweredBudgets,
  DORMANT_AFTER_DAYS,
  UNANSWERED_AFTER_DAYS,
  type BudgetSummary,
  type CustomerStat,
  type MoneyByCurrency,
} from './stats';

export const WEEKLY_REPORT_DAYS = 7;
/** Máximo de filas por lista: el correo es para leer de un vistazo. */
export const WEEKLY_REPORT_MAX_ROWS = 15;
export const WEEKLY_REPORT_MAX_CUSTOMERS = 10;

const DAY_MS = 24 * 60 * 60 * 1000;
// El cron corre en UTC: las fechas se escriben siempre en hora argentina.
const TIME_ZONE = 'America/Argentina/Buenos_Aires';

export interface WeeklyReportData {
  /** Enviados en los últimos 7 días. */
  sentThisWeek: BudgetSummary[];
  /** Aprobados / rechazados cuya decisión se registró en los últimos 7 días. */
  approvedThisWeek: BudgetSummary[];
  rejectedThisWeek: BudgetSummary[];
  quotedThisWeek: MoneyByCurrency;
  approvedAmountThisWeek: MoneyByCurrency;
  /**
   * Todos los pendientes fuera de plazo, del más reciente al más viejo: los que
   * acaban de pasar el plazo son los que conviene reclamar esta semana.
   */
  unanswered: BudgetSummary[];
  unansweredAmount: MoneyByCurrency;
  /** Clientes que pedían seguido y dejaron de pedir. */
  dormant: CustomerStat[];
}

function within(iso: string | null, from: number, to: number): boolean {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  return !Number.isNaN(t) && t >= from && t <= to;
}

function sumAmounts(list: BudgetSummary[]): MoneyByCurrency {
  return computeKpis(list, new Date(0)).quoted;
}

export function buildWeeklyReportData(
  summaries: BudgetSummary[],
  now: Date,
  /** Clientes contactados hace poco: no se vuelven a listar. */
  contactedKeys?: ReadonlySet<string>
): WeeklyReportData {
  const to = now.getTime();
  const from = to - WEEKLY_REPORT_DAYS * DAY_MS;

  const sentThisWeek = summaries.filter((b) => within(b.sentAt, from, to));
  const approvedThisWeek = summaries.filter((b) => b.status === 'approved' && within(b.decidedAt, from, to));
  const rejectedThisWeek = summaries.filter((b) => b.status === 'rejected' && within(b.decidedAt, from, to));
  const unanswered = unansweredBudgets(summaries, now).reverse();

  return {
    sentThisWeek,
    approvedThisWeek,
    rejectedThisWeek,
    quotedThisWeek: sumAmounts(sentThisWeek),
    approvedAmountThisWeek: sumAmounts(approvedThisWeek),
    unanswered,
    unansweredAmount: sumAmounts(unanswered),
    dormant: dormantCustomers(customerStats(summaries, now), WEEKLY_REPORT_MAX_CUSTOMERS, contactedKeys),
  };
}

function formatAmount(n: number, currency: 'ARS' | 'USD'): string {
  const value = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 }).format(Math.round(n));
  return currency === 'USD' ? `US$ ${value}` : `$ ${value}`;
}

function formatMoney(m: MoneyByCurrency): string {
  const parts: string[] = [];
  if (m.ARS > 0 || m.USD === 0) parts.push(formatAmount(m.ARS, 'ARS'));
  if (m.USD > 0) parts.push(formatAmount(m.USD, 'USD'));
  return parts.join(' + ');
}

function formatDate(iso: string | Date): string {
  return new Date(iso).toLocaleDateString('es-AR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: TIME_ZONE,
  });
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export interface WeeklyReportEmail {
  subject: string;
  text: string;
  html: string;
}

/**
 * Arma el correo. `companyName` es el nombre visible de la empresa y `appUrl`
 * la dirección de la app (para el enlace al dashboard).
 */
export function buildWeeklyReportEmail(
  companyName: string,
  data: WeeklyReportData,
  now: Date,
  appUrl: string
): WeeklyReportEmail {
  const subject = `Resumen semanal de presupuestos · ${companyName} · ${formatDate(now)}`;

  const weekLines = [
    `Enviados: ${data.sentThisWeek.length} (${formatMoney(data.quotedThisWeek)})`,
    `Aprobados: ${data.approvedThisWeek.length} (${formatMoney(data.approvedAmountThisWeek)})`,
    `Rechazados: ${data.rejectedThisWeek.length}`,
  ];

  const unansweredShown = data.unanswered.slice(0, WEEKLY_REPORT_MAX_ROWS);
  const unansweredRest = data.unanswered.length - unansweredShown.length;
  const unansweredRows = unansweredShown.map((b) => ({
    number: b.number || '—',
    customer: b.customerName || 'Sin cliente',
    sent: formatDate(b.sentAt),
    days: daysSince(b.sentAt, now),
    amount: formatAmount(b.total, b.currency),
    note: b.note,
  }));

  const dormantRows = data.dormant.map((c) => ({
    name: c.name,
    count: c.count,
    last: formatDate(c.lastSentAt),
    days: c.daysSinceLast,
  }));

  // ── Texto plano ────────────────────────────────────────────────────────────
  const text: string[] = [
    `Resumen semanal de presupuestos — ${companyName}`,
    formatDate(now),
    '',
    `ÚLTIMOS ${WEEKLY_REPORT_DAYS} DÍAS`,
    ...weekLines.map((l) => `- ${l}`),
    '',
    `SIN RESPUESTA: ${plural(data.unanswered.length, 'presupuesto', 'presupuestos')} (${formatMoney(data.unansweredAmount)})`,
    `Pendientes enviados hace más de ${UNANSWERED_AFTER_DAYS} días, del más reciente al más viejo.`,
  ];
  if (unansweredRows.length === 0) {
    text.push('No hay presupuestos sin respuesta.');
  } else {
    for (const r of unansweredRows) {
      text.push(`- N° ${r.number} · ${r.customer} · ${r.sent} (hace ${r.days} días) · ${r.amount}`);
      if (r.note) text.push(`    Nota: ${r.note}`);
    }
    if (unansweredRest > 0) text.push(`  …y ${unansweredRest} más en el dashboard.`);
  }
  text.push(
    '',
    `CLIENTES PARA CONTACTAR: ${dormantRows.length}`,
    `Pedían seguido y hace más de ${DORMANT_AFTER_DAYS} días que no reciben un presupuesto. Los que marques como contactados en el dashboard dejan de aparecer por 30 días.`
  );
  if (dormantRows.length === 0) {
    text.push('No hay clientes para contactar esta semana.');
  } else {
    for (const c of dormantRows) {
      text.push(`- ${c.name} · ${plural(c.count, 'presupuesto', 'presupuestos')} · último el ${c.last} (hace ${c.days} días)`);
    }
  }
  text.push('', `Dashboard: ${appUrl}`);

  // ── HTML ───────────────────────────────────────────────────────────────────
  const th = 'style="text-align:left;padding:6px 10px;border-bottom:2px solid #cbd5e1;font-size:12px;color:#475569"';
  const td = 'style="padding:6px 10px;border-bottom:1px solid #e2e8f0;vertical-align:top"';
  const tdRight = 'style="padding:6px 10px;border-bottom:1px solid #e2e8f0;vertical-align:top;text-align:right;white-space:nowrap"';
  const h2 = 'style="font-size:15px;margin:24px 0 4px 0;color:#0f172a"';
  const muted = 'style="margin:0 0 8px 0;font-size:12px;color:#64748b"';

  const unansweredHtml =
    unansweredRows.length === 0
      ? '<p style="margin:0">No hay presupuestos sin respuesta.</p>'
      : `<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%">
<tr><th ${th}>N°</th><th ${th}>Cliente</th><th ${th}>Enviado</th><th ${th.replace('left', 'right')}>Monto</th></tr>
${unansweredRows
  .map(
    (r) =>
      `<tr><td ${td}><strong>${escapeHtml(r.number)}</strong></td><td ${td}>${escapeHtml(r.customer)}${
        r.note ? `<br><span style="font-size:12px;color:#64748b">Nota: ${escapeHtml(r.note)}</span>` : ''
      }</td><td ${td}>${r.sent}<br><span style="font-size:12px;color:#64748b">hace ${r.days} días</span></td><td ${tdRight}>${r.amount}</td></tr>`
  )
  .join('\n')}
</table>${unansweredRest > 0 ? `<p ${muted}>…y ${unansweredRest} más en el dashboard.</p>` : ''}`;

  const dormantHtml =
    dormantRows.length === 0
      ? '<p style="margin:0">No hay clientes para contactar esta semana.</p>'
      : `<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%">
<tr><th ${th}>Cliente</th><th ${th.replace('left', 'right')}>Presupuestos</th><th ${th}>Último</th></tr>
${dormantRows
  .map(
    (c) =>
      `<tr><td ${td}><strong>${escapeHtml(c.name)}</strong></td><td ${tdRight}>${c.count}</td><td ${td}>${c.last}<br><span style="font-size:12px;color:#64748b">hace ${c.days} días</span></td></tr>`
  )
  .join('\n')}
</table>`;

  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1e293b;max-width:640px">
<h1 style="font-size:18px;margin:0 0 2px 0;color:#0f172a">Resumen semanal de presupuestos</h1>
<p ${muted}>${escapeHtml(companyName)} · ${formatDate(now)}</p>

<h2 ${h2}>Últimos ${WEEKLY_REPORT_DAYS} días</h2>
<ul style="margin:4px 0 0 0;padding-left:20px">
${weekLines.map((l) => `<li>${escapeHtml(l)}</li>`).join('\n')}
</ul>

<h2 ${h2}>Sin respuesta: ${plural(data.unanswered.length, 'presupuesto', 'presupuestos')} (${formatMoney(data.unansweredAmount)})</h2>
<p ${muted}>Pendientes enviados hace más de ${UNANSWERED_AFTER_DAYS} días, del más reciente al más viejo.</p>
${unansweredHtml}

<h2 ${h2}>Clientes para contactar: ${dormantRows.length}</h2>
<p ${muted}>Pedían seguido y hace más de ${DORMANT_AFTER_DAYS} días que no reciben un presupuesto. Los que marques como contactados en el dashboard dejan de aparecer por 30 días.</p>
${dormantHtml}

<p style="margin:24px 0 0 0"><a href="${escapeHtml(appUrl)}" style="color:#1d4ed8">Abrir el dashboard</a></p>
<p ${muted}>Correo automático de los lunes. Los aprobados y rechazados de la semana se cuentan por la fecha en que se marcaron en la app.</p>
</div>`;

  return { subject, text: text.join('\n'), html };
}
