-- Marca "ya lo contacté" de un cliente, cargada desde el dashboard. Mientras la
-- marca es reciente, el cliente no vuelve a salir en "clientes para contactar"
-- del resumen semanal.
--
-- La clave es el nombre normalizado (minúsculas, sin acentos), igual que agrupa
-- el dashboard: los presupuestos no siempre están vinculados a una ficha.
-- Tabla aparte y tolerante, como budget_notes y budget_outcomes: si falta, sólo
-- deja de funcionar la marca.
CREATE TABLE IF NOT EXISTS "customer_contacts" (
  "company_id"   text NOT NULL,
  "customer_key" text NOT NULL,
  "contacted_at" timestamp with time zone NOT NULL DEFAULT now(),
  PRIMARY KEY ("company_id", "customer_key")
);
