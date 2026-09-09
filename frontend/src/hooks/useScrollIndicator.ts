import { useCallback, useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'

/**
 * useScrollIndicator — barra de desplazamiento propia, visible solo cuando
 * desplaza la persona.
 *
 * Por qué no se usa la nativa: Chrome abandona el modo overlay —el que se
 * auto-oculta— en cuanto se toca su aspecto, con `::-webkit-scrollbar`,
 * `scrollbar-color` o `scrollbar-width` por igual; y en Windows y Linux la
 * barra se ve siempre. La única forma de tener una que aparezca al
 * desplazar y se desvanezca al parar es ocultar la nativa y dibujarla.
 *
 * El detalle importante es que **no reacciona al scroll programático**. En
 * esta aplicación el contenido se desplaza solo con frecuencia: el hilo
 * sigue a la respuesta que llega y la transcripción del modo voz avanza al
 * ritmo de la lectura. Si el indicador respondiera a cualquier
 * desplazamiento estaría encendido casi todo el tiempo, que es justo el
 * ruido que se quiere evitar. Por eso solo lo despiertan los gestos reales
 * —rueda y arrastre— vía `markManualGesture`.
 */

const HIDE_AFTER_MS = 900
const MIN_THUMB_HEIGHT = 34
/** Aire arriba y abajo para que no toque los bordes del contenedor. */
const MARGIN = 10

export interface ScrollIndicatorState {
  height: number
  top: number
  visible: boolean
}

export default function useScrollIndicator(ref: RefObject<HTMLElement | null>) {
  const [indicator, setIndicator] = useState<ScrollIndicatorState>({
    height: 0,
    top: 0,
    visible: false,
  })
  const manualRef = useRef(false)
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const hide = useCallback(() => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current)
      hideTimerRef.current = null
    }
    manualRef.current = false
    setIndicator((state) => (state.visible ? { ...state, visible: false } : state))
  }, [])

  /**
   * Un gesto de la persona: enciende la barra y programa su apagado.
   *
   * La cuenta atrás vive AQUÍ y no en `measure` por una razón que costó un
   * fallo descubrir: `Scrollable` mide después de cada render, así que si
   * el temporizador se rearmara al medir, cualquier componente que
   * renderice seguido —el hilo del chat mientras Mabel escribe, un
   * formulario mientras se teclea— lo reiniciaría indefinidamente y la
   * barra no se apagaría nunca. Solo los gestos reales la mantienen viva.
   */
  const markManualGesture = useCallback(() => {
    manualRef.current = true
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current)
    hideTimerRef.current = setTimeout(() => {
      hideTimerRef.current = null
      manualRef.current = false
      setIndicator((state) => (state.visible ? { ...state, visible: false } : state))
    }, HIDE_AFTER_MS)
  }, [])

  /** Mide. No decide cuánto dura encendida: de eso va `markManualGesture`. */
  const measure = useCallback(() => {
    const scroller = ref.current
    if (!scroller) return
    const { scrollTop, scrollHeight, clientHeight } = scroller
    const scrollRange = scrollHeight - clientHeight
    if (scrollRange <= 4) {
      // Sin recorrido no hay nada que señalar, y además se olvida el gesto:
      // si no, un movimiento de rueda sobre un contenedor que todavía no
      // desplaza dejaría la marca puesta y la barra aparecería sola al
      // crecer el contenido, sin que nadie la hubiera pedido.
      hide()
      return
    }

    const track = clientHeight - MARGIN * 2
    const height = Math.max(MIN_THUMB_HEIGHT, (clientHeight / scrollHeight) * track)
    const top = MARGIN + (scrollTop / scrollRange) * (track - height)
    // Idempotente a propósito: `Scrollable` llama aquí después de cada
    // render para recalcular cuando cambia el contenido, y devolver un
    // objeto nuevo cada vez provocaría un bucle de renders.
    setIndicator((state) => {
      const visible = manualRef.current
      const same =
        state.visible === visible &&
        Math.abs(state.height - height) < 0.5 &&
        Math.abs(state.top - top) < 0.5
      return same ? state : { height, top, visible }
    })
  }, [ref, hide])

  useEffect(
    () => () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current)
    },
    [],
  )

  return { indicator, markManualGesture, measure }
}
