import { NextRequest, NextResponse } from 'next/server';
import { db, workItems } from '@/lib/db';
import { and, eq } from 'drizzle-orm';
import { createLogger } from '@/lib/logger';
import { companyIdFromQuery, companyIdRequired } from '@/lib/api/company-scope';

const log = createLogger('work-items');

/**
 * DELETE /api/work-items/[id]?companyId=bemec|bamore — delete a custom work item
 *
 * Los chips se siembran por empresa y por tipo de equipo, así que las dos
 * empresas tienen filas con la misma descripción: sin la empresa en el WHERE,
 * borrar un chip podía borrar el de la otra.
 */
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const companyId = companyIdFromQuery(req.url);
  if (!companyId) return companyIdRequired();

  const { id } = await params;
  try {
    await db.delete(workItems).where(and(eq(workItems.id, id), eq(workItems.companyId, companyId)));
    log.info('Work item deleted', { id, companyId });
    return NextResponse.json({ success: true });
  } catch (error) {
    log.error('Failed to delete work item', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
