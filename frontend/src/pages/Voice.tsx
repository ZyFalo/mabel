/**
 * Voice — Modo conversación por voz con avatar 2D animado de Mabel.
 *
 * Vive dentro del student layout — el sidebar sigue visible para no
 * romper la navegación habitual del estudiante.
 *
 * Flujo:
 *   idle → tap mic → listening (graba) → tap stop →
 *   thinking (ASR + sendMessage SSE; transcript en vivo) →
 *   speaking (TTS reproduce) → idle.
 *
 * El audio del usuario NO se persiste: ASR lo convierte a texto y se
 * envía como mensaje normal. La sesión se comparte con el chat texto.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useOutletContext, useParams } from 'react-router-dom'
import { Ear, EarOff, Mic, MicOff, Volume2, VolumeX, X, AlertCircle } from 'lucide-react'
// Mic se usa dos veces: en el chip "Voz" del header + en el boton del
// control bar. No quitar el import aunque parezca redundante.
import { salirDeUnaConversacionInaccesible } from '../utils/guardianDeConversacion'
import { formatApiError } from '../utils/apiError'
import { useConversacionEnPantalla } from '../hooks/useConversacionEnPantalla'
import {
  MensajeNoEnviado,
  TurnoSinRespuesta,
  avisoDelSaludoFallido,
  esSaludoSinGuardar,
  pedirSaludo,
  useChatStore,
} from '../stores/chatStore'
import { useToastStore } from '../stores/toastStore'
import { usePreferencesStore } from '../stores/preferencesStore'
import useSpeechRecognition from '../hooks/useSpeechRecognition'
import useTts, { sanitizeForTts } from '../hooks/useTts'
import useSubtitles from '../hooks/useSubtitles'
import useVoiceActivity from '../hooks/useVoiceActivity'
import Scrollable from '../components/ui/Scrollable'
import MabelStatus from '../components/voice/MabelStatus'
import { getMabelState } from '../utils/mabelStatus'
import useMediaQuery from '../hooks/useMediaQuery'
import SessionHeader from '../components/chat/SessionHeader'
import AvisoSinHistorial from '../components/chat/AvisoSinHistorial'
import AvisoDeTurno from '../components/chat/AvisoDeTurno'
import ConfirmModal from '../components/ui/ConfirmModal'
import type { StudentOutletContext } from '../types/studentOutlet'

/** Preferencia local: permitir interrumpir a Mabel hablándole encima. */
const BARGE_IN_KEY = 'mabel_barge_in'

/**
 * Retira las marcas de Markdown para mostrar.
 *
 * En el chat el texto pasa por `<Markdown>`, pero aquí no se puede: el
 * resaltado palabra a palabra necesita partir el texto en `<span>`, y eso
 * es incompatible con renderizar el árbol de Markdown. Como en modo voz lo
 * que se lee debe coincidir con lo que suena —y la voz tampoco pronuncia
 * los asteriscos—, se muestran limpios. A diferencia de `sanitizeForTts`,
 * aquí se conservan los saltos de línea: son la estructura del texto.
 */
function stripMarkdown(text: string): string {
  return text
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/(?<!\w)_([^_\n]+)_(?!\w)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^#+\s+/gm, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
}
import useLlmPrewarm from '../hooks/useLlmPrewarm'
import useEsperaDelModelo from '../hooks/useEsperaDelModelo'
import LayeredMabelAvatar, { type AvatarState } from '../components/voice/LayeredMabelAvatar'
import ReactiveRings from '../components/voice/ReactiveRings'

export default function Voice() {
  const { id } = useParams()
  const navigate = useNavigate()
  const addToast = useToastStore((s) => s.addToast)
  const { openCrisisAuto } = useOutletContext<StudentOutletContext>()

  const messages = useChatStore((s) => s.messages)
  const riskDetected = useChatStore((s) => s.riskDetected)
  const isStreaming = useChatStore((s) => s.isStreaming)
  const streamingText = useChatStore((s) => s.streamingText)
  const loadSession = useChatStore((s) => s.loadSession)
  const loadMessages = useChatStore((s) => s.loadMessages)
  const anadirSaludoEnMemoria = useChatStore((s) => s.anadirSaludoEnMemoria)
  const sendMessage = useChatStore((s) => s.sendMessage)
  const currentSession = useChatStore((s) => s.currentSession)
  const endSession = useChatStore((s) => s.endSession)
  const renameSession = useChatStore((s) => s.renameSession)

  // Silencio propio del modo voz, recordado aparte. Aquí hablar es la
  // función principal: silenciar un momento no debe apagar la lectura del
  // chat, que es otra preferencia (`tts_enabled`). Ver `useTts`.
  const { playTts, beginStream, pushStream, endStream, stopTts, isMuted, toggleMute } = useTts({
    storageKey: 'mabel_voice_muted',
  })
  const {
    currentWordIndex,
    startSubtitles,
    extendSubtitles,
    syncWord,
    finishSubtitles,
    stopSubtitles,
  } = useSubtitles()
  // Pre-warm Mabel-Gemma4 + polling 30s — vital en voice porque el
  // cold start sentado mirando un avatar inerte es peor UX que en
  // chat texto. El polling alimenta el chip de estado en el header.
  const llm = useLlmPrewarm({ pollIntervalMs: 30000 })

  // Route guard: si el usuario llega a /voice con sus preferencias
  // diciendo que NO quiere modo voz (master `voice_enabled` off o
  // sub `voice_mode_enabled` off), lo redirigimos al chat de texto.
  // Defaults a permitir para no romper sesiones legacy.
  const preferences = usePreferencesStore((s) => s.preferences)
  const prefsLoading = usePreferencesStore((s) => s.loading)
  const loadPrefs = usePreferencesStore((s) => s.loadPreferences)
  const accForGate = preferences?.accessibility as Record<string, unknown> | null
  const voiceEnabled = accForGate?.voice_enabled !== false
  const voiceModeEnabled = voiceEnabled && accForGate?.voice_mode_enabled !== false

  // Asegura que preferences esten cargadas antes de cualquier mount-side
  // effect (mic init, greeting fetch, etc.). Sin esto, el avatar montaba
  // antes del guard y podia disparar request de permisos del mic en
  // usuarios que tenian voz desactivada — luego se redirigia al chat
  // pero el flash y el prompt nativo ya habian ocurrido.
  useEffect(() => {
    if (!preferences && !prefsLoading) {
      loadPrefs()
    }
  }, [preferences, prefsLoading, loadPrefs])

  useEffect(() => {
    if (!preferences) return // todavia cargando, esperar
    if (!voiceModeEnabled && id) {
      navigate(`/session/${id}/chat`, { replace: true })
    }
  }, [voiceModeEnabled, preferences, id, navigate])

  const [state, setState] = useState<AvatarState>('idle')
  const [lastUserText, setLastUserText] = useState<string | null>(null)
  const [isProcessing, setIsProcessing] = useState(false)
  const [showEndModal, setShowEndModal] = useState(false)
  // Hasta saber si habrá saludo, el micrófono espera (decisión del PO del
  // 2026-09-26). Voz tiene que cargar la conversación para saberlo, y en
  // ese hueco se podía empezar a hablar y el saludo llegaba encima.
  const [comprobandoSaludo, setComprobandoSaludo] = useState(true)
  // Quién marcó 'thinking': el saludo o un mensaje. La espera del saludo
  // solo devuelve a reposo la que ella misma marcó.
  const saludoEnCurso = useRef(false)
  // Capa 1 — la espera durante 'thinking', con el perfil que toque al
  // modelo (caliente o de arranque en frío). Voice no la tenía (solo
  // Chat), pero una espera larga mirando un avatar inerte es peor aún que
  // en el chat de texto. Audit 2026-05-24; los dos perfiles, 2026-09-26.
  const espera = useEsperaDelModelo({
    activa: state === 'thinking',
    estadoDelModelo: llm.status,
    sinPrimeraPalabra: !streamingText,
    recheck: llm.recheck,
  })
  // El turno que se quedó sin respuesta (P01): lo que se dijo y el aviso, que
  // se pinta en la conversación con «Reintentar» y «Decir otra cosa». Antes
  // era un aviso flotante que se iba solo.
  const [turnoFallido, setTurnoFallido] = useState<{ contenido: string; aviso: string } | null>(
    null,
  )
  const conversacionEnPantalla = useConversacionEnPantalla(id)
  // Adonde va el foco tras «Reintentar»: el botón se va con el aviso, y «Hablar»
  // está deshabilitado mientras se espera.
  const turnosRef = useRef<HTMLOListElement>(null)

  // Un turno: lo dicho, o el mismo de antes al reintentar (`avisoQueReintenta`, el
  // aviso que tenía: el mensaje ya está en el hilo y el servidor no lo guarda otra
  // vez ni lo repite en el contexto).
  const enviarTurno = useCallback(
    async (text: string, avisoQueReintenta?: string) => {
      if (!id) return
      const reintento = avisoQueReintenta !== undefined

      // Si para entonces el estudiante se fue, el aviso de la conversación no lo
      // vería nadie: avisa un toast global, con el recordatorio del SOS.
      const avisarTurnoFallido = (aviso: string) => {
        if (conversacionEnPantalla.current === id) {
          setTurnoFallido({ contenido: text, aviso })
        } else {
          addToast({ type: 'error', message: aviso })
        }
      }

      setIsProcessing(true)
      setLastUserText(text)
      setTurnoFallido(null)
      saludoEnCurso.current = false
      setState('thinking')

      try {
        await sendMessage(
          id,
          text,
          reintento ? { voiceMode: true, reintento: true } : { voiceMode: true },
        )
      } catch (error) {
        console.error('[Voice] sendMessage:', error)

        if (error instanceof TurnoSinRespuesta) {
          // Mabel no respondió: el aviso va en la conversación, tal cual, con el
          // recordatorio del SOS (B4) y «Reintentar» (P01).
          avisarTurnoFallido(error.message)
          setState('idle')
          return
        }

        // Si fallaba un reintento por otra cosa —un 429, un 409—, vuelve el aviso
        // que tenía, con su «Reintentar» y su recordatorio del SOS. Antes se
        // quedaba sin aviso ni salida.
        if (avisoQueReintenta !== undefined) avisarTurnoFallido(avisoQueReintenta)

        addToast({
          type: 'error',
          // El aviso del servidor ya es una frase completa (un 429 dice
          // cuánto esperar); no se le antepone nada.
          message:
            error instanceof MensajeNoEnviado
              ? error.message
              : formatApiError(error, 'No pude enviar el mensaje.'),
        })

        setState('idle')
      } finally {
        setIsProcessing(false)
      }
    },
    [id, sendMessage, addToast, conversacionEnPantalla],
  )

  const handleRecognizedText = useCallback(
    async (recognizedText: string) => {
      if (!id) return

      const text = recognizedText.trim()

      if (!text) {
        addToast({
          type: 'warning',
          message: 'No detectamos lo que dijiste. Intenta de nuevo.',
        })

        setState('idle')
        return
      }

      await enviarTurno(text)
    },
    [id, addToast, enviarTurno],
  )

  const {
    isListening,
    transcript: liveTranscript,
    error: micError,
    isSupported: speechRecognitionSupported,
    startListening,
    stopListening,
    abortListening,
  } = useSpeechRecognition({
    onFinalTranscript: handleRecognizedText,
  })

  // Si el reconocimiento termina sin texto, useSpeechRecognition no invoca
  // onFinalTranscript y el estado visual quedaría clavado en 'listening'.
  useEffect(() => {
    if (!isListening && state === 'listening' && !isProcessing) {
      setState('idle')
    }
  }, [isListening, state, isProcessing])

  // Cleanup: si el usuario sale con TTS reproduciéndose, paramos el audio.
  useEffect(() => {
    return () => {
      abortListening()
      stopTts()
    }
  }, [abortListening, stopTts])

  // Carga inicial sesión + mensajes. Si la sesión tiene check-in pero
  // ningún mensaje todavía (entrada directa a /voice sin pasar antes
  // por /chat), disparamos el greeting con `voice_mode=true` para que
  // suene natural en TTS — sin esto el primer mensaje vendría en
  // formato texto (markdown/emojis) que el TTS lee literal.
  useEffect(() => {
    if (!id) return
    let cancelled = false
    ;(async () => {
      try {
        const session = await loadSession(id)
        if (cancelled) return
        await loadMessages(id)
        if (cancelled) return
        const msgs = useChatStore.getState().messages
        if (msgs.length === 0 && session.checkin_completed_at) {
          // Mientras llega el saludo, Mabel está pensando (2026-09-26). Es
          // la primera llamada al modelo de la sesión, la que más
          // probablemente cae en un arranque en frío, y antes la píldora
          // decía «Toca el micrófono para hablar». Ahora cuenta la espera,
          // y el micrófono espera al saludo (decisión del PO): el botón
          // «Hablar» no se habilita con Mabel pensando.
          saludoEnCurso.current = true
          setState('thinking')
          setComprobandoSaludo(false)
          try {
            // En un stream con latido, como en el chat (`pedirSaludo`).
            const saludo = await pedirSaludo(id, { voiceMode: true })
            // Como en el chat: sin historial el saludo no se guardó, y
            // recargar el hilo lo perdería (ARQ2-01). Va al hilo en memoria
            // aunque el estudiante ya haya salido de Voz: el servidor ya lo
            // dio por dado y no lo vuelve a generar, así que tirarlo aquí lo
            // perdía para siempre. El store no lo pinta en otra conversación
            // (validación de `flujo-del-estudiante`, C2). `cancelled` queda
            // para lo que es de esta pantalla: recargar el hilo y los avisos.
            if (esSaludoSinGuardar(saludo)) anadirSaludoEnMemoria(id, saludo)
            else if (!cancelled) await loadMessages(id)
          } catch (err) {
            // El saludo es best-effort: si falla, la sesión sigue abierta.
            // Pero ya no en silencio. Hasta el cambio `saludo-con-latido` un
            // saludo en frío no llegaba nunca: viajaba como JSON, sin latido,
            // y Cloudflare corta a los 125 s una respuesta que no ha empezado.
            // Con latido ya no lo corta, pero la conexión se puede caer igual,
            // o el stream acabar sin el saludo. Se avisa como en el chat: con un
            // 429 (R-4) se dice cuánto esperar, y con el motor sin configurar,
            // el aviso que manda el servidor (`avisoDelSaludoFallido`).
            if (!cancelled) {
              addToast({
                type: 'error',
                message: avisoDelSaludoFallido(
                  err,
                  'Mabel no pudo iniciar el saludo. Toca «Hablar» para comenzar.',
                ),
              })
            }
          } finally {
            // Solo la espera que marcó el saludo: si entre tanto la tomó un
            // mensaje, o un error del micrófono cambió el estado, se queda.
            if (saludoEnCurso.current) {
              saludoEnCurso.current = false
              setState((actual) => (actual === 'thinking' ? 'idle' : actual))
            }
          }
        } else {
          setComprobandoSaludo(false)
        }
      } catch (err) {
        // Una conversación que no se puede abrir avisa y lleva a Inicio, como
        // en el chat y en el cierre. Hasta el 2026-10-17 el modo voz se
        // quedaba en su pantalla con «No se pudo cargar la sesión» y nadie
        // detrás (DEF-14).
        if (!cancelled) salirDeUnaConversacionInaccesible(err, navigate, addToast)
        // Sin conversación no hay saludo que esperar: el micrófono no se
        // queda bloqueado.
        setComprobandoSaludo(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [id, loadSession, loadMessages, anadirSaludoEnMemoria, addToast, navigate])

  // ── Escucha continua ─────────────────────────────────────────────
  // Tras cada respuesta el micrófono se reabre solo, si «Escucha continua»
  // está activa. Hasta el 2026-09-15 ese interruptor solo permitía
  // interrumpir a Mabel mientras hablaba; al terminar, el micrófono quedaba
  // cerrado y había que tocar «Hablar» otra vez. El PO lo describió así:
  // «la escucha continua no es tan continua».
  //
  // `reabrirRef` la conduce desde los puntos donde Mabel acaba. Va en un ref
  // porque esos puntos son promesas que se resuelven renders después, y
  // tienen que llamar a la versión vigente, con el interruptor actual.
  const reabrirRef = useRef<() => void>(() => {})
  // Alguien ya se hizo cargo del micrófono: la interrupción por voz o el
  // botón «Hablar». Reabrir encima abortaría el reconocimiento que acaba de
  // empezar y se perdería lo que el estudiante está diciendo.
  const interrumpidaRef = useRef(false)
  // Una respuesta puede terminar de sonar después de salir de la pantalla;
  // reabrir ahí dejaría el micrófono escuchando en otra vista.
  const montadoRef = useRef(true)

  // Sincroniza avatar con isStreaming.
  useEffect(() => {
    if (isStreaming) {
      interrumpidaRef.current = false
      saludoEnCurso.current = false
      setState('thinking')
    }
  }, [isStreaming])

  // ── Hablar mientras el modelo escribe ────────────────────────────
  // Antes se esperaba a que el SSE terminara para emitir la primera
  // palabra: con una respuesta de cuatro frases y ocho segundos de
  // generación, el estudiante escuchaba ocho segundos de silencio. Ahora
  // cada frase cerrada sale en cuanto está lista, y la espera percibida
  // pasa a ser la de la PRIMERA frase.
  const liveStreamRef = useRef<{ active: boolean; text: string }>({ active: false, text: '' })

  // ── El panel SOS, también en voz ─────────────────────────────────
  // Hasta el 2026-10-17 el modo voz no miraba `riskDetected`: quien le decía a
  // Mabel algo con una clave de riesgo dejaba el evento en la bandeja, pero el
  // panel con las líneas solo se abría en el chat. Ahora se abre igual, por la
  // primera capa o por la segunda (Mabel deriva a una línea de crisis; cambio
  // `deteccion-en-dos-capas`). Y mientras está abierto, Mabel
  // calla y el micrófono no escucha: no se reabre al terminar una respuesta ni lo
  // abre la interrupción por voz. El panel pide toda la atención, y quizá el
  // teléfono: una voz encima o un micrófono detrás trabajan en contra. Al
  // cerrarlo, el estudiante sigue con «Hablar».
  useEffect(() => {
    if (!riskDetected) return
    liveStreamRef.current.active = false
    stopTts()
    stopSubtitles()
    abortListening()
    openCrisisAuto()
    // Como en el chat: solo cuando cambia la señal. Las demás son estables.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [riskDetected])
  // A qué mensaje pertenece el resaltado activo, para no pintarlo sobre
  // uno viejo cuando el hilo crece.
  const [subtitleFor, setSubtitleFor] = useState<string | null>(null)
  // Mueve la boca al ritmo de las palabras que la voz va pronunciando.
  const [wordTick, setWordTick] = useState(0)
  // El mismo corte que usa el CSS para pasar a dos columnas.
  const isTwoColumn = useMediaQuery('(min-width: 900px)')
  // El mismo corte que usa la cabecera del chat para compactar sus botones.
  const isDesktop = useMediaQuery('(min-width: 768px)')

  // El modo voz ocupa exactamente el alto disponible: aquí no se navega
  // hacia abajo, se conversa. El <main> del layout es `overflow-y: auto`,
  // así que en cuanto el contenido no cabía asomaba la barra de scroll de
  // la PÁGINA —gris del sistema, pegada al sidebar— además de la de la
  // conversación. La clase se retira al salir para no afectar al chat.
  useEffect(() => {
    document.body.classList.add('modo-voz')
    return () => document.body.classList.remove('modo-voz')
  }, [])

  // El scroll de la transcripción lo conduce quien lo posee, no la burbuja:
  // dentro del hijo había que localizar el contenedor con `closest`, y
  // cualquier cambio de estructura lo rompía en silencio.
  const transcriptRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (currentWordIndex < 0) return
    const scroller = transcriptRef.current
    const word = scroller?.querySelector<HTMLElement>('[data-word-active]')
    if (!scroller || !word) return

    const wordBox = word.getBoundingClientRect()
    const viewBox = scroller.getBoundingClientRect()
    const holgura = 12
    const fuera = wordBox.bottom > viewBox.bottom - holgura || wordBox.top < viewBox.top + holgura
    if (!fuera) return

    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    scroller.scrollTo({
      // La línea que suena queda a un tercio de la altura, que es donde se
      // lee cómodo: pegada al borde obliga a perseguirla.
      top: scroller.scrollTop + (wordBox.top - viewBox.top) - viewBox.height * 0.35,
      behavior: reduce ? 'auto' : 'smooth',
    })
  }, [currentWordIndex])
  // Etapas de la espera, con los mismos cortes que en el chat: mientras el
  // modelo despierta, Mabel levanta la mirada en vez de quedarse fija.
  //
  // Era un ternario duplicado del de `Chat.tsx`, con los mismos cortes
  // escritos otra vez a mano. Los dos leen ahora la misma espera: duplicar
  // la regla es lo que permitió que el 2026-09-21 se descalibrara sin que
  // nadie lo notara.
  const thinkingStage = espera.cara

  useEffect(() => {
    // Con el panel SOS abierto, Mabel no empieza a hablar (ver «El panel SOS»).
    if (!isStreaming || isMuted || !streamingText || riskDetected) return
    const live = liveStreamRef.current
    if (!live.active) {
      live.active = true
      beginStream((spokenIndex) => {
        setState('speaking')
        setWordTick((tick) => tick + 1)
        syncWord(spokenIndex)
      })
      // Los subtítulos se alinean contra el texto que va llegando; cada
      // `pushStream` los reajusta con lo acumulado hasta ese momento.
      startSubtitles(stripMarkdown(streamingText), sanitizeForTts(streamingText))
      setSubtitleFor('streaming')
    } else {
      // El texto crece mientras se lee: se reajusta el mapa sin mover la
      // palabra activa.
      extendSubtitles(stripMarkdown(streamingText), sanitizeForTts(streamingText))
    }
    live.text = streamingText
    pushStream(streamingText)
  }, [
    isStreaming,
    streamingText,
    isMuted,
    riskDetected,
    beginStream,
    pushStream,
    syncWord,
    startSubtitles,
    extendSubtitles,
  ])

  // TTS solo para respuestas generadas en este modo (no narrar historial).
  const ttsHandledRef = useRef<Set<string>>(new Set())
  const initialMessagesMarkedRef = useRef(false)

  useEffect(() => {
    if (messages.length === 0) return
    if (initialMessagesMarkedRef.current) return
    messages.forEach((m) => {
      if (m.role === 'assistant') ttsHandledRef.current.add(m.id)
    })
    initialMessagesMarkedRef.current = true
  }, [messages])

  // Un turno que terminó sin nada que leer. `isStreaming` pone 'thinking', y solo
  // el efecto de abajo, que lee cada respuesta nueva, lo quitaba: con un turno
  // lanzado desde el chat que fallaba o se cortaba, «Hablar» se quedaba
  // deshabilitado (el `catch` de `enviarTurno` solo cubre los de esta pantalla). Va
  // antes que ese efecto, que marca como atendida la respuesta que va a leer.
  const veniaEsperandoRef = useRef(false)
  useEffect(() => {
    if (isStreaming) {
      veniaEsperandoRef.current = true
      return
    }
    if (!veniaEsperandoRef.current) return
    veniaEsperandoRef.current = false
    const hilo = useChatStore.getState().messages
    const ultimo = hilo[hilo.length - 1]
    if (ultimo?.role === 'assistant' && !ttsHandledRef.current.has(ultimo.id)) return
    setState((actual) => (actual === 'thinking' ? 'idle' : actual))
  }, [isStreaming])

  useEffect(() => {
    if (isStreaming) return
    const last = messages[messages.length - 1]
    if (!last || last.role !== 'assistant') return
    if (last.id.startsWith('temp-')) return
    if (ttsHandledRef.current.has(last.id)) return
    ttsHandledRef.current.add(last.id)

    // Con la voz silenciada no hay nada que leer, pero la respuesta sí
    // llegó, y la pantalla tiene que enterarse.
    //
    // Antes esta condición iba arriba, junto a `isStreaming`, y cortaba el
    // efecto entero. Pero este efecto es el ÚNICO camino que devuelve el
    // estado a 'idle' después de 'thinking': con la voz silenciada, la
    // respuesta aparecía en la conversación mientras Mabel seguía
    // «tomándose su tiempo para entenderte» indefinidamente, y el botón
    // Hablar no volvía. Reportado por el PO el 2026-09-15: «mabel no
    // responde, se queda callada. Lo que debería ocurrir es todo normal,
    // solo que sin reproducir la voz».
    //
    // Se marca como atendida ANTES de salir para que, si luego se activa la
    // voz, no se lea de golpe una respuesta que ya pasó.
    //
    // Con el panel SOS abierto pasa lo mismo: la respuesta se queda escrita y
    // Mabel no la lee encima del panel (ver «El panel SOS, también en voz»).
    if (isMuted || useChatStore.getState().riskDetected) {
      liveStreamRef.current.active = false
      stopSubtitles()
      setState('idle')
      reabrirRef.current()
      return
    }

    // Si ya veníamos hablando en directo, solo hay que cerrar la emisión
    // con el texto definitivo: la mayor parte ya sonó. Volver a lanzar
    // `playTts` aquí repetiría la respuesta entera.
    const live = liveStreamRef.current
    if (live.active) {
      live.active = false
      setState('speaking')
      setSubtitleFor(last.id)
      // Ya se venía leyendo: solo se reajusta contra el texto definitivo.
      extendSubtitles(stripMarkdown(last.content), sanitizeForTts(last.content))
      endStream(last.content)
        .then(() => {
          finishSubtitles()
          if (interrumpidaRef.current) return
          setState('idle')
          reabrirRef.current()
        })
        .catch(() => {
          stopSubtitles()
          setState('idle')
        })
      return
    }

    setState('speaking')
    setSubtitleFor(last.id)
    startSubtitles(stripMarkdown(last.content), sanitizeForTts(last.content))
    playTts(last.content, (spokenIndex) => {
      setWordTick((tick) => tick + 1)
      syncWord(spokenIndex)
    })
      .then((ms) => {
        if (ms > 0) finishSubtitles()
        else stopSubtitles()
        if (interrumpidaRef.current) return
        setState('idle')
        reabrirRef.current()
      })
      .catch(() => {
        stopSubtitles()
        setState('idle')
      })
  }, [
    messages,
    isStreaming,
    isMuted,
    playTts,
    endStream,
    startSubtitles,
    finishSubtitles,
    stopSubtitles,
    extendSubtitles,
    syncWord,
  ])

  // Errores del mic → estado error.
  useEffect(() => {
    if (micError) {
      setState('error')
      addToast({ type: 'error', message: micError })
    }
  }, [micError, addToast])

  // ── Acciones ──────────────────────────────────────────────────────

  // ── Interrumpir a Mabel ───────────────────────────────────────────
  // Desactivado por defecto en iOS: allí abrir el micrófono mientras suena
  // audio puede cambiar la ruta de salida y bajar el volumen, así que sale
  // más caro de lo que aporta. En el resto, activo salvo que se apague.
  const esIOS =
    typeof navigator !== 'undefined' &&
    (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))
  const [bargeInEnabled, setBargeInEnabled] = useState(() => {
    const guardado = localStorage.getItem(BARGE_IN_KEY)
    if (guardado !== null) return guardado === 'true'
    return !esIOS
  })

  const toggleBargeIn = useCallback(() => {
    setBargeInEnabled((activo) => {
      localStorage.setItem(BARGE_IN_KEY, String(!activo))
      return !activo
    })
  }, [])

  // Solo escucha mientras Mabel habla, que es cuando tiene sentido
  // interrumpirla. El detector es local y no envía audio a ningún sitio: el
  // reconocedor —que en Chrome sí manda audio a Google— se enciende después.
  useVoiceActivity({
    // Con el panel SOS abierto, nadie abre el micrófono hablando encima.
    enabled: bargeInEnabled && state === 'speaking' && !riskDetected,
    onSpeechStart: () => {
      interrumpidaRef.current = true
      stopTts()
      stopSubtitles()
      setState('listening')
      if (!startListening()) setState('error')
    },
  })

  const handleMicToggle = useCallback(() => {
    if (!id || isProcessing || isStreaming || comprobandoSaludo) return

    if (isListening) {
      stopListening()
      return
    }

    interrumpidaRef.current = true
    stopTts()
    setState('listening')

    const started = startListening()

    if (!started) {
      setState('error')
    }
  }, [
    id,
    isProcessing,
    isStreaming,
    comprobandoSaludo,
    isListening,
    stopListening,
    stopTts,
    startListening,
  ])

  // «Decir otra cosa» (P01): se va el aviso y se abre el micrófono, como con
  // «Hablar». Lo dicho antes se queda en la conversación.
  const decirOtraCosa = useCallback(() => {
    setTurnoFallido(null)
    handleMicToggle()
  }, [handleMicToggle])

  // El aviso aparece al final de la conversación: se lleva a la vista.
  useEffect(() => {
    if (!turnoFallido) return
    const scroller = transcriptRef.current
    scroller?.scrollTo({ top: scroller.scrollHeight })
  }, [turnoFallido])

  const escuchandoRef = useRef(isListening)
  useEffect(() => {
    escuchandoRef.current = isListening
  }, [isListening])

  useEffect(() => {
    montadoRef.current = true
    return () => {
      montadoRef.current = false
    }
  }, [])

  useEffect(() => {
    reabrirRef.current = () => {
      if (!bargeInEnabled || !montadoRef.current) return
      if (escuchandoRef.current || useChatStore.getState().isStreaming) return
      // Ni con el panel SOS abierto: detrás de él no se escucha a nadie.
      if (useChatStore.getState().riskDetected) return
      // En otra pestaña no hay nadie mirando a quién hablarle, y en Chrome el
      // audio del micrófono abierto viaja a Google.
      if (document.visibilityState !== 'visible') return
      setState('listening')
      // Si no hablas, se cierra solo y en silencio. Si el navegador no deja
      // abrirlo sin un toque (iOS), se vuelve a esperar al botón.
      if (!startListening({ silenciosoSiNoHayVoz: true })) setState('idle')
    }
  })

  // «Finalizar sesión» no existía en el modo voz: había que volver al chat
  // para terminar. Antes de cerrar se calla a Mabel y se suelta el micrófono,
  // o la pantalla de cierre llegaría con la voz todavía sonando.
  async function handleEndSession() {
    if (!id) return
    stopTts()
    abortListening()
    try {
      await endSession(id)
      setShowEndModal(false)
      navigate(`/session/${id}/end`)
    } catch {
      addToast({
        type: 'error',
        message: 'No pudimos finalizar la conversación. Inténtalo de nuevo.',
      })
    }
  }

  const handleExit = useCallback(() => {
    stopTts()
    navigate(`/session/${id}/chat`)
  }, [id, navigate, stopTts])

  // ── Derived ──────────────────────────────────────────────────────

  // Capa 1 — durante 'thinking', el texto escala por la etapa de la espera
  // (la misma que el indicador del chat texto), con el perfil caliente o
  // el de arranque en frío. En 'idle', el texto se queda en "Toca el
  // micrófono" salvo cold pre-detectado (ahí avisamos antes del primer
  // mensaje).
  // Un único estado, contado en lenguaje de Mabel (ver `utils/mabelStatus`).
  const mabelState = getMabelState({
    avatarState: state,
    llmStatus: llm.status,
    waitStage: espera.etapa,
    micUnsupported: !speechRecognitionSupported,
    // Mientras se comprueba si habrá saludo, la píldora espera con el
    // micrófono, en vez de invitar a tocarlo.
    processing: isProcessing || comprobandoSaludo,
    awaitingGesture: state === 'idle',
  })

  const liveBubbles = useMemo(() => {
    const items: { role: string; text: string; id: string }[] = []
    const recent = isTwoColumn ? messages : messages.slice(-2)
    recent.forEach((m) => items.push({ role: m.role, text: stripMarkdown(m.content), id: m.id }))
    if (isStreaming && streamingText) {
      items.push({ role: 'assistant', text: stripMarkdown(streamingText), id: 'streaming' })
    }
    if (state === 'listening' && liveTranscript.trim()) {
      items.push({
        role: 'user',
        text: liveTranscript.trim(),
        id: 'speech-live',
      })
    } else if (
      state === 'thinking' &&
      lastUserText &&
      !items.some((item) => item.role === 'user' && item.text === lastUserText)
    ) {
      items.push({
        role: 'user',
        text: lastUserText,
        id: 'user-temp',
      })
    }
    // Con dos columnas hay alto de sobra para releer la conversación; en
    // vertical solo caben los últimos turnos sin comerse a Mabel.
    return isTwoColumn ? items : items.slice(-2)
  }, [messages, isStreaming, streamingText, state, lastUserText, isTwoColumn])

  // Al abrir, la conversación arranca por el final: lo último hablado es
  // el contexto de lo que va a pasar ahora, no el principio de la sesión.
  // Después, cada turno nuevo solo arrastra el scroll si ya se estaba
  // mirando el final; si el estudiante subió a releer, no se le secuestra.
  const initialAnchorRef = useRef(false)
  useEffect(() => {
    const scroller = transcriptRef.current
    if (!scroller || liveBubbles.length === 0) return

    if (!initialAnchorRef.current) {
      // Sin animación: al abrir no hay nada que «seguir», ya se empieza ahí.
      scroller.scrollTop = scroller.scrollHeight
      initialAnchorRef.current = true
      return
    }

    const nearBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 160
    if (!nearBottom) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    scroller.scrollTo({ top: scroller.scrollHeight, behavior: reduce ? 'auto' : 'smooth' })
  }, [liveBubbles.length])

  // Loader solo MIENTRAS preferences carga. Si ya cargo y vino null
  // (404 = student sin preferences row), seguimos al render con los
  // defaults (voice_enabled/voice_mode_enabled =true por accForGate),
  // sino el usuario queda con spinner infinito.
  if (!preferences && prefsLoading) {
    return (
      <div
        style={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'var(--ink-50)',
        }}
      >
        <div
          style={{
            width: 32,
            height: 32,
            border: '3px solid var(--ink-200)',
            borderTopColor: 'var(--mabel-600)',
            borderRadius: '50%',
            animation: 'rotate 0.8s linear infinite',
          }}
          aria-label="Cargando"
        />
      </div>
    )
  }

  return (
    <div
      className="mode-enter"
      style={{
        flex: 1,
        position: 'relative',
        overflow: 'hidden',
        background:
          'radial-gradient(ellipse at 50% 35%, #FFF5F4 0%, var(--ink-50) 55%, #F2EAE7 100%)',
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
      }}
    >
      {/* Backdrop sutil */}
      <div
        aria-hidden
        style={{
          position: 'absolute',
          inset: 0,
          background:
            'radial-gradient(circle at 20% 80%, rgba(165,25,22,0.06) 0%, transparent 40%), radial-gradient(circle at 80% 20%, rgba(165,25,22,0.04) 0%, transparent 40%)',
          pointerEvents: 'none',
        }}
      />

      {/* ───────── CABECERA ─────────
          Simétrica a la del chat: mismo alto, mismo hairline, mismo
          cristal. A la izquierda el nombre de la conversación; a la
          derecha la píldora que devuelve al chat, en el sitio exacto
          donde el chat pone la que trae aquí. Ir y volver ocupan la
          misma esquina.

          Se fueron tres cosas el 2026-09-14:
          · El botón «Volver» de la izquierda, que rompía la simetría.
          · El chip «Voz», que etiquetaba la pantalla en la que ya estás
            —el avatar a tamaño completo y el micrófono ya lo dicen.
          · El temporizador, que contaba en alto cuánto llevabas hablando
            de lo que te preocupa. En una conversación de bienestar eso
            no informa: mete prisa. La duración sigue registrándose y se
            consulta después, en la ficha de la conversación.

          Desde el 2026-09-15 la cabecera es `SessionHeader`, la misma del
          chat, a petición del PO: solo cambia el botón que lleva a la otra
          pantalla. Con ella vuelven al modo voz el SOS, el contexto inicial y
          «Finalizar sesión». */}
      <SessionHeader
        modo="voz"
        titulo={currentSession?.topic_hint || 'Conversación'}
        sesionTerminada={!!currentSession?.ended_at}
        // El estado ya se cuenta bajo Mabel, que en esta pantalla siempre está.
        mostrarEstado={false}
        estadoLlm={llm.status}
        compacto={!isDesktop}
        vozDisponible
        onCambiarModo={handleExit}
        checkin={{
          payload: currentSession?.checkin_payload ?? null,
          completedAt: currentSession?.checkin_completed_at ?? null,
          startedAt: currentSession?.started_at ?? null,
          sessionId: id ?? null,
        }}
        onFinalizar={() => setShowEndModal(true)}
        // La cabecera es la misma que la del chat desde el 2026-09-15, así
        // que el renombrado también: cambiarlo aquí y verlo allí es lo que
        // el estudiante espera de una sola conversación en dos pantallas.
        onRenombrar={
          id
            ? async (nombre) => {
                try {
                  await renameSession(id, nombre)
                } catch {
                  addToast({
                    type: 'error',
                    message: 'No pudimos cambiar el nombre. Inténtalo de nuevo.',
                  })
                }
              }
            : undefined
        }
      />
      <ConfirmModal
        open={showEndModal}
        title="¿Finalizar la conversación?"
        message={
          preferences?.save_history
            ? 'Podrás ver esta conversación en tu historial.'
            : 'Tienes el historial apagado, así que esta conversación no se guardará.'
        }
        confirmLabel="Finalizar"
        onConfirm={handleEndSession}
        onCancel={() => setShowEndModal(false)}
      />

      {/* ───────── CUERPO ─────────
          En móvil se apila: Mabel, la conversación y los controles. A
          partir de 900 px pasa a dos columnas —Mabel y sus controles a un
          lado, la conversación al otro— y la recolocación la hace CSS Grid
          por áreas, sin reordenar el DOM: el orden de lectura para un
          lector de pantalla se mantiene igual en ambos casos. */}
      <div className="voice-layout">
        {/* ───────── ZONA AVATAR ─────────
            Región con nombre propio: dentro viven el retrato, el nombre y
            el estado de Mabel. El nombre lo pone el encabezado que ya se
            ve —«Mabel»—, no una etiqueta paralela. */}
        <section
          aria-labelledby="nombre-mabel"
          className="voice-area-avatar"
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            position: 'relative',
            zIndex: 1,
            minHeight: 0,
            // `gap` y `padding` van en `.voice-area-avatar` (index.css): en un
            // móvil bajo se aprietan para dejarle a Mabel ese alto.
          }}
        >
          {/* Avatar + marco oscuro + rings reactivos */}
          <div
            style={{
              position: 'relative',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              // Si falta alto, Mabel se encoge en vez de salirse: la cara no
              // pasa bajo la cabecera ni la conversación tapa su nombre y su
              // píldora (validación de `flujo-del-estudiante`, I1). El marco
              // se ajusta con `max-height: 100%` (`.voice-avatar-frame`).
              flex: '0 1 auto',
              minHeight: 0,
            }}
          >
            <ReactiveRings state={state} />
            {/* Mabel va sobre el papel, sin caja. Antes vivía dentro de un
              marco con un gradiente casi negro (#1f1c1b→#1a1716) que la
              dejaba pegada ENCIMA de la página en lugar de dentro de ella,
              y era la única superficie oscura de toda la app. Ahora la
              separa del fondo un halo cálido, como en Home. */}
            <div className="voice-avatar-frame">
              <div className="voice-avatar-halo" aria-hidden />
              <div className="voice-avatar-figure mabel-depth">
                <LayeredMabelAvatar
                  state={state}
                  wordTick={wordTick}
                  followPointer
                  thinkingStage={thinkingStage}
                />
              </div>
            </div>
          </div>

          {/* Nombre + chip de estado */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 8,
              flexShrink: 0,
            }}
          >
            {/* «Mabel» era un div que hacía de encabezado; ahora lo es.
                `<h2>` porque cuelga del `<h1>` con el nombre de la
                conversación, sin saltar nivel. `margin: 0` delante anula
                el margen propio del navegador: el espaciado lo sigue
                poniendo el `gap` del contenedor, igual que antes. */}
            <h2
              id="nombre-mabel"
              className="font-display"
              style={{
                margin: 0,
                fontSize: 'var(--text-lg)',
                fontWeight: 600,
                color: 'var(--ink-900)',
              }}
            >
              Mabel
            </h2>
            <MabelStatus state={mabelState} />
          </div>
        </section>

        {/* ───────── ZONA TRANSCRIPT (altura reservada, con scroll) ─────────
          `flex-shrink: 0` + `minHeight` garantizan que SIEMPRE tenga este
          espacio aunque no haya burbujas.

          Con `overflow: hidden` una respuesta larga se cortaba por arriba y
          no había forma de seguirla. Ahora la zona tiene scroll propio y lo
          conduce la lectura: cada palabra que Mabel pronuncia se trae a la
          vista, así que el texto avanza solo al ritmo de su voz.

          Las burbujas se pegan abajo con `margin-top: auto` en el hijo y no
          con `align-items: flex-end`: en un contenedor con scroll, flex-end
          recorta el contenido por arriba e impide llegar a él.

          Sin historial, el aviso va al pie de esta franja, entre la
          conversación y la barra: como en el chat, junto a donde se habla.
          Vive DENTRO de la altura reservada de la conversación, así que no se
          la quita a Mabel. Hasta la validación del 2026-09-26 iba bajo la
          barra, y en un móvil corriente su altura empujaba la cara de Mabel
          bajo la cabecera y tapaba su nombre y su píldora (I1). */}
        <div className="voice-area-transcript">
          <Scrollable
            scrollerRef={transcriptRef}
            wrapperClassName="voice-scroll-wrap"
            className="voice-transcript"
            // La altura la define el envoltorio, que es quien ocupa el
            // hueco del layout; aquí solo se desplaza.
            style={{
              padding: '18px 24px 12px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              overscrollBehavior: 'contain',
            }}
          >
            {/* Los turnos son una secuencia ordenada, igual que el hilo del
              chat: `<ol>` de `<li>`, y no una pila de divs. Un lector de
              pantalla anuncia entonces «lista de N elementos» y deja saltar
              de un turno al siguiente, que es como se relee una
              conversación.

              La lista NO tiene más hijos directos que los turnos: ni ancla
              de desplazamiento ni indicador de escritura —el desplazamiento
              lo conduce `transcriptRef` sobre el contenedor, y el estado de
              Mabel vive arriba, junto al retrato—. Es la comprobación que
              TypeScript no hace: un `<ol>` con hijos que no son `<li>` da
              HTML inválido y compila igual.

              `margin: 0` va DELANTE de `marginTop: 'auto'`: al revés, el
              atajo borraría el `auto` y las burbujas dejarían de pegarse
              abajo. */}
            <ol
              ref={turnosRef}
              tabIndex={-1}
              aria-label="Turnos de la conversación"
              style={{
                outline: 'none',
                width: '100%',
                maxWidth: 560,
                listStyle: 'none',
                margin: 0,
                padding: 0,
                marginTop: 'auto',
                display: 'flex',
                flexDirection: 'column',
                // Ritmo entre turnos: con 6 px las burbujas se amontonaban y
                // no se veía dónde acababa una intervención y empezaba otra.
                gap: 22,
              }}
            >
              {liveBubbles.map((m, i, arr) => (
                <VoiceBubble
                  key={m.id}
                  role={m.role}
                  text={m.text}
                  // Atenuar el turno anterior solo tiene sentido cuando se ven
                  // dos: con la conversación entera delante, dejar el primero
                  // apagado no significa nada.
                  fading={!isTwoColumn && i === 0 && arr.length > 1}
                  highlightIndex={
                    m.role === 'assistant' && (m.id === subtitleFor || m.id === 'streaming')
                      ? currentWordIndex
                      : -1
                  }
                />
              ))}
            </ol>
            {/* El turno que se quedó sin respuesta (P01), debajo de lo que se
                dijo. Fuera de la lista: no es un turno de la conversación. */}
            {turnoFallido && !isStreaming && (
              <div style={{ width: '100%', maxWidth: 560, marginTop: 16 }}>
                <AvisoDeTurno
                  aviso={turnoFallido.aviso}
                  onReintentar={() => {
                    turnosRef.current?.focus({ preventScroll: true })
                    void enviarTurno(turnoFallido.contenido, turnoFallido.aviso)
                  }}
                  onOtraCosa={decirOtraCosa}
                  textoOtraCosa="Decir otra cosa"
                  ocupado={isProcessing}
                />
              </div>
            )}
          </Scrollable>
          {preferences?.save_history === false && (
            <div className="voice-aviso">
              <AvisoSinHistorial />
            </div>
          )}
        </div>

        {/* ───────── ZONA CONTROLES ───────── */}
        <div
          className="voice-area-controls"
          style={{
            position: 'relative',
            zIndex: 3,
            padding: '0 24px 20px',
            display: 'flex',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <div
            className="voice-controls"
            style={{
              display: 'flex',
              alignItems: 'center',
              borderRadius: 999,
              background: 'var(--white)',
              border: '1px solid var(--ink-200)',
              boxShadow: 'var(--shadow-lg)',
              backdropFilter: 'blur(12px)',
            }}
          >
            {/* GRUPO 1 — los dos interruptores de la conversación.
                Van juntos y algo más apretados entre sí que con el resto:
                son la misma clase de cosa, y agruparlos deja claro que
                ninguno de los dos es la acción principal.

                Sus etiquetas describen CÓMO ESTÁ, nunca qué pasará al
                pulsar. Antes convivían las dos convenciones en la misma
                barra —«Silenciar voz» decía la acción y «Habla cuando
                quieras» decía el estado—, y por eso «Habla al tocar»
                resultaba ambiguo: no se sabía si era lo que hace o lo que
                es. El botón del chat ya usaba el criterio de estado
                («Voz activa»), así que ahora coinciden. */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--vc-gap-in, 6px)' }}>
              <ControlButton
                icon={isMuted ? <VolumeX size={18} /> : <Volume2 size={18} />}
                label={isMuted ? 'Voz silenciada' : 'Voz activa'}
                onClick={toggleMute}
                active={isMuted}
              />

              {/* El estudiante debe poder ver y decidir si se le escucha
                mientras Mabel habla. La etiqueta habla de lo que él puede
                hacer, no de lo que le hace a Mabel: «cortarla» describía
                una acción brusca contra ella, el tono contrario al de un
                espacio de acompañamiento. Y «no te escucha» sonaba a
                desatención cuando solo significa tocar el micrófono. */}
              <ControlButton
                icon={bargeInEnabled ? <Ear size={18} /> : <EarOff size={18} />}
                label={bargeInEnabled ? 'Escucha continua' : 'Escucha al tocar'}
                onClick={toggleBargeIn}
                active={!bargeInEnabled}
              />
            </div>

            {/* GRUPO 2 — la acción. Es a lo que se viene a esta pantalla. */}
            <ControlButton
              icon={isListening ? <MicOff size={22} /> : <Mic size={22} />}
              label={isListening ? 'Enviar' : isProcessing ? 'Procesando…' : 'Hablar'}
              primary
              size="lg"
              recording={isListening}
              disabled={
                isProcessing || comprobandoSaludo || state === 'thinking' || state === 'speaking'
              }
              onClick={handleMicToggle}
            />

            {/* GRUPO 3 — la salida, apartada tras una línea. Terminar no
                es un control de la conversación: es dejarla. */}
            <div
              style={{
                width: 1,
                alignSelf: 'stretch',
                background: 'var(--ink-200)',
                margin: '4px 0',
              }}
            />

            <ControlButton icon={<X size={18} />} label="Terminar" danger onClick={handleExit} />
          </div>
        </div>
      </div>

      {micError && (
        <div
          style={{
            position: 'absolute',
            top: 76,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 5,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            padding: '8px 14px',
            background: 'var(--danger-50)',
            color: 'var(--danger-700)',
            border: '1px solid var(--danger-200)',
            borderRadius: 999,
            fontSize: 12.5,
            fontWeight: 600,
          }}
        >
          <AlertCircle size={14} />
          {micError}
        </div>
      )}
    </div>
  )
}

// ── Sub-componentes ────────────────────────────────────────────────

/**
 * El turno anterior, atenuado. En móvil se ven los dos últimos turnos y el
 * anterior pasa a segundo plano, pero se tiene que seguir leyendo (Q-5,
 * decisión del PO del 2026-09-26: ningún texto del estudiante bajo 4,5:1).
 * Hasta esa fecha se atenuaba con `opacity: 0.55` sobre la burbuja entera: el
 * blanco sobre el rojo quedaba en 3:1 y la tinta de Mabel en 4,2:1. Con
 * colores en vez de opacidad, el contraste no depende del fondo de la página
 * y axe lo mide igual que lo pinta el navegador (con `opacity` no: mezcla el
 * texto dos veces y da de menos). Blanco sobre `--mabel-500`, 4,8:1;
 * `--ink-500` sobre blanco, 5,6:1, el mismo gris de las palabras ya leídas.
 * Lo vigilan `tokens-de-color.test.ts` y `e2e/contraste-del-estudiante.spec.ts`.
 */
const ATENUADO = {
  fondoDelEstudiante: 'var(--mabel-500)',
  tintaDeMabel: 'var(--ink-500)',
} as const

interface VoiceBubbleProps {
  role: string
  text: string
  fading?: boolean
  /** Palabra que Mabel pronuncia ahora mismo; -1 = sin resaltado. */
  highlightIndex?: number
}

function VoiceBubble({ role, text, fading, highlightIndex = -1 }: VoiceBubbleProps) {
  const isUser = role === 'user'
  // Resaltado palabra a palabra: solo se parte el texto cuando de verdad
  // hay una palabra activa, para no llenar el DOM de spans en cada burbuja.
  const words = highlightIndex >= 0 ? text.split(/(\s+)/) : null
  return (
    // La raíz es un `<li>` porque esta burbuja SIEMPRE es un turno dentro
    // del `<ol>` de la transcripción; si algún día se usara fuera de una
    // lista, habría que devolverle el `<div>`. Sin estilos nuevos: el
    // `list-style: none` del `<ol>` quita la viñeta y un elemento de lista
    // sin marcador se maqueta exactamente como el bloque que era.
    <li
      style={{
        width: '100%',
        textAlign: isUser ? 'right' : 'left',
      }}
    >
      <div
        // Mismo lenguaje que las burbujas del chat (D-25): radios de los
        // tokens, `--text-md`, y la de Mabel con hairline y sin sombra —
        // papel, no tarjeta flotante.
        style={{
          display: 'inline-block',
          maxWidth: '82%',
          padding: '11px 15px',
          background: isUser
            ? fading
              ? ATENUADO.fondoDelEstudiante
              : 'var(--mabel-600)'
            : 'var(--white)',
          color: isUser ? 'var(--white)' : fading ? ATENUADO.tintaDeMabel : 'var(--ink-900)',
          transition:
            'background-color var(--dur-slow) var(--ease-out), color var(--dur-slow) var(--ease-out)',
          borderRadius: isUser
            ? 'var(--r-xl) var(--r-xl) var(--r-xs) var(--r-xl)'
            : 'var(--r-xs) var(--r-xl) var(--r-xl) var(--r-xl)',
          fontSize: 'var(--text-md)',
          lineHeight: 1.55,
          border: isUser ? 'none' : '1px solid var(--ink-200)',
          // En el modo voz la respuesta es la protagonista y compite con un
          // fondo con gradiente, así que aquí sí lleva sombra —a diferencia
          // del chat, donde el hilo es papel liso y basta el hairline.
          boxShadow: isUser ? 'var(--shadow-sm)' : 'var(--shadow-md)',
          textAlign: 'left',
          whiteSpace: 'pre-wrap',
        }}
      >
        {words
          ? words.map((chunk, i) =>
              /^\s+$/.test(chunk)
                ? chunk
                : (() => {
                    // `words` conserva los separadores para no perder los
                    // espacios, así que el índice de palabra va de dos en dos.
                    const posicion = i / 2
                    const esActual = posicion === highlightIndex
                    const yaLeida = posicion < highlightIndex
                    return (
                      <span
                        key={i}
                        data-word-active={esActual ? '' : undefined}
                        style={{
                          // Jerarquía de lectura: lo ya dicho se apaga, lo que
                          // viene espera en segundo plano y la palabra que
                          // suena va en tinta plena. Los tres tonos se
                          // mantienen por encima del umbral de contraste: aquí
                          // se marca el foco, no se esconde el texto.
                          color: esActual
                            ? 'var(--ink-900)'
                            : yaLeida
                              ? 'var(--ink-500)'
                              : 'var(--ink-700)',
                          background: esActual ? 'var(--mabel-100)' : 'transparent',
                          borderRadius: 4,
                          transition: 'background-color 120ms ease, color 200ms ease',
                        }}
                      >
                        {chunk}
                      </span>
                    )
                  })(),
            )
          : text}
      </div>
    </li>
  )
}

interface ControlButtonProps {
  icon: React.ReactNode
  label: string
  onClick?: () => void
  active?: boolean
  danger?: boolean
  primary?: boolean
  size?: 'md' | 'lg'
  recording?: boolean
  disabled?: boolean
}

function ControlButton({
  icon,
  label,
  onClick,
  active,
  danger,
  primary,
  size = 'md',
  recording,
  disabled,
}: ControlButtonProps) {
  // Las medidas las pone `.voice-controls` en `index.css`, que las
  // encoge por debajo de 380 px. Aquí solo se elige cuál de las dos.
  const lado = size === 'lg' ? 'var(--vc-btn-lg, 60px)' : 'var(--vc-btn, 44px)'
  // Un interruptor encendido se marca con rojo SUAVE, no con un sólido
  // casi negro.
  //
  // `--ink-800` era el segundo tratamiento más fuerte de la barra después
  // del rojo de «Hablar», y lo llevaba un control secundario: dos bloques
  // oscuros competían por la atención con la única acción que importa.
  // El rojo claro dice «esto está activo» sin gritar, y usa el acento de
  // la marca donde el sistema lo reserva: lo que el estudiante decide.
  const bg = primary
    ? recording
      ? 'var(--danger-600)'
      : 'var(--mabel-600)'
    : danger
      ? 'var(--white)'
      : active
        ? 'var(--mabel-50)'
        : 'rgba(255,255,255,0.9)'
  const color = primary
    ? 'var(--white)'
    : danger
      ? 'var(--danger-600)'
      : active
        ? 'var(--mabel-700)'
        : 'var(--ink-800)'
  const border = danger
    ? '1px solid var(--danger-200)'
    : primary
      ? 'none'
      : active
        ? '1px solid var(--mabel-200)'
        : '1px solid var(--ink-200)'

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 6,
      }}
    >
      <button
        onClick={onClick}
        disabled={disabled}
        title={label}
        aria-label={label}
        style={{
          width: lado,
          height: lado,
          borderRadius: 999,
          background: bg,
          color,
          border,
          cursor: disabled ? 'not-allowed' : 'pointer',
          opacity: disabled ? 0.55 : 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxShadow: primary ? 'var(--shadow-brand)' : 'var(--shadow-sm)',
          transition: 'all var(--dur-fast) var(--ease-out)',
          animation: recording && primary ? 'halo-breathe 1.4s ease-in-out infinite' : 'none',
        }}
      >
        {icon}
      </button>
      <span
        style={{
          fontSize: 11,
          color: 'var(--ink-600)',
          fontWeight: 600,
          // Sin esto, al estrecharse la columna las etiquetas se partían en
          // dos líneas («Silenciar / voz») y descuadraban la fila entera.
          whiteSpace: 'nowrap',
        }}
      >
        {label}
      </span>
    </div>
  )
}
