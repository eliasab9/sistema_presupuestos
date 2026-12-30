-- Resultado de un presupuesto enviado: cuándo se aprobó o se rechazó y, si se
-- rechazó, por qué. El estado en sí sigue en "budgets"."status"; acá va lo que
-- lo acompaña.
--
-- Tabla aparte por el mismo motivo que "budget_notes": las rutas de
-- presupuestos seleccionan todas las columnas de "budgets", así que una columna
-- nueva sin migrar rompería el historial. Si esta tabla falta, el estado se
-- guarda igual y sólo se pierden la fecha y el motivo.
CREATE TABLE IF NOT EXISTS "budget_outcomes" (
  "budget_id"   uuid PRIMARY KEY REFERENCES "budgets"("id") ON DELETE CASCADE,
  "company_id"  text NOT NULL,
  "status"      text NOT NULL,
  "decided_at"  timestamp with time zone NOT NULL DEFAULT now(),
  "loss_reason" text
);
CREATE INDEX IF NOT EXISTS "budget_outcomes_company_id_idx" ON "budget_outcomes" ("company_id");
