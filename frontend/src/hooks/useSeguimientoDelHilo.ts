import { useEffect, useRef, useState, type RefObject } from 'react'

/**
 * Que el hilo de la conversación siga a Mabel sin secuestrar al estudiante.
 * Devuelve la referencia del contenedor que se desplaza, si está cerca del final
 * y los manejadores de gesto y de scroll que `Scrollable` necesita.
 *
 * `messagesEndRef` es el ancla del final del hilo, que es de la pantalla: también
 * es adonde va el foco tras «Reintentar».
 */
export function useSeguimientoDelHilo({
  messages,
  streamingText,
  messagesEndRef,
}: {
  messages: readonly unknown[]
  streamingText: string
  messagesEndRef: RefObject<HTMLDivElement | null>
}) {
  // Auto-scroll respetuoso: el hilo solo sigue a Mabel si el estudiante ya
  // está cerca del final. Si subió a releer, no lo secuestramos: aparece la
  // píldora «Ir al final» (sticky al pie del scroller).
  const scrollerRef = useRef<HTMLDivElement>(null)
  const [isNearBottom, setIsNearBottom] = useState(true)
  // `scrollIntoView({behavior:'smooth'})` también dispara eventos de scroll.
  // Durante el streaming el contenido crece más rápido que la animación, así
  // que un evento intermedio podía medir >120 px y desactivar el seguimiento
  // sin que el estudiante hubiera tocado nada: el resto de la respuesta se
  // iba de pantalla. Solo un gesto real (rueda, arrastre, teclas) puede
  // soltar el anclaje; volver al fondo siempre lo reactiva.
  const userScrolledRef = useRef(false)
  function markUserScrollIntent() {
    userScrolledRef.current = true
  }
  function handleThreadScroll() {
    const el = scrollerRef.current
    if (!el) return
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 120
    if (near) {
      userScrolledRef.current = false
      setIsNearBottom(true)
    } else if (userScrolledRef.current) {
      setIsNearBottom(false)
    }
  }
  // La primera vez que hay mensajes se ancla al fondo de golpe, sin
  // animación: una conversación se abre por donde se quedó, no por el
  // principio. Y `scrollIntoView({behavior:'smooth'})` no sirve aquí —
  // al montar, el hilo todavía no tiene su altura definitiva, así que no
  // llega a mover nada y después ya no hay quien lo dispare: el estudiante
  // se encontraba el último mensaje tapado por el composer. Mismo remedio
  // que en el modo voz.
  const initialAnchorRef = useRef(false)
  useEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller || messages.length === 0) return

    if (!initialAnchorRef.current) {
      scroller.scrollTop = scroller.scrollHeight
      initialAnchorRef.current = true
      return
    }
    if (!isNearBottom) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    messagesEndRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' })
  }, [messages, streamingText, isNearBottom, messagesEndRef])

  return { scrollerRef, isNearBottom, markUserScrollIntent, handleThreadScroll }
}
