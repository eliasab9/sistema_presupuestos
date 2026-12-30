import { z } from 'zod';
import { companyIdSchema } from '@/lib/api/validation';
import { LOSS_REASONS, type LossReason } from '@/types/budget';

/**
 * Cuerpos de `POST /api/budgets` y `PATCH /api/budgets/:id`. Están juntos acá
 * porque comparten el enum de estado y el formato de fecha.
 */

/** 'draft' no lo manda el cliente, pero es el default de la columna. */
const budgetStatusSchema = z.enum(['draft', 'pending', 'approved', 'rejected']);

const lossReasonSchema = z.enum(Object.keys(LOSS_REASONS) as [LossReason, ...LossReason[]]);

/**
 * Cualquier cosa que `Date` sepa interpretar. Sin esto, un `sentAt` basura
 * llega como Invalid Date al INSERT y la ruta contesta 500.
 */
const isoDateString = z
  .string()
  .refine((s) => !Number.isNaN(Date.parse(s)), 'no es una fecha válida');

/**
 * Del presupuesto se validan la identidad y los enums; el resto del cuerpo pasa
 * tal cual (`passthrough`) porque `clientBudgetToRow` ya normaliza campo por
 * campo lo que entra a cada columna.
 */
export const budgetPostSchema = z
  .object({
    /**
     * El id lo genera el cliente (`crypto.randomUUID()`) y es el target del
     * upsert: sin id, `onConflictDoUpdate` no encuentra conflicto nunca y cada
     * reenvío del mismo presupuesto dejaría una fila nueva.
     */
    id: z.string().uuid('el id del presupuesto tiene que ser un UUID'),
    /** NOT NULL en la base y es lo único que separa a las dos empresas. */
    companyId: companyIdSchema,
    budgetType: z.enum(['reparacion', 'equipo_nuevo']).optional(),
    status: budgetStatusSchema.optional(),
    sentAt: isoDateString.optional(),
    // Van a columnas jsonb: si llegara un string se guardaría un string, y el
    // presupuesto reventaría recién al reabrirlo.
    allSections: z.array(z.unknown()).optional(),
    items: z.array(z.unknown()).optional(),
    taxes: z.array(z.unknown()).optional(),
    showTotal: z.boolean().optional(),
  })
  .passthrough();

export type BudgetPostBody = z.infer<typeof budgetPostSchema>;

/**
 * PATCH parcial: hoy lo usa el historial para cambiar el estado, y queda
 * preparado para colgar los datos del archivo de Drive. El schema ES la
 * whitelist — lo que no está acá no se toca, y las claves de más se descartan.
 */
export const budgetPatchSchema = z.object({
  status: budgetStatusSchema.optional(),
  /** Sólo tiene sentido junto con `status: 'rejected'`; no es una columna de budgets. */
  lossReason: lossReasonSchema.nullish(),
  sentAt: isoDateString.nullish(),
  driveFileId: z.string().nullish(),
  driveWebViewLink: z.string().nullish(),
  fileName: z.string().nullish(),
  fileFormat: z.enum(['pdf', 'docx']).nullish(),
});

/** Largo máximo de la nota de seguimiento. */
export const BUDGET_NOTE_MAX_LENGTH = 2000;

/** Cuerpo de `PUT /api/budgets/:id/note`. Una nota vacía la borra. */
export const budgetNotePutSchema = z.object({
  note: z.string().trim().max(BUDGET_NOTE_MAX_LENGTH, `máximo ${BUDGET_NOTE_MAX_LENGTH} caracteres`),
});
