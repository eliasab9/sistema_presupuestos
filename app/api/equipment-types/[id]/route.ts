import { NextRequest, NextResponse } from 'next/server';
import { db, equipmentTypes } from '@/lib/db';
import { and, eq } from 'drizzle-orm';
import { createLogger } from '@/lib/logger';
import { companyIdFromQuery, companyIdRequired } from '@/lib/api/company-scope';

const log = createLogger('equipment-types');

/** DELETE /api/equipment-types/[id]?companyId=bemec|bamore */
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const companyId = companyIdFromQuery(req.url);
  if (!companyId) return companyIdRequired();

  const { id } = await params;
  try {
    await db
      .delete(equipmentTypes)
      .where(and(eq(equipmentTypes.id, id), eq(equipmentTypes.companyId, companyId)));
    log.info('Equipment type deleted', { id, companyId });
    return NextResponse.json({ success: true });
  } catch (error) {
    log.error('Failed to delete equipment type', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
