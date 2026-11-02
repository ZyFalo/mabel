import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useOutletContext, useParams } from 'react-router-dom'
import { useShallow } from 'zustand/react/shallow'
import { ArrowDown, Check, Copy, Flag, MoreVertical, Lock, Mic } from 'lucide-react'
import SessionHeader from '../components/chat/SessionHeader'
import HeartRating from '../components/chat/HeartRating'
import EscudoDeLaInstitucion from '../components/ui/EscudoDeLaInstitucion'
import SosButton from '../components/ui/SosButton'
import type { StudentOutletContext } from '../types/studentOutlet'
import apiClient from '../api/client'
import {
  MensajeNoEnviado,
  TurnoSinRespuesta,
  avisoDelSaludoFallido,
  esSaludoSinGuardar,
  pedirSaludo,
  useChatStore,
} from '../stores/chatStore'
import AvisoDeTurno from '../components/chat/AvisoDeTurno'
import { usePreferencesStore } from '../stores/preferencesStore'
import { useToastStore } from '../stores/toastStore'
import { useAuthStore } from '../stores/authStore'
import { recuperarBorrador } from '../utils/sesionEnElDispositivo'
import { salirDeUnaConversacionInaccesible } from '../utils/guardianDeConversacion'
import { SkeletonChat } from '../components/ui/Skeleton'
import ConfirmModal from '../components/ui/ConfirmModal'
import ReportModal from '../components/chat/ReportModal'
import Composer from '../components/chat/Composer'
import AvisoSinHistorial from '../components/chat/AvisoSinHistorial'
import Markdown from '../components/ui/Markdown'
import { palabrasConFormato } from '../utils/palabrasConFormato'
import useSpeechRecognition from '../hooks/useSpeechRecognition'
import useTts, { sanitizeForTts } from '../hooks/useTts'
import useSubtitles from '../hooks/useSubtitles'
import useMediaQuery from '../hooks/useMediaQuery'
import MabelStatus from '../components/voice/MabelStatus'
import { getMabelState } from '../utils/mabelStatus'
import Scrollable from '../components/ui/Scrollable'
import useLlmPrewarm from '../hooks/useLlmPrewarm'
import useEsperaDelModelo from '../hooks/useEsperaDelModelo'
import { useConversacionEnPantalla } from '../hooks/useConversacionEnPantalla'
import { formatApiError } from '../utils/apiError'
import { llegaConMalestar } from '../utils/malestarDelCheckin'
import usePreocupacionTrasElPanel from '../hooks/usePreocupacionTrasElPanel'
import LlmStatusChip from '../components/chat/LlmStatusChip'
import StreamingIndicator from '../components/chat/StreamingIndicator'
import LayeredMabelAvatar, { type AvatarState } from '../components/voice/LayeredMabelAvatar'
import ReactiveRings from '../components/voice/ReactiveRings'
import './Chat.css'

function formatTime(dateStr: string) {
  return new Date(dateStr).toLocaleTimeString('es-CO', {
    hour: '2-digit',
    minute: '2-digit',
  })
}

const ES_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Si el servidor tiene este mensaje: sus identificadores son UUID. Sin
 * historial no guarda nada, y las respuestas viven solo en el hilo de esta
 * pantalla con un identificador del cliente (`done-<marca>`, `saludo-<id>`).
 * Solo lo guardado se puede reportar: un reporte apunta a un mensaje del
 * servidor, y antes el botón aparecía igual y el reporte fallaba (2026-10-18).
 */
function estaGuardado(id: string): boolean {
  return ES_UUID.test(id)
}

async function loadReportedIds(
  messages: { id: string; role: string }[],
): Promise<{ reported: Set<string>; failed: Set<string> }> {
  // Un mensaje recién llegado lleva un id temporal del cliente
  // (`done-<marca de tiempo>`) cuando el servidor no guarda historial.
  // Preguntar por él devolvía 422 tras cada respuesta. Solo se consulta lo
  // que el servidor conoce.
  const assistantMsgs = messages.filter((m) => m.role === 'assistant' && estaGuardado(m.id))
  if (assistantMsgs.length === 0) return { reported: new Set(), failed: new Set() }

  const results = await Promise.allSettled(
    assistantMsgs.map((m) => apiClient.get(`/messages/${m.id}/reports/check`)),
  )

  const reported = new Set<string>()
  const failed = new Set<string>()
  results.forEach((result, i) => {
    if (result.status === 'rejected') {
      failed.add(assistantMsgs[i].id)
    } else if (result.value.data.already_reported) {
      reported.add(assistantMsgs[i].id)
    }
  })
  return { reported, failed }
}

// El escudo de la institución junto a cada grupo de mensajes de Mabel. El PO revisó el retrato
// del personaje en pantalla (P1) y prefirió volver a la marca institucional:
// el personaje se queda en el panel lateral y en Home, donde tiene tamaño
// suficiente para leerse como ilustración.
function AssistantAvatar() {
  return <EscudoDeLaInstitucion size={32} style={{ marginTop: 2 }} />
}

export default function Chat() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const location = useLocation()
  const { openCrisisAuto } = useOutletContext<StudentOutletContext>()
  // Initial-mount guard: prevents StrictMode (dev) or any remount from
  // firing the greeting / pending-message logic twice for the same session.
  const initRef = useRef<string | null>(null)
  // Los campos que esta pantalla pinta o usa, con `useShallow` y no el almacén
  // entero (E-5). Chat SÍ se repinta con cada token —`streamingText` es la
  // burbuja en curso—, así que aquí `useShallow` no ahorra pintados: lo que
  // evita es que se repinte con campos que no usa (`sessions`, `riskDetected`…).
  // Un campo nuevo del almacén que Chat necesite tiene que entrar en esta lista:
  // `pantallas-del-chat-siguen-al-almacen.test.tsx` y
  // `hilo-durante-el-streaming.test.tsx` vigilan los que ya están.
  const {
    messages,
    isStreaming,
    streamingText,
    isLoadingMessages,
    currentSession,
    loadSession,
    loadMessages,
    anadirSaludoEnMemoria,
    sendMessage,
    endSession,
    renameSession,
  } = useChatStore(
    useShallow((s) => ({
      messages: s.messages,
      isStreaming: s.isStreaming,
      streamingText: s.streamingText,
      isLoadingMessages: s.isLoadingMessages,
      currentSession: s.currentSession,
      loadSession: s.loadSession,
      loadMessages: s.loadMessages,
      anadirSaludoEnMemoria: s.anadirSaludoEnMemoria,
      sendMessage: s.sendMessage,
      endSession: s.endSession,
      renameSession: s.renameSession,
    })),
  )
  const addToast = useToastStore((s) => s.addToast)

  const [input, setInput] = useState('')
  const [showEndModal, setShowEndModal] = useState(false)
  const [reportMessageId, setReportMessageId] = useState<string | null>(null)
  const [reportedIds, setReportedIds] = useState<Set<string>>(new Set())
  const [isProcessingAudio, setIsProcessingAudio] = useState(false)
  const [avatarVisible, setAvatarVisible] = useState(
    () => localStorage.getItem('mabel_avatar_visible') !== 'false',
  )
  const [subtitleMessageId, setSubtitleMessageId] = useState<string | null>(null)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  // El turno que se quedó sin respuesta (P01): el texto que se envió y el
  // aviso, que se pinta en el hilo debajo de él con «Reintentar» y
  // «Escribir otra cosa». Antes era un aviso flotante que se iba solo.
  const [turnoFallido, setTurnoFallido] = useState<{ contenido: string; aviso: string } | null>(
    null,
  )
  const conversacionEnPantalla = useConversacionEnPantalla(id)
  // Un turno tarda, y el estudiante puede haberse ido cuando falla. El aviso del
  // hilo es estado de esta pantalla: sin ella no se ve, y en otra conversación se
  // vería donde no toca. Entonces avisa un toast global, con el mismo texto, que
  // trae el recordatorio del SOS. Hasta el 2026-11-01 ese fallo no se avisaba en
  // ningún sitio.
  function avisarTurnoFallido(sesion: string, contenido: string, aviso: string) {
    if (conversacionEnPantalla.current === sesion) {
      setTurnoFallido({ contenido, aviso })
    } else {
      addToast({ type: 'error', message: aviso })
    }
  }
  // Estado del "primera respuesta de Mabel" — cubre el gap entre el
  // submit del check-in (o el envio del primer mensaje desde Home)
  // y el primer chunk del LLM. Mientras esto sea true:
  //   - El landing "Estoy aquí, escuchándote" no se renderea; en su
  //     lugar se muestra una burbuja con typing indicator (puntos)
  //     que comunica "Mabel está pensando" y, desde el 2026-09-26,
  //     escala como cualquier otra espera (`useEsperaDelModelo`).
  //   - El composer queda deshabilitado para evitar que el estudiante
  //     mande un mensaje encima del greeting que aun se procesa.
  // Sin este flag, el usuario veia el landing vacio durante 1-3s
  // post-checkin sin ninguna indicacion de actividad — feedback bug
  // reportado el 2026-05-23.
  const [awaitingFirstResponse, setAwaitingFirstResponse] = useState(false)
  // Hasta saber si habrá saludo, el cuadro espera, como el micrófono del modo
  // voz (decisión del PO del 2026-09-26). Para saberlo hay que cargar la
  // conversación y su hilo, y en ese hueco el cuadro estaba habilitado: lo que
  // se escribía y enviaba ahí se cruzaba con el saludo, que llegaba encima, o
  // no salía (lo encontró la serie e2e contra el build, 2026-10-18). Vuelve a
  // `true` con cada conversación nueva (el efecto de montaje, abajo).
  const [comprobandoSaludo, setComprobandoSaludo] = useState(true)

  const preferences = usePreferencesStore((s) => s.preferences)
  // Lo que el estudiante eligió en Ajustes. `OnboardingGuard` no deja llegar
  // aquí sin las preferencias cargadas, así que no hay un «todavía no se sabe».
  const sinHistorial = preferences?.save_history === false
  const acc = preferences?.accessibility as Record<string, unknown> | null
  // OPT-IN, no opt-out: el chat de texto NO debe leer en voz alta
  // automáticamente. Solo si la usuaria activó explícitamente
  // `tts_enabled = true` en Settings → Accesibilidad. El modo voz
  // tiene su propio TTS independiente de esta preferencia.
  // (Bug reportado 2026-05-23: chat texto leía mensajes sin permiso.)
  //
  // Exige además el maestro. Desde el 2026-09-17 el servidor guarda lo que el
  // estudiante eligió aunque la voz esté apagada, así que el permiso para
  // hablar se decide aquí, al leerlo, en vez de borrando su elección.
  const voiceEnabled = acc?.voice_enabled !== false
  const ttsEnabled = voiceEnabled && acc?.tts_enabled === true
  // El resaltado de la palabra que dice Mabel no se puede apagar: queda
  // siempre encendido, como en el modo voz (decisión 49 del PO,
  // 2026-10-17). Hasta entonces lo gobernaba `accessibility.subtitles`, un
  // interruptor que solo servía para quitar una ayuda; se retiró con la
  // decisión 25 y el chat ya no lo lee.
  // La voz no se elige: la pone `utils/vozDeMabel` (decisión 24). El chat
  // leía aquí `tts_voice`, que ningún selector escribía ya.
  // Voice mode gate: master (`voice_enabled`) controla TODO, sub
  // (`voice_mode_enabled`) controla la visibilidad del botón "Hablar"
  // y el acceso a la ruta /voice. Defaults a TRUE para no romper
  // usuarios pre-existentes que aun no pasaron por el nuevo onboarding.
  const voiceModeEnabled = voiceEnabled && acc?.voice_mode_enabled !== false

  // La voz del chat ES la preferencia `tts_enabled`: el botón del composer
  // y el interruptor de Ajustes la cambian por igual, y el chat abierto se
  // entera en el acto. Ver `useTts` para el defecto que esto cierra.
  const { playTts, stopTts, isMuted, isSpeaking } = useTts({ muted: !ttsEnabled })
  const updatePreferences = usePreferencesStore((s) => s.updatePreferences)

  /**
   * El botón «Voz activa / Voz silenciada» del composer.
   *
   * Cambia la preferencia en el acto y la guarda después: esperar a la red
   * para mover el botón se nota como un control que no responde. Si el
   * guardado falla, se devuelve al valor anterior y se avisa, en lugar de
   * dejar un botón que dice una cosa y un servidor que guardó otra.
   */
  async function cambiarVozDelChat() {
    const antes = usePreferencesStore.getState().preferences
    if (!antes) return
    const accAntes = (antes.accessibility ?? {}) as Record<string, unknown>
    const accDespues = { ...accAntes, tts_enabled: accAntes.tts_enabled !== true }
    usePreferencesStore.setState({ preferences: { ...antes, accessibility: accDespues } })
    try {
      await updatePreferences({ accessibility: accDespues })
    } catch {
      usePreferencesStore.setState({ preferences: antes })
      addToast({ type: 'error', message: 'No pudimos cambiar la voz. Revisa tu conexión.' })
    }
  }
  // Escritorio (≥ 768): header completo y panel del avatar; móvil: compacto.
  const isDesktop = useMediaQuery('(min-width: 768px)')
  const {
    isListening: isRecording,
    transcript: liveTranscript,
    isSupported: speechRecognitionSupported,
    error: speechRecognitionError,
    startListening,
    stopListening,
    abortListening,
  } = useSpeechRecognition({
    onFinalTranscript: async (recognizedText) => {
      const text = recognizedText.trim()

      if (!text || !id) return

      // Guard de reentrada: el Composer sigue habilitado mientras el mic
      // escucha, así que un envío tipeado puede estar en vuelo cuando llega
      // la transcripción. Dos SSE simultáneos duplican burbujas.
      if (useChatStore.getState().isStreaming) {
        addToast({
          type: 'warning',
          message: 'Espera a que Mabel termine de responder antes de enviar por voz.',
        })
        return
      }

      setIsProcessingAudio(true)
      setTurnoFallido(null)

      try {
        await sendMessage(id, text)
        await playLastAssistantTtsIfEnabled()
      } catch (error) {
        if (error instanceof TurnoSinRespuesta) {
          avisarTurnoFallido(id, text, error.message)
          return
        }
        addToast({
          type: 'error',
          message:
            error instanceof MensajeNoEnviado
              ? error.message
              : formatApiError(error, 'No se pudo enviar el mensaje reconocido.'),
        })
      } finally {
        setIsProcessingAudio(false)
      }
    },
  })
  // Pre-warm Mabel-Gemma4 al montar el chat + POLLING cada 30s para
  // que el chip de estado del header siempre refleje warm/cold/down
  // sin esperar al próximo SEND.
  const llm = useLlmPrewarm({ pollIntervalMs: 30000 })
  // Capa 1 — la espera de la respuesta: segundos, perfil (caliente o de
  // arranque en frío, según `llm.status`) y la etapa, que no retrocede.
  // Cuenta también mientras llega el saludo (`awaitingFirstResponse`): es
  // la primera llamada al modelo de la sesión, la que más probablemente
  // cae en frío, y hasta el 2026-09-26 se quedaba en 0 s todo el rato.
  const espera = useEsperaDelModelo({
    activa: isStreaming || awaitingFirstResponse,
    estadoDelModelo: llm.status,
    sinPrimeraPalabra: !streamingText && (isStreaming || messages.length === 0),
    recheck: llm.recheck,
  })
  const { currentWordIndex, startSubtitles, syncWord, finishSubtitles, stopSubtitles } =
    useSubtitles()
  // Avanza una unidad por palabra pronunciada. Mueve la boca del avatar al
  // ritmo real del habla; a ~3 palabras/s el coste de re-render es menor
  // que el del streaming SSE, que ya redibuja por cada chunk.
  const [wordTick, setWordTick] = useState(0)

  /**
   * Auto-play TTS + subtitles for the latest assistant message, respecting
   * accessibility preferences. Called from every flow that produces an
   * assistant reply (handleSend, handleMicToggle, and the init effect's
   * pendingMessage branch). Centralising this avoids the bug where the
   * landing-composer flow used to render Mabel's first reply silently.
   */
  function playLastAssistantTtsIfEnabled(): Promise<void> {
    // Una sola regla: manda el botón que el estudiante tiene delante.
    //
    // `voiceEnabled` es el interruptor general de Ajustes — apagado ahí,
    // Mabel no habla nunca, ni dictándole. Por debajo de eso, quien decide
    // es `isMuted`, que ES la preferencia `tts_enabled`: la cambian por
    // igual el botón del composer y el interruptor de Ajustes.
    //
    // Antes esta condición exigía `tts_enabled` para leer una respuesta
    // escrita, mientras el botón se dibujaba con otra condición distinta:
    // decía «Voz activa» y Mabel no abría la boca. El parámetro
    // `forceVoice` que distinguía «preguntado por voz» desapareció con
    // ella: dictar ya no necesita un permiso aparte del que da el botón.
    if (!voiceEnabled || isMuted) {
      return Promise.resolve()
    }

    const msgs = useChatStore.getState().messages
    const lastMsg = msgs[msgs.length - 1]

    if (!lastMsg || lastMsg.role !== 'assistant') {
      return Promise.resolve()
    }

    // Los subtítulos arrancan ANTES de hablar y siguen a la voz palabra a
    // palabra vía `onboundary`. Antes se lanzaban en el `.then()`, es decir
    // cuando `playTts` ya había resuelto: se reproducían enteros en
    // silencio, después de que Mabel se hubiera callado.
    setSubtitleMessageId(lastMsg.id)
    startSubtitles(lastMsg.content, sanitizeForTts(lastMsg.content))

    // La misma señal mueve el resaltado y la boca del avatar.
    const onSpokenWord = (spokenIndex: number) => {
      setWordTick((tick) => tick + 1)
      syncWord(spokenIndex)
    }

    return playTts(lastMsg.content, onSpokenWord).then((durationMs) => {
      // Si no llegó a sonar (voz no disponible, cancelada), no dejamos el
      // resaltado colgado a medias.
      if (durationMs > 0) finishSubtitles()
      else stopSubtitles()
    })
  }

  // Initial-mount strategy (precedence: pendingMessage > check-in greeting > nothing):
  //
  //   (a) If a `pendingMessage` came from Home/sidebar via router state,
  //       send it as the user's first message. Mabel's reply IS the
  //       opening — no separate auto-greeting.
  //
  //   (b) Otherwise, if the session has a completed check-in
  //       (`checkin_completed_at`), fire the greeting endpoint. Mabel will
  //       open by summarizing what she understood from the form (mood,
  //       sleep, focus, note) — empathetic personalised opener.
  //
  //   (c) Otherwise, do nothing. Natural chat: the empty composer waits
  //       for the user to type first. No "fantasma" greeting (ChatGPT-style).
  //
  // `initRef` ensures this block runs at most once per session id, even
  // under React 18 StrictMode (which double-invokes effects in dev).
  useEffect(() => {
    if (!id) return
    if (initRef.current === id) return
    initRef.current = id
    setComprobandoSaludo(true)

    const routeState = location.state as {
      pendingMessage?: string
      startedByVoice?: boolean
    } | null

    const pendingMessage = routeState?.pendingMessage?.trim() || ''

    // Dictar ya no enciende la voz. Hasta el 2026-09-15 lo hacía («quien
    // habla espera que le hablen»), pero el PO fijó el criterio contrario:
    // con la voz silenciada todo funciona igual, solo que sin audio. El
    // mismo criterio rige en el modo voz.
    // Clear router state so a back/forward navigation doesn't replay the
    // message. Use `navigate(..., { replace: true, state: null })` instead
    // of `window.history.replaceState({}, '')` — the latter wipes React
    // Router's internal `{key, usr}` history entry, which breaks features
    // that key components by `location.key` (scroll restoration, etc.).
    if (pendingMessage) {
      navigate(location.pathname + location.search, {
        replace: true,
        state: null,
      })
    }

    // `cancelled` ONLY guards the `navigate('/home')` call inside the catch
    // branch. Why scoped so narrowly: under React 18 StrictMode (dev),
    // mount 1 runs, gets unmounted (cleanup → cancelled=true), then a new
    // mount 2 component is created. Mount 2 has a fresh closure where
    // `cancelled=false` again, but the global `initRef` (also fresh? see
    // below) and Zustand store are shared/persist across remounts. Side
    // effects like `loadMessages` need to keep firing so the messages reach
    // the visible mount; only the navigate-on-failure must be muted to
    // avoid bouncing to /home from a stale closure.
    let cancelled = false

    // Ya se sabe si habrá saludo: el cuadro deja de esperar. Se llama en cada
    // decisión, antes de esperar al modelo o a la voz; y otra vez al final de
    // `run`, como red, por si algo lanzó antes de decidir.
    const decidido = () => setComprobandoSaludo(false)

    // La conversación o su hilo no llegaron: no existen, o la petición se cayó o
    // venció su tope (`loadSession` y `loadMessages` lo tienen, porque colgadas
    // dejaban el cuadro deshabilitado sin salida). El cuadro se libera y se avisa.
    const noSePudoAbrir = (err: unknown) => {
      decidido()
      console.error('[Chat] no se pudo abrir la conversación', id, err)
      if (pendingMessage) {
        // Lo que se escribió en Inicio no salió: vuelve al cuadro, en vez de irse
        // con la pantalla. Sin mirar `cancelled`, que aquí ya es cierto: lo enciende
        // haber limpiado el estado de la ruta, ahí arriba.
        setInput(pendingMessage)
        addToast({
          type: 'error',
          message: 'No pudimos enviar tu mensaje. Intenta escribirlo de nuevo abajo.',
        })
        return
      }
      if (cancelled) return // unmounted before the failure surfaced
      // Avisa y lleva a Inicio. Hasta el 2026-10-17 volvía sin decir nada, y
      // quien abría un enlace viejo no sabía qué había pasado (DEF-14).
      salirDeUnaConversacionInaccesible(err, navigate, addToast)
    }

    const run = async () => {
      let session
      try {
        session = await loadSession(id)
      } catch (err) {
        noSePudoAbrir(err)
        return
      }

      // Conversación ya cerrada: su sitio es `/session/:id/detail`, que
      // la presenta como lo que es —algo terminado sobre lo que volver,
      // con cuándo fue, cuánto duró y cómo estaba el estudiante al
      // empezar— en lugar de un chat apagado con el composer inerte.
      //
      // Hasta el 2026-09-14 se llegaba a una pantalla o a la otra según
      // por dónde se hubiera entrado: el historial lateral mandaba a
      // `/detail` y quedarse en el chat dejaba aquí. Dos diseños de dos
      // épocas para la misma conversación. Ahora hay un solo destino.
      //
      // Va antes de `loadMessages` a propósito: no tiene sentido traer
      // el hilo para una pantalla que vamos a abandonar.
      if (session?.ended_at) {
        decidido()
        navigate(`/session/${id}/detail`, { replace: true })
        return
      }

      // From here on, side effects must run regardless of cancelled —
      // they update the global chatStore which is consumed by the live
      // (post-remount) mount of this same Chat route.
      try {
        await loadMessages(id)
      } catch (err) {
        // Sin hilo no se sabe si habrá saludo. Hasta el 2026-11-01 esta promesa
        // rechazaba sin que nadie avisara.
        noSePudoAbrir(err)
        return
      }
      const currentMsgs = useChatStore.getState().messages
      if (currentMsgs.length > 0) {
        decidido()
        return // resumed session — nothing to do
      }

      // Guard: sesiones LEGACY (pre-2026-05-23) o huérfanas creadas
      // con `checkin_opt_in=true` pero sin completar el check-in. Si
      // el estudiante entra/re-entra al chat sin mensajes previos y
      // sin pendingMessage del composer, redirigimos al checkin de
      // la propia sesión para que pueda completarlo o saltarlo. Esto
      // resuelve el bug donde una sesión quedaba colgada en estado
      // "chat vacío con greeting placeholder" tras navegar fuera y
      // volver sin haber tocado el formulario.
      if (!pendingMessage && session.checkin_opt_in && !session.checkin_completed_at) {
        decidido()
        navigate(`/session/${id}/checkin`, { replace: true })
        return
      }

      // (a) Pending message wins — Mabel's reply will be the opener.
      if (pendingMessage) {
        setAwaitingFirstResponse(true)
        decidido()
        let respondio = false
        try {
          await sendMessage(id, pendingMessage)
          respondio = true
        } catch (err) {
          // code-review #7 (2026-05-23): NO silenciar el error del
          // primer mensaje — es el momento de mayor expectativa
          // emocional. Si console.error solo, el usuario queda
          // mirando el landing vacio para siempre sin pista de que
          // pasó. Toast + composer re-habilitado para que pueda
          // re-intentar manualmente.
          console.error('[Chat] sendMessage(pending) failed', err)
          if (err instanceof TurnoSinRespuesta) {
            // Sí llegó (con historial, quedó guardado) y Mabel no respondió: el
            // aviso del servidor se lee tal cual, con el recordatorio del SOS
            // (B4), en el hilo y con «Reintentar» (P01), como en `handleSend` y
            // en el modo voz. El mensaje no vuelve al cuadro, que invitaría a
            // duplicarlo.
            avisarTurnoFallido(id, pendingMessage, err.message)
          } else if (err instanceof MensajeNoEnviado) {
            // No llegó: se devuelve al cuadro y se dice por qué.
            setInput(pendingMessage)
            addToast({ type: 'error', message: err.message })
          } else {
            addToast({
              type: 'error',
              message: 'No pudimos enviar tu mensaje. Intenta escribirlo de nuevo abajo.',
            })
          }
        } finally {
          setAwaitingFirstResponse(false)
        }
        // Auto-play TTS+subtitles for the first reply, same as the
        // typed/voice paths. Without this the landing-composer flow
        // rendered Mabel's first reply silently for users with audio
        // enabled. Con el cuadro ya libre: esperar a la voz lo tenía
        // deshabilitado mientras leía, y para siempre si el navegador no
        // avisaba de que había terminado.
        if (respondio) await playLastAssistantTtsIfEnabled()
        return
      }

      // (b) Check-in completed → personalised greeting that summarizes
      // the form. Mientras el POST /greeting está en vuelo, marcamos
      // `awaitingFirstResponse=true` para que el render muestre
      // typing indicator + composer deshabilitado en lugar del
      // landing vacío "Estoy aquí, escuchándote".
      if (session.checkin_completed_at) {
        setAwaitingFirstResponse(true)
        decidido()
        let saludoEnElHilo = false
        try {
          // Llega en un stream con latido, como los mensajes, para que el proxy
          // no corte la espera de un arranque en frío (`pedirSaludo`). Si el
          // stream se corta sin el saludo, cae en el `catch` de abajo.
          const saludo = await pedirSaludo(id)
          if (esSaludoSinGuardar(saludo)) {
            // Historial apagado: el servidor no lo guardó y recargar el hilo
            // lo perdería. Va al hilo en memoria, y con él ahí esta
            // conversación no lo vuelve a pedir (ARQ2-01).
            anadirSaludoEnMemoria(id, saludo)
            saludoEnElHilo = true
          } else if (saludo) {
            await loadMessages(id)
            saludoEnElHilo = true
          }
        } catch (err) {
          // code-review #7: mismo razonamiento que rama (a). Toast +
          // composer habilitado para que el estudiante pueda iniciar
          // la conversación manualmente si Mabel falló al saludar.
          console.error('[Chat] greeting failed', err)
          // Con un 429 (R-4), «escríbele un mensaje» sería falso: el mensaje
          // también se frenaría. Ahí se dice cuánto esperar. Tampoco vale con el
          // motor sin configurar: el servidor manda entonces el aviso del chat
          // (`avisoDelSaludoFallido`, tercera revisión de código).
          addToast({
            type: 'error',
            message: avisoDelSaludoFallido(
              err,
              'Mabel no pudo iniciar el saludo. Escríbele un mensaje para comenzar.',
            ),
          })
        } finally {
          setAwaitingFirstResponse(false)
        }
        // El saludo está en el hilo y el cuadro, libre: la voz lo lee sin
        // tenerlo esperando, como con cualquier respuesta. Antes el cuadro
        // esperaba a que la voz terminara, y una voz que no avisa de que
        // terminó lo dejaba deshabilitado para siempre.
        if (saludoEnElHilo) await playLastAssistantTtsIfEnabled()
        return
      }

      // (c) Natural chat — empty composer awaits user input.
      decidido()
    }
    void run().finally(decidido)

    // Restore draft from localStorage (saved on JWT expiration). Solo a la
    // cuenta que lo dejó: en un dispositivo compartido, lo que una persona
    // escribía a medias no puede aparecerle a la siguiente.
    const cuenta = useAuthStore.getState().user?.id
    const draft = cuenta ? recuperarBorrador(cuenta) : null
    if (draft) {
      setInput(draft)
      addToast({ type: 'info', message: 'Tu borrador fue recuperado' })
    }

    return () => {
      cancelled = true
    }
  }, [
    id,
    loadSession,
    loadMessages,
    anadirSaludoEnMemoria,
    sendMessage,
    navigate,
    addToast,
    location.state,
  ])

  // Solo consulta los mensajes que aún no verificamos. Antes se relanzaba un
  // GET por CADA mensaje del asistente en cada turno (N+1 por respuesta); el
  // backend expone solo /messages/:id/reports/check, así que el ahorro real
  // está en no repetir lo ya sabido.
  const checkedReportIdsRef = useRef<Set<string>>(new Set())
  useEffect(() => {
    if (isLoadingMessages || messages.length === 0) return
    const pending = messages.filter((m) => !checkedReportIdsRef.current.has(m.id))
    if (pending.length === 0) return
    // Se marcan antes para no lanzar la misma consulta dos veces, pero los
    // que fallan se desmarcan: si no, un error de red puntual dejaba ese
    // mensaje sin badge «Ya reportado» durante toda la sesión.
    pending.forEach((m) => checkedReportIdsRef.current.add(m.id))
    loadReportedIds(pending).then(({ reported, failed }) => {
      failed.forEach((id) => checkedReportIdsRef.current.delete(id))
      if (reported.size > 0) setReportedIds((prev) => new Set([...prev, ...reported]))
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoadingMessages, messages.length])

  // Auto-scroll respetuoso: el hilo solo sigue a Mabel si el estudiante ya
  // está cerca del final. Si subió a releer, no lo secuestramos: aparece la
  // píldora «Ir al final» (sticky al pie del scroller).
  const scrollerRef = useRef<HTMLDivElement>(null)
  const [isNearBottom, setIsNearBottom] = useState(true)
  // `scrollIntoView({behavior:'smooth'})` también dispara eventos de scroll.
  // Durante el streaming el contenido crece más rápido que la animación, así
  // que un evento intermedio podía medir >120 px y desactivar el seguimiento
  // sin que el estudiante hubiera tocado nada: el resto de la respuesta se
  // iba de pantalla. Solo un gesto real (rueda, arrastre, teclas) puede
  // soltar el anclaje; volver al fondo siempre lo reactiva.
  const userScrolledRef = useRef(false)
  function markUserScrollIntent() {
    userScrolledRef.current = true
  }
  function handleThreadScroll() {
    const el = scrollerRef.current
    if (!el) return
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 120
    if (near) {
      userScrolledRef.current = false
      setIsNearBottom(true)
    } else if (userScrolledRef.current) {
      setIsNearBottom(false)
    }
  }
  // La primera vez que hay mensajes se ancla al fondo de golpe, sin
  // animación: una conversación se abre por donde se quedó, no por el
  // principio. Y `scrollIntoView({behavior:'smooth'})` no sirve aquí —
  // al montar, el hilo todavía no tiene su altura definitiva, así que no
  // llega a mover nada y después ya no hay quien lo dispare: el estudiante
  // se encontraba el último mensaje tapado por el composer. Mismo remedio
  // que en el modo voz.
  const initialAnchorRef = useRef(false)
  useEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller || messages.length === 0) return

    if (!initialAnchorRef.current) {
      scroller.scrollTop = scroller.scrollHeight
      initialAnchorRef.current = true
      return
    }
    if (!isNearBottom) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    messagesEndRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' })
  }, [messages, streamingText, isNearBottom])

  // PRESERVED: Crisis automatica — riskDetected triggers SOS + stops audio/TTS/subtitles.
  const riskDetected = useChatStore((s) => s.riskDetected)
  useEffect(() => {
    if (riskDetected) {
      window.speechSynthesis?.cancel()
      document.querySelectorAll('audio').forEach((a) => a.pause())
      stopTts()
      stopSubtitles()
      openCrisisAuto()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [riskDetected])

  // Close more-menu on outside click.

  useEffect(() => {
    if (!speechRecognitionError) return

    addToast({
      type: 'error',
      message: speechRecognitionError,
    })
  }, [speechRecognitionError, addToast])

  useEffect(() => {
    return () => abortListening()
  }, [abortListening])

  useEffect(() => {
    localStorage.setItem('mabel_avatar_visible', String(avatarVisible))
  }, [avatarVisible])

  async function handleSend() {
    // El cuadro está deshabilitado mientras no se sabe si habrá saludo y
    // mientras llega; aquí, por si una tecla llega antes que el render.
    if (!input.trim() || !id || isStreaming || comprobandoSaludo || awaitingFirstResponse) return
    const text = input.trim()
    setInput('')
    setTurnoFallido(null)
    try {
      await sendMessage(id, text)
      await playLastAssistantTtsIfEnabled()
    } catch (e) {
      if (e instanceof TurnoSinRespuesta) {
        // El mensaje se queda en el hilo; Mabel no respondió. El aviso va
        // debajo, con «Reintentar» (P01).
        avisarTurnoFallido(id, text, e.message)
        return
      }
      // Si no llegó al servidor —un 429, por ejemplo—, el texto vuelve al
      // cuadro para reenviarlo sin escribirlo otra vez.
      if (e instanceof MensajeNoEnviado) setInput(text)
      addToast({
        type: 'error',
        message:
          e instanceof MensajeNoEnviado
            ? e.message
            : formatApiError(e, 'No pudimos enviar tu mensaje. Inténtalo de nuevo.'),
      })
    }
  }

  // «Reintentar» (P01): pide la respuesta del mismo mensaje, que ya está en el
  // hilo, sin duplicarlo (`reintento` en `sendMessage`; el servidor no lo
  // guarda otra vez ni lo repite en el contexto). Si vuelve a fallar, el
  // aviso vuelve con el texto nuevo; y si falla por otra cosa —un 429, un 409—,
  // vuelve el que había, con su «Reintentar» y su recordatorio del SOS, y un
  // aviso flotante dice qué pasó. Antes se quedaba sin aviso ni salida.
  async function reintentarTurno() {
    if (!turnoFallido || !id || isStreaming) return
    const { contenido, aviso } = turnoFallido
    // El botón se va con el aviso, y el foco caería en `body`. El cuadro no sirve:
    // está deshabilitado mientras se espera. Queda al final de la conversación,
    // justo donde estaba el aviso.
    messagesEndRef.current?.focus({ preventScroll: true })
    setTurnoFallido(null)
    try {
      await sendMessage(id, contenido, { reintento: true })
      await playLastAssistantTtsIfEnabled()
    } catch (e) {
      if (e instanceof TurnoSinRespuesta) {
        avisarTurnoFallido(id, contenido, e.message)
        return
      }
      avisarTurnoFallido(id, contenido, aviso)
      addToast({
        type: 'error',
        message:
          e instanceof MensajeNoEnviado
            ? e.message
            : formatApiError(e, 'No pudimos reenviar tu mensaje.'),
      })
    }
  }

  // «Escribir otra cosa»: se va el aviso y el cuadro queda listo. El mensaje
  // que no tuvo respuesta se queda en el hilo, como con cualquier envío.
  function escribirOtraCosa() {
    setTurnoFallido(null)
    document
      .querySelector<HTMLTextAreaElement>('textarea[aria-label="Mensaje para Mabel"]')
      ?.focus()
  }

  // El aviso aparece debajo del último mensaje: se lleva a la vista.
  useEffect(() => {
    if (turnoFallido) messagesEndRef.current?.scrollIntoView({ block: 'end' })
  }, [turnoFallido])

  // Al cambiar de conversación, el aviso de la anterior no viaja.
  useEffect(() => {
    setTurnoFallido(null)
  }, [id])

  async function handleEndSession() {
    if (!id) return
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

  function handleMicToggle() {
    if (isStreaming || isProcessingAudio) return

    if (isRecording) {
      stopListening()
      return
    }

    stopTts()
    startListening()
  }

  function handleReportDone(messageId: string) {
    setReportedIds((prev) => new Set(prev).add(messageId))
    setReportMessageId(null)
  }

  // Copiar confirma en el propio botón, no con un aviso flotante. El toast
  // aparecía en la esquina opuesta a donde estaba mirando el estudiante y,
  // al copiar varias veces, se apilaba tapando la conversación entera.
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (copiedTimer.current) clearTimeout(copiedTimer.current)
    },
    [],
  )

  async function handleCopy(messageId: string, content: string) {
    try {
      await navigator.clipboard.writeText(content)
      setCopiedId(messageId)
      if (copiedTimer.current) clearTimeout(copiedTimer.current)
      copiedTimer.current = setTimeout(() => setCopiedId(null), 1600)
    } catch {
      // El fallo sí merece aviso: no deja rastro visible en el botón.
      addToast({ type: 'error', message: 'No se pudo copiar' })
    }
  }

  const hasMessages = messages.length > 0 || !!streamingText
  const sessionTitle = currentSession?.topic_hint?.trim() || 'Conversación'
  const sessionEnded = !!currentSession?.ended_at
  const endedLabel = currentSession?.ended_at
    ? ` el ${new Date(currentSession.ended_at).toLocaleDateString('es-CO', { day: 'numeric', month: 'long' })}`
    : ''
  // Etapas de la espera, con los mismos cortes que el texto: cara y texto
  // tienen que contar lo mismo mientras el modelo despierta.
  //
  // Esto era un ternario con los cortes escritos a mano, y el 2026-09-21
  // se rompió justo esa invariante: al recalibrar los textos con la
  // medición real de producción, el texto pasó a cambiar a los 5 s y la
  // cara se quedó cambiando a los 3. Ahora los dos salen de la misma espera.
  const thinkingStage = espera.cara

  // El estudiante acaba de decir algo que disparó los guardrails. Mabel se
  // queda preocupada mientras el panel está abierto y un rato después: la
  // crisis no se despacha en el instante en que se cierra el panel, y volver
  // de golpe a la cara neutra suena a que no pasó nada. `riskDetected` se
  // limpia al cerrar el panel, así que lo sostenemos aparte, y el rato se
  // cuenta desde el cierre (`usePreocupacionTrasElPanel`).
  const recentRisk = usePreocupacionTrasElPanel(riskDetected)

  // Si el check-in de la sesión reporta ánimo bajo o mucho estrés, el reposo
  // de Mabel no es neutro sino sereno. Es la única expresión del avatar que
  // depende de lo que el estudiante contó de sí mismo (`llegaConMalestar`).
  const studentIsStruggling = llegaConMalestar(currentSession?.checkin_payload)

  //estado visual del avatar
  // Al saludar, Mabel se queda en su estado normal: la cara de sorpresa con
  // que saludaba (decisión 60) se retiró el 2026-10-18 por decisión del PO.
  const avatarState: AvatarState = isRecording
    ? 'listening'
    : isSpeaking
      ? 'speaking'
      : recentRisk
        ? 'worried'
        : isStreaming || awaitingFirstResponse || isProcessingAudio
          ? 'thinking'
          : speechRecognitionError
            ? 'error'
            : studentIsStruggling
              ? 'calm'
              : 'idle'

  // Un único estado, contado en lenguaje de Mabel: fusiona lo que dice el
  // avatar con lo que dice el modelo (ver `utils/mabelStatus`).
  const mabelState = getMabelState({
    avatarState,
    llmStatus: llm.status,
    sessionEnded,
    waitStage: espera.etapa,
  })

  // El panel se desmonta en móvil y el estudiante puede ocultarlo; solo
  // entonces hace falta el chip de la cabecera.
  const avatarALaVista = isDesktop && avatarVisible

  return (
    // `mode-enter`: encadena la vuelta desde el modo voz con el mismo
    // fade con que se entró. Ir y volver se sienten como un solo gesto.
    <div
      className="mode-enter"
      style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        height: '100%',
      }}
    >
      {/* Heart rating ribbon — solo visible cuando la sesión está
          finalizada. Aparece encima del header del chat para invitar
          a calificar la conversación. Editable indefinidamente: el
          estudiante puede ajustar su calificacion al releer la
          sesión en cualquier momento. */}
      {sessionEnded && id && <HeartRating sessionId={id} />}

      {/* La misma cabecera que en el modo voz: solo cambia el botón que lleva
          a la otra pantalla. Ver `SessionHeader`. */}
      <SessionHeader
        modo="chat"
        titulo={sessionTitle}
        sesionTerminada={sessionEnded}
        // Red de seguridad: el estado vive bajo Mabel, pero el panel no existe
        // en móvil ni cuando el estudiante lo oculta, y un arranque en frío
        // de dos o tres minutos hay que poder explicarlo igualmente.
        mostrarEstado={!avatarALaVista}
        estadoLlm={llm.status}
        compacto={!isDesktop}
        vozDisponible={!!id && voiceModeEnabled}
        onCambiarModo={() => navigate(`/session/${id}/voice`)}
        checkin={{
          payload: currentSession?.checkin_payload ?? null,
          completedAt: currentSession?.checkin_completed_at ?? null,
          startedAt: currentSession?.started_at ?? null,
          sessionId: id ?? null,
        }}
        onFinalizar={() => setShowEndModal(true)}
        // Sin `id` no hay conversación que renombrar, y entonces el lápiz
        // no se dibuja: es preferible que no exista a que exista y falle.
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

      <div
        style={{
          flex: 1,
          display: 'flex',
          minHeight: 0,
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            flex: 1,
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          {/* Messages area. `Scrollable` aporta el envoltorio, los gestos y
              la barra dibujada; aquí solo se añade lo propio del hilo:
              recordar si el estudiante se apartó del final. */}
          <Scrollable
            scrollerRef={scrollerRef}
            wrapperStyle={{ flex: 1, minHeight: 0 }}
            style={{ padding: '24px 24px 12px' }}
            role="log"
            ariaRelevant="additions"
            onScroll={handleThreadScroll}
            onWheel={markUserScrollIntent}
            onTouchMove={markUserScrollIntent}
            onKeyDown={markUserScrollIntent}
          >
            <div className="chat-thread">
              {isLoadingMessages ? (
                <SkeletonChat />
              ) : !hasMessages && awaitingFirstResponse ? (
                // Typing indicator durante el "primera respuesta" — cubre
                // el gap entre submit del check-in (o envio del primer
                // mensaje del Home) y la primera burbuja de Mabel.
                // Reusa la estetica de la burbuja vacia + dots animados
                // del flow streaming normal (ver `isStreaming && !streamingText`
                // mas abajo) para no introducir un patron visual nuevo.
                <div
                  className="fade-in"
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 12,
                    marginTop: 24,
                  }}
                >
                  <AssistantAvatar />
                  <StreamingIndicator
                    elapsedSeconds={espera.segundos}
                    stage={espera.etapa}
                    profile={espera.perfil}
                    hasFirstToken={!!streamingText}
                    variant="card"
                  />
                </div>
              ) : !hasMessages ? (
                <div
                  className="fade-in"
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    minHeight: '40vh',
                    textAlign: 'center',
                  }}
                >
                  <EscudoDeLaInstitucion size={48} style={{ marginBottom: 16 }} alt="" />
                  <p
                    className="font-display"
                    style={{
                      fontSize: 'var(--text-3xl)',
                      color: 'var(--ink-900)',
                      marginBottom: 6,
                      fontWeight: 600,
                      lineHeight: 1.2,
                    }}
                  >
                    Estoy aquí, escuchándote
                  </p>
                  <p style={{ fontSize: 'var(--text-sm)', color: 'var(--ink-500)' }}>
                    Cuéntame, ¿cómo te sientes hoy?
                  </p>
                </div>
              ) : (
                /* Una conversación es una secuencia ordenada, así que `<ol>`
                   y no una pila de divs. Un lector de pantalla anuncia
                   entonces «lista de N elementos» y permite saltar de un
                   turno al siguiente, que es como se recorre lo dicho.
                   `listStyle:none` quita las viñetas sin quitar el
                   significado; los márgenes se anulan para no alterar el
                   espaciado que ya tenía el hilo. */
                <>
                  <ol style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                    {messages.map((msg, idx) => {
                      const isUser = msg.role === 'user'
                      const isAssistant = msg.role === 'assistant'
                      const isReported = reportedIds.has(msg.id)
                      // Agrupación por emisor consecutivo: retrato solo en la primera
                      // burbuja del grupo; hora y acciones solo en la última.
                      const groupedWithPrev = idx > 0 && messages[idx - 1].role === msg.role
                      const groupedWithNext =
                        idx < messages.length - 1 && messages[idx + 1].role === msg.role
                      const subtitlesActive =
                        isAssistant && subtitleMessageId === msg.id && currentWordIndex >= 0

                      if (isUser) {
                        // USER bubble — red, asymmetric corners "18 18 4 18", no avatar
                        return (
                          <li
                            key={msg.id}
                            className="chat-group fade-up"
                            style={{
                              display: 'flex',
                              gap: 12,
                              marginBottom: groupedWithNext ? 6 : 22,
                              flexDirection: 'row-reverse',
                              alignItems: 'flex-start',
                              animationDelay: `${Math.min(idx * 30, 600)}ms`,
                            }}
                          >
                            <div
                              style={{
                                maxWidth: 'min(560px, 75%)',
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'flex-end',
                              }}
                            >
                              <div
                                className={`chat-bubble chat-bubble--user${groupedWithPrev ? ' chat-bubble--grouped' : ''}`}
                              >
                                {msg.content}
                              </div>
                              {!groupedWithNext && (
                                <div className="chat-meta" style={{ justifyContent: 'flex-end' }}>
                                  <time dateTime={msg.created_at}>
                                    {formatTime(msg.created_at)}
                                  </time>
                                </div>
                              )}
                            </div>
                          </li>
                        )
                      }

                      // ASSISTANT — white bubble, asymmetric corners "4 18 18 18", avatar LEFT
                      return (
                        <li
                          key={msg.id}
                          className="chat-group fade-up"
                          style={{
                            display: 'flex',
                            gap: 12,
                            marginBottom: groupedWithNext ? 6 : 22,
                            alignItems: 'flex-start',
                            animationDelay: `${Math.min(idx * 30, 600)}ms`,
                          }}
                        >
                          {groupedWithPrev ? (
                            <span style={{ width: 32, flexShrink: 0 }} aria-hidden="true" />
                          ) : (
                            <AssistantAvatar />
                          )}
                          <div
                            style={{
                              maxWidth: 'min(560px, 75%)',
                              display: 'flex',
                              flexDirection: 'column',
                              alignItems: 'flex-start',
                              minWidth: 0,
                            }}
                          >
                            <div
                              className={`chat-bubble chat-bubble--assistant${groupedWithPrev ? ' chat-bubble--grouped' : ''}`}
                            >
                              {subtitlesActive ? (
                                /* Subtítulos palabra a palabra mientras Mabel habla.
                                 Se parte por palabras para poder resaltar, pero
                                 CADA palabra se pinta con su formato en lugar de
                                 con los símbolos crudos: antes, mientras Mabel
                                 hablaba, el mismo mensaje enseñaba `**así**` y
                                 `_así_` donde el resto del tiempo se veía negrita
                                 y cursiva. `palabrasConFormato` conserva el
                                 recuento exacto de palabras, del que depende que
                                 el resaltado caiga donde debe. */
                                <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>
                                  {palabrasConFormato(msg.content).map((palabra, i) => (
                                    <span
                                      key={i}
                                      style={{
                                        background:
                                          i === currentWordIndex
                                            ? 'var(--mabel-100)'
                                            : 'transparent',
                                        borderRadius: 4,
                                        padding: '0 2px',
                                        fontWeight: palabra.negrita ? 700 : undefined,
                                        fontStyle: palabra.cursiva ? 'italic' : undefined,
                                        fontFamily: palabra.codigo ? 'monospace' : undefined,
                                        transition: 'background var(--dur-fast) var(--ease-out)',
                                      }}
                                    >
                                      {i > 0 ? ' ' : ''}
                                      {palabra.texto}
                                    </span>
                                  ))}
                                </p>
                              ) : (
                                <Markdown text={msg.content} />
                              )}
                            </div>

                            {/* Hora + «Ya reportado» + acciones (siempre visibles en táctil) */}
                            {msg.content && !groupedWithNext && (
                              <div className="chat-meta">
                                <span>
                                  <time dateTime={msg.created_at}>
                                    {formatTime(msg.created_at)}
                                  </time>
                                </span>
                                {isReported && (
                                  <span style={{ fontStyle: 'italic' }}>Ya reportado</span>
                                )}
                                <div className="chat-actions">
                                  <button
                                    type="button"
                                    className="chat-icon-btn"
                                    onClick={() => handleCopy(msg.id, msg.content)}
                                    title={copiedId === msg.id ? 'Copiado' : 'Copiar'}
                                    aria-label={
                                      copiedId === msg.id ? 'Mensaje copiado' : 'Copiar mensaje'
                                    }
                                  >
                                    {copiedId === msg.id ? (
                                      <Check size={13} style={{ color: 'var(--success-600)' }} />
                                    ) : (
                                      <Copy size={13} />
                                    )}
                                  </button>
                                  {!isReported && estaGuardado(msg.id) && (
                                    <button
                                      type="button"
                                      className="chat-icon-btn chat-icon-btn--danger"
                                      onClick={() => setReportMessageId(msg.id)}
                                      title="Reportar mensaje"
                                      aria-label="Reportar mensaje"
                                    >
                                      <Flag size={13} />
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        </li>
                      )
                    })}

                    {/* La respuesta a medio escribir ES un turno más del hilo,
                      así que va dentro de la lista. Lleva `aria-hidden`
                      porque el texto todavía está creciendo: anunciarlo
                      palabra a palabra interrumpiría a quien escucha en
                      lugar de informarle. El turno definitivo, ya completo,
                      sí se anuncia. */}
                    {isStreaming && streamingText && (
                      <li
                        className="chat-group fade-up"
                        aria-hidden="true"
                        style={{
                          display: 'flex',
                          gap: 12,
                          marginBottom: 22,
                          alignItems: 'flex-start',
                        }}
                      >
                        <AssistantAvatar />
                        <div
                          className="chat-bubble chat-bubble--assistant"
                          style={{ maxWidth: 'min(560px, 75%)' }}
                        >
                          {/* Markdown progresivo: mismo renderer que el mensaje final, sin salto */}
                          <Markdown text={streamingText} />
                          <span
                            aria-hidden="true"
                            className="animate-pulse"
                            style={{
                              display: 'inline-block',
                              width: 7,
                              height: 15,
                              background: 'var(--mabel-600)',
                              marginLeft: 4,
                              marginBottom: -2,
                              verticalAlign: 'middle',
                            }}
                          />
                        </div>
                      </li>
                    )}

                    {/* Mabel está respondiendo pero aún no llegó ningún token:
                      también ocupa un turno en el hilo. */}
                    {isStreaming && !streamingText && (
                      <li
                        className="fade-in"
                        style={{
                          display: 'flex',
                          gap: 12,
                          marginBottom: 22,
                          alignItems: 'flex-start',
                        }}
                      >
                        <AssistantAvatar />
                        <StreamingIndicator
                          elapsedSeconds={espera.segundos}
                          stage={espera.etapa}
                          profile={espera.perfil}
                          hasFirstToken={!!streamingText}
                          variant="inline"
                        />
                      </li>
                    )}
                  </ol>

                  {/* El turno que se quedó sin respuesta (P01): debajo del
                      mensaje del estudiante, que es el último del hilo. Fuera
                      de la lista, porque no es un turno de la conversación. */}
                  {turnoFallido && !isStreaming && (
                    <AvisoDeTurno
                      aviso={turnoFallido.aviso}
                      onReintentar={() => void reintentarTurno()}
                      onOtraCosa={escribirOtraCosa}
                    />
                  )}

                  {/* Fuera de la lista a propósito: un `<ol>` solo admite
                      `<li>` como hijos directos, y ninguno de estos dos es
                      un turno de la conversación. El primero es un punto de
                      referencia para desplazarse, y adonde va el foco tras
                      «Reintentar»; el segundo, un botón que flota sobre el hilo. */}
                  <div ref={messagesEndRef} tabIndex={-1} style={{ outline: 'none' }} />
                  {!isNearBottom && (
                    <div className="chat-scroll-anchor">
                      <button
                        type="button"
                        className="chat-scroll-bottom"
                        onClick={() =>
                          messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
                        }
                      >
                        <ArrowDown size={14} />
                        Ir al final
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </Scrollable>

          {/* Composer + disclaimer footer. `paddingBottom` suma
          `var(--safe-bottom)` para que el disclaimer legal
          ("Mabel es psicoeducativa. No reemplaza atención
          profesional...") quede SIEMPRE visible sobre el home
          indicator de iOS PWA. Bug reportado 2026-05-27:
          el disclaimer crítico (Ley 1581) quedaba recortado.
          Distinto de un botón, que puede rozar el home indicator
          sin perder nada —aquí es texto legal que el usuario debe
          LEER. */}
          <div
            style={{
              paddingLeft: 24,
              paddingRight: 24,
              paddingTop: 0,
              paddingBottom: 'calc(20px + var(--safe-bottom))',
              background: 'var(--ink-50)',
              flexShrink: 0,
            }}
          >
            <div style={{ maxWidth: 760, margin: '0 auto' }}>
              {/* Sin historial, al lado de donde se escribe: lo que se diga
                  aquí no se guarda (2.ter del diseño). */}
              {sinHistorial && !sessionEnded && (
                <AvisoSinHistorial style={{ marginBottom: 'var(--space-2)' }} />
              )}
              {sessionEnded ? (
                <div className="chat-ended-card" role="status">
                  <span>
                    <strong>Esta conversación terminó{endedLabel}.</strong> Puedes releerla o
                    empezar una nueva.
                  </span>
                  <button
                    type="button"
                    className="chat-ended-cta"
                    onClick={() => navigate('/home')}
                  >
                    Nueva conversación
                  </button>
                </div>
              ) : (
                <Composer
                  value={input}
                  onChange={setInput}
                  onSend={handleSend}
                  // Bloqueamos el input tambien durante `awaitingFirstResponse`
                  // (greeting post check-in o primera respuesta al
                  // pendingMessage) para que el estudiante no encole un
                  // mensaje encima del saludo de Mabel — feedback UX
                  // 2026-05-23.
                  disabled={
                    isStreaming || sessionEnded || awaitingFirstResponse || comprobandoSaludo
                  }
                  isRecording={isRecording}
                  onMicToggle={voiceEnabled ? handleMicToggle : undefined}
                  isProcessingAudio={isProcessingAudio}
                  // Mismo interruptor que gobierna la voz en
                  // `playLastAssistantTtsIfEnabled`. Cuando estas dos
                  // condiciones difieren aparece un botón que promete algo
                  // que luego no ocurre: era el caso hasta 2026-09-14, con
                  // el botón dibujado por `ttsEnabled || voiceEnabled` y la
                  // voz exigiendo `ttsEnabled`.
                  ttsEnabled={voiceEnabled}
                  isMuted={isMuted}
                  onMuteToggle={cambiarVozDelChat}
                  avatarVisible={avatarVisible}
                  onAvatarToggle={
                    isDesktop ? () => setAvatarVisible((visible) => !visible) : undefined
                  }
                  liveTranscript={liveTranscript}
                  micUnsupported={!speechRecognitionSupported}
                  maxLength={2000}
                  showHint
                  // Corto a propósito: «Mabel está escribiendo el primer
                  // mensaje…» no cabía en el móvil y se leía «…el primer»
                  // (DEF-07, 2026-10-17).
                  placeholder={
                    comprobandoSaludo
                      ? 'Un momento…'
                      : awaitingFirstResponse
                        ? 'Mabel está escribiendo…'
                        : 'Cuéntame qué necesitas hoy…'
                  }
                />
              )}
              <div
                style={{
                  textAlign: 'center',
                  marginTop: 12,
                  fontSize: 'var(--text-sm)',
                  color: 'var(--ink-600)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                }}
              >
                <Lock size={12} />
                <span>
                  Mabel es psicoeducativa. No reemplaza atención profesional. Líneas de ayuda
                  disponibles vía SOS.
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Panel de Mabel: solo en escritorio y DESMONTADO en móvil (antes se
            ocultaba con CSS pero seguía precargando 10 SVG y corriendo timers). */}
        {isDesktop && avatarVisible && (
          <aside className="chat-avatar-aside" aria-label="Mabel">
            <div
              style={{
                position: 'relative',
                width: 210,
                maxWidth: '100%',
              }}
            >
              <ReactiveRings state={avatarState} />
              {/* Envuelve SOLO a la figura: si el filtro cubriera también a
                  ReactiveRings, los anillos arrastrarían su propia sombra. */}
              <div className="mabel-depth mabel-depth--sm">
                <LayeredMabelAvatar
                  state={avatarState}
                  wordTick={wordTick}
                  followPointer
                  thinkingStage={thinkingStage}
                />
              </div>
            </div>

            <div
              style={{
                marginTop: 16,
                textAlign: 'center',
              }}
            >
              <strong
                className="font-display"
                style={{
                  display: 'block',
                  fontSize: 'var(--text-xl)',
                  fontWeight: 600,
                  color: 'var(--ink-900)',
                }}
              >
                Mabel
              </strong>

              <div style={{ marginTop: 8 }}>
                <MabelStatus state={mabelState} />
              </div>
            </div>
          </aside>
        )}
      </div>
      {/* PRESERVED: End session modal */}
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

      {/* PRESERVED: Report modal */}
      {reportMessageId && (
        <ReportModal
          messageId={reportMessageId}
          onClose={() => setReportMessageId(null)}
          onReported={handleReportDone}
        />
      )}
    </div>
  )
}
