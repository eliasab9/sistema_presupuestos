import { NextRequest, NextResponse } from 'next/server';
import { db, equipmentTypes } from '@/lib/db';
import { eq, and } from 'drizzle-orm';
import { createLogger } from '@/lib/logger';
import { z } from 'zod';
import { companyIdSchema, parseJsonBody } from '@/lib/api/validation';

const log = createLogger('equipment-types');

const equipmentTypeCreateSchema = z.object({
  companyId: companyIdSchema,
  budgetType: z.enum(['reparacion', 'equipo_nuevo']),
  label: z.string().trim().min(1, 'el nombre del tipo de equipo es obligatorio'),
});

/** GET /api/equipment-types?companyId=bemec&budgetType=reparacion */
export async function GET(req: NextRequest) {
  const companyId  = req.nextUrl.searchParams.get('companyId');
  const budgetType = req.nextUrl.searchParams.get('budgetType');
  if (!companyId || !budgetType) {
    return NextResponse.json({ error: 'companyId and budgetType are required' }, { status: 400 });
  }

  try {
    const rows = await db
      .select()
      .from(equipmentTypes)
      .where(and(eq(equipmentTypes.companyId, companyId), eq(equipmentTypes.budgetType, budgetType)));
    return NextResponse.json(rows);
  } catch (error) {
    log.error('Failed to fetch equipment types', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/** POST /api/equipment-types — create a custom equipment type */
export async function POST(req: NextRequest) {
  const parsed = await parseJsonBody(req, equipmentTypeCreateSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const { companyId, budgetType, label } = parsed.data;

    const [row] = await db
      .insert(equipmentTypes)
      .values({ companyId, budgetType, label })
      .returning();

    log.info('Equipment type created', { id: row.id, companyId, budgetType });
    return NextResponse.json(row, { status: 201 });
  } catch (error) {
    log.error('Failed to create equipment type', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
