import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { templates } from '@/lib/db/schema';
import { and, eq, isNull, or } from 'drizzle-orm';
import { companyIdFromQuery, companyIdRequired } from '@/lib/api/company-scope';

/**
 * DELETE /api/templates/:id?companyId=bemec|bamore
 *
 * Igual que en la lista, `company_id` NULL es una plantilla compartida y la
 * pueden borrar las dos empresas. Las ancladas a la otra empresa, no.
 */
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const companyId = companyIdFromQuery(req.url);
  if (!companyId) return companyIdRequired();

  const { id } = await params;
  await db
    .delete(templates)
    .where(
      and(
        eq(templates.id, id),
        or(eq(templates.companyId, companyId), isNull(templates.companyId))
      )
    );
  return NextResponse.json({ success: true });
}
