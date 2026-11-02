/**
 * Las pestañas del panel, con el teclado de unas pestañas de verdad.
 *
 * Métricas y el conmutador de vista de la cola declaraban `role="tablist"` y
 * `role="tab"` sin ninguna de las teclas que ese rol promete: cada pestaña era
 * una parada del tabulador y las flechas no hacían nada. Aquí, como manda el
 * patrón de WAI-ARIA:
 *
 * - solo la pestaña activa está en el orden del tabulador (`tabIndex` 0; las
 *   demás, -1), así que el tabulador salta del grupo entero al contenido;
 * - las flechas izquierda y derecha mueven la selección, dando la vuelta, e
 *   Inicio y Fin van a la primera y a la última; el foco las sigue;
 * - cada pestaña apunta a su panel (`aria-controls`) y el panel se nombra por
 *   su pestaña (`PanelDePestana`).
 *
 * La selección sigue al foco (activación automática): el contenido de cada
 * pestaña es una consulta corta, y elegir con las flechas sin tener que pulsar
 * Enter es lo que espera quien ya conoce el patrón.
 *
 * Los estilos, en `panel.css` (`.pestanas-del-panel`): en el móvil son una
 * rejilla de celdas iguales y no dos filas desiguales.
 */
import { useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'

export interface Pestana<K extends string> {
  clave: K
  etiqueta: string
}

interface PestanasProps<K extends string> {
  pestanas: Pestana<K>[]
  activa: K
  alCambiar: (clave: K) => void
  /** El nombre del grupo, para el lector de pantalla: «Secciones de métricas». */
  nombre: string
  /** Prefijo de los identificadores de cada pestaña y de su panel. */
  idBase: string
  /** `suave`: la activa en gris, para un conmutador secundario (la cola). */
  variante?: 'marca' | 'suave'
}

export function Pestanas<K extends string>({
  pestanas,
  activa,
  alCambiar,
  nombre,
  idBase,
  variante = 'marca',
}: PestanasProps<K>) {
  const botones = useRef<Array<HTMLButtonElement | null>>([])

  function mover(e: KeyboardEvent<HTMLButtonElement>, indice: number) {
    const ultimo = pestanas.length - 1
    let siguiente: number | null = null
    if (e.key === 'ArrowRight') siguiente = indice === ultimo ? 0 : indice + 1
    else if (e.key === 'ArrowLeft') siguiente = indice === 0 ? ultimo : indice - 1
    else if (e.key === 'Home') siguiente = 0
    else if (e.key === 'End') siguiente = ultimo
    if (siguiente == null) return
    e.preventDefault()
    alCambiar(pestanas[siguiente].clave)
    botones.current[siguiente]?.focus()
  }

  // Las columnas de la rejilla del móvil (`panel.css`): filas iguales. Con
  // cuatro, dos y dos; con tres o más de cuatro, de tres en tres.
  const columnasEnElMovil = pestanas.length === 4 ? 2 : Math.min(pestanas.length, 3)

  return (
    <div
      role="tablist"
      aria-label={nombre}
      className={`pestanas-del-panel${variante === 'suave' ? ' pestanas-del-panel--suaves' : ''}`}
      style={{ '--pestanas-columnas': columnasEnElMovil } as CSSProperties}
    >
      {pestanas.map((p, i) => {
        const esActiva = p.clave === activa
        return (
          <button
            key={p.clave}
            ref={(el) => {
              botones.current[i] = el
            }}
            type="button"
            role="tab"
            id={`${idBase}-pestana-${p.clave}`}
            aria-selected={esActiva}
            // Solo la activa: el panel de las demás no está pintado, y una
            // referencia a un identificador que no existe la marca axe
            // (`aria-valid-attr-value`).
            aria-controls={esActiva ? `${idBase}-panel-${p.clave}` : undefined}
            tabIndex={esActiva ? 0 : -1}
            className="pestanas-del-panel__pestana"
            onClick={() => alCambiar(p.clave)}
            onKeyDown={(e) => mover(e, i)}
          >
            {p.etiqueta}
          </button>
        )
      })}
    </div>
  )
}

interface PanelDePestanaProps {
  idBase: string
  clave: string
  children: ReactNode
}

/** El contenido de la pestaña activa, nombrado por ella. */
export function PanelDePestana({ idBase, clave, children }: PanelDePestanaProps) {
  return (
    <div
      role="tabpanel"
      id={`${idBase}-panel-${clave}`}
      aria-labelledby={`${idBase}-pestana-${clave}`}
    >
      {children}
    </div>
  )
}
