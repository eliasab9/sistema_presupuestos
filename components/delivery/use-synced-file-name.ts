'use client';

import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import { mergeAutoFileName } from '@/lib/delivery/file-builder';
import type { DeliverySettings } from '@/types/delivery';

/**
 * Mantiene al día el nombre del archivo sin borrar lo agregado a mano.
 *
 * Va aparte del autocompletado del correo: aquel corre con cualquier cambio de
 * equipos, contacto o responsable, y pisaba la sucursal escrita al final.
 * El nombre arranca de cero sólo con otro presupuesto, otra empresa u otro
 * cliente: lo agregado es de ese cliente y no tiene que pasar al siguiente.
 */
export function useSyncedFileName(
  budget: { id: string; companyId: string; customer: { name?: string } },
  autoName: string,
  setSettings: Dispatch<SetStateAction<DeliverySettings>>
) {
  const scope = JSON.stringify([
    budget.id,
    budget.companyId,
    (budget.customer.name ?? '').trim().toLowerCase(),
  ]);
  const previousRef = useRef<{ scope: string; autoName: string } | null>(null);

  useEffect(() => {
    const previous = previousRef.current;
    previousRef.current = { scope, autoName };
    setSettings(prev => ({
      ...prev,
      fileName:
        previous?.scope === scope
          ? mergeAutoFileName(prev.fileName, previous.autoName, autoName)
          : autoName,
    }));
  }, [scope, autoName, setSettings]);
}
