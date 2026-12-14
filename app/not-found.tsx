import Link from 'next/link';

/**
 * 404. La app vive toda en `/` (la navegación es por `useState`, no por rutas),
 * así que acá se cae sólo quien escribe una URL a mano o abre un link viejo.
 * Volver a `/` no pierde nada: el borrador se recupera al montar.
 */
export default function NotFound() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 p-4">
      <div className="w-full max-w-sm bg-white rounded-2xl shadow-lg p-8 text-center">
        <h1 className="text-xl font-bold text-gray-900">Esta página no existe</h1>
        <p className="text-sm text-gray-600 mt-3">
          La dirección no corresponde a ninguna pantalla del sistema.
        </p>
        <Link
          href="/"
          className="inline-block mt-6 py-2 px-4 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg transition-colors"
        >
          Ir al sistema de presupuestos
        </Link>
      </div>
    </div>
  );
}
