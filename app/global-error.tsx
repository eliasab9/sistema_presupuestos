'use client';

import { useEffect } from 'react';

/**
 * Último recurso: se usa cuando el throw ocurre en el **root layout**, y ahí
 * `app/error.tsx` no corre.
 *
 * Reemplaza al layout entero, así que tiene que traer sus propios `<html>` y
 * `<body>`. Los estilos van **inline a propósito**: `globals.css` lo importa el
 * layout que acaba de fallar, así que las clases de Tailwind no están
 * garantizadas y esta pantalla no puede quedar sin formato.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[global error boundary]', error);
  }, [error]);

  return (
    <html lang="es">
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#f9fafb',
          fontFamily: 'system-ui, -apple-system, sans-serif',
          padding: 16,
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: 480,
            backgroundColor: '#fff',
            borderRadius: 16,
            boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)',
            padding: 32,
          }}
        >
          <h1 style={{ margin: 0, fontSize: 20, color: '#111827' }}>
            La aplicación no pudo cargar
          </h1>
          <p style={{ fontSize: 14, color: '#4b5563', marginTop: 12 }}>
            Falló antes de dibujar la pantalla. El borrador del presupuesto de reparación
            sigue guardado en esta computadora: no se perdió.
          </p>

          <div style={{ display: 'flex', gap: 12, marginTop: 24, flexWrap: 'wrap' }}>
            <button
              onClick={reset}
              style={{
                padding: '8px 16px',
                backgroundColor: '#2563eb',
                color: '#fff',
                fontSize: 14,
                fontWeight: 500,
                border: 'none',
                borderRadius: 8,
                cursor: 'pointer',
              }}
            >
              Reintentar
            </button>
            <button
              onClick={() => window.location.reload()}
              style={{
                padding: '8px 16px',
                backgroundColor: '#fff',
                color: '#374151',
                fontSize: 14,
                fontWeight: 500,
                border: '1px solid #d1d5db',
                borderRadius: 8,
                cursor: 'pointer',
              }}
            >
              Recargar la página
            </button>
          </div>

          <pre
            style={{
              fontSize: 12,
              color: '#374151',
              backgroundColor: '#f9fafb',
              borderRadius: 8,
              padding: 12,
              marginTop: 24,
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
            }}
          >
            {error.message || 'Error sin mensaje'}
            {error.digest ? `\n\ndigest: ${error.digest}` : ''}
          </pre>
        </div>
      </body>
    </html>
  );
}
