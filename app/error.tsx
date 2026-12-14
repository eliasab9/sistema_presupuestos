'use client';

import { useEffect } from 'react';

/**
 * Error boundary de la aplicación.
 *
 * Sin esto, un throw en el render dejaba la pantalla **en blanco**: el
 * presupuesto en curso vive en memoria (`BudgetProvider` / `NewEquipmentProvider`
 * están montados dentro de `app/page.tsx`) y el usuario se quedaba sin nada en
 * pantalla y sin ninguna pista de qué hacer.
 *
 * `reset()` vuelve a montar la página, y con eso el provider de reparación
 * recupera el borrador de `localStorage` (se guarda solo, con 1 s de retardo).
 * El de equipo nuevo NO persiste nada: eso sí se pierde, y hay que decirlo.
 */
export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // El stack es lo único que queda para diagnosticar: no se descarta.
    console.error('[error boundary]', error);
  }, [error]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 p-4">
      <div className="w-full max-w-lg bg-white rounded-2xl shadow-lg p-8">
        <h1 className="text-xl font-bold text-gray-900">Algo se rompió</h1>
        <p className="text-sm text-gray-600 mt-3">
          El presupuesto de <strong>reparación</strong> se recupera solo: hay un borrador
          guardado en esta computadora con lo último que tocaste.
        </p>
        <p className="text-sm text-gray-600 mt-2">
          Si estabas cargando un <strong>equipo nuevo</strong>, ese no se guarda en borrador
          y vas a tener que cargarlo de nuevo. Anotá los precios antes de seguir.
        </p>

        <div className="flex flex-wrap gap-3 mt-6">
          <button
            onClick={reset}
            className="py-2 px-4 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg transition-colors"
          >
            Reintentar
          </button>
          <button
            onClick={() => window.location.reload()}
            className="py-2 px-4 border border-gray-300 hover:bg-gray-50 text-gray-700 text-sm font-medium rounded-lg transition-colors"
          >
            Recargar la página
          </button>
        </div>

        {/* Lo que hay que copiar y pegar para que el error se pueda rastrear. */}
        <div className="mt-6 pt-5 border-t border-gray-200">
          <p className="text-xs text-gray-500 mb-2">Si vuelve a pasar, pasá este detalle:</p>
          <pre className="text-xs text-gray-700 bg-gray-50 rounded-lg p-3 whitespace-pre-wrap break-words">
            {error.message || 'Error sin mensaje'}
            {error.digest ? `\n\ndigest: ${error.digest}` : ''}
          </pre>
        </div>
      </div>
    </div>
  );
}
