import { useCallback, useEffect, useRef, useState } from 'react'
type RecognitionEvent = Event & {
  resultIndex: number
  results: {
    length: number
    [index: number]: {
      isFinal: boolean
      [index: number]: {
        transcript: string
        confidence: number
      }
    }
  }
}

type RecognitionErrorEvent = Event & {
  error: string
  message?: string
}

type Recognition = {
  lang: string
  continuous: boolean
  interimResults: boolean
  maxAlternatives: number
  start(): void
  stop(): void
  abort(): void
  onstart: (() => void) | null
  onend: (() => void) | null
  onresult: ((event: RecognitionEvent) => void) | null
  onerror: ((event: RecognitionErrorEvent) => void) | null
}

type RecognitionConstructor = new () => Recognition
// Se declararon las dos versiones disponibles de la API
declare global {
  interface Window {
    SpeechRecognition?: RecognitionConstructor
    webkitSpeechRecognition?: RecognitionConstructor
  }
}

interface Options {
  lang?: string
  onFinalTranscript?: (text: string) => void | Promise<void>
}

const ERROR_MESSAGES: Record<string, string> = {
  'not-allowed': 'Debes permitir el acceso al micrófono.',
  'service-not-allowed': 'El navegador bloqueó el servicio de reconocimiento.',
  'audio-capture': 'No se encontró un micrófono disponible.',
  'no-speech': 'No detectamos voz. Intenta nuevamente.',
  network: 'No fue posible conectar con el reconocimiento de voz.',
  'language-not-supported': 'El idioma configurado no está disponible.',
}
//El idioma predeterminado se configura como español de Colombia
export default function useSpeechRecognition({ lang = 'es-CO', onFinalTranscript }: Options = {}) {
  const [isListening, setIsListening] = useState(false)
  const [transcript, setTranscript] = useState('')
  const [error, setError] = useState<string | null>(null)

  const recognitionRef = useRef<Recognition | null>(null)
  const finalTextRef = useRef('')
  const currentTextRef = useRef('')
  const cancelledRef = useRef(false)
  const deliveredRef = useRef(false)
  // Abierto sin que nadie lo pidiera: el modo voz reabre el micrófono solo
  // tras cada respuesta. Ahí, que no hables no es un error —es que no tenías
  // nada que decir— y no puede acabar en un aviso rojo cada vez.
  const silenciosoRef = useRef(false)
  const callbackRef = useRef(onFinalTranscript)

  // En un efecto y no en el render: ver la nota de `useKeyboardShortcuts`.
  // Aquí importa especialmente, porque el callback perdido sería el que
  // entrega la transcripción final de lo que dictó el estudiante.
  useEffect(() => {
    callbackRef.current = onFinalTranscript
  })
  //se selecciona automáticamente la implementación disponible para el reconocimiento de voz
  const RecognitionClass =
    typeof window !== 'undefined'
      ? window.SpeechRecognition || window.webkitSpeechRecognition
      : undefined

  const isSupported = Boolean(RecognitionClass)

  const cleanup = useCallback(() => {
    const recognition = recognitionRef.current

    if (!recognition) return

    recognition.onstart = null
    recognition.onend = null
    recognition.onresult = null
    recognition.onerror = null

    recognitionRef.current = null
  }, [])
  //Función para finalizar el proceso de reconocimiento, manejar el texto final y limpiar los recursos
  const finish = useCallback(() => {
    setIsListening(false)

    const text = (finalTextRef.current || currentTextRef.current).trim()

    if (!cancelledRef.current && text && !deliveredRef.current) {
      deliveredRef.current = true
      void Promise.resolve(callbackRef.current?.(text))
    }

    cleanup()
  }, [cleanup])
  //función principal para iniciar el reconocimiento de voz, manejar los resultados y errores
  const startListening = useCallback(
    (opciones: { silenciosoSiNoHayVoz?: boolean } = {}) => {
      setError(null)
      silenciosoRef.current = opciones.silenciosoSiNoHayVoz === true

      if (!RecognitionClass) {
        setError('Este navegador no admite reconocimiento de voz. Usa Chrome o Edge.')
        return false
      }

      window.speechSynthesis?.cancel()

      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort()
        } catch {
          // Ya había terminado.
        }

        cleanup()
      }
      //se crea y configura el reconocimiento de voz
      const recognition = new RecognitionClass()

      recognition.lang = lang
      recognition.continuous = false
      recognition.interimResults = true //voz reconocida se envía al mismo sistema
      recognition.maxAlternatives = 1

      finalTextRef.current = ''
      currentTextRef.current = ''
      cancelledRef.current = false
      deliveredRef.current = false

      setTranscript('')

      recognition.onstart = () => {
        setIsListening(true)
      }
      //Obtiene la voz del usuario y la convierte en texto.
      recognition.onresult = (event) => {
        let interimText = ''
        let finalText = finalTextRef.current

        for (let index = event.resultIndex; index < event.results.length; index += 1) {
          const result = event.results[index]
          const text = result[0]?.transcript?.trim() || ''

          if (!text) continue

          if (result.isFinal) {
            finalText = `${finalText} ${text}`.trim()
          } else {
            interimText = `${interimText} ${text}`.trim()
          }
        }

        finalTextRef.current = finalText

        const combined = `${finalText} ${interimText}`.trim()

        currentTextRef.current = combined
        setTranscript(combined)
      }

      recognition.onerror = (event) => {
        if (event.error === 'aborted' && cancelledRef.current) return
        if (event.error === 'no-speech' && silenciosoRef.current) return

        setError(
          ERROR_MESSAGES[event.error] || event.message || `Error de reconocimiento: ${event.error}`,
        )
      }

      recognition.onend = finish
      recognitionRef.current = recognition

      try {
        recognition.start()
        return true
      } catch (startError) {
        cleanup()
        setIsListening(false)

        setError(
          startError instanceof Error
            ? startError.message
            : 'No fue posible iniciar el reconocimiento.',
        )

        return false
      }
    },
    [RecognitionClass, cleanup, finish, lang],
  )
  //Función para detener el reconocimiento de voz de manera controlada
  const stopListening = useCallback(() => {
    const recognition = recognitionRef.current

    if (!recognition) return

    try {
      recognition.stop()
    } catch {
      finish()
    }
  }, [finish])
  //Función para cancelar el reconocimiento de voz de manera inmediata
  const abortListening = useCallback(() => {
    cancelledRef.current = true

    try {
      recognitionRef.current?.abort()
    } catch {
      // Ya había terminado.
    }

    setIsListening(false)
    cleanup()
  }, [cleanup])

  useEffect(() => abortListening, [abortListening])

  return {
    isListening,
    transcript,
    error,
    isSupported,
    startListening,
    stopListening,
    abortListening,
  }
}
