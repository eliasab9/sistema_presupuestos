// Total de un presupuesto de reparación sumando TODOS sus equipos.
//
// `budgets.total_final` no sirve para eso: el editor lo calcula sobre el equipo
// activo (los arrays planos del formulario), así que en un presupuesto con
// varios equipos guarda el importe de uno solo. El documento que recibe el
// cliente sí suma todas las secciones (`grandTotal` en budget-preview.tsx y en
// templates/repair.ts); esto hace la misma cuenta a partir de `all_sections`.

function sumField(items: unknown, field: string): number {
  if (!Array.isArray(items)) return 0;
  let total = 0;
  for (const item of items) {
    const value = Number((item as Record<string, unknown> | null)?.[field]);
    if (Number.isFinite(value)) total += value;
  }
  return total;
}

/** Importe en pesos de una sección: mano de obra + rodamientos + repuestos + mecanizados. */
export function repairSectionTotal(section: unknown): number {
  if (!section || typeof section !== 'object') return 0;
  const s = section as Record<string, unknown>;
  return (
    sumField(s.labor, 'priceARS') +
    sumField(s.bearings, 'subtotalARS') +
    sumField(s.spareParts, 'subtotalARS') +
    sumField(s.machining, 'subtotalARS')
  );
}

/**
 * Total en pesos del presupuesto completo.
 *
 * `storedTotal` es lo que quedó en `total_final`: el importe del equipo que
 * estaba abierto en el editor al enviar. `allSections` viene de un JSONB, por
 * eso se lee sin confiar en la forma.
 *
 *  • Sin secciones guardadas (presupuestos viejos que sólo conservan la
 *    cabecera) → el total registrado.
 *  • Alguna sección vale lo mismo que `storedTotal` → las secciones están al
 *    día y el total es la suma de todas.
 *  • Ninguna coincide → la copia del equipo abierto quedó vieja (pasaba antes
 *    de que todas las salidas llamaran a `withSyncedSections`). Su importe real
 *    es `storedTotal`, así que se cambia la copia vieja por ese valor. Cuál es
 *    la copia vieja no quedó guardado; se toma una sección en cero si la hay
 *    (equipo recién agregado) y si no la de importe más parecido (una versión
 *    anterior del mismo equipo). En ese último caso el total es una estimación.
 */
export function repairBudgetTotal(allSections: unknown, storedTotal: number): number {
  const stored = Number.isFinite(storedTotal) && storedTotal > 0 ? storedTotal : 0;
  if (!Array.isArray(allSections) || allSections.length === 0) return stored;

  const totals = allSections.map(repairSectionTotal);
  const sum = totals.reduce((a, b) => a + b, 0);
  if (stored === 0 || totals.some((t) => Math.abs(t - stored) <= 1)) return sum;

  let staleIdx = totals.lastIndexOf(0);
  if (staleIdx === -1) {
    staleIdx = 0;
    for (let i = 1; i < totals.length; i++) {
      if (Math.abs(totals[i] - stored) < Math.abs(totals[staleIdx] - stored)) staleIdx = i;
    }
  }
  return sum - totals[staleIdx] + stored;
}
