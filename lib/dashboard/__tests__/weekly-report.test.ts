import { describe, expect, it } from 'vitest';
import type { BudgetSummary } from '../stats';
import { weeklyReportRecipients } from '../send-weekly-report-recipients';
import { buildWeeklyReportData, buildWeeklyReportEmail, WEEKLY_REPORT_MAX_ROWS } from '../weekly-report';

const NOW = new Date('2026-12-28T11:00:00Z'); // lunes 8:00 en Argentina
const daysAgoIso = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();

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
    sentAt: daysAgoIso(daysAgo),
    customerName: 'Cliente',
    currency: 'ARS',
    total: 100,
    driveWebViewLink: null,
    note: '',
    seller: '',
    equipment: [],
    ...rest,
  };
}

describe('buildWeeklyReportData', () => {
  it('la semana cuenta los enviados y las decisiones de los últimos 7 días', () => {
    const data = buildWeeklyReportData(
      [
        budget({ daysAgo: 2, total: 300 }),
        budget({ daysAgo: 6, total: 200 }),
        budget({ daysAgo: 8 }), // enviado antes: no es de esta semana
        // Enviado hace un mes pero aprobado ayer: cuenta como aprobado de la semana.
        budget({ daysAgo: 30, status: 'approved', decidedAt: daysAgoIso(1), total: 900 }),
        budget({ daysAgo: 3, status: 'approved', decidedAt: null }), // sin fecha: no se puede atribuir
        budget({ daysAgo: 40, status: 'approved', decidedAt: daysAgoIso(20) }),
        budget({ daysAgo: 12, status: 'rejected', decidedAt: daysAgoIso(4) }),
      ],
      NOW
    );
    expect(data.sentThisWeek).toHaveLength(3);
    expect(data.quotedThisWeek.ARS).toBe(600);
    expect(data.approvedThisWeek).toHaveLength(1);
    expect(data.approvedAmountThisWeek.ARS).toBe(900);
    expect(data.rejectedThisWeek).toHaveLength(1);
  });

  it('sin respuesta y clientes para contactar salen de todo el historial', () => {
    const data = buildWeeklyReportData(
      [
        budget({ number: 'viejo', daysAgo: 60, total: 500 }),
        budget({ number: 'medio', daysAgo: 20, total: 100 }),
        budget({ number: 'reciente', daysAgo: 5 }),
        budget({ customerName: 'Dormido', daysAgo: 200, status: 'approved' }),
        budget({ customerName: 'Dormido', daysAgo: 150, status: 'approved' }),
      ],
      NOW
    );
    // Primero el que acaba de pasar el plazo.
    expect(data.unanswered.map((b) => b.number)).toEqual(['medio', 'viejo']);
    expect(data.unansweredAmount.ARS).toBe(600);
    expect(data.dormant.map((c) => c.name)).toEqual(['Dormido']);
  });
});

describe('buildWeeklyReportEmail', () => {
  it('arma asunto, texto y HTML con los datos', () => {
    const data = buildWeeklyReportData(
      [
        budget({ number: '1400', customerName: 'CEOSA', daysAgo: 20, total: 1500000, note: 'Llamar en enero' }),
        budget({ customerName: 'Dormido', daysAgo: 200, status: 'approved' }),
        budget({ customerName: 'Dormido', daysAgo: 150, status: 'approved' }),
      ],
      NOW
    );
    const email = buildWeeklyReportEmail('BEMEC', data, NOW, 'https://app.example');
    expect(email.subject).toBe('Resumen semanal de presupuestos · BEMEC · 28/12/2026');
    expect(email.text).toContain('SIN RESPUESTA: 1 presupuesto ($ 1.500.000)');
    expect(email.text).toContain('- N° 1400 · CEOSA · 08/12/2026 (hace 20 días) · $ 1.500.000');
    expect(email.text).toContain('Nota: Llamar en enero');
    expect(email.text).toContain('- Dormido · 2 presupuestos');
    expect(email.text).toContain('Dashboard: https://app.example');
    expect(email.html).toContain('CEOSA');
    expect(email.html).toContain('href="https://app.example"');
  });

  it('escapa el HTML de nombres y notas', () => {
    const data = buildWeeklyReportData(
      [budget({ customerName: 'Pérez & <Hijos>', daysAgo: 30, note: '<script>x</script>' })],
      NOW
    );
    const { html } = buildWeeklyReportEmail('BEMEC', data, NOW, 'https://app.example');
    expect(html).toContain('Pérez &amp; &lt;Hijos&gt;');
    expect(html).not.toContain('<script>');
  });

  it('corta las listas largas y avisa cuántos quedan', () => {
    const many = Array.from({ length: WEEKLY_REPORT_MAX_ROWS + 4 }, (_, i) => budget({ daysAgo: 20 + i }));
    const email = buildWeeklyReportEmail('BEMEC', buildWeeklyReportData(many, NOW), NOW, 'https://app.example');
    expect(email.text).toContain('…y 4 más en el dashboard.');
    expect(email.text.match(/^- N° /gm)).toHaveLength(WEEKLY_REPORT_MAX_ROWS);
  });

  it('sin nada que reportar lo dice, no deja las secciones vacías', () => {
    const email = buildWeeklyReportEmail('BAMORE S.R.L.', buildWeeklyReportData([], NOW), NOW, 'https://app.example');
    expect(email.text).toContain('No hay presupuestos sin respuesta.');
    expect(email.text).toContain('No hay clientes para contactar esta semana.');
    expect(email.text).toContain('Enviados: 0 ($ 0)');
  });
});

describe('weeklyReportRecipients', () => {
  it('usa la casilla de la empresa si no hay otra configurada', () => {
    expect(weeklyReportRecipients(undefined, 'caja@empresa.test')).toEqual(['caja@empresa.test']);
    expect(weeklyReportRecipients('  ,  ', 'caja@empresa.test')).toEqual(['caja@empresa.test']);
  });

  it('acepta varios destinatarios separados por coma', () => {
    expect(weeklyReportRecipients('a@x.test, b@x.test', 'caja@empresa.test')).toEqual(['a@x.test', 'b@x.test']);
  });
});

describe('clientes contactados en el resumen', () => {
  it('no vuelve a listar a los contactados hace poco', () => {
    const list = [
      budget({ customerName: 'Dormido', daysAgo: 200 }),
      budget({ customerName: 'Dormido', daysAgo: 150 }),
      budget({ customerName: 'Otro', daysAgo: 220 }),
      budget({ customerName: 'Otro', daysAgo: 170 }),
    ];
    expect(buildWeeklyReportData(list, NOW).dormant).toHaveLength(2);
    expect(buildWeeklyReportData(list, NOW, new Set(['dormido'])).dormant.map((c) => c.name)).toEqual(['Otro']);
  });
});
