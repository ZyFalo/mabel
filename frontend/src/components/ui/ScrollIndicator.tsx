import type { EstadoIndicador } from '../../hooks/useScrollIndicator'

/**
 * Barra de desplazamiento dibujada, para contenedores que ocultan la nativa.
 * Va dentro de un envoltorio con `position: relative` y hermano del
 * elemento que se desplaza — no dentro de él, o se desplazaría con el
 * contenido.
 *
 * Decorativa: el contenedor sigue siendo desplazable con rueda y teclado,
 * así que ocultar la barra del sistema no resta accesibilidad.
 */
export default function ScrollIndicator({ estado }: { estado: EstadoIndicador }) {
  return (
    <span
      aria-hidden
      className={`scroll-indicator${estado.visible ? ' es-visible' : ''}`}
      style={{ height: estado.alto, transform: `translateY(${estado.top}px)` }}
    />
  )
}
