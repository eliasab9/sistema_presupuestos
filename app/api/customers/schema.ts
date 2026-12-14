import { z } from 'zod';
import { companyIdSchema } from '@/lib/api/validation';

/**
 * Cuerpo de alta de un cliente. Lo comparten `POST /api/customers` y
 * `PUT /api/customers/:id`, así que vive acá y no dentro de una ruta.
 *
 * El email va como texto libre a propósito: es un campo que el vendedor copia
 * y pega, y en la ficha conviven direcciones incompletas y dos destinatarios
 * separados por coma. Validarlo con `.email()` haría fallar fichas que hoy se
 * guardan bien, y el envío del correo ya valida por su cuenta.
 */
export const customerBodySchema = z.object({
  name: z.string().min(1, 'el nombre del cliente es obligatorio'),
  attention: z.string().nullish(),
  // El '' sale de fichas viejas guardadas antes del selector Sr./Sra.: se
  // normaliza a null (sin tratamiento) en vez de rechazar la ficha entera.
  attentionTitle: z.preprocess(
    (v) => (v === '' ? null : v),
    z.enum(['sr', 'sra']).nullish()
  ),
  email: z.string().nullish(),
  phone: z.string().nullish(),
  cuit: z.string().nullish(),
  address: z.string().nullish(),
  locality: z.string().nullish(),
  province: z.string().nullish(),
  notes: z.string().nullish(),
  // NULL = cliente compartido por las dos empresas (legacy).
  companyId: companyIdSchema.nullish(),
});

/**
 * El PUT es parcial: Drizzle saltea las claves `undefined` del SET, así que un
 * campo ausente queda como estaba. Mandar `name: ''` sigue siendo un error.
 */
export const customerUpdateSchema = customerBodySchema.partial();
