import { NextResponse } from 'next/server';
import { COMPANIES, type CompanyId } from '@/types/budget';

/**
 * Lee `?companyId=` y lo valida contra las empresas que existen.
 *
 * Las rutas `[id]` lo necesitan para el WHERE. Antes filtraban sólo por id, y
 * con un id de la otra empresa leían, pisaban o borraban su fila igual: BEMEC
 * podía tocar datos de BAMORE. Las rutas de listado (`/api/budgets`,
 * `/api/customers`, …) siempre filtraron por empresa; las de un registro
 * suelto, no.
 *
 * La empresa NO se puede deducir de la sesión: hay una sola contraseña para
 * todo el sitio (`SITE_PASSWORD`) y la cookie no distingue empresa ni usuario.
 * Así que la manda el cliente y lo único que se puede hacer acá es validar que
 * sea una de las dos y usarla para no cruzar los datos.
 */
export function companyIdFromQuery(url: string): CompanyId | null {
  const value = new URL(url).searchParams.get('companyId');
  // `Object.hasOwn` y no `in`: con `in` cualquier clave del prototipo
  // ('toString', 'constructor') pasaría como empresa válida.
  return value && Object.hasOwn(COMPANIES, value) ? (value as CompanyId) : null;
}

/** 400 uniforme para cuando falta la empresa o no es una de las conocidas. */
export function companyIdRequired(): NextResponse {
  return NextResponse.json(
    {
      error: 'companyId is required',
      message: 'Falta la empresa en el pedido (?companyId=bemec|bamore).',
    },
    { status: 400 }
  );
}
