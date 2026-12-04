'use client';

import { useEffect, useState } from 'react';
import { Label } from '@/components/ui/label';
import { Loader2 } from 'lucide-react';

export interface SellerFromApi {
  id: string;
  name: string;
  signature: string | null;
  signatureFileName: string | null;
  signatureFileBase64: string | null;
}

interface Props {
  companyId: string;
  responsable: string | undefined;
  onSelect: (seller: SellerFromApi) => void;
}

/**
 * Seller chip selector.
 * Selecting a chip loads the seller's signature + attachment into the budget meta.
 * The signature editor lives in the delivery panel (where the email is sent from).
 */
export function SellerPicker({ companyId, responsable, onSelect }: Props) {
  const [sellers, setSellers] = useState<SellerFromApi[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setLoading(true);
    fetch(`/api/sellers?companyId=${companyId}`)
      .then(r => r.json())
      .then((data: SellerFromApi[]) => setSellers(data))
      .catch(() => setSellers([]))
      .finally(() => setLoading(false));
  }, [companyId]);

  // Aplica el vendedor: el que coincide con `responsable` o el primero.
  //
  // Va en su propio efecto y depende de `responsable` a propósito. La firma no
  // se guarda en el presupuesto, se copia del vendedor acá, así que todo lo que
  // limpie el meta la borra: `resetBudget()` después de enviar dejaba el
  // presupuesto siguiente sin firma, y un presupuesto reabierto venía con el
  // nombre del responsable pero sin firma (la DB no la persiste). Con la carga
  // atada sólo a `companyId` el efecto no se repetía porque los chips siguen
  // montados — y encima se veían elegidos, porque sin `responsable` el estilo
  // cae en el primero.
  //
  // No cicla: `onSelect` deja `responsable` en el nombre del elegido, y con la
  // dependencia ya en ese valor el efecto no vuelve a correr.
  useEffect(() => {
    if (sellers.length === 0) return;
    onSelect(sellers.find(s => s.name === responsable) ?? sellers[0]);
  // onSelect se omite: cambia de identidad en cada render del padre.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sellers, responsable]);

  return (
    <div className="space-y-2">
      <Label className="flex items-center gap-1">
        Responsable
        {loading && <Loader2 className="h-3 w-3 animate-spin ml-1" />}
      </Label>
      <div className="flex flex-wrap gap-2">
        {sellers.map((seller) => {
          const isSelected = (responsable ?? sellers[0]?.name) === seller.name;
          return (
            <button
              key={seller.id}
              type="button"
              onClick={() => onSelect(seller)}
              className={`px-4 py-1.5 rounded-full text-sm font-medium border transition-all ${
                isSelected
                  ? 'bg-primary text-primary-foreground border-primary shadow-sm'
                  : 'bg-background text-muted-foreground border-border hover:border-primary/50 hover:text-foreground'
              }`}
            >
              {seller.name}
            </button>
          );
        })}
      </div>
    </div>
  );
}
