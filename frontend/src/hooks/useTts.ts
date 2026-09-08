import { useCallback, useEffect, useRef, useState } from 'react'

const MUTE_KEY = 'mabel_tts_muted'

// Abreviaturas comunes en español que NO deben partirse como fin de
// frase. Comparamos lowercased; el splitter protege el punto con `\x00`.
const SPANISH_ABBREVIATIONS = [
  'sr',
  'sra',
  'srta',
  'dr',
  'dra',
  'lic',
  'mtro',
  'mtra',
  'p.m',
  'a.m',
  'd.c',
  'a.c',
  'etc',
  'ej',
  'aprox',
  'vs',
  'nro',
  'no',
  'pag',
  'págs',
  'cap',
  'fig',
  'tel',
  'avd',
  'av',
]
const ABBR_RE = new RegExp(`\\b(${SPANISH_ABBREVIATIONS.join('|')})\\.`, 'gi')

/** Limpia el texto para que el TTS no lea markdown ni emojis literal. */
export function sanitizeForTts(text: string): string {
  return (
    text
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/\*([^*]+)\*/g, '$1')
      .replace(/__([^_]+)__/g, '$1')
      .replace(/_([^_]+)_/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/^#+\s+/gm, '')
      .replace(/^[-*+]\s+/gm, '')
      .replace(/^\d+[.)]\s+/gm, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      // Emojis: rango ampliado (skin-tone, banderas, variation selectors,
      // ZWJ, keycaps). Sin esto quedan restos que la voz lee como ruido.
      .replace(
        /[\u{1F300}-\u{1FAFF}\u{1F600}-\u{1F64F}\u{1F900}-\u{1F9FF}\u{2600}-\u{27BF}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\u{FE0F}\u{200D}\u{20E3}]/gu,
        '',
      )
      .replace(/\n{2,}/g, '. ')
      .replace(/\n/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  )
}

function getSpanishVoice(preferredVoice?: string): SpeechSynthesisVoice | null {
  const voices = window.speechSynthesis.getVoices()

  if (preferredVoice) {
    const selected = voices.find(
      (voice) => voice.name === preferredVoice || voice.voiceURI === preferredVoice,
    )
    if (selected) return selected
  }

  const spanishVoices = voices.filter((voice) => voice.lang.toLowerCase().startsWith('es'))

  return (
    spanishVoices.find((voice) => /natural|neural|online/i.test(voice.name)) ||
    spanishVoices.find((voice) => voice.lang.toLowerCase() === 'es-co') ||
    spanishVoices.find((voice) => voice.lang.toLowerCase() === 'es-mx') ||
    spanishVoices.find((voice) => voice.lang.toLowerCase() === 'es-us') ||
    spanishVoices[0] ||
    null
  )
}

/** Parte en frases (.?!) protegiendo abreviaturas ("Dra.") y decimales ("3.5"). */
function splitText(text: string): string[] {
  const protectedText = text
    .replace(ABBR_RE, (match) => match.replace('.', '\x00'))
    .replace(/(\d)\.(\d)/g, '$1\x00$2')
  const chunks = protectedText.match(/[^.!?]+[.!?]+|[^.!?]+$/g)

  return (chunks || [protectedText])
    .map((chunk) => chunk.replace(/\x00/g, '.').trim())
    .filter(Boolean)
}

type ChunkResult = { ms: number; interrupted: boolean; words: number }

/** Cuántas palabras completas hay antes de `upto` en `text`. */
function wordsBefore(text: string, upto: number): number {
  return (text.slice(0, upto).match(/\S+/g) || []).length
}

/**
 * Se invoca cada vez que la voz empieza una palabra, con su índice dentro
 * del texto **saneado** (el que realmente se pronuncia, sin markdown ni
 * emojis). Lo alimenta `SpeechSynthesisUtterance.onboundary`.
 */
export type OnWordCallback = (spokenWordIndex: number) => void

export default function useTts() {
  const [isMuted, setIsMuted] = useState(() => localStorage.getItem(MUTE_KEY) === 'true')
  const [isSpeaking, setIsSpeaking] = useState(false)

  const mutedRef = useRef(isMuted)
  // Token de generación: cada playTts/stopTts lo incrementa. Un bucle
  // cuya generación dejó de ser la vigente se detiene aunque el navegador
  // siga despachando sus utterances — evita que dos respuestas se
  // intercalen frase a frase o que un bucle viejo apague `isSpeaking`
  // mientras la respuesta nueva aún suena.
  const generationRef = useRef(0)

  const stopTts = useCallback(() => {
    generationRef.current += 1
    window.speechSynthesis?.cancel()
    setIsSpeaking(false)
  }, [])

  const speakChunk = useCallback(
    (
      text: string,
      voice: SpeechSynthesisVoice | null,
      gen: number,
      wordOffset: number,
      onWord?: OnWordCallback,
    ): Promise<ChunkResult> =>
      new Promise((resolve) => {
        const words = (text.match(/\S+/g) || []).length
        if (generationRef.current !== gen || mutedRef.current) {
          resolve({ ms: 0, interrupted: true, words })
          return
        }

        const utterance = new SpeechSynthesisUtterance(text)
        utterance.lang = 'es-CO'
        utterance.rate = 0.95
        utterance.pitch = 1
        utterance.volume = 1
        if (voice) utterance.voice = voice

        let startedAt = 0
        utterance.onstart = () => {
          startedAt = performance.now()
        }
        // Posición real de la voz, palabra a palabra. No todos los motores
        // lo emiten (las voces remotas de Chrome a menudo callan), así que
        // quien lo consume debe seguir funcionando sin un solo evento.
        if (onWord) {
          utterance.onboundary = (event) => {
            if (event.name && event.name !== 'word') return
            if (generationRef.current !== gen) return
            onWord(wordOffset + wordsBefore(text, event.charIndex))
          }
        }
        utterance.onend = () => {
          resolve({
            ms: startedAt ? Math.round(performance.now() - startedAt) : 0,
            interrupted: generationRef.current !== gen,
            words,
          })
        }
        utterance.onerror = (event) => {
          // 'interrupted'/'canceled' = alguien llamó a cancel() (stopTts,
          // otro playTts, el preview de Ajustes). No es un fallo, pero SÍ
          // corta este bucle: si no, retomaría en la frase siguiente.
          if (!['canceled', 'interrupted'].includes(event.error)) {
            console.error('[useTts] SpeechSynthesis:', event.error)
          }
          resolve({ ms: 0, interrupted: true, words })
        }

        window.speechSynthesis.speak(utterance)
      }),
    [],
  )

  /**
   * Reproduce `text` por frases. Retorna los milisegundos de habla
   * medidos con performance.now().
   *
   * `onWord` recibe el índice de cada palabra en el momento en que la voz
   * la pronuncia, para sincronizar subtítulos y lip-sync con el audio real
   * en lugar de estimarlos. Ojo: los índices son del texto **saneado**,
   * que puede tener menos palabras que el original (markdown, emojis).
   */
  const playTts = useCallback(
    async (text: string, voice?: string, onWord?: OnWordCallback): Promise<number> => {
      if (mutedRef.current) return 0

      if (!('speechSynthesis' in window)) {
        console.error('SpeechSynthesis no está disponible.')
        return 0
      }

      const cleanedText = sanitizeForTts(text)
      if (!cleanedText) return 0

      const gen = ++generationRef.current
      window.speechSynthesis.cancel()
      // Una sola resolución de voz por respuesta, no por frase.
      const selectedVoice = getSpanishVoice(voice)
      setIsSpeaking(true)

      let duration = 0
      // El texto se pronuncia por frases, pero los índices de palabra que
      // recibe quien escucha son globales: se acumulan entre frases.
      let wordOffset = 0
      try {
        for (const chunk of splitText(cleanedText)) {
          if (generationRef.current !== gen || mutedRef.current) break
          const { ms, interrupted, words } = await speakChunk(
            chunk,
            selectedVoice,
            gen,
            wordOffset,
            onWord,
          )
          duration += ms
          wordOffset += words
          if (interrupted) break
        }
      } finally {
        // Solo el bucle vigente apaga el estado.
        if (generationRef.current === gen) setIsSpeaking(false)
      }

      return duration
    },
    [speakChunk],
  )

  const toggleMute = useCallback(() => {
    setIsMuted((previous) => {
      const next = !previous
      mutedRef.current = next
      localStorage.setItem(MUTE_KEY, String(next))
      if (next) {
        generationRef.current += 1
        window.speechSynthesis?.cancel()
        setIsSpeaking(false)
      }
      return next
    })
  }, [])

  useEffect(() => stopTts, [stopTts])

  return { playTts, stopTts, isMuted, isSpeaking, toggleMute }
}
