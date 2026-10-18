import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Mabel se sorprende, alegre, cuando saluda (decisión 60 del PO, 2026-10-18).
 *
 * `LayeredMabelAvatar` tenía un estado `surprised`, con su boca de sorpresa, y
 * nada lo activaba. Ahora, cuando Mabel saluda al estudiante al entrar a una
 * conversación —en el chat, en su panel lateral, y en el modo voz—, pone cara
 * de sorpresa de bienvenida un momento, y después vuelve al estado que toque:
 * hablando, escuchando o en reposo.
 *
 * Quien lo usa llama a `saludar()` cuando llega un saludo recién dado (no al
 * volver a una conversación que ya saludó) y decide qué manda por encima:
 *
 * - con un check-in de ánimo bajo o mucho estrés (`llegaConMalestar`), la
 *   calma: no hay sorpresa;
 * - con riesgo, la preocupación;
 * - si el estudiante ya está hablando, la escucha.
 *
 * Con `prefers-reduced-motion` no hay sorpresa: es un gesto que aparece y se
 * va, y el sistema pidió menos movimiento.
 */

/** Lo que dura la cara de sorpresa: un momento, lo que se tarda en decir «¡hola!». */
export const DURACION_DE_LA_SORPRESA_MS = 1600

/**
 * Ánimo bajo o mucho estrés en el check-in. Es la única expresión del avatar
 * que depende de lo que el estudiante contó de sí mismo: Mabel se queda serena
 * (`calm`) y no se sorprende. La regla vivía en el chat; ahora la leen también
 * el modo voz y la sorpresa.
 */
export function llegaConMalestar(checkin: unknown): boolean {
  if (typeof checkin !== 'object' || checkin === null) return false
  const { mood, stress } = checkin as { mood?: unknown; stress?: unknown }
  return (typeof mood === 'number' && mood <= 2) || (typeof stress === 'number' && stress >= 3)
}

function pideMenosMovimiento(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

export default function useSorpresaDelSaludo(): { sorprendida: boolean; saludar: () => void } {
  const [sorprendida, setSorprendida] = useState(false)
  const temporizador = useRef<number | null>(null)

  const saludar = useCallback(() => {
    if (pideMenosMovimiento()) return
    if (temporizador.current !== null) window.clearTimeout(temporizador.current)
    setSorprendida(true)
    temporizador.current = window.setTimeout(() => {
      temporizador.current = null
      setSorprendida(false)
    }, DURACION_DE_LA_SORPRESA_MS)
  }, [])

  useEffect(
    () => () => {
      if (temporizador.current !== null) window.clearTimeout(temporizador.current)
    },
    [],
  )

  return { sorprendida, saludar }
}
