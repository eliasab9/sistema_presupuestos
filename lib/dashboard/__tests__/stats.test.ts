import { describe, expect, it } from 'vitest';
import {
  bottomCustomers,
  computeKpis,
  customerKey,
  customerStats,
  dormantCustomers,
  filterByPeriod,
  lossReasonStats,
  followUpState,
  monthlySeries,
  percentOf,
  sumMoney,
  topCustomers,
  unansweredBudgets,
  type BudgetSummary,
} from '../stats';

// Mediodía local: lejos de los bordes de día y de mes en cualquier huso.
const NOW = new Date(2026, 11, 30, 12, 0, 0);

let seq = 0;
function budget(over: Partial<BudgetSummary> & { daysAgo?: number }): BudgetSummary {
  const { daysAgo = 0, ...rest } = over;
  seq += 1;
  return {
    id: `b${seq}`,
    companyId: 'bemec',
    budgetType: 'reparacion',
    status: 'pending',
    decidedAt: null,
    lossReason: null,
    number: String(seq),
    sentAt: new Date(NOW.getTime() - daysAgo * 86_400_000).toISOString(),
    customerName: 'Cliente',
    currency: 'ARS',
    total: 100,
    driveWebViewLink: null,
    note: '',
    ...rest,
  };
}

describe('computeKpis', () => {
  it('cuenta enviados, aprobados, pendientes y sin respuesta', () => {
    const kpis = computeKpis(
      [
        budget({ status: 'approved', daysAgo: 40, total: 500 }),
        budget({ daysAgo: 3 }),
        budget({ daysAgo: 15 }), // justo en el límite: todavía no es "sin respuesta"
        budget({ daysAgo: 16 }),
      ],
      NOW
    );
    expect(kpis).toMatchObject({ sent: 4, approved: 1, pending: 3, unanswered: 1, approvalRate: 25 });
    expect(kpis.quoted).toEqual({ ARS: 800, USD: 0 });
    expect(kpis.approvedAmount).toEqual({ ARS: 500, USD: 0 });
    // Lo no aprobado: 100 fuera de plazo y 200 todavía en plazo.
    expect(kpis.unansweredAmount).toEqual({ ARS: 100, USD: 0 });
    expect(kpis.waitingAmount).toEqual({ ARS: 200, USD: 0 });
  });

  it('aprobado + sin respuesta + en espera suman lo presupuestado', () => {
    const kpis = computeKpis(
      [
        budget({ status: 'approved', total: 700 }),
        budget({ daysAgo: 30, total: 250 }),
        budget({ daysAgo: 1, total: 50 }),
        budget({ daysAgo: 40, total: 9, currency: 'USD' }),
      ],
      NOW
    );
    const notApproved = sumMoney(kpis.unansweredAmount, kpis.waitingAmount);
    expect(sumMoney(kpis.approvedAmount, notApproved)).toEqual(kpis.quoted);
    expect(notApproved).toEqual({ ARS: 300, USD: 9 });
    expect(percentOf(kpis.approvedAmount.ARS, kpis.quoted.ARS)).toBe(70);
    expect(percentOf(5, 0)).toBe(0);
  });

  it('no mezcla pesos con dólares', () => {
    const kpis = computeKpis(
      [budget({ total: 1000 }), budget({ total: 50, currency: 'USD', status: 'approved' })],
      NOW
    );
    expect(kpis.quoted).toEqual({ ARS: 1000, USD: 50 });
    expect(kpis.approvedAmount).toEqual({ ARS: 0, USD: 50 });
  });

  it('sin presupuestos la tasa es 0, no NaN', () => {
    expect(computeKpis([], NOW).approvalRate).toBe(0);
  });
});

describe('filterByPeriod', () => {
  const list = [
    budget({ sentAt: new Date(2026, 11, 2, 12).toISOString() }),
    budget({ sentAt: new Date(2026, 9, 15, 12).toISOString() }),
    budget({ sentAt: new Date(2026, 8, 29, 12).toISOString() }),
    budget({ sentAt: new Date(2025, 11, 31, 12).toISOString() }),
  ];
  it.each([
    ['month', 1],
    ['quarter', 2], // octubre, noviembre y diciembre
    ['year', 3],
    ['all', 4],
  ] as const)('%s → %i', (period, expected) => {
    expect(filterByPeriod(list, period, NOW)).toHaveLength(expected);
  });
});

describe('monthlySeries', () => {
  it('devuelve 12 meses, con los vacíos en cero, y termina en el mes actual', () => {
    const series = monthlySeries(
      [
        budget({ sentAt: new Date(2026, 11, 10, 12).toISOString(), status: 'approved' }),
        budget({ sentAt: new Date(2026, 11, 11, 12).toISOString() }),
        budget({ sentAt: new Date(2026, 0, 5, 12).toISOString() }),
        budget({ sentAt: new Date(2025, 11, 5, 12).toISOString() }), // fuera de la ventana
      ],
      NOW
    );
    expect(series).toHaveLength(12);
    expect(series[0]).toMatchObject({ key: '2026-01', label: 'ene 26', sent: 1, approved: 0 });
    expect(series[11]).toMatchObject({ key: '2026-12', label: 'dic 26', sent: 2, approved: 1 });
    expect(series.reduce((n, p) => n + p.sent, 0)).toBe(3);
  });
});

describe('clientes', () => {
  it('agrupa por nombre sin importar mayúsculas, acentos ni espacios', () => {
    expect(customerKey('  Cañería   SÁNCHEZ ')).toBe('caneria sanchez');
    const stats = customerStats(
      [
        budget({ customerName: 'Cencosud S.A.', daysAgo: 30, total: 10 }),
        budget({ customerName: 'CENCOSUD  s.a.', daysAgo: 2, total: 20, status: 'approved' }),
        budget({ customerName: '   ', daysAgo: 1 }), // sin cliente: no se atribuye a nadie
      ],
      NOW
    );
    expect(stats).toHaveLength(1);
    expect(stats[0]).toMatchObject({
      name: 'CENCOSUD  s.a.', // como se escribió en el más reciente
      count: 2,
      approved: 1,
      approvalRate: 50,
      daysSinceLast: 2,
    });
    expect(stats[0].quoted.ARS).toBe(30);
  });

  it('ordena los que más y los que menos', () => {
    const stats = customerStats(
      [
        budget({ customerName: 'A', daysAgo: 1 }),
        budget({ customerName: 'A', daysAgo: 2 }),
        budget({ customerName: 'A', daysAgo: 3 }),
        budget({ customerName: 'B', daysAgo: 50 }),
        budget({ customerName: 'C', daysAgo: 5 }),
      ],
      NOW
    );
    expect(topCustomers(stats).map((s) => s.name)).toEqual(['A', 'C', 'B']);
    // A igual cantidad, primero el que hace más que no recibe nada.
    expect(bottomCustomers(stats).map((s) => s.name)).toEqual(['B', 'C', 'A']);
    expect(topCustomers(stats, 1)).toHaveLength(1);
  });

  it('dormidos: 2 o más presupuestos y ninguno en más de 90 días', () => {
    const stats = customerStats(
      [
        budget({ customerName: 'Dormido', daysAgo: 200 }),
        budget({ customerName: 'Dormido', daysAgo: 120 }),
        budget({ customerName: 'Activo', daysAgo: 200 }),
        budget({ customerName: 'Activo', daysAgo: 10 }),
        budget({ customerName: 'Una vez', daysAgo: 400 }),
        budget({ customerName: 'Justo', daysAgo: 90 }),
        budget({ customerName: 'Justo', daysAgo: 300 }),
      ],
      NOW
    );
    expect(dormantCustomers(stats).map((s) => s.name)).toEqual(['Dormido']);
  });
});

describe('unansweredBudgets', () => {
  it('sólo pendientes fuera de plazo, del más viejo al más nuevo', () => {
    const list = [
      budget({ number: 'nuevo', daysAgo: 5 }),
      budget({ number: 'viejo', daysAgo: 60 }),
      budget({ number: 'aprobado', daysAgo: 80, status: 'approved' }),
      budget({ number: 'medio', daysAgo: 20 }),
    ];
    expect(unansweredBudgets(list, NOW).map((b) => b.number)).toEqual(['viejo', 'medio']);
  });
});

describe('followUpState', () => {
  it('aprobado, sin respuesta o en espera', () => {
    expect(followUpState(budget({ status: 'approved', daysAgo: 100 }), NOW)).toBe('approved');
    expect(followUpState(budget({ daysAgo: 16 }), NOW)).toBe('unanswered');
    expect(followUpState(budget({ daysAgo: 15 }), NOW)).toBe('waiting');
  });
});

describe('rechazados', () => {
  it('se cuentan aparte: ni aprobados, ni pendientes, ni sin respuesta', () => {
    const kpis = computeKpis(
      [
        budget({ status: 'approved', total: 400 }),
        budget({ status: 'rejected', daysAgo: 60, total: 300 }),
        budget({ daysAgo: 30, total: 200 }),
        budget({ daysAgo: 2, total: 100 }),
      ],
      NOW
    );
    expect(kpis).toMatchObject({ sent: 4, approved: 1, rejected: 1, pending: 2, unanswered: 1, approvalRate: 25 });
    expect(kpis.rejectedAmount.ARS).toBe(300);
    const parts = [kpis.approvedAmount, kpis.rejectedAmount, kpis.unansweredAmount, kpis.waitingAmount];
    expect(parts.reduce((t, m) => t + m.ARS, 0)).toBe(kpis.quoted.ARS);
    expect(followUpState(budget({ status: 'rejected', daysAgo: 60 }), NOW)).toBe('rejected');
    expect(unansweredBudgets([budget({ status: 'rejected', daysAgo: 60 })], NOW)).toHaveLength(0);
  });

  it('agrupa por motivo, del más frecuente al menos; sin motivo va aparte', () => {
    const stats = lossReasonStats([
      budget({ status: 'rejected', lossReason: 'price', total: 10 }),
      budget({ status: 'rejected', lossReason: 'price', total: 20 }),
      budget({ status: 'rejected', lossReason: 'delivery', total: 5 }),
      budget({ status: 'rejected', total: 7 }),
      budget({ status: 'approved', lossReason: 'price' }), // no está rechazado: no cuenta
    ]);
    expect(stats.map((s) => [s.reason, s.count, s.amount.ARS])).toEqual([
      ['price', 2, 30],
      [null, 1, 7],
      ['delivery', 1, 5],
    ]);
  });
});

describe('tiempo hasta la aprobación', () => {
  const sentDaysAgo = (daysAgo: number, decidedDaysAgo: number | null) =>
    budget({
      status: 'approved',
      daysAgo,
      decidedAt: decidedDaysAgo === null ? null : new Date(NOW.getTime() - decidedDaysAgo * 86_400_000).toISOString(),
    });

  it('promedia sólo los aprobados con fecha registrada', () => {
    const kpis = computeKpis([sentDaysAgo(20, 10), sentDaysAgo(30, 26), sentDaysAgo(90, null)], NOW);
    expect(kpis.avgDaysToApprove).toBe(7); // (10 + 4) / 2
  });

  it('sin fechas registradas no inventa un promedio', () => {
    expect(computeKpis([sentDaysAgo(90, null)], NOW).avgDaysToApprove).toBeNull();
    expect(computeKpis([], NOW).avgDaysToApprove).toBeNull();
  });
});
