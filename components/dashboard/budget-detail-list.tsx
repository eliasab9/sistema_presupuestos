'use client';

import { useMemo, useState } from 'react';
import { ArrowLeft, CheckCircle2, ExternalLink, Loader2, Pencil, RotateCcw, Search, StickyNote, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { saveBudgetNote, updateBudgetStatusInDb } from '@/lib/storage/budgets-api';
import { setBudgetStatus } from '@/lib/storage/budgets';
import {
  computeKpis,
  customerKey,
  daysBetween,
  daysSince,
  followUpState,
  UNANSWERED_AFTER_DAYS,
  type BudgetSummary,
  type FollowUpState,
} from '@/lib/dashboard/stats';
import { COMPANIES, LOSS_REASONS, type BudgetStatus, type CompanyId, type LossReason } from '@/types/budget';
import { formatAgo, formatAmount, formatDate, formatMoney } from './format';

/** Cada sección lista los presupuestos de un estado. */
export type DetailKind = 'approved' | 'rejected' | 'pending';

/** Lo que cambia en un presupuesto desde estas listas. */
export type BudgetPatch = Partial<Pick<BudgetSummary, 'status' | 'note' | 'decidedAt' | 'lossReason'>>;
type StateFilter = 'all' | 'unanswered' | 'waiting';
type NoteFilter = 'all' | 'with' | 'without';

const NOTE_MAX_LENGTH = 2000; // igual que BUDGET_NOTE_MAX_LENGTH en la API
const PAGE_SIZE = 30;

const STATE_BADGE: Record<FollowUpState, { label: string; className: string }> = {
  approved: { label: 'Aprobado', className: 'bg-green-50 text-green-800 border-green-200' },
  rejected: { label: 'Rechazado', className: 'bg-red-50 text-red-800 border-red-200' },
  unanswered: { label: 'Sin respuesta', className: 'bg-amber-50 text-amber-800 border-amber-200' },
  waiting: { label: 'En espera', className: 'bg-slate-100 text-slate-700 border-slate-200' },
};

const DETAIL_TEXT: Record<DetailKind, { title: string; empty: string; notePlaceholder: string }> = {
  approved: {
    title: 'Presupuestos aprobados',
    empty: 'No hay presupuestos aprobados en este período.',
    notePlaceholder: 'Nota sobre este presupuesto…',
  },
  rejected: {
    title: 'Presupuestos rechazados',
    empty: 'No hay presupuestos rechazados en este período.',
    notePlaceholder: 'Detalle de por qué no se aprobó…',
  },
  pending: {
    title: 'Presupuestos pendientes',
    empty: 'No hay presupuestos pendientes en este período.',
    notePlaceholder: 'En qué quedó: si sigue pendiente, qué falta, cuándo volver a llamar…',
  },
};

const STATUS_DONE_TEXT: Record<BudgetStatus, string> = {
  approved: 'marcado como aprobado',
  rejected: 'marcado como rechazado',
  pending: 'vuelto a pendiente',
};

interface BudgetDetailListProps {
  kind: DetailKind;
  /** Presupuestos de la empresa y el período elegidos en el dashboard. */
  budgets: BudgetSummary[];
  now: Date;
  /** Si se están viendo las dos empresas: muestra a cuál pertenece cada uno. */
  showCompany: boolean;
  accent: string;
  periodLabel: string;
  onBack: () => void;
  onEdit?: (budgetId: string, budgetType: 'reparacion' | 'equipo_nuevo', companyId: CompanyId) => void;
  /** Refleja en el dashboard un cambio ya guardado en el servidor. */
  onPatch: (budget: BudgetSummary, patch: BudgetPatch) => void;
}

export function BudgetDetailList({
  kind,
  budgets,
  now,
  showCompany,
  accent,
  periodLabel,
  onBack,
  onEdit,
  onPatch,
}: BudgetDetailListProps) {
  const [stateFilter, setStateFilter] = useState<StateFilter>('all');
  const [noteFilter, setNoteFilter] = useState<NoteFilter>('all');
  const [search, setSearch] = useState('');
  const [visible, setVisible] = useState(PAGE_SIZE);

  const ofKind = useMemo(
    () => budgets.filter((b) => b.status === kind),
    [budgets, kind]
  );

  const filtered = useMemo(() => {
    const q = customerKey(search);
    const list = ofKind.filter((b) => {
      if (kind === 'pending' && stateFilter !== 'all' && followUpState(b, now) !== stateFilter) return false;
      if (noteFilter === 'with' && !b.note) return false;
      if (noteFilter === 'without' && b.note) return false;
      if (q && !customerKey(b.customerName).includes(q) && !b.number.toLowerCase().includes(q)) return false;
      return true;
    });
    // Pendientes: primero los que hace más que esperan. El resto: los más nuevos.
    return list.sort((a, b) =>
      kind === 'pending' ? a.sentAt.localeCompare(b.sentAt) : b.sentAt.localeCompare(a.sentAt)
    );
  }, [ofKind, kind, stateFilter, noteFilter, search, now]);

  const totals = useMemo(() => computeKpis(filtered, now), [filtered, now]);
  const unansweredCount = ofKind.filter((b) => followUpState(b, now) === 'unanswered').length;
  const title = DETAIL_TEXT[kind].title;

  const resetPage = () => setVisible(PAGE_SIZE);

  return (
    <section className="bg-white rounded-2xl border shadow-sm p-4 space-y-4">
      <div className="flex flex-wrap items-start gap-3">
        <Button variant="outline" size="sm" className="rounded-xl" onClick={onBack}>
          <ArrowLeft className="h-4 w-4 mr-1.5" />
          Volver al resumen
        </Button>
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-slate-800">
            {title} ({filtered.length})
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            {periodLabel} · {formatMoney(totals.quoted)} netos, sin IVA
            {kind === 'pending' && ' · Del que hace más que espera al más nuevo'}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {kind === 'pending' && (
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { value: 'all', label: `Todos (${ofKind.length})` },
                { value: 'unanswered', label: `Sin respuesta, más de ${UNANSWERED_AFTER_DAYS} días (${unansweredCount})` },
                { value: 'waiting', label: `En espera (${ofKind.length - unansweredCount})` },
              ] as const
            ).map((o) => (
              <FilterChip
                key={o.value}
                active={stateFilter === o.value}
                accent={accent}
                onClick={() => {
                  setStateFilter(o.value);
                  resetPage();
                }}
              >
                {o.label}
              </FilterChip>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { value: 'all', label: 'Con y sin nota' },
              { value: 'without', label: 'Sin nota' },
              { value: 'with', label: 'Con nota' },
            ] as const
          ).map((o) => (
            <FilterChip
              key={o.value}
              active={noteFilter === o.value}
              accent={accent}
              onClick={() => {
                setNoteFilter(o.value);
                resetPage();
              }}
            >
              {o.label}
            </FilterChip>
          ))}
        </div>
      </div>

      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
        <Input
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            resetPage();
          }}
          placeholder="Buscar por cliente o número…"
          className="pl-9 rounded-xl bg-slate-50 border-slate-200"
        />
      </div>

      {filtered.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          {ofKind.length === 0
            ? DETAIL_TEXT[kind].empty
            : 'Ningún presupuesto coincide con los filtros.'}
        </p>
      ) : (
        <ul className="space-y-3">
          {filtered.slice(0, visible).map((b) => (
            <BudgetRow
              key={b.id}
              budget={b}
              kind={kind}
              now={now}
              showCompany={showCompany}
              onEdit={onEdit}
              onPatch={onPatch}
            />
          ))}
        </ul>
      )}

      {filtered.length > visible && (
        <div className="text-center">
          <Button variant="ghost" size="sm" className="rounded-xl" onClick={() => setVisible((v) => v + PAGE_SIZE)}>
            Ver más ({filtered.length - visible} restantes)
          </Button>
        </div>
      )}
    </section>
  );
}

function BudgetRow({
  budget: b,
  kind,
  now,
  showCompany,
  onEdit,
  onPatch,
}: {
  budget: BudgetSummary;
  kind: DetailKind;
  now: Date;
  showCompany: boolean;
  onEdit?: BudgetDetailListProps['onEdit'];
  onPatch: BudgetDetailListProps['onPatch'];
}) {
  const [editingNote, setEditingNote] = useState(false);
  const [draft, setDraft] = useState(b.note);
  const [savingNote, setSavingNote] = useState(false);
  const [savingStatus, setSavingStatus] = useState(false);
  const [pickingReason, setPickingReason] = useState(false);

  const badge = STATE_BADGE[followUpState(b, now)];

  const startEditing = () => {
    setDraft(b.note);
    setEditingNote(true);
  };

  const handleSaveNote = async () => {
    const note = draft.trim();
    setSavingNote(true);
    try {
      await saveBudgetNote(b.id, b.companyId, note);
      onPatch(b, { note });
      setEditingNote(false);
      toast.success(note ? 'Nota guardada' : 'Nota borrada');
    } catch (e) {
      // El texto queda en el cuadro: no se pierde lo que se escribió.
      toast.error(e instanceof Error ? e.message : 'No se pudo guardar la nota');
    } finally {
      setSavingNote(false);
    }
  };

  /**
   * Cambia el estado. `lossReason` sólo aplica al rechazar; pasar el mismo
   * estado con otro motivo corrige el motivo y conserva la fecha.
   */
  const changeStatus = async (next: BudgetStatus, lossReason: LossReason | null = null) => {
    setSavingStatus(true);
    try {
      await updateBudgetStatusInDb(b.id, next, b.companyId, lossReason);
      setBudgetStatus(b.id, next); // copia local que usa "Estado de presupuestos"
      const sameStatus = next === b.status;
      onPatch(b, {
        status: next,
        lossReason: next === 'rejected' ? lossReason : null,
        decidedAt: next === 'pending' ? null : sameStatus ? b.decidedAt : new Date().toISOString(),
      });
      toast.success(
        sameStatus ? `Motivo del presupuesto ${b.number} actualizado` : `Presupuesto ${b.number} ${STATUS_DONE_TEXT[next]}`
      );
      // Si cambió de estado la fila deja esta lista; si no, sigue acá.
      if (sameStatus) {
        setSavingStatus(false);
        setPickingReason(false);
      }
    } catch (e) {
      console.error('No se pudo cambiar el estado:', e);
      toast.error('No se pudo cambiar el estado del presupuesto');
      setSavingStatus(false);
    }
  };

  const decidedDays = daysBetween(b.sentAt, b.decidedAt);

  return (
    <li className="rounded-xl border p-3 space-y-2.5">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-slate-800 tabular-nums">N° {b.number || '—'}</span>
            <span className={`text-xs font-medium px-2 py-0.5 rounded-full border ${badge.className}`}>{badge.label}</span>
            {showCompany && (
              <span className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                <span
                  className="w-2 h-2 rounded-full"
                  style={{ backgroundColor: COMPANIES[b.companyId].primaryColor }}
                />
                {COMPANIES[b.companyId].name}
              </span>
            )}
          </div>
          <div className="text-sm text-slate-800 mt-0.5">{b.customerName || 'Sin cliente'}</div>
          <div className="text-xs text-muted-foreground">
            {b.budgetType === 'equipo_nuevo' ? 'Equipo nuevo' : 'Reparación'} · Enviado el {formatDate(b.sentAt)} (
            {formatAgo(daysSince(b.sentAt, now))})
          </div>
          {b.status !== 'pending' && (
            <div className="text-xs text-slate-600 mt-0.5">
              {b.status === 'approved' ? 'Aprobado' : 'Rechazado'}
              {b.decidedAt
                ? ` el ${formatDate(b.decidedAt)}${
                    decidedDays === null ? '' : decidedDays === 0 ? ', el mismo día del envío' : `, a los ${decidedDays} día${decidedDays === 1 ? '' : 's'} del envío`
                  }`
                : ' (sin fecha registrada)'}
              {b.status === 'rejected' && (
                <> · Motivo: <span className="font-medium text-slate-800">{b.lossReason ? LOSS_REASONS[b.lossReason] : 'sin indicar'}</span></>
              )}
            </div>
          )}
        </div>
        <div className="text-right">
          <div className="text-base font-bold text-slate-800 tabular-nums whitespace-nowrap">
            {formatAmount(b.total, b.currency)}
          </div>
          <div className="text-xs text-muted-foreground">neto, sin IVA</div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {b.driveWebViewLink && (
          <Button asChild variant="outline" size="sm" className="rounded-xl">
            <a href={b.driveWebViewLink} target="_blank" rel="noopener noreferrer">
              <ExternalLink className="h-4 w-4 mr-1.5" />
              Ver en Drive
            </a>
          </Button>
        )}
        {onEdit && (
          <Button variant="outline" size="sm" className="rounded-xl" onClick={() => onEdit(b.id, b.budgetType, b.companyId)}>
            <Pencil className="h-4 w-4 mr-1.5" />
            Abrir presupuesto
          </Button>
        )}
        {b.status !== 'approved' && (
          <Button variant="outline" size="sm" className="rounded-xl" onClick={() => changeStatus('approved')} disabled={savingStatus}>
            <CheckCircle2 className="h-4 w-4 mr-1.5" />
            Marcar aprobado
          </Button>
        )}
        {b.status === 'pending' && (
          <Button variant="outline" size="sm" className="rounded-xl" onClick={() => setPickingReason((v) => !v)} disabled={savingStatus}>
            <XCircle className="h-4 w-4 mr-1.5" />
            Marcar rechazado
          </Button>
        )}
        {b.status === 'rejected' && (
          <Button variant="outline" size="sm" className="rounded-xl" onClick={() => setPickingReason((v) => !v)} disabled={savingStatus}>
            Cambiar motivo
          </Button>
        )}
        {b.status !== 'pending' && (
          <Button variant="outline" size="sm" className="rounded-xl" onClick={() => changeStatus('pending')} disabled={savingStatus}>
            <RotateCcw className="h-4 w-4 mr-1.5" />
            Volver a pendiente
          </Button>
        )}
        {savingStatus && <Loader2 className="h-4 w-4 animate-spin text-slate-500" />}
      </div>

      {pickingReason && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 space-y-2">
          <div className="text-xs font-medium text-slate-700">¿Por qué no se aprobó?</div>
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(LOSS_REASONS) as LossReason[]).map((reason) => (
              <Button
                key={reason}
                variant={b.lossReason === reason ? 'default' : 'outline'}
                size="sm"
                className="rounded-full h-8"
                disabled={savingStatus}
                onClick={() => changeStatus('rejected', reason)}
              >
                {LOSS_REASONS[reason]}
              </Button>
            ))}
            <Button variant="ghost" size="sm" className="rounded-full h-8" disabled={savingStatus} onClick={() => setPickingReason(false)}>
              Cancelar
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">El detalle lo podés dejar en la nota.</p>
        </div>
      )}

      {editingNote ? (
        <div className="space-y-2">
          <Textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={NOTE_MAX_LENGTH}
            rows={3}
            autoFocus
            aria-label={`Nota del presupuesto ${b.number}`}
            placeholder={DETAIL_TEXT[kind].notePlaceholder}
            className="rounded-xl text-sm"
          />
          <div className="flex items-center gap-2">
            <Button size="sm" className="rounded-xl" onClick={handleSaveNote} disabled={savingNote}>
              {savingNote && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}
              Guardar nota
            </Button>
            <Button variant="ghost" size="sm" className="rounded-xl" onClick={() => setEditingNote(false)} disabled={savingNote}>
              Cancelar
            </Button>
          </div>
        </div>
      ) : b.note ? (
        <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 flex items-start gap-2">
          <StickyNote className="h-4 w-4 mt-0.5 shrink-0 text-slate-500" />
          <p className="flex-1 min-w-0 text-sm text-slate-700 whitespace-pre-wrap break-words">{b.note}</p>
          <Button variant="ghost" size="sm" className="rounded-lg h-7 px-2 shrink-0" onClick={startEditing}>
            Editar
          </Button>
        </div>
      ) : (
        <Button variant="ghost" size="sm" className="rounded-xl text-slate-600 -ml-2" onClick={startEditing}>
          <StickyNote className="h-4 w-4 mr-1.5" />
          Agregar nota
        </Button>
      )}
    </li>
  );
}

function FilterChip({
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
