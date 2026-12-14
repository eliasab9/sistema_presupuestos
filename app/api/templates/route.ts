import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { templates } from '@/lib/db/schema';
import { eq, or, isNull, asc } from 'drizzle-orm';
import { z } from 'zod';
import { companyIdFromQuery, companyIdRequired } from '@/lib/api/company-scope';
import { companyIdSchema, parseJsonBody } from '@/lib/api/validation';

const templateCreateSchema = z.object({
  name: z.string().min(1, 'el nombre de la plantilla es obligatorio'),
  content: z.string().min(1, 'la plantilla no puede quedar vacía'),
  // NULL = plantilla compartida por las dos empresas (legacy).
  companyId: companyIdSchema.nullish(),
});

/**
 * La empresa es **obligatoria**. Antes, sin `?companyId=` el WHERE quedaba en
 * `undefined` y salían las plantillas de las DOS empresas. `companyId` nulo
 * sigue siendo "plantilla compartida/legacy" y entra en las dos.
 */
export async function GET(request: Request) {
  const companyId = companyIdFromQuery(request.url);
  if (!companyId) return companyIdRequired();

  const rows = await db
    .select()
    .from(templates)
    .where(or(eq(templates.companyId, companyId), isNull(templates.companyId)))
    .orderBy(asc(templates.name));

  return NextResponse.json(rows);
}

export async function POST(request: Request) {
  const parsed = await parseJsonBody(request, templateCreateSchema);
  if (!parsed.ok) return parsed.response;

  const { name, content, companyId } = parsed.data;

  const [template] = await db
    .insert(templates)
    .values({ name, content, companyId })
    .returning();

  return NextResponse.json(template, { status: 201 });
}
