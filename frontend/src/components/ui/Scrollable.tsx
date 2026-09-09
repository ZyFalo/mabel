import { useEffect, useLayoutEffect, useRef } from 'react'
import type { CSSProperties, ReactNode, RefObject, UIEvent } from 'react'
import useScrollIndicator from '../../hooks/useScrollIndicator'
import ScrollIndicator from './ScrollIndicator'

/**
 * Contenedor con barra de desplazamiento propia.
 *
 * Reúne las cuatro piezas que antes había que repetir a mano en cada
 * sitio —envoltorio posicionado, hook, gestos que despiertan la barra e
 * indicador— porque olvidar cualquiera de ellas no rompe nada: solo deja
 * la barra gris del sistema, que es justo lo que se quería quitar.
 *
 * Por qué no se usa la nativa: Chrome abandona el modo overlay —el que se
 * auto-oculta— en cuanto se toca su aspecto, y en Windows y Linux la
 * barra se ve siempre. Y en macOS el ajuste «Mostrar barras de
 * desplazamiento: siempre» la deja fija aunque el navegador no la toque.
 *
 * El indicador es hermano del elemento que desplaza, nunca hijo: dentro
 * se desplazaría junto con el contenido.
 */

interface Props {
  children: ReactNode
  /**
   * Ref al elemento que desplaza, para quien necesite conducirlo — el
   * hilo del chat sigue a la respuesta, la transcripción sigue a la voz.
   * Si no se pasa, el componente usa uno propio.
   */
  scrollerRef?: RefObject<HTMLDivElement | null>
  className?: string
  style?: CSSProperties
  wrapperClassName?: string
  wrapperStyle?: CSSProperties
  onScroll?: (event: UIEvent<HTMLDivElement>) => void
  /**
   * Gestos propios de quien usa el componente. Se añaden a los que el
   * componente ya necesita para despertar la barra, no los sustituyen.
   */
  onWheel?: () => void
  onTouchMove?: () => void
  onKeyDown?: () => void
  /**
   * Oculta el indicador aunque haya recorrido. Para contenedores que se
   * pliegan sin desmontarse, como la lista de sesiones del sidebar: su
   * opacidad se anima a cero y una barra que siguiera dibujándose
   * asomaría sobre el panel plegado.
   */
  indicadorOculto?: boolean
  /** Atributos del elemento que desplaza, que es el que anuncia el rol. */
  role?: string
  ariaLabel?: string
  ariaRelevant?: 'additions' | 'additions text' | 'all' | 'removals' | 'text'
}

export default function Scrollable({
  children,
  scrollerRef,
  className = '',
  style,
  wrapperClassName = '',
  wrapperStyle,
  onScroll,
  onWheel,
  onTouchMove,
  onKeyDown,
  indicadorOculto = false,
  role,
  ariaLabel,
  ariaRelevant,
}: Props) {
  const propio = useRef<HTMLDivElement>(null)
  const ref = scrollerRef ?? propio
  const { indicador, marcarManual, actualizar } = useScrollIndicator(ref)

  // Tras cada render: el contenido pudo crecer o encogerse y el tamaño de
  // la barra depende de él. `actualizar` es idempotente, así que esto no
  // encadena renders. Es de layout —lee geometría y la escribe como estilo
  // del indicador— así que corre antes de pintar; con `useEffect` la barra
  // se dibujaba un fotograma por detrás del contenido.
  useLayoutEffect(actualizar)

  // El contenido puede cambiar de alto sin que este componente vuelva a
  // renderizarse —una imagen que carga, un panel que se despliega—, y el
  // propio contenedor cambia de alto al plegarse el sidebar.
  //
  // `children` NO va en las dependencias aunque sea tentador: es un objeto
  // nuevo en cada render del padre, así que el observador se destruiría y
  // se recrearía por cada token que escribe Mabel. Los hijos que aparecen
  // después los cubre el `useLayoutEffect` de arriba, que mide tras cada
  // render de todos modos.
  useEffect(() => {
    const scroller = ref.current
    if (!scroller || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(actualizar)
    observer.observe(scroller)
    for (const hijo of Array.from(scroller.children)) observer.observe(hijo)
    return () => observer.disconnect()
  }, [ref, actualizar])

  return (
    <div className={`scrollable ${wrapperClassName}`.trim()} style={wrapperStyle}>
      <div
        ref={ref}
        role={role}
        aria-label={ariaLabel}
        aria-relevant={ariaRelevant}
        className={`scrollable__viewport ${className}`.trim()}
        style={style}
        onScroll={(event) => {
          onScroll?.(event)
          actualizar()
        }}
        // Solo los gestos de la persona encienden la barra. El
        // desplazamiento automático —el hilo siguiendo a la respuesta— no
        // debe hacerlo, o estaría encendida casi todo el tiempo.
        //
        // El teclado no está aquí, y no es un olvido: un `div` con overflow
        // no entra en el orden de tabulación de Chrome ni de Safari, así
        // que nunca recibe la pulsación de quien desplaza con el teclado.
        // Lo único que llegaba eran las teclas que suben desde los campos
        // de dentro, de modo que escribir en un formulario encendía la
        // barra. Se conserva el aviso al consumidor, sin encenderla.
        onWheel={() => {
          onWheel?.()
          marcarManual()
        }}
        onTouchMove={() => {
          onTouchMove?.()
          marcarManual()
        }}
        onKeyDown={onKeyDown}
      >
        {children}
      </div>
      {!indicadorOculto && <ScrollIndicator estado={indicador} />}
    </div>
  )
}
