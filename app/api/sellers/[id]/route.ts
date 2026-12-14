import { NextRequest, NextResponse } from 'next/server';
import { db, sellers } from '@/lib/db';
import { and, eq } from 'drizzle-orm';
import { createLogger } from '@/lib/logger';
import { companyIdFromQuery, companyIdRequired } from '@/lib/api/company-scope';
import { parseJsonBody } from '@/lib/api/validation';
import { z } from 'zod';

const log = createLogger('sellers/[id]');

/**
 * Parcial: sólo se tocan los campos que vienen. `companyId` no está —
 * un vendedor no se muda de empresa, y la del WHERE sale de la query.
 */
const sellerUpdateSchema = z.object({
  name: z.string().min(1, 'el nombre del vendedor no puede quedar vacío').optional(),
  email: z.string().nullish(),
  phone: z.string().nullish(),
  active: z.boolean().optional(),
  signature: z.string().nullish(),
  signatureFileName: z.string().nullish(),
  signatureFileBase64: z.string().nullish(),
});

/**
 * PUT /api/sellers/:id?companyId=bemec|bamore
 * Update a seller (name, email, phone, active, signature).
 *
 * Cada empresa tiene sus propios vendedores, con el mismo nombre y todo
 * (Elías/Pablo/Natalia están duplicados). Sin la empresa en el WHERE, guardar
 * una firma podía pisar la del homónimo de la otra empresa.
 */
export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const companyId = companyIdFromQuery(req.url);
  if (!companyId) return companyIdRequired();

  const parsed = await parseJsonBody(req, sellerUpdateSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const { id } = await params;
    const { name, email, phone, active, signature, signatureFileName, signatureFileBase64 } = parsed.data;

    const [updated] = await db
      .update(sellers)
      .set({
        ...(name                !== undefined && { name }),
        ...(email               !== undefined && { email }),
        ...(phone               !== undefined && { phone }),
        ...(active              !== undefined && { active }),
        ...(signature           !== undefined && { signature }),
        ...(signatureFileName   !== undefined && { signatureFileName }),
        ...(signatureFileBase64 !== undefined && { signatureFileBase64 }),
        updatedAt: new Date(),
      })
      .where(and(eq(sellers.id, id), eq(sellers.companyId, companyId)))
      .returning();

    if (!updated) {
      return NextResponse.json({ error: 'Seller not found' }, { status: 404 });
    }

    log.info('Seller updated', { id });
    return NextResponse.json(updated);
  } catch (error) {
    log.error('Failed to update seller', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
