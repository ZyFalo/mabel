import { useEffect, useState } from 'react'

/**
 * useMediaQuery — suscripción reactiva a una media query CSS.
 *
 * Se usa para DESMONTAR (no solo ocultar) piezas caras en móvil, como el
 * panel lateral del avatar en Chat: con `display:none` el componente
 * seguía montado, precargando SVG pesados y corriendo sus timers.
 * Lee el valor sincrónicamente en el primer render para evitar un flash
 * de layout de escritorio en pantallas pequeñas.
 */
export default function useMediaQuery(query: string): boolean {
  const read = () => typeof window !== 'undefined' && window.matchMedia(query).matches
  const [matches, setMatches] = useState<boolean>(read)

  useEffect(() => {
    const mq = window.matchMedia(query)
    const onChange = (event: MediaQueryListEvent) => setMatches(event.matches)
    setMatches(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [query])

  return matches
}
