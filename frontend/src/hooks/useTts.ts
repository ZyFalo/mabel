import { useCallback, useEffect, useRef, useState } from 'react'
import { avisoDeVozFallida, crearEnunciado, esperarVoces, vozDeMabel } from '../utils/vozDeMabel'
import { useToastStore } from '../stores/toastStore'

// Clave donde el botón del chat guardaba su silencio hasta el 2026-09-15.
// Desde entonces el chat obedece a la preferencia `tts_enabled` y esta
// clave solo se borra: si quedara, nadie la leería, pero seguiría ahí
// contando algo que ya no es verdad.
const CLAVE_LEGADA = 'mabel_tts_muted'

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
      //
      // `no-misleading-character-class` avisa de que meter combinadores
      // —tono de piel, ZWJ, selector de variación, keycap— dentro de una
      // clase de caracteres parece un intento de casar SECUENCIAS cuando
      // en realidad casa puntos de código sueltos. Aquí eso es justo lo que
      // se quiere: de 👍🏽 hay que quitar el pulgar Y el tono, y de 👨‍👩‍👧 cada
      // figura Y el ZWJ, porque cualquier resto acaba leído en voz alta.
      .replace(
        // eslint-disable-next-line no-misleading-character-class
        /[\u{1F300}-\u{1FAFF}\u{1F600}-\u{1F64F}\u{1F900}-\u{1F9FF}\u{2600}-\u{27BF}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\u{FE0F}\u{200D}\u{20E3}]/gu,
        '',
      )
      .replace(/\n{2,}/g, '. ')
      .replace(/\n/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  )
}

// La voz la elige `utils/vozDeMabel` (decisión 24: femenina por defecto, sin
// selector), con la misma regla que «Probar voz». Hasta el 2026-10-17 la elegía
// aquí `getSpanishVoice`, que aceptaba una voz pedida —la de `tts_voice`, que
// ningún selector escribía ya— y no distinguía el género.

/** Parte en frases (.?!) protegiendo abreviaturas ("Dra.") y decimales ("3.5"). */
function splitText(text: string): string[] {
  const protectedText = text
    .replace(ABBR_RE, (match) => match.replace('.', '\x00'))
    // `\x00` como marca temporal para que el troceo por frases de la línea
    // siguiente no parta un decimal («3.14» no son dos oraciones). Se
    // restituye más abajo, así que nunca llega al sintetizador. Un carácter
    // de control es deliberado: no puede aparecer en un texto real y por eso
    // no colisiona con nada.
    .replace(/(\d)\.(\d)/g, '$1\x00$2')
  const chunks = protectedText.match(/[^.!?]+[.!?]+|[^.!?]+$/g)

  return (
    (chunks || [protectedText])
      // Devuelve el punto decimal que se protegió arriba. El aviso de
      // `no-control-regex` es correcto en general y deliberado aquí: la marca
      // tiene que ser algo que jamás aparezca en el texto del usuario.
      // eslint-disable-next-line no-control-regex
      .map((chunk) => chunk.replace(/\x00/g, '.').trim())
      .filter(Boolean)
  )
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

/**
 * Dos formas de decidir si Mabel calla, y cada pantalla usa una.
 *
 * **Controlado** (`muted`) — el silencio lo decide quien llama y el hook solo
 * obedece. Es el caso del chat y de Home: allí el botón «Voz activa» y el
 * interruptor «Mabel lee sus respuestas» de Ajustes son la MISMA preferencia,
 * `accessibility.tts_enabled`, guardada en el servidor.
 *
 * Hasta el 2026-09-15 no lo eran. El botón guardaba su propio estado en
 * `localStorage` y, desde la primera vez que se pulsaba, Ajustes dejaba de
 * contar: se medía que con Ajustes APAGADO Mabel leía en voz alta si alguna
 * vez se había activado el botón —la lectura sin permiso que el opt-in de
 * mayo vino a evitar—, y que encender la lectura en Ajustes con el chat
 * abierto no hacía nada hasta salir y volver.
 *
 * **No controlado** (`storageKey`) — el silencio es propio de la pantalla y
 * se recuerda en esa clave. Es el modo voz: allí hablar es la función
 * principal, y silenciar un momento no debe apagar la lectura del chat.
 */
interface UseTtsOptions {
  muted?: boolean
  storageKey?: string
}

export default function useTts({ muted, storageKey }: UseTtsOptions = {}) {
  const controlado = muted !== undefined
  const [silencioPropio, setSilencioPropio] = useState(() => {
    if (controlado || !storageKey) return false
    try {
      return localStorage.getItem(storageKey) === 'true'
    } catch {
      return false
    }
  })
  const isMuted = controlado ? (muted as boolean) : silencioPropio
  const [isSpeaking, setIsSpeaking] = useState(false)

  const mutedRef = useRef(isMuted)
  useEffect(() => {
    mutedRef.current = isMuted
  }, [isMuted])
  // Token de generación: cada playTts/stopTts lo incrementa. Un bucle
  // cuya generación dejó de ser la vigente se detiene aunque el navegador
  // siga despachando sus utterances — evita que dos respuestas se
  // intercalen frase a frase o que un bucle viejo apague `isSpeaking`
  // mientras la respuesta nueva aún suena.
  const generationRef = useRef(0)

  // ── Emisión por partes ────────────────────────────────────────────
  // Estado de una respuesta que se va hablando mientras el modelo aún la
  // escribe. `cursor` marca hasta dónde del texto acumulado ya se encoló,
  // y `wordOffset` mantiene los índices de palabra continuos entre trozos
  // para que subtítulos y lip-sync no se reinicien en cada frase.
  // Un aviso por respuesta cuando la voz no suena, no uno por frase: todas las
  // frases de una respuesta bloqueada fallan igual (`avisoDeVozFallida`).
  const avisadoRef = useRef<number | null>(null)
  const avisarFallo = useCallback((codigo: string, gen: number) => {
    if (avisadoRef.current === gen) return
    avisadoRef.current = gen
    useToastStore.getState().addToast({ type: 'warning', message: avisoDeVozFallida(codigo) })
  }, [])

  // Pedir la lista de voces al montar pone a Chrome a cargarla: cuando Mabel
  // vaya a hablar, ya estará (`esperarVoces`).
  useEffect(() => {
    void esperarVoces()
  }, [])

  const streamRef = useRef<{
    gen: number
    voice: SpeechSynthesisVoice | null
    onWord?: OnWordCallback
    cursor: number
    wordOffset: number
    queue: string[]
    draining: boolean
    closed: boolean
    ms: number
    done?: () => void
  } | null>(null)

  const stopTts = useCallback(() => {
    generationRef.current += 1
    window.speechSynthesis?.cancel()
    // Una emisión en curso queda huérfana: se desbloquea a quien espere.
    streamRef.current?.done?.()
    streamRef.current = null
    setIsSpeaking(false)
  }, [])

  // Silenciar desde fuera —el interruptor de Ajustes con el chat abierto,
  // o el botón, que cambia la misma preferencia— tiene que cortar la frase
  // que esté sonando, igual que lo hacía el botón cuando era suyo.
  useEffect(() => {
    if (controlado && muted) stopTts()
  }, [controlado, muted, stopTts])

  // La clave legada ya no manda nada; se retira para que no confunda.
  useEffect(() => {
    if (!controlado) return
    try {
      localStorage.removeItem(CLAVE_LEGADA)
    } catch {
      /* almacenamiento bloqueado: no hay nada que limpiar */
    }
  }, [controlado])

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

        const utterance = crearEnunciado(text, voice)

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
            avisarFallo(event.error, gen)
          }
          resolve({ ms: 0, interrupted: true, words })
        }

        window.speechSynthesis.speak(utterance)
      }),
    [avisarFallo],
  )

  /** Vacía la cola hablando en orden. Solo hay un consumidor a la vez. */
  const drain = useCallback(async () => {
    const stream = streamRef.current
    if (!stream || stream.draining) return
    stream.draining = true
    try {
      while (streamRef.current === stream && generationRef.current === stream.gen) {
        const next = stream.queue.shift()
        if (next === undefined) {
          // Sin nada que decir: si el modelo ya terminó, cerramos; si no,
          // esperamos a que llegue más texto.
          if (stream.closed) break
          stream.draining = false
          return
        }
        // La emisión puede abrirse antes de que Chrome tenga su lista de voces:
        // la de Mabel se busca otra vez antes de la primera frase.
        if (!stream.voice && stream.wordOffset === 0) {
          const pendingVoices = esperarVoces()
          if (pendingVoices) await pendingVoices
          if (streamRef.current !== stream || generationRef.current !== stream.gen) break
          stream.voice = vozDeMabel()
        }
        const { ms, interrupted, words } = await speakChunk(
          next,
          stream.voice,
          stream.gen,
          stream.wordOffset,
          stream.onWord,
        )
        stream.ms += ms
        stream.wordOffset += words
        if (interrupted) break
      }
    } finally {
      stream.draining = false
      if (streamRef.current === stream) {
        if (generationRef.current === stream.gen) setIsSpeaking(false)
        stream.done?.()
        if (stream.closed) streamRef.current = null
      }
    }
  }, [speakChunk])

  /**
   * Abre una emisión que se irá hablando a trozos mientras el modelo
   * escribe. Sin esto había que esperar a la respuesta COMPLETA para
   * emitir la primera palabra: con cuatro frases y ocho segundos de
   * generación, el estudiante escuchaba ocho segundos de silencio.
   */
  const beginStream = useCallback(
    (onWord?: OnWordCallback) => {
      if (mutedRef.current) return
      if (!('speechSynthesis' in window)) {
        avisarFallo('no-disponible', -1)
        return
      }
      const gen = ++generationRef.current
      window.speechSynthesis.cancel()
      streamRef.current = {
        gen,
        voice: vozDeMabel(),
        onWord,
        cursor: 0,
        wordOffset: 0,
        queue: [],
        draining: false,
        closed: false,
        ms: 0,
      }
      setIsSpeaking(true)
    },
    [avisarFallo],
  )

  /**
   * Recibe el texto acumulado hasta ahora. Solo se encola lo que ya forma
   * frases cerradas: hablar a mitad de frase suena entrecortado y además
   * el texto parcial puede tener markdown sin cerrar.
   */
  const pushStream = useCallback(
    (accumulatedText: string) => {
      const stream = streamRef.current
      if (!stream || stream.closed || generationRef.current !== stream.gen) return

      const pending = accumulatedText.slice(stream.cursor)
      const complete = pending.match(/^[\s\S]*[.!?…](?=\s|$)/)
      if (!complete) return

      stream.cursor += complete[0].length
      const cleaned = sanitizeForTts(complete[0])
      if (cleaned) stream.queue.push(...splitText(cleaned))
      void drain()
    },
    [drain],
  )

  /** Cierra la emisión: habla la cola y lo que quedara sin puntuación. */
  const endStream = useCallback(
    (accumulatedText: string): Promise<number> => {
      const stream = streamRef.current
      if (!stream || generationRef.current !== stream.gen) return Promise.resolve(0)

      const rest = sanitizeForTts(accumulatedText.slice(stream.cursor))
      if (rest) stream.queue.push(...splitText(rest))
      stream.cursor = accumulatedText.length
      stream.closed = true

      return new Promise<number>((resolve) => {
        stream.done = () => resolve(stream.ms)
        void drain()
      })
    },
    [drain],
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
    async (text: string, onWord?: OnWordCallback): Promise<number> => {
      if (mutedRef.current) return 0

      if (!('speechSynthesis' in window)) {
        console.error('SpeechSynthesis no está disponible.')
        avisarFallo('no-disponible', -1)
        return 0
      }

      const cleanedText = sanitizeForTts(text)
      if (!cleanedText) return 0

      const gen = ++generationRef.current
      window.speechSynthesis.cancel()
      // Con la lista de voces todavía vacía, la primera frase salía con la voz
      // por defecto del sistema (`esperarVoces`).
      const pendingVoices = esperarVoces()
      if (pendingVoices) {
        await pendingVoices
        if (generationRef.current !== gen || mutedRef.current) return 0
      }
      // Una sola resolución de voz por respuesta, no por frase.
      const selectedVoice = vozDeMabel()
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
    [speakChunk, avisarFallo],
  )

  /**
   * Quita el silencio sin depender de cómo estuviera antes.
   *
   * Existe para un caso concreto: el estudiante dicta desde el inicio. Quien
   * habla espera que le hablen, así que ahí la voz se enciende sola. Se hace
   * así, y no saltándose la condición en el punto de reproducción, para que
   * el botón del composer siga reflejando lo que de verdad pasa — que es el
   * defecto que se arregló el 2026-09-14.
   *
   * Idempotente: si ya estaba activa, no toca nada ni provoca un render.
   */
  const unmute = useCallback(() => {
    // En modo controlado no hace nada: el silencio lo cambia quien lo posee.
    if (controlado) return
    setSilencioPropio((previous) => {
      if (!previous) return previous
      mutedRef.current = false
      if (storageKey) localStorage.setItem(storageKey, 'false')
      return false
    })
  }, [controlado, storageKey])

  const toggleMute = useCallback(() => {
    // En modo controlado no hace nada, por la misma razón que `unmute`.
    if (controlado) return
    setSilencioPropio((previous) => {
      const next = !previous
      mutedRef.current = next
      if (storageKey) localStorage.setItem(storageKey, String(next))
      if (next) {
        generationRef.current += 1
        window.speechSynthesis?.cancel()
        setIsSpeaking(false)
      }
      return next
    })
  }, [controlado, storageKey])

  useEffect(() => stopTts, [stopTts])

  return {
    playTts,
    beginStream,
    pushStream,
    endStream,
    stopTts,
    isMuted,
    isSpeaking,
    toggleMute,
    unmute,
  }
}
