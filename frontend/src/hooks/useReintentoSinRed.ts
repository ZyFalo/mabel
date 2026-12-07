import { useEffect, useRef } from 'react'

/** Cada cuánto se vuelve a intentar, con red, mientras dura la espera. */
export const REINTENTO_SIN_RED_MS = 20_000

/**
 * Mientras `activo`, vuelve a intentar lo que no se pudo comprobar sin red: en
 * cuanto vuelve la red (`online`) y, mientras haya red, cada 20 s. Sin red no
 * pide nada, y no empieza un intento mientras el anterior siga en curso (en una
 * red que no contesta, las peticiones se habrían ido acumulando).
 *
 * Lo usan los guardianes del estudiante cuando dejaron entrar a releer el
 * historial sin poder preguntar (2026-12-07). Un solo intento al volver la red
 * no basta: el evento llega a menudo antes de que la conexión funcione (la red
 * del celular, un portal cautivo), ese intento falla, y sin otro la comprobación
 * se quedaba pendiente hasta recargar la página.
 */
export function useReintentoSinRed(activo: boolean, reintentar: () => Promise<unknown>): void {
  const ultimo = useRef(reintentar)
  useEffect(() => {
    ultimo.current = reintentar
  })

  useEffect(() => {
    if (!activo) return
    let enCurso = false
    const intentar = () => {
      if (enCurso || navigator.onLine === false) return
      enCurso = true
      let intento: Promise<unknown>
      try {
        intento = Promise.resolve(ultimo.current())
      } catch {
        intento = Promise.resolve()
      }
      void intento
        .catch(() => {})
        .finally(() => {
          enCurso = false
        })
    }
    window.addEventListener('online', intentar)
    const reloj = window.setInterval(intentar, REINTENTO_SIN_RED_MS)
    return () => {
      window.removeEventListener('online', intentar)
      window.clearInterval(reloj)
    }
  }, [activo])
}
