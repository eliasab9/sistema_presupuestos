import { NextResponse } from 'next/server';
import { z } from 'zod';
import { COMPANIES, type CompanyId } from '@/types/budget';

/**
 * Validación del cuerpo de los POST/PUT/PATCH.
 *
 * Antes las rutas desarmaban `await req.json()` directo y metían lo que viniera
 * en el INSERT. Eso dejaba pasar dos cosas:
 *   • un cuerpo que no es JSON → `.json()` tira y la ruta contesta 500;
 *   • campos con el tipo equivocado o una empresa inexistente → el error salta
 *     recién en Postgres (NOT NULL, tipo de columna) y también sale 500.
 * En los dos casos el cliente recibe "Internal server error" y en los logs
 * queda un stack de la base en vez de "faltó el nombre".
 */

/**
 * Las dos empresas como enum de Zod, derivado de `COMPANIES` para que agregar
 * una empresa no deje este schema desactualizado.
 */
export const companyIdSchema = z.enum(Object.keys(COMPANIES) as [CompanyId, ...CompanyId[]]);

export type ParsedBody<T> = { ok: true; data: T } | { ok: false; response: NextResponse };

/**
 * Lee y valida el cuerpo. El resultado es una unión discriminada para que el
 * call site corte con `if (!parsed.ok) return parsed.response;` y después use
 * `parsed.data` ya tipado.
 *
 * Los schemas son `strip` (el modo por defecto): las claves de más se descartan
 * en silencio, igual que hacía el destructuring. Importa para la migración de
 * clientes desde localStorage, que manda el registro completo (`id`,
 * `createdAt`, …) y hoy funciona justamente porque sobran campos.
 */
export async function parseJsonBody<S extends z.ZodTypeAny>(
  request: Request,
  schema: S
): Promise<ParsedBody<z.infer<S>>> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Invalid body', message: 'El cuerpo del pedido no es JSON válido.' },
        { status: 400 }
      ),
    };
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const details = parsed.error.issues.map(
      (i) => `${i.path.length ? i.path.join('.') : '(raíz)'}: ${i.message}`
    );
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: 'Invalid body',
          message: `Datos inválidos: ${details.join('; ')}`,
          details,
        },
        { status: 400 }
      ),
    };
  }

  return { ok: true, data: parsed.data };
}
