// Qué equipos tiene un presupuesto, para los desgloses del dashboard. Lee los
// JSONB `all_sections` (reparación) e `items` (equipo nuevo) sin confiar en la
// forma: hay presupuestos viejos con datos incompletos.

import { EQUIPMENT_TYPE_LABELS, NEW_EQUIPMENT_TYPE_LABELS } from '@/types/budget';

export interface EquipmentInfo {
  /** Tipo de equipo, ya como texto visible. */
  label: string;
  /** Potencia en HP; `null` si no se cargó o no aplica (equipo nuevo). */
  power: number | null;
}

export const UNKNOWN_EQUIPMENT_LABEL = 'Sin tipo';

function labelFrom(labels: Record<string, string>, type: unknown, custom: unknown): string {
  if (typeof custom === 'string' && custom.trim()) return custom.trim();
  if (typeof type === 'string' && Object.hasOwn(labels, type)) return labels[type];
  return UNKNOWN_EQUIPMENT_LABEL;
}

export function extractEquipment(budgetType: string, allSections: unknown, items: unknown): EquipmentInfo[] {
  if (budgetType === 'equipo_nuevo') {
    if (!Array.isArray(items)) return [];
    // El texto libre de un "otro" es distinto en cada presupuesto: se agrupa
    // por el tipo, no por la descripción.
    return items.map((item) => ({
      label: labelFrom(NEW_EQUIPMENT_TYPE_LABELS, (item as Record<string, unknown> | null)?.type, null),
      power: null,
    }));
  }

  if (!Array.isArray(allSections)) return [];
  return allSections.map((section) => {
    const equipment = ((section as Record<string, unknown> | null)?.equipment ?? {}) as Record<string, unknown>;
    const power = Number(equipment.power);
    return {
      label: labelFrom(EQUIPMENT_TYPE_LABELS, equipment.type, equipment.customTypeLabel),
      power: Number.isFinite(power) && power > 0 ? power : null,
    };
  });
}
