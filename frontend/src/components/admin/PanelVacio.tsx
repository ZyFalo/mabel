/**
 * El hueco donde iría una gráfica que no tiene datos, una sola forma en todo
 * el panel.
 *
 * Hasta el 2026-10-17 había cuatro: esta (doce usos en Métricas), el
 * `EmptyChart` del Resumen, el «Sin datos suficientes» de los tres envoltorios
 * de gráficas y un hueco en línea de Métricas (⑬, CON2-01b). Gana esta, que
 * es la que más pantallas usaban; del Resumen hereda el `titulo`.
 *
 * `altura` no es opcional a propósito: el hueco tiene que ocupar EXACTAMENTE
 * lo que ocuparía la gráfica. Si encoge, la página da un salto cuando los
 * datos llegan o dejan de llegar, y quien está leyendo pierde el sitio.
 *
 * El texto lo pone quien lo usa, y esa es la parte importante: explica POR
 * QUÉ está vacía —«nadie ha abierto una conversación en los últimos 30
 * días»— y no un «sin datos» que deja sin saber si es un fallo o es así.
 */
import type { ReactNode } from 'react'

interface PanelVacioProps {
  /** Los mismos píxeles que ocuparía la gráfica ausente. */
  altura: number
  /** Qué falta, en pocas palabras: «Todavía no hay conversaciones». */
  titulo?: string
  /** Por qué falta y, si se puede hacer algo, qué. */
  children: ReactNode
}

export default function PanelVacio({ altura, titulo, children }: PanelVacioProps) {
  return (
    <div
      className="flex flex-col items-center justify-center text-center leading-relaxed"
      style={{ height: altura, padding: '0 16px', gap: 6 }}
    >
      {titulo && (
        <p
          style={{
            margin: 0,
            fontSize: 'var(--text-sm)',
            fontWeight: 600,
            color: 'var(--ink-600)',
          }}
        >
          {titulo}
        </p>
      )}
      <span style={{ maxWidth: 380, fontSize: 12, color: 'var(--ink-500)' }}>{children}</span>
    </div>
  )
}
