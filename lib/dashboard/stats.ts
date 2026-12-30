// Números del dashboard. Todo es puro (recibe `now`) para poder testearlo: la
// página sólo trae los resúmenes de la API y dibuja lo que devuelven estas
// funciones.

import type { CompanyId, LossReason } from '@/types/budget';
import type { EquipmentInfo } from './equipment-info';

/** Cabecera de un presupuesto enviado, sin el detalle (lo que devuelve /api/budgets/summary). */
export interface BudgetSummary {
  id: string;
  companyId: CompanyId;
  budgetType: 'reparacion' | 'equipo_nuevo';
  status: 'pending' | 'approved' | 'rejected';
  /** ISO de cuándo se aprobó o rechazó; `null` si sigue pendiente o es anterior al registro. */
  decidedAt: string | null;
  /** Motivo del rechazo; `null` si no se indicó o no está rechazado. */
  lossReason: LossReason | null;
  number: string;
  /** ISO del envío. Los presupuestos viejos sin `sent_at` usan su fecha. */
  sentAt: string;
  customerName: string;
  currency: 'ARS' | 'USD';
  /** Importe neto, en la moneda del presupuesto. */
  total: number;
  driveWebViewLink: string | null;
  /** Nota de seguimiento; '' si no tiene. */
  note: string;
  /** Vendedor que lo emitió; '' si no quedó registrado. */
  seller: string;
  /** Equipos del presupuesto (uno por sección o ítem). */
  equipment: EquipmentInfo[];
}

export type DashboardPeriod = 'month' | 'quarter' | 'year' | 'all';

/** Un presupuesto pendiente pasa a "sin respuesta" después de estos días. */
export const UNANSWERED_AFTER_DAYS = 15;
/** Un cliente está "dormido" si pasó este tiempo desde su último presupuesto… */
export const DORMANT_AFTER_DAYS = 90;
/** …y antes se le había presupuestado al menos esta cantidad de veces. */
export const DORMANT_MIN_BUDGETS = 2;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Los importes nunca se mezclan: pesos y dólares se suman por separado. */
export interface MoneyByCurrency {
  ARS: number;
  USD: number;
}

function emptyMoney(): MoneyByCurrency {
  return { ARS: 0, USD: 0 };
}

function addMoney(acc: MoneyByCurrency, b: BudgetSummary): void {
  const amount = Number.isFinite(b.total) ? b.total : 0;
  acc[b.currency === 'USD' ? 'USD' : 'ARS'] += amount;
}

export function daysSince(iso: string, now: Date): number {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return 0;
  return Math.max(0, Math.floor((now.getTime() - t) / DAY_MS));
}

/** Días enteros entre dos fechas ISO (nunca negativo); `null` si falta alguna. */
export function daysBetween(fromIso: string, toIso: string | null): number | null {
  if (!toIso) return null;
  const from = new Date(fromIso).getTime();
  const to = new Date(toIso).getTime();
  if (Number.isNaN(from) || Number.isNaN(to)) return null;
  return Math.max(0, Math.round((to - from) / DAY_MS));
}

/** Inicio del período, o `null` si es "todo". */
export function periodStart(period: DashboardPeriod, now: Date): Date | null {
  switch (period) {
    case 'month':
      return new Date(now.getFullYear(), now.getMonth(), 1);
    case 'quarter':
      return new Date(now.getFullYear(), now.getMonth() - 2, 1);
    case 'year':
      return new Date(now.getFullYear(), 0, 1);
    default:
      return null;
  }
}

export function filterByPeriod(
  list: BudgetSummary[],
  period: DashboardPeriod,
  now: Date
): BudgetSummary[] {
  const start = periodStart(period, now);
  if (!start) return list;
  const from = start.getTime();
  return list.filter((b) => new Date(b.sentAt).getTime() >= from);
}

export function isUnanswered(b: BudgetSummary, now: Date): boolean {
  return b.status === 'pending' && daysSince(b.sentAt, now) > UNANSWERED_AFTER_DAYS;
}

/** En qué situación está un presupuesto enviado. */
export type FollowUpState = 'approved' | 'rejected' | 'unanswered' | 'waiting';

export function followUpState(b: BudgetSummary, now: Date): FollowUpState {
  if (b.status === 'approved') return 'approved';
  if (b.status === 'rejected') return 'rejected';
  return isUnanswered(b, now) ? 'unanswered' : 'waiting';
}

export interface DashboardKpis {
  sent: number;
  approved: number;
  rejected: number;
  /** Pendientes en total (incluye los que todavía están dentro del plazo). */
  pending: number;
  /** Pendientes con más de `UNANSWERED_AFTER_DAYS` días. */
  unanswered: number;
  /** Aprobados / enviados, 0..100 redondeado. */
  approvalRate: number;
  quoted: MoneyByCurrency;
  approvedAmount: MoneyByCurrency;
  rejectedAmount: MoneyByCurrency;
  /**
   * Lo pendiente, partido en dos: lo que ya pasó el plazo sin respuesta y lo
   * que todavía está dentro del plazo. Aprobado + rechazado + sin respuesta +
   * en espera suman exactamente lo presupuestado.
   */
  unansweredAmount: MoneyByCurrency;
  waitingAmount: MoneyByCurrency;
  /**
   * Días promedio entre el envío y la aprobación, sobre los aprobados que
   * tienen fecha registrada; `null` si ninguno la tiene.
   */
  avgDaysToApprove: number | null;
}

export function computeKpis(list: BudgetSummary[], now: Date): DashboardKpis {
  const kpis: DashboardKpis = {
    sent: list.length,
    approved: 0,
    rejected: 0,
    pending: 0,
    unanswered: 0,
    approvalRate: 0,
    quoted: emptyMoney(),
    approvedAmount: emptyMoney(),
    rejectedAmount: emptyMoney(),
    unansweredAmount: emptyMoney(),
    waitingAmount: emptyMoney(),
    avgDaysToApprove: null,
  };
  let approvalDays = 0;
  let approvalsDated = 0;
  for (const b of list) {
    addMoney(kpis.quoted, b);
    if (b.status === 'approved') {
      kpis.approved += 1;
      addMoney(kpis.approvedAmount, b);
      const days = daysBetween(b.sentAt, b.decidedAt);
      if (days !== null) {
        approvalDays += days;
        approvalsDated += 1;
      }
    } else if (b.status === 'rejected') {
      kpis.rejected += 1;
      addMoney(kpis.rejectedAmount, b);
    } else {
      kpis.pending += 1;
      if (isUnanswered(b, now)) {
        kpis.unanswered += 1;
        addMoney(kpis.unansweredAmount, b);
      } else {
        addMoney(kpis.waitingAmount, b);
      }
    }
  }
  kpis.approvalRate = kpis.sent > 0 ? Math.round((kpis.approved / kpis.sent) * 100) : 0;
  kpis.avgDaysToApprove = approvalsDated > 0 ? Math.round(approvalDays / approvalsDated) : null;
  return kpis;
}

export interface MonthPoint {
  /** 'YYYY-MM' */
  key: string;
  /** 'ene 26' */
  label: string;
  sent: number;
  approved: number;
}

const MONTH_LABELS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

function monthKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** Enviados y aprobados de los últimos `months` meses, incluidos los meses en cero. */
export function monthlySeries(list: BudgetSummary[], now: Date, months = 12): MonthPoint[] {
  const points: MonthPoint[] = [];
  const byKey = new Map<string, MonthPoint>();
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const point: MonthPoint = {
      key: monthKey(d),
      label: `${MONTH_LABELS[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`,
      sent: 0,
      approved: 0,
    };
    points.push(point);
    byKey.set(point.key, point);
  }
  for (const b of list) {
    const d = new Date(b.sentAt);
    if (Number.isNaN(d.getTime())) continue;
    const point = byKey.get(monthKey(d));
    if (!point) continue;
    point.sent += 1;
    if (b.status === 'approved') point.approved += 1;
  }
  return points;
}

export interface CustomerStat {
  /** Nombre normalizado: es la clave de agrupación. */
  key: string;
  name: string;
  count: number;
  approved: number;
  approvalRate: number;
  quoted: MoneyByCurrency;
  lastSentAt: string;
  daysSinceLast: number;
  /** Empresas en las que tiene presupuestos (dos si se miran ambas). */
  companyIds: CompanyId[];
}

/**
 * La ficha del cliente no siempre está vinculada (`customer_id` es opcional y
 * hay fichas duplicadas), así que se agrupa por nombre: sin mayúsculas, sin
 * acentos y sin espacios de más.
 */
export function customerKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function customerStats(list: BudgetSummary[], now: Date): CustomerStat[] {
  const byKey = new Map<string, CustomerStat>();
  for (const b of list) {
    const key = customerKey(b.customerName);
    if (!key) continue; // sin cliente no hay a quién atribuirlo
    let stat = byKey.get(key);
    if (!stat) {
      stat = {
        key,
        name: b.customerName.trim(),
        count: 0,
        approved: 0,
        approvalRate: 0,
        quoted: emptyMoney(),
        lastSentAt: b.sentAt,
        daysSinceLast: 0,
        companyIds: [],
      };
      byKey.set(key, stat);
    }
    stat.count += 1;
    if (!stat.companyIds.includes(b.companyId)) stat.companyIds.push(b.companyId);
    if (b.status === 'approved') stat.approved += 1;
    addMoney(stat.quoted, b);
    if (b.sentAt > stat.lastSentAt) {
      stat.lastSentAt = b.sentAt;
      stat.name = b.customerName.trim(); // se muestra como se escribió la última vez
    }
  }
  const stats = [...byKey.values()];
  for (const s of stats) {
    s.approvalRate = Math.round((s.approved / s.count) * 100);
    s.daysSinceLast = daysSince(s.lastSentAt, now);
  }
  return stats;
}

/** Más presupuestados primero; a igual cantidad, el más reciente. */
export function topCustomers(stats: CustomerStat[], limit = 10): CustomerStat[] {
  return [...stats]
    .sort((a, b) => b.count - a.count || b.lastSentAt.localeCompare(a.lastSentAt))
    .slice(0, limit);
}

/** Menos presupuestados primero; a igual cantidad, el que hace más que no recibe nada. */
export function bottomCustomers(stats: CustomerStat[], limit = 10): CustomerStat[] {
  return [...stats]
    .sort((a, b) => a.count - b.count || a.lastSentAt.localeCompare(b.lastSentAt))
    .slice(0, limit);
}

/**
 * Clientes que pedían seguido y dejaron de pedir. Se calcula sobre TODO el
 * historial, no sobre el período elegido: justamente no tienen nada reciente.
 */
export function dormantCustomers(
  stats: CustomerStat[],
  limit = 10,
  /** Claves a dejar afuera (clientes contactados hace poco). */
  exclude?: ReadonlySet<string>
): CustomerStat[] {
  return stats
    .filter((s) => s.count >= DORMANT_MIN_BUDGETS && s.daysSinceLast > DORMANT_AFTER_DAYS)
    .filter((s) => !exclude?.has(s.key))
    .sort((a, b) => b.count - a.count || a.lastSentAt.localeCompare(b.lastSentAt))
    .slice(0, limit);
}

/** Pendientes fuera de plazo, del más viejo al más nuevo. */
export function unansweredBudgets(list: BudgetSummary[], now: Date): BudgetSummary[] {
  return list
    .filter((b) => isUnanswered(b, now))
    .sort((a, b) => a.sentAt.localeCompare(b.sentAt));
}

export function sumMoney(a: MoneyByCurrency, b: MoneyByCurrency): MoneyByCurrency {
  return { ARS: a.ARS + b.ARS, USD: a.USD + b.USD };
}

/** Porcentaje entero de `part` sobre `total`; 0 si no hay total. */
export function percentOf(part: number, total: number): number {
  return total > 0 ? Math.round((part / total) * 100) : 0;
}

export interface LossReasonStat {
  /** `null` = rechazado sin indicar el motivo. */
  reason: LossReason | null;
  count: number;
  amount: MoneyByCurrency;
}

/** Rechazados agrupados por motivo, del más frecuente al menos. */
export function lossReasonStats(list: BudgetSummary[]): LossReasonStat[] {
  const byReason = new Map<LossReason | null, LossReasonStat>();
  for (const b of list) {
    if (b.status !== 'rejected') continue;
    let stat = byReason.get(b.lossReason);
    if (!stat) {
      stat = { reason: b.lossReason, count: 0, amount: emptyMoney() };
      byReason.set(b.lossReason, stat);
    }
    stat.count += 1;
    addMoney(stat.amount, b);
  }
  return [...byReason.values()].sort((a, b) => b.count - a.count || b.amount.ARS - a.amount.ARS);
}

// ── Clientes contactados ─────────────────────────────────────────────────────

/** Marca de "ya lo contacté" (tabla customer_contacts). */
export interface CustomerContact {
  customerKey: string;
  contactedAt: string;
}

/** Durante estos días un cliente contactado no vuelve a pedirse que se lo contacte. */
export const CONTACT_SNOOZE_DAYS = 30;

export function isRecentContact(contactedAt: string | null | undefined, now: Date): boolean {
  if (!contactedAt) return false;
  const t = new Date(contactedAt).getTime();
  return !Number.isNaN(t) && now.getTime() - t < CONTACT_SNOOZE_DAYS * DAY_MS;
}

/** Claves de los clientes contactados hace poco. */
export function recentlyContactedKeys(contacts: CustomerContact[], now: Date): Set<string> {
  return new Set(contacts.filter((c) => isRecentContact(c.contactedAt, now)).map((c) => c.customerKey));
}

// ── Desgloses ────────────────────────────────────────────────────────────────

export type BreakdownDimension = 'seller' | 'budgetType' | 'equipment' | 'power';

export interface BreakdownRow {
  key: string;
  label: string;
  kpis: DashboardKpis;
}

/** Bandas de potencia (HP) de los equipos a reparar, en orden. */
export const POWER_BANDS = [
  { key: 'p1', label: 'Hasta 5 HP', max: 5 },
  { key: 'p2', label: 'Más de 5 a 20 HP', max: 20 },
  { key: 'p3', label: 'Más de 20 a 75 HP', max: 75 },
  { key: 'p4', label: 'Más de 75 HP', max: Infinity },
] as const;
const NO_POWER = { key: 'p9', label: 'Sin potencia cargada' } as const;

export function powerBand(power: number | null): { key: string; label: string } {
  if (power === null || !(power > 0)) return NO_POWER;
  return POWER_BANDS.find((band) => power <= band.max) ?? NO_POWER;
}

/**
 * En qué grupos entra un presupuesto. Por vendedor y por tipo es uno solo; por
 * equipo o potencia entra una vez en cada grupo distinto que tenga (un
 * presupuesto con dos motores cuenta una vez en "Motor eléctrico").
 */
function breakdownGroups(b: BudgetSummary, dimension: BreakdownDimension): { key: string; label: string }[] {
  switch (dimension) {
    case 'seller':
      return [b.seller ? { key: customerKey(b.seller), label: b.seller } : { key: '', label: 'Sin vendedor' }];
    case 'budgetType':
      return [
        b.budgetType === 'equipo_nuevo'
          ? { key: 'equipo_nuevo', label: 'Equipo nuevo' }
          : { key: 'reparacion', label: 'Reparación' },
      ];
    case 'equipment': {
      const seen = new Map<string, string>();
      for (const e of b.equipment) {
        const key = customerKey(e.label);
        if (!seen.has(key)) seen.set(key, e.label);
      }
      return [...seen].map(([key, label]) => ({ key, label }));
    }
    case 'power': {
      // La potencia sólo se carga en reparación.
      if (b.budgetType === 'equipo_nuevo') return [];
      const seen = new Map<string, string>();
      for (const e of b.equipment) {
        const band = powerBand(e.power);
        seen.set(band.key, band.label);
      }
      return [...seen].map(([key, label]) => ({ key, label }));
    }
  }
}

/**
 * Si los importes de un desglose se pueden sumar. Por equipo o potencia no: un
 * presupuesto con varios equipos entra en varios grupos y su importe no está
 * repartido entre ellos.
 */
export function breakdownHasAmounts(dimension: BreakdownDimension): boolean {
  return dimension === 'seller' || dimension === 'budgetType';
}

export function breakdown(list: BudgetSummary[], now: Date, dimension: BreakdownDimension): BreakdownRow[] {
  const groups = new Map<string, { label: string; budgets: BudgetSummary[] }>();
  for (const b of list) {
    for (const g of breakdownGroups(b, dimension)) {
      let group = groups.get(g.key);
      if (!group) {
        group = { label: g.label, budgets: [] };
        groups.set(g.key, group);
      }
      group.budgets.push(b);
    }
  }
  const rows = [...groups].map(([key, g]) => ({ key, label: g.label, kpis: computeKpis(g.budgets, now) }));
  // Potencia: en el orden de las bandas. El resto: del más presupuestado al menos.
  return dimension === 'power'
    ? rows.sort((a, b) => a.key.localeCompare(b.key))
    : rows.sort((a, b) => b.kpis.sent - a.kpis.sent || a.label.localeCompare(b.label));
}
