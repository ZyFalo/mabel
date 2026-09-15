import { useCallback, useSyncExternalStore } from 'react'

/**
 * useMediaQuery — suscripción reactiva a una media query CSS.
 *
 * Se usa para DESMONTAR (no solo ocultar) piezas caras en móvil, como el
 * panel lateral del avatar en Chat: con `display:none` el componente
 * seguía montado, precargando SVG pesados y corriendo sus timers.
 *
 * Implementado con `useSyncExternalStore`, que es la API que React ofrece
 * exactamente para esto: leer un valor que vive fuera de React y
 * mantenerse suscrito a sus cambios. La versión anterior usaba
 * `useState` + `useEffect` con un `setMatches(mq.matches)` dentro del
 * efecto, y tenía dos problemas: provocaba un render extra en cada
 * montaje —el estado inicial ya traía el valor correcto— y, sobre todo,
 * abría una ventana entre el primer render y el efecto en la que el
 * componente podía pintar con un valor obsoleto si la consulta cambiaba
 * justo ahí. `useSyncExternalStore` no tiene esa ventana: React garantiza
 * que el valor leído es el del momento del render.
 *
 * El `getServerSnapshot` devuelve `false` porque fuera del navegador no
 * hay `matchMedia`: se asume la disposición ancha, que es la que el resto
 * de la interfaz ya trata como caso base.
 */
export default function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      const mq = window.matchMedia(query)
      mq.addEventListener('change', onStoreChange)
      return () => mq.removeEventListener('change', onStoreChange)
    },
    [query],
  )

  const getSnapshot = useCallback(() => window.matchMedia(query).matches, [query])

  return useSyncExternalStore(subscribe, getSnapshot, () => false)
}
