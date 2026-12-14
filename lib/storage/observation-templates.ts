// Observation templates stored in the database (synced across all machines).
// companyId is passed in at the call site from the active company context.

import type { CompanyId } from '@/types/budget';

export interface ObservationTemplate {
  id: string;
  name: string;
  content: string;
  companyId?: string | null;
  createdAt: string;
  updatedAt?: string;
}

/**
 * `companyId` obligatorio: la ruta responde 400 sin él. Era opcional y entonces
 * salían las plantillas de las dos empresas mezcladas.
 */
export async function getAllTemplates(companyId: CompanyId): Promise<ObservationTemplate[]> {
  const params = new URLSearchParams({ companyId });
  const res = await fetch(`/api/templates?${params}`);
  if (!res.ok) return [];
  return res.json();
}

export async function saveTemplate(
  name: string,
  content: string,
  companyId: CompanyId
): Promise<ObservationTemplate> {
  const res = await fetch('/api/templates', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, content, companyId }),
  });
  return res.json();
}

/**
 * La ruta filtra por id Y por empresa (las plantillas con `companyId` nulo son
 * compartidas), así que sin la empresa responde 400: es lo que evita borrar una
 * plantilla de la otra empresa.
 */
export async function deleteTemplate(id: string, companyId: CompanyId): Promise<boolean> {
  const res = await fetch(
    `/api/templates/${encodeURIComponent(id)}?companyId=${encodeURIComponent(companyId)}`,
    { method: 'DELETE' }
  );
  return res.ok;
}
