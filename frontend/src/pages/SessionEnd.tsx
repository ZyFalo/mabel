import { useEffect, useState } from 'react'
import { useNavigate, useOutletContext, useParams } from 'react-router-dom'
import { useShallow } from 'zustand/react/shallow'
import { Sparkles, Clock, MessageCircle, Smile, ArrowRight, Home } from 'lucide-react'
import { useChatStore } from '../stores/chatStore'
import { useToastStore } from '../stores/toastStore'
import { salirDeUnaConversacionInaccesible } from '../utils/guardianDeConversacion'
import { SkeletonCard } from '../components/ui/Skeleton'
import HeartRating from '../components/chat/HeartRating'
import SosButton from '../components/ui/SosButton'
import type { StudentOutletContext } from '../types/studentOutlet'
import Scrollable from '../components/ui/Scrollable'

interface SessionData {
  started_at: string
  ended_at: string | null
  checkin_payload?: { mood?: number } | null
}

/**
 * Format a duration in minutes. We DO NOT show raw `ended_at - started_at`
 * when the session had zero exchanged messages, because in that case the
 * "duration" is just how long the tab was abandoned before something
 * closed the session — a misleading number for the user.
 */
function formatDuration(minutes: number): string {
  if (minutes < 1) return 'Menos de 1 min'
  if (minutes === 1) return '1 min'
  if (minutes < 60) return `${minutes} min`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  if (m === 0) return h === 1 ? '1 hora' : `${h} horas`
  return `${h} h ${m} min`
}

function moodMeta(score: number): { label: string; color: string } {
  if (score >= 8) return { label: 'Muy bien', color: 'var(--success-700)' }
  if (score >= 6) return { label: 'Bien', color: 'var(--success-700)' }
  if (score >= 4) return { label: 'Regular', color: 'var(--warn-700)' }
  if (score >= 2) return { label: 'Bajo', color: 'rgb(194,65,12)' }
  return { label: 'Muy bajo', color: 'var(--danger-700)' }
}

export default function SessionEnd() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { openCrisis } = useOutletContext<StudentOutletContext>()
  // Un selector con `useShallow` y no el almacén entero (E-5).
  const { loadSession, messages, loadMessages } = useChatStore(
    useShallow((s) => ({
      loadSession: s.loadSession,
      messages: s.messages,
      loadMessages: s.loadMessages,
    })),
  )
  const addToast = useToastStore((s) => s.addToast)

  const [session, setSession] = useState<SessionData | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!id) return
    // Una conversación que no se puede abrir (inexistente, de otra persona o
    // con el id mal escrito) avisa y lleva a Inicio. Hasta el 2026-10-17 el
    // fallo no se atendía y la pantalla decía «Gracias por conversar conmigo»
    // ante un id ajeno (DEF-14).
    let cancelada = false
    Promise.all([loadSession(id).then((s) => setSession(s as SessionData)), loadMessages(id)])
      .catch((err) => {
        if (!cancelada) salirDeUnaConversacionInaccesible(err, navigate, addToast)
      })
      .finally(() => setLoading(false))
    return () => {
      cancelada = true
    }
  }, [id, loadSession, loadMessages, navigate, addToast])

  // Lazy-create: matches the sidebar "+ Nueva sesión" pattern. Don't create
  // a session here — let the user land on /home where the composer creates
  // a session only when they actually send.
  function handleNewSession() {
    navigate('/home')
  }

  // Real activity guard. If save_history is OFF, `messages.length` will be
  // 0 even after a real conversation — so we treat the duration with care:
  // we still show it because the backend timestamps are authoritative, but
  // we label the "messages" card honestly.
  // Sin `useMemo`: es una resta de dos fechas, más barata que el propio
  // coste de memoizarla. Además sus dependencias declaradas
  // (`[session?.started_at, session?.ended_at]`) no coincidían con las que
  // el compilador de React infiere, y ante esa discrepancia el compilador
  // renuncia a optimizar el COMPONENTE ENTERO. Una memoización que no
  // ahorra nada y que además desactiva el optimizador sale a perder.
  const totalMinutes = (() => {
    if (!session?.started_at || !session?.ended_at) return null
    const ms = new Date(session.ended_at).getTime() - new Date(session.started_at).getTime()
    return Math.max(0, Math.round(ms / 60000))
  })()

  const messageCount = messages.length
  const mood = session?.checkin_payload?.mood
  const hadActivity = messageCount > 0
  // If the session was open >30 min with 0 messages, it's almost certainly an
  // abandoned/forced-close scenario. We avoid the misleading "306 minutos" UI.
  const showSuspiciousDuration = !hadActivity && totalMinutes !== null && totalMinutes > 30

  if (loading) {
    return (
      <div
        className="fade-in"
        style={{
          maxWidth: 560,
          margin: '0 auto',
          padding: '48px 24px',
          fontFamily: 'var(--font-sans)',
        }}
      >
        <SkeletonCard />
      </div>
    )
  }

  return (
    // Sin `justify-content: center`: la columna se centra con `margin: auto 0`
    // en la sección, que arranca arriba cuando no cabe. Con el móvil girado
    // (375 px de alto) el centrado dejaba el título por encima del borde,
    // donde no se llega desplazando. Mismo defecto que Inicio (DEF-02).
    <Scrollable
      wrapperClassName="fade-in"
      wrapperStyle={{ flex: 1 }}
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        padding: '48px 24px',
        fontFamily: 'var(--font-sans)',
      }}
    >
      <SosButton variant="floating" onClick={openCrisis} />
      {/* La columna entera es una región con nombre, y el nombre lo pone el
          encabezado que ya está dentro — no un texto paralelo que pueda
          quedar desincronizado. <section> y no <article>: esto no es una
          pieza autónoma que tenga sentido fuera de aquí, es el cierre de la
          conversación que se acaba de tener. */}
      <section
        aria-labelledby="titulo-fin-sesion"
        style={{ width: '100%', maxWidth: 560, margin: 'auto 0' }}
      >
        {/* Hero icon */}
        <div
          aria-hidden
          style={{
            width: 64,
            height: 64,
            borderRadius: '50%',
            background: 'var(--mabel-50)',
            border: '1px solid var(--mabel-100)',
            color: 'var(--mabel-600)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            margin: '0 auto 18px',
            boxShadow: 'var(--shadow-brand)',
          }}
        >
          <Sparkles size={28} />
        </div>

        <h1
          id="titulo-fin-sesion"
          style={{
            fontSize: 26,
            fontWeight: 800,
            color: 'var(--ink-900)',
            margin: '0 0 8px',
            letterSpacing: '-0.02em',
            lineHeight: 1.2,
            textAlign: 'center',
          }}
        >
          Gracias por conversar conmigo
        </h1>
        <p
          style={{
            fontSize: 14.5,
            color: 'var(--ink-500)',
            margin: '0 auto 28px',
            maxWidth: 440,
            textAlign: 'center',
            lineHeight: 1.55,
          }}
        >
          Cuando quieras volver, estaré aquí. Cuídate mucho.
        </p>

        {/* Resumen — show only what's meaningful */}
        {(hadActivity || mood !== undefined) && (
          <section
            aria-labelledby="resumen-sesion"
            style={{
              background: '#fff',
              border: '1px solid var(--ink-200)',
              borderRadius: 14,
              padding: '18px 20px',
              marginBottom: 22,
            }}
          >
            {/* `margin: 0` delante del resto para anular el margen que el
                navegador da a un <h2>; `marginBottom` sigue mandando después
                y el espaciado no se mueve ni un píxel. */}
            <h2
              id="resumen-sesion"
              style={{
                margin: 0,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                marginBottom: 14,
                fontSize: 10.5,
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.16em',
                color: 'var(--ink-500)',
              }}
            >
              <Sparkles size={12} color="var(--mabel-600)" />
              Resumen de la conversación
            </h2>
            {/* Mensajes, duración y ánimo son pares término-descripción, que
                es literalmente lo que un <dl> expresa — mismo criterio que
                las tarjetas de datos del detalle de sesión. */}
            <dl
              style={{
                margin: 0,
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
                gap: 14,
              }}
            >
              {/* Messages */}
              <SummaryStat
                icon={<MessageCircle size={14} />}
                label="Mensajes"
                value={hadActivity ? String(messageCount) : '—'}
              />
              {/* Duration — only if there was real activity, otherwise it's misleading */}
              {hadActivity && totalMinutes !== null && (
                <SummaryStat
                  icon={<Clock size={14} />}
                  label="Duración"
                  value={formatDuration(totalMinutes)}
                />
              )}
              {/* Mood from check-in */}
              {mood !== undefined && (
                <SummaryStat
                  icon={<Smile size={14} />}
                  label="Ánimo inicial"
                  value={`${mood}/10`}
                  valueColor={moodMeta(mood).color}
                  hint={moodMeta(mood).label}
                />
              )}
            </dl>
          </section>
        )}

        {/* Empty-session note, only when truly suspicious */}
        {showSuspiciousDuration && (
          <p
            style={{
              fontSize: 12.5,
              color: 'var(--ink-500)',
              marginTop: -10,
              marginBottom: 22,
              textAlign: 'center',
              fontStyle: 'italic',
              lineHeight: 1.5,
            }}
          >
            Esta conversación se cerró sin mensajes.
          </p>
        )}

        {/* Valoración — la misma cinta de corazones del detalle de sesión,
            traída al momento en que la conversación acaba de cerrarse, que
            es cuando el estudiante todavía la tiene fresca. `HeartRating`
            se basta solo: pide su propia calificación y la guarda. Como
            esta sesión aún no tiene ninguna, el texto que sale es «¿Cómo
            fue esta conversación?» y no el de cambiarla.

            Va después del resumen y ANTES de los botones: quien pulsa
            «Comenzar una nueva conversación» ya no vuelve aquí, así que una
            valoración colocada debajo se la llevaría por delante.

            Solo si hubo mensajes. Preguntar «¿cómo fue?» por una sesión que
            se cerró vacía no tiene respuesta posible, y la que llegara
            sería un dato inventado dentro de la medida de la tesis. */}
        {id && hadActivity && (
          <section
            aria-label="Tu valoración de esta conversación"
            style={{
              marginBottom: 22,
              background: 'var(--mabel-50)',
              border: '1px solid var(--mabel-100)',
              borderRadius: 'var(--r-lg)',
              overflow: 'hidden',
            }}
          >
            <HeartRating sessionId={id} />
          </section>
        )}

        {/* Acciones al pie, mismo criterio que en el detalle de sesión:
            lo que se puede hacer al terminar vive en un <footer>, no en un
            div más de la pila. */}
        <footer style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <button
            type="button"
            onClick={handleNewSession}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              width: '100%',
              padding: '13px',
              background: 'var(--mabel-600)',
              color: '#fff',
              border: 'none',
              borderRadius: 12,
              fontSize: 14.5,
              fontWeight: 600,
              fontFamily: 'var(--font-sans)',
              boxShadow: 'var(--shadow-brand)',
              cursor: 'pointer',
              transition: 'background var(--dur-fast) var(--ease-out)',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--mabel-700)')}
            onMouseLeave={(e) => (e.currentTarget.style.background = 'var(--mabel-600)')}
          >
            Comenzar una nueva conversación
            <ArrowRight size={15} strokeWidth={2.25} />
          </button>
          <button
            type="button"
            onClick={() => navigate('/home')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              width: '100%',
              padding: '11px',
              background: 'transparent',
              color: 'var(--ink-600)',
              border: '1px solid var(--ink-200)',
              borderRadius: 12,
              fontSize: 13.5,
              fontWeight: 600,
              fontFamily: 'var(--font-sans)',
              cursor: 'pointer',
              transition:
                'background var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out)',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'var(--ink-50)'
              e.currentTarget.style.borderColor = 'var(--ink-300)'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'transparent'
              e.currentTarget.style.borderColor = 'var(--ink-200)'
            }}
          >
            <Home size={14} />
            Ir al inicio
          </button>
        </footer>
      </section>
    </Scrollable>
  )
}

function SummaryStat({
  icon,
  label,
  value,
  valueColor = 'var(--ink-900)',
  hint,
}: {
  icon: React.ReactNode
  label: string
  value: string
  valueColor?: string
  hint?: string
}) {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-start',
        gap: 4,
      }}
    >
      <dt
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 5,
          fontSize: 11,
          fontWeight: 600,
          color: 'var(--ink-500)',
          textTransform: 'uppercase',
          letterSpacing: '0.06em',
        }}
      >
        {icon}
        {label}
      </dt>
      <dd
        style={{
          margin: 0,
          display: 'flex',
          alignItems: 'baseline',
          gap: 8,
        }}
      >
        <p
          style={{
            fontSize: 22,
            fontWeight: 700,
            color: valueColor,
            margin: 0,
            lineHeight: 1.1,
            fontVariantNumeric: 'tabular-nums',
            fontFamily: 'var(--font-sans)',
            letterSpacing: '-0.01em',
          }}
        >
          {value}
        </p>
        {hint && (
          <span
            style={{
              fontSize: 11,
              color: 'var(--ink-500)',
              fontWeight: 500,
            }}
          >
            {hint}
          </span>
        )}
      </dd>
    </div>
  )
}
