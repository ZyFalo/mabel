import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Resaltado palabra a palabra mientras Mabel habla.
 *
 * La fuente de verdad es `syncWord`, alimentado por el `onboundary` de
 * `SpeechSynthesisUtterance`: la voz avisa de cada palabra en el momento
 * exacto en que la pronuncia. Como no todos los motores emiten ese evento
 * (las voces remotas de Chrome a veces callan, y Safari es irregular),
 * arrancamos con una estimación por longitud y la abandonamos en cuanto
 * llega el primer dato real.
 *
 * Hay dos textos en juego y no coinciden: el que se ve en la burbuja
 * (`originalText`, con markdown y emojis) y el que se pronuncia
 * (`spokenText`, saneado por `useTts`). Los índices que devuelve la voz
 * son del segundo, así que se alinean contra el primero al arrancar —
 * `currentWordIndex` siempre indexa el texto visible.
 */

const ESTIMATED_MS_PER_WORD = 340
const TAIL_MS = 400

/** Palabra desnuda: sin markdown, puntuación ni mayúsculas. */
function normalise(word: string): string {
  return word.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase()
}

/**
 * `map[i]` = índice, en el texto visible, de la i-ésima palabra hablada.
 * Avance greedy con ventana: el texto saneado es un subconjunto ordenado
 * del original (se le han quitado emojis, viñetas y marcas), así que basta
 * con buscar hacia delante y no retroceder nunca.
 */
function alignSpokenToOriginal(original: string[], spoken: string[]): number[] {
  const map: number[] = []
  let cursor = 0
  for (const word of spoken) {
    const target = normalise(word)
    let found = -1
    if (target) {
      const limit = Math.min(original.length, cursor + 8)
      for (let k = cursor; k < limit; k++) {
        if (normalise(original[k]) === target) {
          found = k
          break
        }
      }
    }
    if (found === -1) found = Math.min(cursor, original.length - 1)
    map.push(found)
    cursor = found + 1
  }
  return map
}

export default function useSubtitles() {
  const [currentWordIndex, setCurrentWordIndex] = useState(-1)

  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const tailRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const alignmentRef = useRef<number[]>([])
  const wordCountRef = useRef(0)
  /** En cuanto la voz habla de verdad, la estimación deja de mandar. */
  const hasRealTimingRef = useRef(false)

  const clearTimers = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current)
      intervalRef.current = null
    }
    if (tailRef.current) {
      clearTimeout(tailRef.current)
      tailRef.current = null
    }
  }, [])

  // Al desmontarse no queda ningún temporizador vivo. El intervalo de la
  // estimación y la cola del final seguían llamando a `setCurrentWordIndex`
  // cuando se cerraba la pantalla mientras Mabel leía (y, en las pruebas,
  // después de cerrar el entorno: «window is not defined»).
  useEffect(() => clearTimers, [clearTimers])

  const stopSubtitles = useCallback(() => {
    clearTimers()
    alignmentRef.current = []
    hasRealTimingRef.current = false
    setCurrentWordIndex(-1)
  }, [clearTimers])

  /**
   * Arranca el resaltado ANTES de que suene la voz — antes se llamaba al
   * terminar `playTts`, así que los subtítulos se reproducían enteros en
   * silencio, después de que Mabel se hubiera callado.
   */
  const startSubtitles = useCallback(
    (originalText: string, spokenText?: string) => {
      clearTimers()
      hasRealTimingRef.current = false

      const originalWords = originalText.split(/\s+/).filter(Boolean)
      if (originalWords.length === 0) {
        setCurrentWordIndex(-1)
        return
      }
      wordCountRef.current = originalWords.length

      const spokenWords = (spokenText ?? originalText).split(/\s+/).filter(Boolean)
      alignmentRef.current = alignSpokenToOriginal(originalWords, spokenWords)

      setCurrentWordIndex(0)

      // Estimación de reserva: avanza a ritmo constante y se cancela sola
      // en cuanto `syncWord` recibe la primera palabra real.
      const startedAt = Date.now()
      intervalRef.current = setInterval(() => {
        if (hasRealTimingRef.current) {
          if (intervalRef.current) clearInterval(intervalRef.current)
          intervalRef.current = null
          return
        }
        const guess = Math.floor((Date.now() - startedAt) / ESTIMATED_MS_PER_WORD)
        if (guess >= originalWords.length - 1) {
          setCurrentWordIndex(originalWords.length - 1)
          if (intervalRef.current) clearInterval(intervalRef.current)
          intervalRef.current = null
          return
        }
        setCurrentWordIndex(guess)
      }, 60)
    },
    [clearTimers],
  )

  /**
   * Recalcula la alineación sin tocar la palabra activa. Necesario cuando
   * el texto sigue creciendo mientras Mabel ya lo está leyendo: si se
   * volviera a llamar a `startSubtitles`, el resaltado saltaría al inicio
   * en mitad de la frase.
   */
  const extendSubtitles = useCallback((originalText: string, spokenText?: string) => {
    const originalWords = originalText.split(/\s+/).filter(Boolean)
    if (originalWords.length === 0) return
    wordCountRef.current = originalWords.length
    const spokenWords = (spokenText ?? originalText).split(/\s+/).filter(Boolean)
    alignmentRef.current = alignSpokenToOriginal(originalWords, spokenWords)
  }, [])

  /** Posición real de la voz. `spokenIndex` es índice del texto saneado. */
  const syncWord = useCallback((spokenIndex: number) => {
    hasRealTimingRef.current = true
    const alignment = alignmentRef.current
    const mapped =
      alignment.length > 0
        ? (alignment[Math.min(spokenIndex, alignment.length - 1)] ?? spokenIndex)
        : spokenIndex
    setCurrentWordIndex(Math.min(mapped, Math.max(wordCountRef.current - 1, 0)))
  }, [])

  /** La voz terminó: deja la última palabra encendida un instante. */
  const finishSubtitles = useCallback(() => {
    clearTimers()
    tailRef.current = setTimeout(() => {
      setCurrentWordIndex(-1)
      tailRef.current = null
    }, TAIL_MS)
  }, [clearTimers])

  return {
    currentWordIndex,
    startSubtitles,
    extendSubtitles,
    syncWord,
    finishSubtitles,
    stopSubtitles,
  }
}
