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
  hideIndicator?: boolean
  /** Atributos del elemento que desplaza, que es el que anuncia el rol. */
  role?: string
  /**
   * Hace la región alcanzable con el tabulador.
   *
   * Actívalo cuando dentro NO haya nada enfocable —un historial de solo
   * lectura, por ejemplo—. Sin esto, quien navega con teclado no puede
   * desplazar el contenido: lo detecta `axe-core` como
   * `scrollable-region-focusable`, impacto «serious», y lo confirmó la
   * medición del 2026-09-15 sobre la vista de conversación terminada.
   *
   * No se pone siempre a propósito: si dentro ya hay botones o enlaces,
   * la región es alcanzable a través de ellos y un `tabIndex` extra solo
   * añadiría una parada de tabulación que no lleva a ninguna acción.
   */
  keyboardScrollable?: boolean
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
  hideIndicator = false,
  role,
  keyboardScrollable,
  ariaLabel,
  ariaRelevant,
}: Props) {
  const ownRef = useRef<HTMLDivElement>(null)
  const ref = scrollerRef ?? ownRef
  const { indicator, markManualGesture, measure } = useScrollIndicator(ref)

  // Tras cada render: el contenido pudo crecer o encogerse y el tamaño de
  // la barra depende de él. `measure` es idempotente, así que esto no
  // encadena renders. Es de layout —lee geometría y la escribe como estilo
  // del indicador— así que corre antes de pintar; con `useEffect` la barra
  // se dibujaba un fotograma por detrás del contenido.
  useLayoutEffect(measure)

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
    const observer = new ResizeObserver(measure)
    observer.observe(scroller)
    for (const child of Array.from(scroller.children)) observer.observe(child)
    return () => observer.disconnect()
  }, [ref, measure])

  return (
    <div className={`scrollable ${wrapperClassName}`.trim()} style={wrapperStyle}>
      <div
        ref={ref}
        // Un `div` a secas no admite `aria-label`: sin rol, el nombre no
        // tiene dónde colgarse y `axe-core` lo marca como atributo prohibido
        // (`aria-prohibited-attr`, serio). Se detectó al poner axe sobre el
        // consentimiento, que nombra su caja de texto legal.
        //
        // `region` es lo que de verdad es: un trozo de contenido con nombre
        // propio, alcanzable y desplazable. Quien ya pasa su propio rol
        // —el buscador con `listbox`, la navegación del panel admin— manda.
        role={role ?? (ariaLabel ? 'region' : undefined)}
        tabIndex={keyboardScrollable ? 0 : undefined}
        aria-label={ariaLabel}
        aria-relevant={ariaRelevant}
        className={`scrollable__viewport ${className}`.trim()}
        style={style}
        onScroll={(event) => {
          onScroll?.(event)
          measure()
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
          markManualGesture()
        }}
        onTouchMove={() => {
          onTouchMove?.()
          markManualGesture()
        }}
        onKeyDown={onKeyDown}
      >
        {children}
      </div>
      {!hideIndicator && <ScrollIndicator state={indicator} />}
    </div>
  )
}
