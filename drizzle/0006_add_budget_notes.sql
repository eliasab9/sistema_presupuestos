-- Nota de seguimiento de un presupuesto enviado: por qué no se aprobó, si sigue
-- pendiente, qué dijo el cliente. Se carga desde el dashboard.
--
-- Va en una tabla aparte (y no como columna de "budgets") a propósito: las
-- rutas de presupuestos hacen SELECT de todas las columnas del schema, así que
-- una columna nueva sin migrar rompería el historial entero. Con la tabla
-- aparte, si esta migración todavía no se aplicó sólo fallan las notas.
CREATE TABLE IF NOT EXISTS "budget_notes" (
  "budget_id"  uuid PRIMARY KEY REFERENCES "budgets"("id") ON DELETE CASCADE,
  "company_id" text NOT NULL,
  "note"       text NOT NULL,
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "budget_notes_company_id_idx" ON "budget_notes" ("company_id");
