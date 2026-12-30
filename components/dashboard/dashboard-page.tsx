'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import {
  ArrowLeft,
  ChevronRight,
  CheckCircle2,
  ClipboardList,
  ExternalLink,
  Hourglass,
  XCircle,
  Loader2,
  Mail,
  RefreshCw,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart';
import { toast } from 'sonner';
import {
  fetchBudgetSummaries,
  fetchCustomerContacts,
  sendWeeklyReportNow,
  setCustomerContacted,
} from '@/lib/storage/budgets-api';
import {
  bottomCustomers,
  breakdown,
  breakdownHasAmounts,
  isRecentContact,
  computeKpis,
  customerStats,
  daysSince,
  dormantCustomers,
  filterByPeriod,
  lossReasonStats,
  monthlySeries,
  percentOf,
  sumMoney,
  topCustomers,
  unansweredBudgets,
  DORMANT_AFTER_DAYS,
  DORMANT_MIN_BUDGETS,
  UNANSWERED_AFTER_DAYS,
  CONTACT_SNOOZE_DAYS,
  type BreakdownDimension,
  type BudgetSummary,
  type CustomerStat,
  type DashboardKpis,
  type DashboardPeriod,
} from '@/lib/dashboard/stats';
import { COMPANIES, LOSS_REASONS, type Company, type CompanyId } from '@/types/budget';
import { BudgetDetailList, type BudgetPatch, type DetailKind } from './budget-detail-list';
import { formatAgo, formatAmount, formatDate, formatMoney } from './format';

type CompanyScope = CompanyId | 'all';
type CustomerTab = 'top' | 'bottom' | 'dormant';

interface DashboardPageProps {
  /** Empresa desde la que se entró: es la que arranca seleccionada. */
  company: Company;
  onBack: () => void;
  /** Abre un presupuesto en el editor (puede ser de la otra empresa). */
  onEditBudget?: (budgetId: string, budgetType: 'reparacion' | 'equipo_nuevo', companyId: CompanyId) => void;
}

const COMPANY_IDS = Object.keys(COMPANIES) as CompanyId[];

const PERIODS: { value: DashboardPeriod; label: string }[] = [
  { value: 'month', label: 'Este mes' },
  { value: 'quarter', label: 'Últimos 3 meses' },
  { value: 'year', label: 'Este año' },
  { value: 'all', label: 'Todo' },
];

const BREAKDOWNS: { value: BreakdownDimension; label: string; column: string }[] = [
  { value: 'seller', label: 'Por vendedor', column: 'Vendedor' },
  { value: 'budgetType', label: 'Por tipo de presupuesto', column: 'Tipo' },
  { value: 'equipment', label: 'Por tipo de equipo', column: 'Equipo' },
  { value: 'power', label: 'Por potencia', column: 'Potencia' },
];

const CUSTOMER_TABS: { value: CustomerTab; label: string }[] = [
  { value: 'top', label: 'Más presupuestados' },
  { value: 'bottom', label: 'Menos presupuestados' },
  { value: 'dormant', label: 'Dormidos' },
];

// Dos series: se distinguen por color y por la leyenda. Son los dos primeros
// tonos de la paleta categórica (azul / naranja), no colores de estado.
const CHART_CONFIG = {
  sent: { label: 'Enviados', color: '#257de0' },
  approved: { label: 'Aprobados', color: '#f47230' },
} satisfies ChartConfig;

const UNANSWERED_PAGE = 15;

export function DashboardPage({ company, onBack, onEditBudget }: DashboardPageProps) {
  const [scope, setScope] = useState<CompanyScope>(company.id);
  const [period, setPeriod] = useState<DashboardPeriod>('year');
  const [customerTab, setCustomerTab] = useState<CustomerTab>('top');
  const [showAllUnanswered, setShowAllUnanswered] = useState(false);
  /** Sección abierta desde las tarjetas de valor; `null` = resumen. */
  const [detail, setDetail] = useState<DetailKind | null>(null);

  const [data, setData] = useState<Record<CompanyId, BudgetSummary[]> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [sendingReport, setSendingReport] = useState(false);
  const [dimension, setDimension] = useState<BreakdownDimension>('seller');
  /** Fecha de la marca "contactado" por empresa y clave de cliente. */
  const [contacts, setContacts] = useState<Record<CompanyId, Record<string, string>>>(
    () => Object.fromEntries(COMPANY_IDS.map((id) => [id, {}])) as Record<CompanyId, Record<string, string>>
  );
  const [savingContact, setSavingContact] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      // Un pedido por empresa: la API nunca devuelve las dos mezcladas.
      const [lists, contactLists] = await Promise.all([
        Promise.all(COMPANY_IDS.map((id) => fetchBudgetSummaries(id))),
        Promise.all(COMPANY_IDS.map((id) => fetchCustomerContacts(id))),
      ]);
      const nextContacts = {} as Record<CompanyId, Record<string, string>>;
      COMPANY_IDS.forEach((id, i) => {
        nextContacts[id] = Object.fromEntries(contactLists[i].map((c) => [c.customerKey, c.contactedAt]));
      });
      setContacts(nextContacts);
      const next = {} as Record<CompanyId, BudgetSummary[]>;
      COMPANY_IDS.forEach((id, i) => {
        next[id] = lists[i];
      });
      setData(next);
      setNow(new Date());
    } catch (e) {
      console.error('No se pudo cargar el dashboard:', e);
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Manda ahora el mismo correo que sale solo los lunes, para la empresa
  // elegida (o las dos). Sirve para verlo sin esperar a la semana que viene.
  const handleSendReport = async () => {
    const ids = scope === 'all' ? COMPANY_IDS : [scope];
    setSendingReport(true);
    try {
      for (const id of ids) {
        const to = await sendWeeklyReportNow(id);
        toast.success(`Resumen de ${COMPANIES[id].name} enviado`, { description: `A ${to.join(', ')}` });
      }
    } catch (e) {
      toast.error('No se pudo enviar el resumen', {
        description: e instanceof Error ? e.message : undefined,
      });
    } finally {
      setSendingReport(false);
    }
  };

  /** Última marca de "contactado" del cliente en las empresas donde tiene presupuestos. */
  const contactedAtOf = (c: CustomerStat): string | null => {
    let latest: string | null = null;
    for (const id of c.companyIds) {
      const at = contacts[id][c.key];
      if (at && (!latest || at > latest)) latest = at;
    }
    return latest;
  };

  // Marca (o desmarca) al cliente en cada empresa donde tiene presupuestos.
  const handleToggleContacted = async (c: CustomerStat, contacted: boolean) => {
    setSavingContact(c.key);
    try {
      for (const id of c.companyIds) {
        const at = await setCustomerContacted(id, c.name, contacted);
        setContacts((prev) => {
          const company = { ...prev[id] };
          if (at) company[c.key] = at;
          else delete company[c.key];
          return { ...prev, [id]: company };
        });
      }
      toast.success(
        contacted ? `${c.name} marcado como contactado` : `Se quitó la marca de ${c.name}`,
        contacted
          ? { description: `No va a aparecer en el resumen semanal por ${CONTACT_SNOOZE_DAYS} días.` }
          : undefined
      );
    } catch (e) {
      toast.error('No se pudo guardar', { description: e instanceof Error ? e.message : undefined });
    } finally {
      setSavingContact(null);
    }
  };

  // Al entrar o salir de una sección la lista arranca desde arriba.
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [detail]);

  // Un cambio ya guardado (estado o nota) se refleja sin volver a pedir todo.
  const patchBudget = useCallback(
    (target: BudgetSummary, patch: BudgetPatch) => {
      setData((prev) =>
        prev && {
          ...prev,
          [target.companyId]: prev[target.companyId].map((b) => (b.id === target.id ? { ...b, ...patch } : b)),
        }
      );
    },
    []
  );

  // `now` se fija al cargar los datos: todos los cálculos usan el mismo instante.
  // (se actualiza en `load`)
  const [now, setNow] = useState(() => new Date());

  const allTime = useMemo<BudgetSummary[]>(() => {
    if (!data) return [];
    return scope === 'all' ? COMPANY_IDS.flatMap((id) => data[id]) : data[scope];
  }, [data, scope]);

  const inPeriod = useMemo(() => filterByPeriod(allTime, period, now), [allTime, period, now]);
  const kpis = useMemo(() => computeKpis(inPeriod, now), [inPeriod, now]);
  const series = useMemo(() => monthlySeries(allTime, now, 12), [allTime, now]);
  const unanswered = useMemo(() => unansweredBudgets(inPeriod, now), [inPeriod, now]);

  const customers = useMemo<CustomerStat[]>(() => {
    if (customerTab === 'dormant') return dormantCustomers(customerStats(allTime, now));
    const stats = customerStats(inPeriod, now);
    return customerTab === 'top' ? topCustomers(stats) : bottomCustomers(stats);
  }, [customerTab, allTime, inPeriod, now]);

  const perCompany = useMemo(
    () =>
      COMPANY_IDS.map((id) => ({
        company: COMPANIES[id],
        kpis: computeKpis(filterByPeriod(data?.[id] ?? [], period, now), now),
      })),
    [data, period, now]
  );

  const accent = scope === 'all' ? '#334155' : COMPANIES[scope].primaryColor;
  const periodLabel = PERIODS.find((p) => p.value === period)?.label ?? '';
  const visibleUnanswered = showAllUnanswered ? unanswered : unanswered.slice(0, UNANSWERED_PAGE);
  const hasChartData = series.some((p) => p.sent > 0);

  const tiles = [
    { label: 'Enviados', value: String(kpis.sent), hint: periodLabel, icon: ClipboardList, color: accent },
    {
      label: 'Aprobados',
      value: String(kpis.approved),
      hint:
        `${kpis.approvalRate}% de los enviados` +
        (kpis.avgDaysToApprove === null ? '' : ` · en promedio a los ${kpis.avgDaysToApprove} días`),
      icon: CheckCircle2,
      color: '#15803d',
    },
    {
      label: 'Rechazados',
      value: String(kpis.rejected),
      hint: `${percentOf(kpis.rejected, kpis.sent)}% de los enviados`,
      icon: XCircle,
      color: '#b91c1c',
    },
    {
      label: 'Sin respuesta',
      value: String(kpis.unanswered),
      hint: `de ${kpis.pending} pendientes; llevan más de ${UNANSWERED_AFTER_DAYS} días`,
      icon: Hourglass,
      color: '#b45309',
    },
  ];
  const lossReasons = lossReasonStats(inPeriod);
  const breakdownRows = breakdown(inPeriod, now, dimension);
  const breakdownMeta = BREAKDOWNS.find((b) => b.value === dimension) ?? BREAKDOWNS[0];
  const showAmounts = breakdownHasAmounts(dimension);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <header className="bg-white border-b shadow-sm sticky top-0 z-10">
        <div
          className="h-1"
          style={{ background: `linear-gradient(90deg, ${company.primaryColor}, ${company.secondaryColor})` }}
        />
        <div className="px-4 py-3 flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={onBack} className="rounded-xl shrink-0" title="Volver">
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div className="flex-1 min-w-0">
            <h1 className="text-base font-bold leading-tight truncate text-slate-800">Dashboard</h1>
            <p className="text-xs text-muted-foreground">Presupuestos enviados, aprobados y clientes</p>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="rounded-xl"
            onClick={handleSendReport}
            disabled={sendingReport}
            title="Envía ahora el resumen semanal por correo (el mismo que sale solo los lunes)"
          >
            {sendingReport ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Mail className="h-4 w-4 mr-1.5" />}
            Enviar resumen
          </Button>
          <Button variant="outline" size="sm" className="rounded-xl" onClick={load} disabled={loading}>
            {loading ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-1.5" />}
            Actualizar
          </Button>
        </div>
      </header>

      <div className="flex-1 max-w-5xl w-full mx-auto px-4 py-6 space-y-6">
        {/* Filtros: una sola fila, arriba de todo */}
        <div className="bg-white rounded-2xl border shadow-sm p-4 flex flex-wrap items-center gap-x-6 gap-y-3">
          <FilterGroup
            label="Empresa"
            value={scope}
            onChange={(v) => {
              setScope(v);
              setShowAllUnanswered(false);
            }}
            accent={accent}
            options={[
              ...COMPANY_IDS.map((id) => ({ value: id as CompanyScope, label: COMPANIES[id].name })),
              { value: 'all' as CompanyScope, label: 'Ambas' },
            ]}
          />
          <FilterGroup
            label="Período"
            value={period}
            onChange={(v) => {
              setPeriod(v);
              setShowAllUnanswered(false);
            }}
            accent={accent}
            options={PERIODS}
          />
        </div>

        {error && (
          <div className="bg-white rounded-2xl border border-red-200 shadow-sm p-4 text-sm text-red-700 flex items-center justify-between gap-3">
            <span>No se pudieron cargar los presupuestos. Revisá la conexión y volvé a intentar.</span>
            <Button variant="outline" size="sm" className="rounded-xl shrink-0" onClick={load}>
              Reintentar
            </Button>
          </div>
        )}

        {!data && loading && (
          <div className="bg-white rounded-2xl border shadow-sm py-16 flex items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Cargando presupuestos…
          </div>
        )}

        {data && detail && (
          <BudgetDetailList
            key={detail}
            kind={detail}
            budgets={inPeriod}
            now={now}
            showCompany={scope === 'all'}
            accent={accent}
            periodLabel={periodLabel}
            onBack={() => setDetail(null)}
            onEdit={onEditBudget}
            onPatch={patchBudget}
          />
        )}

        {data && !detail && (
          <>
            {/* Tarjetas */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {tiles.map(({ label, value, hint, icon: Icon, color }) => (
                <div key={label} className="bg-white rounded-2xl border shadow-sm p-4 flex items-start gap-3">
                  <div
                    className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                    style={{ backgroundColor: `${color}15` }}
                  >
                    <Icon className="h-4 w-4" style={{ color }} />
                  </div>
                  <div className="min-w-0">
                    <div className="text-2xl font-bold text-slate-800 leading-tight tabular-nums">{value}</div>
                    <div className="text-xs font-medium text-slate-600 leading-snug">{label}</div>
                    <div className="text-xs text-muted-foreground leading-snug">{hint}</div>
                  </div>
                </div>
              ))}
            </div>

            {/* Valor aprobado vs. no aprobado */}
            <Section
              title="Valor aprobado, rechazado y pendiente"
              subtitle={`Importes netos, sin IVA · ${periodLabel}. Presupuestado: ${formatMoney(kpis.quoted)}`}
            >
              <ValueSplit kpis={kpis} onOpen={setDetail} />
            </Section>

            {/* Comparación por empresa */}
            <Section title="Por empresa" subtitle={periodLabel}>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-xs text-muted-foreground border-b">
                      <th className="text-left font-medium py-2 pr-3">Empresa</th>
                      <th className="text-right font-medium py-2 px-3">Enviados</th>
                      <th className="text-right font-medium py-2 px-3">Aprobados</th>
                      <th className="text-right font-medium py-2 px-3">Rechazados</th>
                      <th className="text-right font-medium py-2 px-3">Sin respuesta</th>
                      <th className="text-right font-medium py-2 px-3">Valor aprobado</th>
                      <th className="text-right font-medium py-2 px-3">Valor rechazado</th>
                      <th className="text-right font-medium py-2 pl-3">Valor pendiente</th>
                    </tr>
                  </thead>
                  <tbody>
                    {perCompany.map(({ company: c, kpis: k }) => (
                      <tr key={c.id} className="border-b last:border-0">
                        <td className="py-2.5 pr-3">
                          <span className="inline-flex items-center gap-2 font-medium text-slate-800 whitespace-nowrap">
                            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: c.primaryColor }} />
                            {c.name}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums">{k.sent}</td>
                        <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">
                          {k.approved} <span className="text-muted-foreground">({k.approvalRate}%)</span>
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums">{k.rejected}</td>
                        <td className="py-2.5 px-3 text-right tabular-nums">{k.unanswered}</td>
                        <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">{formatMoney(k.approvedAmount)}</td>
                        <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">{formatMoney(k.rejectedAmount)}</td>
                        <td className="py-2.5 pl-3 text-right tabular-nums whitespace-nowrap">
                          {formatMoney(sumMoney(k.unansweredAmount, k.waitingAmount))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>

            {/* Motivos de rechazo */}
            <Section title="Motivos de rechazo" subtitle={`Por qué se perdieron los presupuestos rechazados · ${periodLabel}`}>
              {lossReasons.length === 0 ? (
                <EmptyRow text="No hay presupuestos rechazados en este período. Se marcan desde la tarjeta Pendiente." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-xs text-muted-foreground border-b">
                        <th className="text-left font-medium py-2 pr-3">Motivo</th>
                        <th className="text-right font-medium py-2 px-3">Presupuestos</th>
                        <th className="text-right font-medium py-2 px-3">% de los rechazados</th>
                        <th className="text-right font-medium py-2 pl-3">Valor perdido</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lossReasons.map((r) => (
                        <tr key={r.reason ?? 'none'} className="border-b last:border-0">
                          <td className="py-2.5 pr-3 font-medium text-slate-800">
                            {r.reason ? LOSS_REASONS[r.reason] : 'Sin indicar'}
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums">{r.count}</td>
                          <td className="py-2.5 px-3 text-right tabular-nums">{percentOf(r.count, kpis.rejected)}%</td>
                          <td className="py-2.5 pl-3 text-right tabular-nums whitespace-nowrap">{formatMoney(r.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Section>

            {/* Desgloses */}
            <Section
              title="Desglose"
              subtitle={
                showAmounts
                  ? periodLabel
                  : `${periodLabel}. Un presupuesto con varios equipos cuenta en cada grupo, por eso no se muestran importes.`
              }
              actions={
                <div className="flex flex-wrap gap-1.5">
                  {BREAKDOWNS.map((b) => (
                    <Chip key={b.value} active={dimension === b.value} accent={accent} onClick={() => setDimension(b.value)}>
                      {b.label}
                    </Chip>
                  ))}
                </div>
              }
            >
              {breakdownRows.length === 0 ? (
                <EmptyRow text="No hay presupuestos en este período." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-xs text-muted-foreground border-b">
                        <th className="text-left font-medium py-2 pr-3">{breakdownMeta.column}</th>
                        <th className="text-right font-medium py-2 px-3">Enviados</th>
                        <th className="text-right font-medium py-2 px-3">Aprobados</th>
                        <th className="text-right font-medium py-2 px-3">Rechazados</th>
                        <th className="text-right font-medium py-2 px-3">Sin respuesta</th>
                        <th className="text-right font-medium py-2 px-3">Días hasta<br />aprobar</th>
                        {showAmounts && <th className="text-right font-medium py-2 px-3">Presupuestado</th>}
                        {showAmounts && <th className="text-right font-medium py-2 pl-3">Valor aprobado</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {breakdownRows.map(({ key, label, kpis: k }) => (
                        <tr key={key} className="border-b last:border-0">
                          <td className="py-2.5 pr-3 font-medium text-slate-800">{label}</td>
                          <td className="py-2.5 px-3 text-right tabular-nums">{k.sent}</td>
                          <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">
                            {k.approved} <span className="text-muted-foreground">({k.approvalRate}%)</span>
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums">{k.rejected}</td>
                          <td className="py-2.5 px-3 text-right tabular-nums">{k.unanswered}</td>
                          <td className="py-2.5 px-3 text-right tabular-nums">
                            {k.avgDaysToApprove === null ? <span className="text-muted-foreground">—</span> : k.avgDaysToApprove}
                          </td>
                          {showAmounts && (
                            <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">{formatMoney(k.quoted)}</td>
                          )}
                          {showAmounts && (
                            <td className="py-2.5 pl-3 text-right tabular-nums whitespace-nowrap">{formatMoney(k.approvedAmount)}</td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {breakdownRows.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  "Días hasta aprobar" es el promedio entre el envío y la aprobación, sólo sobre los aprobados con fecha registrada.
                </p>
              )}
            </Section>

            {/* Evolución */}
            <Section
              title="Evolución mensual"
              subtitle="Últimos 12 meses. Los aprobados se cuentan en el mes en que se envió el presupuesto."
            >
              {hasChartData ? (
                <ChartContainer config={CHART_CONFIG} className="aspect-auto h-64 w-full">
                  <BarChart data={series} barGap={2} barCategoryGap="22%" margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                    <CartesianGrid vertical={false} strokeDasharray="3 3" />
                    <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} interval="preserveStartEnd" />
                    <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={40} />
                    <ChartTooltip cursor={{ fill: 'rgba(100,116,139,0.08)' }} content={<ChartTooltipContent />} />
                    <ChartLegend content={<ChartLegendContent />} />
                    <Bar dataKey="sent" fill="var(--color-sent)" radius={[4, 4, 0, 0]} maxBarSize={22} />
                    <Bar dataKey="approved" fill="var(--color-approved)" radius={[4, 4, 0, 0]} maxBarSize={22} />
                  </BarChart>
                </ChartContainer>
              ) : (
                <EmptyRow text="No hay presupuestos enviados en los últimos 12 meses." />
              )}
            </Section>

            {/* Clientes */}
            <Section
              title="Clientes"
              subtitle={
                customerTab === 'dormant'
                  ? `Con ${DORMANT_MIN_BUDGETS} o más presupuestos en el historial y ninguno hace más de ${DORMANT_AFTER_DAYS} días. Son los que conviene contactar. Los que marques como contactados no salen en el resumen semanal por ${CONTACT_SNOOZE_DAYS} días.`
                  : `${periodLabel}. Sólo aparecen clientes con al menos un presupuesto en el período.`
              }
              actions={
                <div className="flex flex-wrap gap-1.5">
                  {CUSTOMER_TABS.map((t) => (
                    <Chip key={t.value} active={customerTab === t.value} accent={accent} onClick={() => setCustomerTab(t.value)}>
                      {t.label}
                    </Chip>
                  ))}
                </div>
              }
            >
              {customers.length === 0 ? (
                <EmptyRow
                  text={customerTab === 'dormant' ? 'No hay clientes dormidos.' : 'No hay presupuestos en este período.'}
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-xs text-muted-foreground border-b">
                        <th className="text-left font-medium py-2 pr-3">Cliente</th>
                        <th className="text-right font-medium py-2 px-3">Presupuestos</th>
                        <th className="text-right font-medium py-2 px-3">Aprobados</th>
                        <th className="text-right font-medium py-2 px-3">Monto</th>
                        <th className="text-right font-medium py-2 px-3">Último</th>
                        {customerTab === 'dormant' && <th className="text-right font-medium py-2 pl-3">Contacto</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {customers.map((c) => (
                        <tr key={c.key} className="border-b last:border-0">
                          <td className="py-2.5 pr-3 font-medium text-slate-800">{c.name}</td>
                          <td className="py-2.5 px-3 text-right tabular-nums">{c.count}</td>
                          <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">
                            {c.approved} <span className="text-muted-foreground">({c.approvalRate}%)</span>
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">{formatMoney(c.quoted)}</td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            {formatDate(c.lastSentAt)}{' '}
                            <span className="text-muted-foreground">· {formatAgo(c.daysSinceLast)}</span>
                          </td>
                          {customerTab === 'dormant' && (
                            <td className="py-1.5 pl-3 text-right whitespace-nowrap">
                              <ContactCell
                                contactedAt={contactedAtOf(c)}
                                now={now}
                                saving={savingContact === c.key}
                                onToggle={(contacted) => handleToggleContacted(c, contacted)}
                              />
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Section>

            {/* Sin respuesta */}
            <Section
              title={`Sin respuesta (${unanswered.length})`}
              subtitle={`Pendientes enviados hace más de ${UNANSWERED_AFTER_DAYS} días, del más viejo al más nuevo · ${periodLabel}`}
            >
              {unanswered.length === 0 ? (
                <EmptyRow text="No hay presupuestos sin respuesta en este período." />
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-xs text-muted-foreground border-b">
                          <th className="text-left font-medium py-2 pr-3">N°</th>
                          <th className="text-left font-medium py-2 px-3">Cliente</th>
                          {scope === 'all' && <th className="text-left font-medium py-2 px-3">Empresa</th>}
                          <th className="text-right font-medium py-2 px-3">Enviado</th>
                          <th className="text-right font-medium py-2 px-3">Monto</th>
                          <th className="py-2 pl-3" />
                        </tr>
                      </thead>
                      <tbody>
                        {visibleUnanswered.map((b) => (
                          <tr key={b.id} className="border-b last:border-0">
                            <td className="py-2.5 pr-3 font-medium text-slate-800 tabular-nums whitespace-nowrap">{b.number || '—'}</td>
                            <td className="py-2.5 px-3">{b.customerName || 'Sin cliente'}</td>
                            {scope === 'all' && (
                              <td className="py-2.5 px-3 whitespace-nowrap">{COMPANIES[b.companyId].name}</td>
                            )}
                            <td className="py-2.5 px-3 text-right whitespace-nowrap">
                              {formatDate(b.sentAt)}{' '}
                              <span className="text-muted-foreground">· {formatAgo(daysSince(b.sentAt, now))}</span>
                            </td>
                            <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">
                              {formatAmount(b.total, b.currency)}
                            </td>
                            <td className="py-1 pl-3 text-right">
                              {b.driveWebViewLink && (
                                <a
                                  href={b.driveWebViewLink}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title="Abrir archivo en Drive"
                                  className="inline-flex items-center justify-center w-7 h-7 align-middle rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                                >
                                  <ExternalLink className="h-4 w-4" />
                                </a>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {unanswered.length > UNANSWERED_PAGE && (
                    <div className="pt-3 text-center">
                      <Button variant="ghost" size="sm" className="rounded-xl" onClick={() => setShowAllUnanswered((v) => !v)}>
                        {showAllUnanswered ? 'Ver menos' : `Ver los ${unanswered.length}`}
                      </Button>
                    </div>
                  )}
                </>
              )}
            </Section>
          </>
        )}
      </div>
    </div>
  );
}

// Colores de estado (no de serie): siempre van con su etiqueta al lado.
const VALUE_PARTS = [
  { key: 'approvedAmount', label: 'Aprobado', color: '#15803d' },
  { key: 'rejectedAmount', label: 'Rechazado', color: '#b91c1c' },
  { key: 'unansweredAmount', label: 'Sin respuesta', color: '#b45309' },
  { key: 'waitingAmount', label: 'En espera', color: '#94a3b8' },
] as const;

const VALUE_CARD_CLASS =
  'group flex flex-col rounded-xl border p-3 text-left transition-colors hover:border-slate-400 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400';

function OpenHint({ children }: { children: React.ReactNode }) {
  return (
    <span className="mt-auto pt-3 inline-flex items-center gap-1 text-xs font-semibold text-slate-700 group-hover:text-slate-900">
      {children}
      <ChevronRight className="h-3.5 w-3.5" />
    </span>
  );
}

/**
 * Cuánto de lo presupuestado se aprobó, cuánto se rechazó y cuánto sigue
 * pendiente. Lo pendiente se parte en "sin respuesta" (ya pasó el plazo) y "en
 * espera" (todavía en plazo). Cada tarjeta abre su lista. Una barra por moneda:
 * pesos y dólares no se mezclan.
 */
function ValueSplit({ kpis, onOpen }: { kpis: DashboardKpis; onOpen: (kind: DetailKind) => void }) {
  const pendingAmount = sumMoney(kpis.unansweredAmount, kpis.waitingAmount);
  const currencies = (['ARS', 'USD'] as const).filter((c) => kpis.quoted[c] > 0);
  const main = currencies[0] ?? 'ARS';

  if (currencies.length === 0) {
    return <EmptyRow text="No hay importes presupuestados en este período." />;
  }

  const cards = [
    { kind: 'approved', label: 'Aprobado', color: '#15803d', count: kpis.approved, amount: kpis.approvedAmount, hint: 'Ver los aprobados' },
    { kind: 'rejected', label: 'Rechazado', color: '#b91c1c', count: kpis.rejected, amount: kpis.rejectedAmount, hint: 'Ver los rechazados y sus motivos' },
    { kind: 'pending', label: 'Pendiente', color: '#b45309', count: kpis.pending, amount: pendingAmount, hint: 'Ver los pendientes y sus notas' },
  ] as const;

  return (
    <div className="space-y-4">
      <div className="grid md:grid-cols-3 gap-3">
        {cards.map((card) => (
          <button key={card.kind} type="button" onClick={() => onOpen(card.kind)} className={VALUE_CARD_CLASS}>
            <div className="flex items-center gap-2 text-xs font-medium text-slate-600">
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: card.color }} />
              {card.label} · {card.count} presupuesto{card.count === 1 ? '' : 's'}
            </div>
            <div className="mt-1 text-xl font-bold text-slate-800 tabular-nums break-words">{formatMoney(card.amount)}</div>
            <div className="text-xs text-muted-foreground">
              {percentOf(card.amount[main], kpis.quoted[main])}% del valor presupuestado
            </div>
            {card.kind === 'pending' && (
              <div className="mt-2 pt-2 border-t text-xs space-y-1 w-full">
                <div className="flex justify-between gap-3">
                  <span className="text-slate-600">Sin respuesta, más de {UNANSWERED_AFTER_DAYS} días ({kpis.unanswered})</span>
                  <span className="tabular-nums font-medium text-slate-800 whitespace-nowrap">{formatMoney(kpis.unansweredAmount)}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-600">En espera, todavía en plazo ({kpis.pending - kpis.unanswered})</span>
                  <span className="tabular-nums font-medium text-slate-800 whitespace-nowrap">{formatMoney(kpis.waitingAmount)}</span>
                </div>
              </div>
            )}
            <OpenHint>{card.hint}</OpenHint>
          </button>
        ))}
      </div>

      {currencies.map((currency) => (
        <div key={currency} className="space-y-1.5">
          {currencies.length > 1 && (
            <div className="text-xs font-medium text-muted-foreground">{currency === 'USD' ? 'Dólares' : 'Pesos'}</div>
          )}
          <div className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full bg-slate-100">
            {VALUE_PARTS.map((part) => {
              const amount = kpis[part.key][currency];
              if (amount <= 0) return null;
              return (
                <div
                  key={part.key}
                  title={`${part.label}: ${formatAmount(amount, currency)}`}
                  style={{ width: `${(amount / kpis.quoted[currency]) * 100}%`, backgroundColor: part.color }}
                />
              );
            })}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
            {VALUE_PARTS.map((part) => (
              <span key={part.key} className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-sm" style={{ backgroundColor: part.color }} />
                {part.label} {percentOf(kpis[part.key][currency], kpis.quoted[currency])}% ·{' '}
                <span className="tabular-nums">{formatAmount(kpis[part.key][currency], currency)}</span>
              </span>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function ContactCell({
  contactedAt,
  now,
  saving,
  onToggle,
}: {
  contactedAt: string | null;
  now: Date;
  saving: boolean;
  onToggle: (contacted: boolean) => void;
}) {
  if (isRecentContact(contactedAt, now)) {
    return (
      <span className="inline-flex items-center gap-2 text-xs">
        <span className="inline-flex items-center gap-1 text-green-800">
          <CheckCircle2 className="h-3.5 w-3.5" />
          Contactado el {formatDate(contactedAt!)}
        </span>
        <Button variant="ghost" size="sm" className="h-7 px-2 rounded-lg" disabled={saving} onClick={() => onToggle(false)}>
          Deshacer
        </Button>
      </span>
    );
  }
  return (
    <Button variant="outline" size="sm" className="h-7 rounded-lg" disabled={saving} onClick={() => onToggle(true)}>
      {saving && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
      Marcar contactado
    </Button>
  );
}

function Section({
  title,
  subtitle,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="bg-white rounded-2xl border shadow-sm p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-slate-800">{title}</h2>
          {subtitle && <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

function EmptyRow({ text }: { text: string }) {
  return <p className="py-8 text-center text-sm text-muted-foreground">{text}</p>;
}

function Chip({
  active,
  accent,
  onClick,
  children,
}: {
  active: boolean;
  accent: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`px-3 py-1.5 rounded-full border text-sm font-medium transition-all ${
        active ? 'border-transparent text-white shadow-sm' : 'bg-transparent text-slate-600 border-slate-200 hover:border-slate-300'
      }`}
      style={active ? { backgroundColor: accent } : undefined}
    >
      {children}
    </button>
  );
}

function FilterGroup<T extends string>({
  label,
  value,
  onChange,
  options,
  accent,
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string }[];
  accent: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {options.map((o) => (
        <Chip key={o.value} active={value === o.value} accent={accent} onClick={() => onChange(o.value)}>
          {o.label}
        </Chip>
      ))}
    </div>
  );
}
