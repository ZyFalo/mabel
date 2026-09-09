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
 * —rueda y arrastre— vía `marcarManual`.
 */

const OCULTAR_TRAS_MS = 900
const ALTO_MINIMO = 34
/** Aire arriba y abajo para que no toque los bordes del contenedor. */
const MARGEN = 10

export interface EstadoIndicador {
  alto: number
  top: number
  visible: boolean
}

export default function useScrollIndicator(ref: RefObject<HTMLElement | null>) {
  const [indicador, setIndicador] = useState<EstadoIndicador>({
    alto: 0,
    top: 0,
    visible: false,
  })
  const manualRef = useRef(false)
  const ocultarRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const apagar = useCallback(() => {
    if (ocultarRef.current) {
      clearTimeout(ocultarRef.current)
      ocultarRef.current = null
    }
    manualRef.current = false
    setIndicador((estado) => (estado.visible ? { ...estado, visible: false } : estado))
  }, [])

  /**
   * Un gesto de la persona: enciende la barra y programa su apagado.
   *
   * La cuenta atrás vive AQUÍ y no en `actualizar` por una razón que costó
   * un fallo descubrir: `Scrollable` mide después de cada render, así que
   * si el temporizador se rearmara al medir, cualquier componente que
   * renderice seguido —el hilo del chat mientras Mabel escribe, un
   * formulario mientras se teclea— lo reiniciaría indefinidamente y la
   * barra no se apagaría nunca. Solo los gestos reales la mantienen viva.
   */
  const marcarManual = useCallback(() => {
    manualRef.current = true
    if (ocultarRef.current) clearTimeout(ocultarRef.current)
    ocultarRef.current = setTimeout(() => {
      ocultarRef.current = null
      manualRef.current = false
      setIndicador((estado) => (estado.visible ? { ...estado, visible: false } : estado))
    }, OCULTAR_TRAS_MS)
  }, [])

  /** Mide. No decide cuánto dura la barra encendida: de eso va `marcarManual`. */
  const actualizar = useCallback(() => {
    const scroller = ref.current
    if (!scroller) return
    const { scrollTop, scrollHeight, clientHeight } = scroller
    const recorrido = scrollHeight - clientHeight
    if (recorrido <= 4) {
      // Sin recorrido no hay nada que señalar, y además se olvida el gesto:
      // si no, un movimiento de rueda sobre un contenedor que todavía no
      // desplaza dejaría la marca puesta y la barra aparecería sola al
      // crecer el contenido, sin que nadie la hubiera pedido.
      apagar()
      return
    }

    const pista = clientHeight - MARGEN * 2
    const alto = Math.max(ALTO_MINIMO, (clientHeight / scrollHeight) * pista)
    const top = MARGEN + (scrollTop / recorrido) * (pista - alto)
    // Idempotente a propósito: `Scrollable` llama aquí después de cada
    // render para recalcular cuando cambia el contenido, y devolver un
    // objeto nuevo cada vez provocaría un bucle de renders.
    setIndicador((estado) => {
      const visible = manualRef.current
      const igual =
        estado.visible === visible &&
        Math.abs(estado.alto - alto) < 0.5 &&
        Math.abs(estado.top - top) < 0.5
      return igual ? estado : { alto, top, visible }
    })
  }, [ref, apagar])

  useEffect(
    () => () => {
      if (ocultarRef.current) clearTimeout(ocultarRef.current)
    },
    [],
  )

  return { indicador, marcarManual, actualizar }
}
