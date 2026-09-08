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
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Ear, EarOff, Mic, MicOff, Volume2, VolumeX, X, AlertCircle } from 'lucide-react'
// Mic se usa dos veces: en el chip "Voz" del header + en el boton del
// control bar. No quitar el import aunque parezca redundante.
import apiClient from '../api/client'
import { useChatStore } from '../stores/chatStore'
import { useToastStore } from '../stores/toastStore'
import { usePreferencesStore } from '../stores/preferencesStore'
import useSpeechRecognition from '../hooks/useSpeechRecognition'
import useTts, { sanitizeForTts } from '../hooks/useTts'
import useSubtitles from '../hooks/useSubtitles'
import useVoiceActivity from '../hooks/useVoiceActivity'
import useMediaQuery from '../hooks/useMediaQuery'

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
function limpiarMarcas(texto: string): string {
  return texto
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/(?<!\w)_([^_\n]+)_(?!\w)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^#+\s+/gm, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
}
import useLlmPrewarm from '../hooks/useLlmPrewarm'
import useElapsedSeconds from '../hooks/useElapsedSeconds'
import { streamingStatusText } from '../utils/streamingStatus'
import LlmStatusChip from '../components/chat/LlmStatusChip'
import LayeredMabelAvatar, { type AvatarState } from '../components/voice/LayeredMabelAvatar'
import ReactiveRings from '../components/voice/ReactiveRings'

export default function Voice() {
  const { id } = useParams()
  const navigate = useNavigate()
  const addToast = useToastStore((s) => s.addToast)

  const messages = useChatStore((s) => s.messages)
  const isStreaming = useChatStore((s) => s.isStreaming)
  const streamingText = useChatStore((s) => s.streamingText)
  const loadSession = useChatStore((s) => s.loadSession)
  const loadMessages = useChatStore((s) => s.loadMessages)
  const sendMessage = useChatStore((s) => s.sendMessage)
  const currentSession = useChatStore((s) => s.currentSession)

  const { playTts, beginStream, pushStream, endStream, stopTts, isMuted, toggleMute } = useTts()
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
  // Capa 1 — texto progresivo durante 'thinking'. Voice no lo tenía
  // (solo Chat), pero un wait de 60-90s mirando un avatar inerte es
  // objetivamente peor UX que en chat texto. Audit 2026-05-24.
  const thinkingElapsed = useElapsedSeconds(state === 'thinking')
  const [elapsed, setElapsed] = useState(0)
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

      setIsProcessing(true)
      setLastUserText(text)
      setState('thinking')

      try {
        await sendMessage(id, text, { voiceMode: true })
      } catch (error) {
        console.error('[Voice] sendMessage:', error)

        addToast({
          type: 'error',
          message: `No pude enviar el mensaje: ${
            error instanceof Error ? error.message : 'error desconocido'
          }`,
        })

        setState('idle')
      } finally {
        setIsProcessing(false)
      }
    },
    [id, sendMessage, addToast],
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
          try {
            await apiClient.post(`/sessions/${id}/greeting?voice_mode=true`)
            if (!cancelled) await loadMessages(id)
          } catch {
            // greeting es best-effort; si falla, la sesion sigue abierta
          }
        }
      } catch {
        if (!cancelled) {
          addToast({ type: 'error', message: 'No se pudo cargar la sesión' })
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [id, loadSession, loadMessages, addToast])

  // Timer
  useEffect(() => {
    const t = setInterval(() => setElapsed((e) => e + 1), 1000)
    return () => clearInterval(t)
  }, [])

  // Sincroniza avatar con isStreaming.
  useEffect(() => {
    if (isStreaming) setState('thinking')
  }, [isStreaming])

  // ── Hablar mientras el modelo escribe ────────────────────────────
  // Antes se esperaba a que el SSE terminara para emitir la primera
  // palabra: con una respuesta de cuatro frases y ocho segundos de
  // generación, el estudiante escuchaba ocho segundos de silencio. Ahora
  // cada frase cerrada sale en cuanto está lista, y la espera percibida
  // pasa a ser la de la PRIMERA frase.
  const liveStreamRef = useRef<{ active: boolean; text: string }>({ active: false, text: '' })
  // A qué mensaje pertenece el resaltado activo, para no pintarlo sobre
  // uno viejo cuando el hilo crece.
  const [subtitleFor, setSubtitleFor] = useState<string | null>(null)
  // Mueve la boca al ritmo de las palabras que la voz va pronunciando.
  const [wordTick, setWordTick] = useState(0)
  // El mismo corte que usa el CSS para pasar a dos columnas.
  const anchoDeDosColumnas = useMediaQuery('(min-width: 900px)')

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

  // ── Indicador de desplazamiento propio ────────────────────────────
  // Solo aparece cuando desplaza el estudiante, no cuando el texto avanza
  // solo siguiendo la voz: si reaccionara a cualquier scroll, estaría
  // encendido durante toda la lectura, que es justo el ruido que se
  // quiere evitar.
  const [indicador, setIndicador] = useState({ alto: 0, top: 0, visible: false })
  const scrollManualRef = useRef(false)
  const ocultarIndicadorRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const marcarScrollManual = useCallback(() => {
    scrollManualRef.current = true
  }, [])

  const actualizarIndicador = useCallback(() => {
    const scroller = transcriptRef.current
    if (!scroller) return
    const { scrollTop, scrollHeight, clientHeight } = scroller
    const recorrido = scrollHeight - clientHeight
    if (recorrido <= 4) return

    const margen = 10
    const pista = clientHeight - margen * 2
    const alto = Math.max(34, (clientHeight / scrollHeight) * pista)
    const top = margen + (scrollTop / recorrido) * (pista - alto)

    setIndicador({ alto, top, visible: scrollManualRef.current })
    if (!scrollManualRef.current) return

    if (ocultarIndicadorRef.current) clearTimeout(ocultarIndicadorRef.current)
    ocultarIndicadorRef.current = setTimeout(() => {
      scrollManualRef.current = false
      setIndicador((estado) => ({ ...estado, visible: false }))
    }, 900)
  }, [])

  useEffect(
    () => () => {
      if (ocultarIndicadorRef.current) clearTimeout(ocultarIndicadorRef.current)
    },
    [],
  )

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
  // Reutiliza `thinkingElapsed`, que ya se calcula más abajo para el texto.
  const thinkingStage = (elapsed: number) =>
    elapsed < 3 ? 0 : elapsed < 10 ? 1 : elapsed < 25 ? 2 : 3

  useEffect(() => {
    if (!isStreaming || isMuted || !streamingText) return
    const live = liveStreamRef.current
    if (!live.active) {
      live.active = true
      beginStream(undefined, (spokenIndex) => {
        setState('speaking')
        setWordTick((tick) => tick + 1)
        syncWord(spokenIndex)
      })
      // Los subtítulos se alinean contra el texto que va llegando; cada
      // `pushStream` los reajusta con lo acumulado hasta ese momento.
      startSubtitles(limpiarMarcas(streamingText), sanitizeForTts(streamingText))
      setSubtitleFor('streaming')
    } else {
      // El texto crece mientras se lee: se reajusta el mapa sin mover la
      // palabra activa.
      extendSubtitles(limpiarMarcas(streamingText), sanitizeForTts(streamingText))
    }
    live.text = streamingText
    pushStream(streamingText)
  }, [
    isStreaming,
    streamingText,
    isMuted,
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

  useEffect(() => {
    if (isStreaming || isMuted) return
    const last = messages[messages.length - 1]
    if (!last || last.role !== 'assistant') return
    if (last.id.startsWith('temp-')) return
    if (ttsHandledRef.current.has(last.id)) return
    ttsHandledRef.current.add(last.id)

    // Si ya veníamos hablando en directo, solo hay que cerrar la emisión
    // con el texto definitivo: la mayor parte ya sonó. Volver a lanzar
    // `playTts` aquí repetiría la respuesta entera.
    const live = liveStreamRef.current
    if (live.active) {
      live.active = false
      setState('speaking')
      setSubtitleFor(last.id)
      // Ya se venía leyendo: solo se reajusta contra el texto definitivo.
      extendSubtitles(limpiarMarcas(last.content), sanitizeForTts(last.content))
      endStream(last.content)
        .then(() => {
          finishSubtitles()
          setState('idle')
        })
        .catch(() => {
          stopSubtitles()
          setState('idle')
        })
      return
    }

    setState('speaking')
    setSubtitleFor(last.id)
    startSubtitles(limpiarMarcas(last.content), sanitizeForTts(last.content))
    playTts(last.content, undefined, (spokenIndex) => {
      setWordTick((tick) => tick + 1)
      syncWord(spokenIndex)
    })
      .then((ms) => {
        if (ms > 0) finishSubtitles()
        else stopSubtitles()
        setState('idle')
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
    enabled: bargeInEnabled && state === 'speaking',
    onSpeechStart: () => {
      stopTts()
      stopSubtitles()
      setState('listening')
      if (!startListening()) setState('error')
    },
  })

  const handleMicToggle = useCallback(() => {
    if (!id || isProcessing || isStreaming) return

    if (isListening) {
      stopListening()
      return
    }

    stopTts()
    setState('listening')

    const started = startListening()

    if (!started) {
      setState('error')
    }
  }, [id, isProcessing, isStreaming, isListening, stopListening, stopTts, startListening])

  const handleExit = useCallback(() => {
    stopTts()
    navigate(`/session/${id}/chat`)
  }, [id, navigate, stopTts])

  // ── Derived ──────────────────────────────────────────────────────

  const fmtTime = (s: number) =>
    `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`

  // Capa 1 — durante 'thinking', el texto escala con elapsed (pensando
  // → cuidadosa → tomándose su tiempo → despertando del descanso).
  // Misma escalación que el indicador del chat texto (consistencia).
  // En 'idle', el texto se queda en "Toca el micrófono" salvo cold
  // pre-detectado (ahí avisamos antes del primer mensaje).
  const stateLabel: Record<AvatarState, string> = {
    idle: !speechRecognitionSupported
      ? 'Usa Chrome o Edge para hablar con Mabel'
      : isProcessing
        ? 'Procesando…'
        : llm.status === 'cold'
          ? 'Mabel está despertando — toca el mic cuando estés listo/a'
          : 'Toca el micrófono para hablar',
    listening: 'Escuchando…',
    thinking: streamingStatusText(thinkingElapsed, false),
    speaking: 'Mabel está hablando',
    error: 'Hubo un problema',
    // Estados expresivos de LayeredMabelAvatar; Voice no los dispara hoy,
    // pero el Record debe cubrir la unión completa.
    surprised: 'Mabel se sorprende',
    calm: 'Mabel está tranquila',
    worried: 'Mabel está preocupada',
  }

  const stateColor: Record<AvatarState, string> = {
    idle: 'var(--ink-500)',
    listening: 'var(--success-600)',
    thinking: 'var(--warn-600)',
    speaking: 'var(--mabel-600)',
    error: 'var(--danger-600)',
    surprised: 'var(--warn-600)',
    calm: 'var(--success-600)',
    worried: 'var(--warn-600)',
  }

  const liveBubbles = useMemo(() => {
    const items: { role: string; text: string; id: string }[] = []
    const recent = anchoDeDosColumnas ? messages : messages.slice(-2)
    recent.forEach((m) => items.push({ role: m.role, text: limpiarMarcas(m.content), id: m.id }))
    if (isStreaming && streamingText) {
      items.push({ role: 'assistant', text: limpiarMarcas(streamingText), id: 'streaming' })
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
    return anchoDeDosColumnas ? items : items.slice(-2)
  }, [messages, isStreaming, streamingText, state, lastUserText, anchoDeDosColumnas])

  // Al abrir, la conversación arranca por el final: lo último hablado es
  // el contexto de lo que va a pasar ahora, no el principio de la sesión.
  // Después, cada turno nuevo solo arrastra el scroll si ya se estaba
  // mirando el final; si el estudiante subió a releer, no se le secuestra.
  const anclajeInicialRef = useRef(false)
  useEffect(() => {
    const scroller = transcriptRef.current
    if (!scroller || liveBubbles.length === 0) return

    if (!anclajeInicialRef.current) {
      // Sin animación: al abrir no hay nada que «seguir», ya se empieza ahí.
      scroller.scrollTop = scroller.scrollHeight
      anclajeInicialRef.current = true
      return
    }

    const cercaDelFinal = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 160
    if (!cercaDelFinal) return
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

      {/* ───────── HEADER (replica el patron del chat) ─────────
          Mismo padding, border-bottom, backdrop-filter y la clase
          mobile-fab-safe-left para no quedar bajo el hamburger del
          sidebar en mobile. Estructura:
            Izquierda: [Volver] + Titulo + chip "Voz"
            Derecha:   Timer */}
      <div
        className="mobile-fab-safe-left"
        style={{
          padding: '14px 24px',
          borderBottom: '1px solid var(--ink-200)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: 'rgba(255,255,255,0.72)',
          backdropFilter: 'blur(8px)',
          WebkitBackdropFilter: 'blur(8px)',
          flexShrink: 0,
          position: 'relative',
          zIndex: 4,
          gap: 12,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            minWidth: 0,
            flex: '1 1 auto',
          }}
        >
          <button
            onClick={handleExit}
            title="Volver al chat de texto"
            aria-label="Volver al chat de texto"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '6px 12px 6px 10px',
              borderRadius: 999,
              background: 'var(--white)',
              border: '1px solid var(--ink-200)',
              fontSize: 12,
              fontWeight: 600,
              color: 'var(--ink-700)',
              cursor: 'pointer',
              fontFamily: 'var(--font-sans)',
              whiteSpace: 'nowrap',
              flexShrink: 0,
              transition: 'all var(--dur-fast) var(--ease-out)',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.color = 'var(--mabel-700)'
              e.currentTarget.style.borderColor = 'var(--mabel-200)'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.color = 'var(--ink-700)'
              e.currentTarget.style.borderColor = 'var(--ink-200)'
            }}
          >
            <ArrowLeft size={13} strokeWidth={2.25} />
            <span className="hidden-mobile">Volver</span>
          </button>
          <div
            style={{
              fontSize: 14.5,
              fontWeight: 600,
              color: 'var(--ink-900)',
              fontFamily: 'var(--font-sans)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              maxWidth: 320,
              minWidth: 0,
            }}
            title={currentSession?.topic_hint || 'Conversación por voz'}
          >
            {currentSession?.topic_hint || 'Conversación por voz'}
          </div>
          <span
            style={{
              fontSize: 10.5,
              fontWeight: 600,
              color: 'var(--mabel-700)',
              background: 'var(--mabel-50)',
              padding: '2px 8px',
              borderRadius: 999,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              flexShrink: 0,
            }}
          >
            <Mic size={10} strokeWidth={2.5} />
            Voz
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          {/* Capa 4 — chip de estado LLM también visible en voice */}
          <LlmStatusChip status={llm.status} provider={llm.provider} compact />
          <span
            style={{
              fontSize: 12,
              fontWeight: 600,
              color: 'var(--ink-600)',
              padding: '5px 11px',
              borderRadius: 999,
              background: 'var(--white)',
              border: '1px solid var(--ink-200)',
              fontVariantNumeric: 'tabular-nums',
              flexShrink: 0,
            }}
          >
            {fmtTime(elapsed)}
          </span>
        </div>
      </div>

      {/* ───────── CUERPO ─────────
          En móvil se apila: Mabel, la conversación y los controles. A
          partir de 900 px pasa a dos columnas —Mabel y sus controles a un
          lado, la conversación al otro— y la recolocación la hace CSS Grid
          por áreas, sin reordenar el DOM: el orden de lectura para un
          lector de pantalla se mantiene igual en ambos casos. */}
      <div className="voice-layout">
        {/* ───────── ZONA AVATAR ───────── */}
        <div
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
            gap: 18,
            padding: '12px 24px',
          }}
        >
          {/* Avatar + marco oscuro + rings reactivos */}
          <div
            style={{
              position: 'relative',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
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
                  thinkingStage={thinkingStage(thinkingElapsed)}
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
            <div
              className="font-display"
              style={{
                fontSize: 'var(--text-lg)',
                fontWeight: 600,
                color: 'var(--ink-900)',
              }}
            >
              Mabel
            </div>
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 7,
                padding: '5px 13px',
                borderRadius: 999,
                background: 'var(--white)',
                border: '1px solid var(--ink-200)',
                fontSize: 12,
                fontWeight: 600,
                color: stateColor[state],
                boxShadow: 'var(--shadow-sm)',
                whiteSpace: 'nowrap',
              }}
            >
              <span
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: 999,
                  background: stateColor[state],
                  animation:
                    state === 'idle' || state === 'error'
                      ? 'none'
                      : 'blink 1.2s ease-in-out infinite',
                }}
              />
              <span>{stateLabel[state]}</span>
            </div>
          </div>
        </div>

        {/* ───────── ZONA TRANSCRIPT (altura reservada, con scroll) ─────────
          `flex-shrink: 0` + `minHeight` garantizan que SIEMPRE tenga este
          espacio aunque no haya burbujas.

          Con `overflow: hidden` una respuesta larga se cortaba por arriba y
          no había forma de seguirla. Ahora la zona tiene scroll propio y lo
          conduce la lectura: cada palabra que Mabel pronuncia se trae a la
          vista, así que el texto avanza solo al ritmo de su voz.

          Las burbujas se pegan abajo con `margin-top: auto` en el hijo y no
          con `align-items: flex-end`: en un contenedor con scroll, flex-end
          recorta el contenido por arriba e impide llegar a él. */}
        <div className="voice-area-transcript voice-scroll-wrap">
          <div
            // La altura la define el envoltorio, que es quien ocupa el
            // hueco del layout; aquí solo se desplaza.
            style={{
              padding: '18px 24px 12px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              overscrollBehavior: 'contain',
            }}
            ref={transcriptRef}
            className="voice-transcript"
            onScroll={actualizarIndicador}
            onWheel={marcarScrollManual}
            onTouchMove={marcarScrollManual}
            onKeyDown={marcarScrollManual}
          >
            <div
              style={{
                width: '100%',
                maxWidth: 560,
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
                  fading={!anchoDeDosColumnas && i === 0 && arr.length > 1}
                  highlightIndex={
                    m.role === 'assistant' && (m.id === subtitleFor || m.id === 'streaming')
                      ? currentWordIndex
                      : -1
                  }
                />
              ))}
            </div>
          </div>

          {/* Indicador de desplazamiento propio. La barra nativa se oculta:
              Chrome la vuelve permanente en cuanto se toca su aspecto, y en
              Windows se ve siempre. Este aparece solo cuando el estudiante
              desplaza —no cuando el texto avanza solo al ritmo de la voz— y
              se desvanece al parar. Decorativo: el contenedor sigue siendo
              desplazable con rueda y teclado. */}
          <span
            aria-hidden
            className={`voice-scroll-indicator${indicador.visible ? ' es-visible' : ''}`}
            style={{ height: indicador.alto, transform: `translateY(${indicador.top}px)` }}
          />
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
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 18,
              padding: '12px 22px',
              borderRadius: 999,
              background: 'var(--white)',
              border: '1px solid var(--ink-200)',
              boxShadow: 'var(--shadow-lg)',
              backdropFilter: 'blur(12px)',
            }}
          >
            <ControlButton
              icon={isMuted ? <VolumeX size={18} /> : <Volume2 size={18} />}
              label={isMuted ? 'Activar voz' : 'Silenciar voz'}
              onClick={toggleMute}
              active={isMuted}
            />

            {/* El estudiante debe poder ver y decidir si se le escucha
              mientras Mabel habla.

              La etiqueta habla de lo que él puede hacer, no de lo que le
              hace a Mabel: «cortarla» describía una acción brusca contra
              ella, justo el tono contrario al de un espacio de
              acompañamiento. Y «no te escucha» sonaba a desatención
              cuando solo significa que hay que tocar el micrófono. */}
            <ControlButton
              icon={bargeInEnabled ? <Ear size={18} /> : <EarOff size={18} />}
              label={bargeInEnabled ? 'Habla cuando quieras' : 'Habla al tocar'}
              onClick={toggleBargeIn}
              active={!bargeInEnabled}
            />

            <ControlButton
              icon={isListening ? <MicOff size={22} /> : <Mic size={22} />}
              label={isListening ? 'Enviar' : isProcessing ? 'Procesando…' : 'Hablar'}
              primary
              size="lg"
              recording={isListening}
              disabled={isProcessing || state === 'thinking' || state === 'speaking'}
              onClick={handleMicToggle}
            />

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
    <div
      style={{
        width: '100%',
        opacity: fading ? 0.55 : 1,
        transition: 'opacity var(--dur-slow) var(--ease-out)',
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
          background: isUser ? 'var(--mabel-600)' : 'var(--white)',
          color: isUser ? 'var(--white)' : 'var(--ink-900)',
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
    </div>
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
  const dims = size === 'lg' ? { w: 60, h: 60 } : { w: 44, h: 44 }
  const bg = primary
    ? recording
      ? 'var(--danger-600)'
      : 'var(--mabel-600)'
    : danger
      ? '#fff'
      : active
        ? 'var(--ink-800)'
        : 'rgba(255,255,255,0.9)'
  const color = primary ? '#fff' : danger ? 'var(--danger-600)' : active ? '#fff' : 'var(--ink-800)'
  const border = danger
    ? '1px solid var(--danger-200)'
    : primary
      ? 'none'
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
          width: dims.w,
          height: dims.h,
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
