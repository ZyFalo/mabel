import type { ScrollIndicatorState } from '../../hooks/useScrollIndicator'

/**
 * Barra de desplazamiento dibujada, para contenedores que ocultan la nativa.
 * Va dentro de un envoltorio con `position: relative` y hermano del
 * elemento que se desplaza — no dentro de él, o se desplazaría con el
 * contenido.
 *
 * Decorativa: el contenedor sigue siendo desplazable con rueda y teclado,
 * así que ocultar la barra del sistema no resta accesibilidad.
 */
export default function ScrollIndicator({ state }: { state: ScrollIndicatorState }) {
  return (
    <span
      aria-hidden
      className={`scroll-indicator${state.visible ? ' es-visible' : ''}`}
      style={{ height: state.height, transform: `translateY(${state.top}px)` }}
    />
  )
}
