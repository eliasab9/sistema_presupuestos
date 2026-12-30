import type { MoneyByCurrency } from '@/lib/dashboard/stats';

export function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit' });
}

export function formatAmount(n: number, currency: 'ARS' | 'USD'): string {
  const value = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 }).format(Math.round(n));
  return currency === 'USD' ? `US$ ${value}` : `$ ${value}`;
}

/** Pesos y dólares por separado: nunca se suman entre sí. */
export function formatMoney(m: MoneyByCurrency): string {
  const parts: string[] = [];
  if (m.ARS > 0 || m.USD === 0) parts.push(formatAmount(m.ARS, 'ARS'));
  if (m.USD > 0) parts.push(formatAmount(m.USD, 'USD'));
  return parts.join(' + ');
}

export function formatAgo(days: number): string {
  if (days === 0) return 'hoy';
  if (days === 1) return 'hace 1 día';
  if (days < 60) return `hace ${days} días`;
  const months = Math.floor(days / 30);
  return months < 24 ? `hace ${months} meses` : `hace ${Math.floor(days / 365)} años`;
}
