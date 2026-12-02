-- Si el presupuesto de equipo nuevo muestra la línea SUBTOTAL.
-- Sólo aplica a 'equipo_nuevo': una reparación siempre imprime su subtotal.
--
-- Nullable a propósito: NULL son los presupuestos anteriores a esta columna y
-- los de reparación, y en los dos casos se interpreta como `true`. Ojo que la
-- intención "ocultar el total" es `false`, así que hay que distinguirlo de NULL
-- con `?? true` y no con un `||`.
ALTER TABLE "budgets" ADD COLUMN IF NOT EXISTS "show_total" boolean;
