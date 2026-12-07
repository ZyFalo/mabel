import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useOutletContext } from 'react-router-dom'
import {
  Heart,
  MessageCircle,
  Brain,
  Sparkles,
  Lock,
  ClipboardList,
  ArrowRight,
  type LucideIcon,
} from 'lucide-react'
import { useAuthStore } from '../stores/authStore'
import { useChatStore } from '../stores/chatStore'
import { usePreferencesStore } from '../stores/preferencesStore'
// Pre-warm Mabel-Gemma4 desde Home — el flow más común es Home → composer
// → /chat con pendingMessage, y si esperamos al mount de Chat para
// dispararlo, el primer mensaje ya está en vuelo cuando arranca el
// prewarm. Aquí da head-start real al cold start de Modal.
import useLlmPrewarm from '../hooks/useLlmPrewarm'
import { useToastStore } from '../stores/toastStore'
import Composer from '../components/chat/Composer'
import MabelStatus from '../components/voice/MabelStatus'
import { getMabelState } from '../utils/mabelStatus'
import SuggestionChip from '../components/chat/SuggestionChip'
import EscudoDeLaInstitucion from '../components/ui/EscudoDeLaInstitucion'
import { INSTITUCION, en } from '../constants/institucion'
import SosButton from '../components/ui/SosButton'
import type { StudentOutletContext } from '../types/studentOutlet'
import { getTimedGreeting } from '../utils/greetings'
import LayeredMabelAvatar, { type AvatarState } from '../components/voice/LayeredMabelAvatar'
import ReactiveRings from '../components/voice/ReactiveRings'
import useSpeechRecognition from '../hooks/useSpeechRecognition'
import useTts from '../hooks/useTts'
import Scrollable from '../components/ui/Scrollable'

interface Suggestion {
  icon: LucideIcon
  label: string
  prompt: string
}

const SUGGESTIONS: Suggestion[] = [
  {
    icon: Heart,
    label: 'Cómo me siento hoy',
    prompt: 'Quiero hablarte sobre cómo me he sentido hoy.',
  },
  {
    icon: MessageCircle,
    label: 'Quiero hablar de algo',
    prompt: 'Tengo algo en mente y necesito conversarlo.',
  },
  {
    icon: Brain,
    label: 'Tengo estrés académico',
    prompt: 'Estoy con mucho estrés por temas académicos.',
  },
  {
    icon: Sparkles,
    label: 'Necesito motivación',
    prompt: 'Hoy necesito un poco de motivación.',
  },
]

export default function Home() {
  const navigate = useNavigate()
  const { openCrisis } = useOutletContext<StudentOutletContext>()
  const user = useAuthStore((s) => s.user)
  const createSession = useChatStore((s) => s.createSession)
  const addToast = useToastStore((s) => s.addToast)
  // Pre-warm + status: el ping arranca el cold start de Modal en
  // paralelo a que la persona lee el saludo y elige su sugerencia, y
  // el chip discreto le avisa antes de hacer click si Mabel está
  // dormida y va a tardar (GAP-1 review 2026-05-26).
  // Polling 120s (CR-B9 review 2026-05-26): Home no es página de
  // espera activa, 30s era amplificación injustificada — 4h de
  // tab abierta serían 480 calls vs 120 con este intervalo. El cache
  // server-side TTL 15s del backend (CR-B3) absorbe la diferencia
  // sin notar latencia: aunque el frontend pollea cada 120s, el
  // estado real puede haber sido refresh hace 1s desde otro caller.
  const llm = useLlmPrewarm({ pollIntervalMs: 120000 })

  // Read the user's check-in preference so the "Llenar check-in" CTA
  // only renders for students who have it enabled. If `checkin_enabled`
  // is false (toggled off in Settings) the card disappears and the
  // Home reverts to its pre-feature look — input-first, no nudge.
  const checkinEnabled = usePreferencesStore((s) => s.preferences?.checkin_enabled ?? false)
  const acc = usePreferencesStore((s) => s.preferences?.accessibility) as Record<
    string,
    unknown
  > | null
  // Master de voz (`voice_enabled`): sin él no se ofrece micrófono ni mute.
  const voiceEnabled = acc?.voice_enabled !== false

  const [draft, setDraft] = useState('')
  const [creating, setCreating] = useState(false)

  // Las sugerencias, en el móvil, se deslizan en una fila (P02). El fundido de
  // la derecha dice que hay más, y solo se pinta mientras lo hay: con la fila
  // al final, fundir la última sugerencia la haría parecer cortada.
  const sugerenciasRef = useRef<HTMLUListElement>(null)
  const [hayMasSugerencias, setHayMasSugerencias] = useState(false)
  const medirSugerencias = useCallback(() => {
    const lista = sugerenciasRef.current
    if (!lista) return
    setHayMasSugerencias(lista.scrollLeft + lista.clientWidth < lista.scrollWidth - 1)
  }, [])
  useEffect(() => {
    medirSugerencias()
    window.addEventListener('resize', medirSugerencias)
    return () => window.removeEventListener('resize', medirSugerencias)
  }, [medirSugerencias])

  const [avatarVisible, setAvatarVisible] = useState(
    () => localStorage.getItem('mabel_avatar_visible') !== 'false',
  )

  // Mismo interruptor que el chat: la preferencia `tts_enabled`. Aquí se
  // empieza la conversación, así que un botón con estado propio volvería a
  // contradecir a Ajustes nada más entrar. Ver `useTts`.
  const ttsPreferido = usePreferencesStore(
    (s) =>
      (s.preferences?.accessibility as Record<string, unknown> | undefined)?.tts_enabled === true,
  )
  // Con el maestro apagado no se habla, aunque siga guardado que sí. Ver el
  // mismo cálculo en `Chat.tsx`.
  const ttsEnabled = voiceEnabled && ttsPreferido
  const updatePreferences = usePreferencesStore((s) => s.updatePreferences)
  const { isMuted } = useTts({ muted: !ttsEnabled })

  async function cambiarVoz() {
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

  const {
    isListening,
    transcript,
    error: speechError,
    startListening,
    stopListening,
    abortListening,
  } = useSpeechRecognition({
    onFinalTranscript: async (text) => {
      const recognizedText = text.trim()

      if (!recognizedText) return

      setDraft('')
      // Si no se pudo empezar la conversación (sin red), lo dictado vuelve a la caja.
      if (!(await launchSession(recognizedText, true))) setDraft((a) => a || recognizedText)
    },
  })

  const firstName = useMemo(() => {
    const full = user?.display_name?.trim()
    if (!full) return 'estudiante'
    return full.split(/\s+/)[0]
  }, [user?.display_name])

  // Random greeting picked once per mount and stabilised. Browser time
  // determines the bucket (morning/afternoon/evening).
  const greetingText = useMemo(() => getTimedGreeting(firstName), [firstName])

  // Composer / suggestion chip path. Crea la sesión inmediatamente
  // (caso simple atómico desde la perspectiva del usuario: clickear
  // enviar → tener sesión + primer mensaje) y entra al chat con
  // `pendingMessage` en router state para que Chat.tsx lo dispare.
  //
  // Plan B + lazy session (2026-05-23): NO se intercepta para
  // check-in aunque la preferencia `checkin_enabled` esté on. Si el
  // estudiante quiere check-in, usa el botón explícito de arriba que
  // navega a /checkin/new (otro flujo lazy que no crea sesión hasta
  // submit). Esto respeta autonomía y evita el "obligatorio
  // encubierto" del comportamiento previo.
  useEffect(() => {
    localStorage.setItem('mabel_avatar_visible', String(avatarVisible))
  }, [avatarVisible])

  useEffect(() => {
    if (isListening) {
      setDraft(transcript)
    }
  }, [isListening, transcript])

  // Con el panel SOS abierto no se dicta: detrás del panel no se escucha a nadie, y lo dicho hasta
  // ahí se queda en la caja sin enviarse (2026-12-07, MT-21).
  const sosOpen = useChatStore((s) => s.sosOpen)
  useEffect(() => {
    if (sosOpen) abortListening()
  }, [sosOpen, abortListening])

  useEffect(() => {
    if (!speechError) return

    addToast({
      type: 'error',
      message: speechError,
    })
  }, [speechError, addToast])

  async function launchSession(pendingMessage?: string, startedByVoice = false): Promise<boolean> {
    if (creating) return false
    setCreating(true)
    try {
      const result = await createSession()
      if (result.previous_session_closed) {
        addToast({
          type: 'info',
          message: 'Conversación anterior finalizada automáticamente',
        })
      }
      const state = pendingMessage ? { pendingMessage, startedByVoice } : undefined
      navigate(`/session/${result.id}/chat`, { state })
      return true
    } catch {
      addToast({
        type: 'error',
        message: 'No pudimos empezar la conversación. Inténtalo de nuevo.',
      })
      return false
    } finally {
      setCreating(false)
    }
  }

  function handleHomeMicToggle() {
    if (creating) return

    if (isListening) {
      stopListening()
      return
    }

    setDraft('')
    startListening()
  }

  function handleSuggestionClick(s: Suggestion) {
    void launchSession(s.prompt)
  }

  function handleComposerSend() {
    const text = draft.trim()
    if (!text) return
    setDraft('')
    // Si no se pudo empezar (sin red, por ejemplo), lo escrito vuelve a la caja (2026-12-07).
    void launchSession(text).then((started) => started || setDraft((a) => a || text))
  }

  const homeAvatarState: AvatarState = isListening ? 'listening' : creating ? 'thinking' : 'idle'
  const mabelState = getMabelState({ avatarState: homeAvatarState, llmStatus: llm.status })

  function handleCheckinStart() {
    // Lazy session creation (2026-05-23): el botón "Llenar check-in"
    // ya NO crea la sesión inmediatamente. Navegamos a /checkin/new
    // (sin id) donde el formulario opera en modo draft y solo crea
    // la sesión al submit (atómico: sesión + check-in en una sola
    // transacción) o vuelve al Home si se abandona. Esto evita que
    // cada click en el botón genere una sesión huérfana en BD.
    navigate('/checkin/new')
  }

  return (
    // La columna NO centra con `justify-content: center`: el contenido va en
    // un envoltorio con `margin: auto 0` (más abajo), que centra cuando cabe y
    // arranca arriba cuando no. Con el centrado de antes, lo que no cabía
    // quedaba por encima del borde, donde no se llega desplazando: en un
    // iPhone 14 la cabeza de Mabel se cortaba 84 px, y 242 a 320 × 568
    // (DEF-02, 2026-10-17). `AuthShell` usa el mismo recurso.
    <Scrollable
      wrapperClassName="fade-in"
      wrapperStyle={{ flex: 1 }}
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        padding: '40px 24px',
        position: 'relative',
      }}
    >
      <SosButton variant="floating" onClick={openCrisis} />

      {/* Transición Home → Chat: overlay con avatar pulsante mientras
          el createSession está en vuelo. Cubre el gap visual entre el
          click "Enviar" y el primer render del Chat, evitando la
          sensación de "freeze" antes del navigate. El Chat luego
          continúa la misma cadena visual con el typing indicator
          "Mabel está pensando…" (ver Chat.tsx `awaitingFirstResponse`).
          Las animaciones `overlay-in` + `soft-breath` viven en
          `index.css` bajo `@media (prefers-reduced-motion: no-preference)`,
          así que usuarios con motion-reduce ven el overlay aparecer
          instantáneo sin animación — accesibilidad WCAG 2.3.3. */}
      {creating && (
        <div
          className="overlay-in"
          role="status"
          aria-live="polite"
          aria-label="Conectando con Mabel"
          style={{
            position: 'absolute',
            inset: 0,
            background: 'rgba(250, 248, 247, 0.78)',
            backdropFilter: 'blur(6px)',
            WebkitBackdropFilter: 'blur(6px)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 20,
            gap: 14,
            pointerEvents: 'auto',
          }}
        >
          <div className="soft-breath" style={{ display: 'inline-flex' }}>
            <EscudoDeLaInstitucion size={72} />
          </div>
          <p
            style={{
              fontSize: 13,
              fontWeight: 500,
              color: 'var(--ink-600)',
              fontFamily: 'var(--font-sans)',
              margin: 0,
              letterSpacing: '0.005em',
            }}
          >
            Conectando con Mabel…
          </p>
        </div>
      )}

      <div
        style={{
          margin: 'auto 0',
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
        }}
      >
        {avatarVisible ? (
          // El ancho lo pone `.inicio-retrato` (index.css): 190 px, y 137 —el
          // 72 %— bajo 480 de ancho, para que el saludo y el compositor quepan
          // en la primera pantalla del móvil (P02).
          <div
            className="inicio-retrato"
            style={{
              position: 'relative',
              margin: '0 auto 18px',
            }}
          >
            <ReactiveRings state={homeAvatarState} />
            <div className="mabel-depth mabel-depth--sm">
              <LayeredMabelAvatar state={homeAvatarState} />
            </div>
          </div>
        ) : (
          <EscudoDeLaInstitucion size={72} style={{ margin: '0 auto 20px' }} />
        )}

        <h1
          className="font-display"
          style={{
            fontSize: 'var(--text-3xl)',
            fontWeight: 600,
            lineHeight: 1.15,
            color: 'var(--ink-900)',
            margin: '0 0 10px',
            letterSpacing: '-0.01em',
          }}
        >
          {greetingText}
        </h1>

        {/* Chip discreto de estado del LLM (GAP-1 review 2026-05-26).
            Visible solo cuando hay algo accionable que el usuario debería
            saber: cold (Modal despertando) o down (Mabel no disponible).
            CR-B8 (review 2026-05-26): excluimos también 'unknown' del
            render para evitar que aparezca el chip parpadeante
            "Verificando..." durante los 1-15 s del primer check, lo
            que producía CLS (layout shift) y ruido visual gratuito
            sobre el saludo en el 100% de las cargas. El admin Dashboard
            sí muestra el chip en 'unknown' (siempre visible) porque
            ahí es indicador operacional permanente. */}
        {/* El estado acompaña a Mabel, como en el chat y en el modo voz. En
          reposo y con el modelo listo no se muestra: aquí no hay
          conversación en marcha que necesite explicarse, y decir «lista»
          antes de empezar es ruido. */}
        {llm.status !== 'warm' && llm.status !== 'unknown' && (
          <div
            style={{
              display: 'flex',
              justifyContent: 'center',
              marginBottom: 14,
            }}
          >
            <MabelStatus state={mabelState} />
          </div>
        )}

        <p
          style={{
            fontSize: 16,
            color: 'var(--ink-500)',
            margin: '0 auto 32px',
            maxWidth: 540,
            lineHeight: 1.55,
          }}
        >
          Soy Mabel, tu asistente de bienestar {en(INSTITUCION.nombreCorto)}. Este es un espacio
          seguro y confidencial. ¿Por dónde quieres empezar?
        </p>

        {/* Check-in CTA — visible solo si el estudiante tiene la
            preferencia activa. Plan B (2026-05-23): el formulario es
            una opción ofrecida, no una intercepción. El estudiante
            puede llenar el check-in para abrir con contexto
            estructurado, o escribir directamente abajo si prefiere
            chatear sin formulario. Si `checkin_enabled` está off en
            Settings, este bloque desaparece.

            Paleta UMB: fondo cream warm (`--ink-50`), borde sutil
            (`--ink-200`), ícono en primary rojo. Sin azules — la
            primera versión cayó al cyan default de Tailwind porque
            `--accent-50` no existe en el design system. */}
        {checkinEnabled && (
          <button
            type="button"
            onClick={handleCheckinStart}
            disabled={creating}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              width: '100%',
              // Sin tope se estiraba a todo el ancho del contenedor mientras el
              // composer de debajo queda en 680 px centrado: el card parecía
              // desbordarse. Comparten medida para que la columna sea una.
              maxWidth: 680,
              margin: '0 auto 12px',
              padding: '14px 16px',
              borderRadius: 12,
              border: '1px solid var(--ink-200)',
              background: 'var(--ink-50)',
              cursor: creating ? 'not-allowed' : 'pointer',
              opacity: creating ? 0.6 : 1,
              textAlign: 'left',
              transition: 'background-color 0.15s ease, border-color 0.15s ease',
              fontFamily: 'var(--font-sans)',
            }}
            onMouseEnter={(e) => {
              if (creating) return
              e.currentTarget.style.background = 'var(--ink-100)'
              e.currentTarget.style.borderColor = 'var(--mabel-600)'
            }}
            onMouseLeave={(e) => {
              if (creating) return
              e.currentTarget.style.background = 'var(--ink-50)'
              e.currentTarget.style.borderColor = 'var(--ink-200)'
            }}
          >
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 36,
                height: 36,
                borderRadius: '50%',
                background: 'var(--mabel-600)',
                color: '#fff',
                flexShrink: 0,
              }}
              aria-hidden="true"
            >
              <ClipboardList size={18} />
            </span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span
                style={{
                  display: 'block',
                  fontSize: 14,
                  fontWeight: 600,
                  color: 'var(--ink-900)',
                  lineHeight: 1.3,
                }}
              >
                Empezar con un check-in breve
              </span>
              <span
                style={{
                  display: 'block',
                  fontSize: 12,
                  color: 'var(--ink-500)',
                  marginTop: 2,
                  lineHeight: 1.45,
                }}
              >
                Siete preguntas suaves para que comencemos por donde lo estés sintiendo hoy.
              </span>
            </span>
            <ArrowRight
              size={18}
              style={{ color: 'var(--ink-400)', flexShrink: 0 }}
              aria-hidden="true"
            />
          </button>
        )}

        {/* Composer — no mic/mute on Home (no session yet) */}
        <div
          style={{
            width: '100%',
            maxWidth: 680,
            margin: '0 auto',
          }}
        >
          <Composer
            value={draft}
            onChange={setDraft}
            onSend={handleComposerSend}
            disabled={creating}
            placeholder={
              isListening
                ? 'Te estoy escuchando…'
                : checkinEnabled
                  ? '…o cuéntame directamente lo que tengas en mente'
                  : 'Cuéntame lo que tengas en mente…'
            }
            showHint={false}
            isRecording={isListening}
            onMicToggle={voiceEnabled ? handleHomeMicToggle : undefined}
            isProcessingAudio={creating}
            ttsEnabled={voiceEnabled}
            isMuted={isMuted}
            onMuteToggle={cambiarVoz}
            avatarVisible={avatarVisible}
            onAvatarToggle={() => {
              setAvatarVisible((visible) => !visible)
            }}
          />
        </div>

        {/* Cuatro atajos hermanos y equivalentes: eso es una lista, no cuatro
          botones sueltos. Así se anuncia «lista de 4 elementos» y se puede
          saltar de uno a otro en vez de tabular a ciegas. `listStyle`,
          `padding` y `margin` a cero quitan viñeta y sangrado del navegador,
          no la semántica; `marginTop` va DESPUÉS de `margin` para que siga
          valiendo los 20 px de separación de antes. */}
        {/* En el móvil (bajo 480 px) van en una sola fila que se desliza, con
            un fundido a la derecha mientras queda alguna por ver (P02). La
            disposición la pone `.inicio-sugerencias` en index.css.
            `data-deslizable` lo declara: una sugerencia a medias por la
            derecha está ahí a propósito, y las e2e que buscan lo que se sale
            de la pantalla no la cuentan (`buscarDesbordes`, la matriz). */}
        <ul
          ref={sugerenciasRef}
          data-deslizable=""
          aria-label="Sugerencias para empezar"
          className={`inicio-sugerencias${hayMasSugerencias ? ' inicio-sugerencias--hay-mas' : ''}`}
          onScroll={medirSugerencias}
          style={{
            listStyle: 'none',
            padding: 0,
            margin: 0,
            marginTop: 20,
          }}
        >
          {SUGGESTIONS.map((s) => (
            // `display: flex` no es decoración: sin él el <li> abre una caja de
            // línea y el chip, que es `inline-flex`, se apoya en la línea base
            // dejando debajo el hueco de los descendentes — la fila crecería
            // unos píxeles y todo lo de abajo bajaría con ella. Así el <li>
            // mide exactamente lo que el chip, como cuando el chip era el
            // hijo directo del contenedor flex.
            <li key={s.label} style={{ display: 'flex' }}>
              <SuggestionChip
                icon={s.icon}
                label={s.label}
                onClick={() => handleSuggestionClick(s)}
                disabled={creating}
              />
            </li>
          ))}
        </ul>

        {/* Lock disclaimer */}
        <div
          style={{
            marginTop: 28,
            fontSize: 12,
            color: 'var(--ink-500)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
          }}
        >
          <Lock size={12} />
          <span>Conversaciones privadas · Mabel no reemplaza la atención profesional</span>
        </div>
      </div>
    </Scrollable>
  )
}
