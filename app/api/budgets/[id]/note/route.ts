import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { budgets, budgetNotes } from '@/lib/db/schema';
import { and, eq } from 'drizzle-orm';
import { companyIdFromQuery, companyIdRequired } from '@/lib/api/company-scope';
import { parseJsonBody } from '@/lib/api/validation';
import { budgetNotePutSchema } from '../../schema';

/**
 * PUT /api/budgets/:id/note?companyId=bemec|bamore   { note: string }
 *
 * Guarda la nota de seguimiento del presupuesto (por qué no se aprobó, si sigue
 * pendiente). Una nota vacía la borra. Como el resto de las rutas `[id]`, sólo
 * toca presupuestos de la empresa indicada.
 */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const companyId = companyIdFromQuery(request.url);
  if (!companyId) return companyIdRequired();

  const parsed = await parseJsonBody(request, budgetNotePutSchema);
  if (!parsed.ok) return parsed.response;
  const { note } = parsed.data;

  const { id } = await params;
  const [budget] = await db
    .select({ id: budgets.id })
    .from(budgets)
    .where(and(eq(budgets.id, id), eq(budgets.companyId, companyId)));
  if (!budget) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  try {
    if (note === '') {
      await db
        .delete(budgetNotes)
        .where(and(eq(budgetNotes.budgetId, id), eq(budgetNotes.companyId, companyId)));
    } else {
      await db
        .insert(budgetNotes)
        .values({ budgetId: id, companyId, note })
        .onConflictDoUpdate({
          target: budgetNotes.budgetId,
          set: { note, updatedAt: new Date() },
        });
    }
  } catch (e) {
    // Lo más probable: la tabla no existe porque falta aplicar la migración.
    console.error('No se pudo guardar la nota del presupuesto:', e);
    return NextResponse.json(
      {
        error: 'notes_unavailable',
        message: 'No se pudo guardar la nota. Falta aplicar la migración 0006 (tabla budget_notes).',
      },
      { status: 503 }
    );
  }

  return NextResponse.json({ id, note });
}
