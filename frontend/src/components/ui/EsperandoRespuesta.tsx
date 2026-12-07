import type { ReactNode } from 'react'
import { FALLBACK_NUMBERS } from '../sos/lineasDeRespaldo'

/**
 * Una espera con su aviso a la vista, para cuando el servidor no contesta y no
 * hay nada que enseñar mientras tanto (2026-12-07). La rueda sola parecía
 * colgada: el texto dice qué pasa y que se sigue intentando, a la vista y al
 * lector de pantalla (`role="status"`). La rueda es la de los guardianes.
 *
 * Debajo, las líneas de ayuda de respaldo (las mismas del panel SOS, del
 * archivo de la institución): esta espera puede durar lo que dure una caída, y
 * quien abre la aplicación en crisis tiene que poder llamar sin el servidor.
 */
export default function EsperandoRespuesta({
  texto,
  className = '',
  children,
}: {
  texto: string
  className?: string
  /** Una acción bajo el aviso, como «Cerrar sesión» donde no hay menú de la cuenta. */
  children?: ReactNode
}) {
  return (
    <div
      className={`flex flex-col items-center justify-center gap-3 px-6 text-center ${className}`}
    >
      <div
        aria-hidden
        className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin"
      />
      <p
        role="status"
        style={{ color: 'var(--ink-500)', fontSize: 'var(--text-sm)', maxWidth: 320 }}
      >
        {texto}
      </p>
      {children}
      <div style={{ marginTop: 'var(--space-4)', fontSize: 'var(--text-sm)' }}>
        <p style={{ color: 'var(--ink-700)', fontWeight: 600 }}>¿Necesitas ayuda ahora?</p>
        <ul style={{ listStyle: 'none', padding: 0, margin: 'var(--space-2) 0 0' }}>
          {FALLBACK_NUMBERS.map((linea) => (
            <li key={linea.number}>
              <a
                href={`tel:${linea.number}`}
                style={{ color: 'var(--danger-700)', textDecoration: 'underline' }}
              >
                {linea.name}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
