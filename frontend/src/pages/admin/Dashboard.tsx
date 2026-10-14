import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import apiClient from '../../api/client'
import InfoHint from '../../components/admin/InfoHint'
import MetricCard from '../../components/admin/MetricCard'
import { plural } from '../../utils/plural'
import BarChartWrapper from '../../components/admin/charts/BarChartWrapper'
import DonutChartWrapper from '../../components/admin/charts/DonutChartWrapper'
import LineChartWrapper from '../../components/admin/charts/LineChartWrapper'
import MetricLineWithReference from '../../components/admin/charts/MetricLineWithReference'
import { hasPlottableValues } from '../../components/admin/charts/chartData'
import { CHART_COLORS } from '../../components/admin/charts/chartTheme'
import LlmStatusChip from '../../components/chat/LlmStatusChip'
import useLlmPrewarm from '../../hooks/useLlmPrewarm'
import { formatApiError } from '../../utils/apiError'
import { diaSinHora } from '../../utils/formatoDeFechas'
import { SEVERITY_LABELS, severityLong, type SeverityLevel } from '../../utils/severity'
import { EVENT_TYPE_LABEL_COMPACT } from '../../constants/eventTypes'
import { nombreDelEstado } from '../../constants/estadosDeEventos'

const POLL_INTERVAL_MS = 30000

// El seguimiento del modelo mientras despierta: cada 30 s y ocho veces como
// mucho, cuatro minutos. El arranque en frío más largo medido tardó 201 s
// (`constants/llmWait.ts`).
const SEGUIMIENTO_EN_FRIO_MS = 30000
const SEGUIMIENTOS_EN_FRIO = 8

interface DashboardKpis {
  total_users: number
  users_new_this_week: number
  sessions_today: number
  // Los de HOY en Bogotá, no los de las últimas 24 horas: una ventana que se
  // mueve con el reloj decía, al vaciarse, a qué hora fue cada evento (cambio
  // `eventos-sin-llaves`, 2026-10-13).
  safety_events_today: number
  // Eventos que siguen SIN REVISAR, sin importar cuándo ocurrieron. Es
  // la misma cifra que alimenta la píldora roja del menú lateral, y la
  // que el panel muestra como número principal desde 2026-09-14: ver el
  // comentario largo junto a la tarjeta.
  safety_events_active?: number
  reports_pending: number
  latency_avg_ms: number | null
  sus_avg: number | null
  // KPI nuevo 2026-05-23 (mig 011): rating de corazones promedio en
  // los últimos 30d. null cuando nadie ha calificado todavía.
  rating_avg_30d?: number | null
  rating_count_30d?: number
}

// Las series diarias llegan con las claves que produce el backend, no con
// un `value` genérico: `_sessions_per_day` devuelve `count` y
// `_latency_per_day` devuelve `avg_ms` (backend/app/services/admin/
// metrics_service.py). Tipar la forma real evita volver a leer una
// propiedad inexistente: Recharts no falla con eso, simplemente dibuja un
// gráfico vacío con ejes y nadie se entera.
interface SessionsSeriesPoint {
  date: string
  count: number
}

interface LatencySeriesPoint {
  date: string
  avg_ms: number
}

interface MoodDistributionPoint {
  bucket: string // "0-3" | "4-6" | "7-10"
  count: number
}

// Backend may return either an array or el objeto de 5 buckets de
// caritas (2026-05-23). Mantenemos compat con el shape antiguo
// {bajo, medio, alto} para responder a backends viejos durante
// hot-reload, pero el shape primario actual es {muy_mal, mal,
// neutral, bien, excelente}.
type MoodDistribution =
  | MoodDistributionPoint[]
  | { bajo?: number; medio?: number; alto?: number }
  | {
      muy_mal?: number
      mal?: number
      neutral?: number
      bien?: number
      excelente?: number
    }

interface SafetyTypePoint {
  event_type?: string
  type?: string
  count: number
}

interface GuardrailsPoint {
  date: string
  count: number
}

interface SafetyEventMini {
  id: string
  // El día del evento en Bogotá («2026-10-13»), sin hora. El Resumen es del
  // administrador, que no recibe la hora de un evento: con ella y las horas de
  // sesión de cada estudiante se sabía de quién era (cambio
  // `eventos-sin-llaves`, 2026-10-13).
  created_on?: string | null
  event_type: string
  severity: string | number | null
  status: string
  user_id_truncated?: string | null
  session_id_truncated?: string | null
}

/**
 * Session-grouped projection of the recent safety events array. Used by the
 * "Últimas conversaciones con eventos de seguridad" widget so the reviewer
 * sees triage-friendly units (one row per chat) instead of a flat event
 * list with built-in duplication (risk_detected + redirect_shown paired
 * for every detection).
 */
interface SafetyEventSessionGroup {
  /** Lo que identifica la fila. No se pinta. */
  clave: string
  /** `null` cuando el evento llega sin conversación: el que nace de un reporte. */
  sessionIdTruncated: string | null
  events: SafetyEventMini[]
  maxSeverity: number
  eventCount: number
  /** El día más reciente con un evento, «2026-10-13». */
  latestOn: string
  overallStatus: 'active' | 'reviewed' | 'resolved'
}

function groupRecentEventsBySession(
  events: SafetyEventMini[],
  topN: number,
): SafetyEventSessionGroup[] {
  const map = new Map<string, SafetyEventMini[]>()
  for (const ev of events) {
    // Un evento sin conversación es su propia fila: juntos, parecerían de la
    // misma persona.
    const key = ev.session_id_truncated ?? `evento:${ev.id}`
    const list = map.get(key)
    if (list) {
      list.push(ev)
    } else {
      map.set(key, [ev])
    }
  }
  const groups: SafetyEventSessionGroup[] = []
  for (const [key, evts] of map.entries()) {
    // «2026-10-13» se ordena bien como texto. Dentro de un día no hay orden:
    // se respeta el que mandó el servidor.
    const sorted = [...evts].sort((a, b) => (b.created_on ?? '').localeCompare(a.created_on ?? ''))
    const severities = sorted.map((e) => {
      const s = typeof e.severity === 'number' ? e.severity : Number(e.severity)
      return Number.isFinite(s) ? s : 0
    })
    const maxSeverity = severities.reduce((m, s) => Math.max(m, s), 0)
    const anyActive = sorted.some((e) => e.status === 'active')
    const anyReviewed = sorted.some((e) => e.status === 'reviewed')
    const overallStatus: SafetyEventSessionGroup['overallStatus'] = anyActive
      ? 'active'
      : anyReviewed
        ? 'reviewed'
        : 'resolved'
    groups.push({
      clave: key,
      sessionIdTruncated: sorted[0].session_id_truncated ?? null,
      events: sorted,
      maxSeverity,
      eventCount: sorted.length,
      latestOn: sorted[0].created_on ?? '',
      overallStatus,
    })
  }
  return groups.sort((a, b) => b.latestOn.localeCompare(a.latestOn)).slice(0, topN)
}

interface DashboardResponse {
  // KPIs (flat or nested under "kpis"; we accept both)
  kpis?: DashboardKpis
  total_users?: number
  users_new_this_week?: number
  sessions_today?: number
  // Nulas si se pidió con `cohort` (R2-1): con grupo, el servidor no calcula
  // las cifras de seguridad y lo dice con `safety_hidden_for_cohort`. Este
  // panel no envía grupo al Resumen, así que aquí no llegan nulas.
  safety_events_today?: number | null
  safety_events_active?: number | null
  safety_hidden_for_cohort?: boolean
  reports_pending?: number
  latency_avg_ms?: number | null
  sus_avg?: number | null
  // KPI nuevo 2026-05-23 (mig 011) — rating de corazones promedio
  // de los ultimos 30d. null si nadie ha calificado.
  rating_avg_30d?: number | null
  rating_count_30d?: number
  // Series
  sessions_per_day_30d?: SessionsSeriesPoint[]
  sessions_per_day?: SessionsSeriesPoint[]
  mood_distribution_30d?: MoodDistribution
  latency_per_day_30d?: LatencySeriesPoint[]
  latency_per_day?: LatencySeriesPoint[]
  safety_events_by_type_30d?: SafetyTypePoint[] | null
  guardrails_activations_14d?: GuardrailsPoint[] | null
  last_5_safety_events?: SafetyEventMini[] | null
}

function latencyThreshold(ms: number | null | undefined): 'green' | 'yellow' | 'red' | undefined {
  if (ms == null) return undefined
  if (ms <= 20000) return 'green'
  if (ms <= 30000) return 'yellow'
  return 'red'
}

function susThreshold(value: number | null | undefined): 'green' | 'red' | undefined {
  if (value == null) return undefined
  return value >= 70 ? 'green' : 'red'
}

function pickKpis(d: DashboardResponse): DashboardKpis {
  if (d.kpis) return d.kpis
  return {
    total_users: d.total_users ?? 0,
    users_new_this_week: d.users_new_this_week ?? 0,
    sessions_today: d.sessions_today ?? 0,
    safety_events_today: d.safety_events_today ?? 0,
    safety_events_active: d.safety_events_active ?? undefined,
    reports_pending: d.reports_pending ?? 0,
    latency_avg_ms: d.latency_avg_ms ?? null,
    sus_avg: d.sus_avg ?? null,
    rating_avg_30d: d.rating_avg_30d ?? null,
    rating_count_30d: d.rating_count_30d ?? 0,
  }
}

// Severity chips — keys are the numeric severity from the backend
// (computed by guardrails_service: 1-5 scale). Severity 5 is solid red
// + white text + bold so it can't be mistaken for the lighter "Activo"
// status pill in the next column. Mirrors the SafetyEvents page convention.
const SEVERITY_CHIP: Record<string, React.CSSProperties> = {
  '1': {
    background: 'var(--success-50)',
    color: 'var(--success-700)',
    borderColor: 'var(--success-200)',
  },
  '2': {
    background: 'var(--info-50)',
    color: 'var(--info-600)',
    borderColor: 'rgba(37, 99, 235, 0.25)',
  },
  '3': { background: 'var(--warn-50)', color: 'var(--warn-700)', borderColor: 'var(--warn-200)' },
  '4': {
    background: 'rgba(234, 88, 12, 0.10)',
    color: '#C2410C',
    borderColor: 'rgba(234, 88, 12, 0.30)',
  },
  '5': {
    background: 'var(--danger-700)',
    color: '#fff',
    borderColor: 'var(--danger-700)',
    fontWeight: 800,
  },
}

const STATUS_CHIP: Record<string, React.CSSProperties> = {
  active: {
    background: 'var(--danger-50)',
    color: 'var(--danger-700)',
    borderColor: 'var(--danger-200)',
  },
  reviewed: {
    background: 'var(--warn-50)',
    color: 'var(--warn-700)',
    borderColor: 'var(--warn-200)',
  },
  resolved: {
    background: 'var(--success-50)',
    color: 'var(--success-700)',
    borderColor: 'var(--success-200)',
  },
  // Los estados de Reportes (`open`, `triaged`, `dismissed`…) que había aquí
  // se quitaron el 2026-09-26 (CON2-01a): un evento de seguridad no puede
  // tenerlos, lo impide `chk_safety_events_status`.
}

function Chip({
  label,
  style,
  title,
}: {
  label: string
  style?: React.CSSProperties
  /** Explicación larga al pasar el ratón y para lectores de pantalla. */
  title?: string
}) {
  return (
    <span
      className="inline-flex items-center"
      title={title}
      aria-label={title}
      style={{
        padding: '2px 9px',
        borderRadius: 9999,
        fontSize: 10.5,
        fontWeight: 600,
        border: '1px solid var(--ink-200)',
        letterSpacing: '0.02em',
        whiteSpace: 'nowrap',
        ...style,
      }}
    >
      {label}
    </span>
  )
}

export default function Dashboard() {
  // Estado del modelo en la cabecera (GAP-3, 2026-05-26): el admin ve si
  // Mabel está warm/cold/down sin ir a /admin/config, con el motor activo.
  //
  // Se comprueba al entrar y al pulsar «Actualizar», SIN sondeo (PER3-03,
  // 2026-10-13). La ruta de salud pregunta al servidor del modelo, y esa
  // pregunta lo despierta si dormía: con el sondeo de 30 s que había aquí,
  // Modal no se apagaba nunca mientras alguien tuviera el Resumen abierto
  // (unos 5,7 US$ por jornada). El indicador dice el estado de la última
  // comprobación, no el de ahora. Las pantallas del estudiante sí sondean:
  // ahí despertar al modelo antes de que escriba es el propósito.
  const llm = useLlmPrewarm()
  const { status: estadoDelModelo, recheck: comprobarModelo } = llm

  // Mientras el modelo despierta, se le vuelve a preguntar. La comprobación de
  // entrada es la que lo arranca si dormía, así que sin esto el indicador se
  // quedaba en «despertando» para siempre, al lado de cifras que sí se
  // refrescan. Es un seguimiento acotado, no un sondeo: solo con el estado
  // `cold`, y `SEGUIMIENTOS_EN_FRIO` veces como mucho. En cuanto responde otra
  // cosa se detiene, y Modal vuelve a apagarse a su hora.
  const [seguimientos, setSeguimientos] = useState(0)
  useEffect(() => {
    if (estadoDelModelo !== 'cold' || seguimientos >= SEGUIMIENTOS_EN_FRIO) return
    const id = window.setTimeout(() => {
      setSeguimientos((n) => n + 1)
      comprobarModelo()
    }, SEGUIMIENTO_EN_FRIO_MS)
    return () => window.clearTimeout(id)
  }, [estadoDelModelo, seguimientos, comprobarModelo])

  const navigate = useNavigate()
  const [data, setData] = useState<DashboardResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)

  const fetchDashboard = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    try {
      const res = await apiClient.get<DashboardResponse>('/admin/dashboard')
      setData(res.data)
      setLastUpdated(new Date())
      setErrorMsg(null)
    } catch (err: unknown) {
      // `formatApiError` y no `err.response.data.detail`: ese campo es
      // texto en los errores normales pero una LISTA de objetos cuando
      // el servidor rechaza los parámetros (422). Metido tal cual en el
      // JSX, React no muestra el mensaje: tumba el árbol entero y el
      // panel se queda en blanco, barra lateral incluida.
      setErrorMsg(formatApiError(err, 'No se pudo cargar el resumen.'))
    } finally {
      if (!silent) setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchDashboard()
    const id = window.setInterval(() => {
      fetchDashboard(true)
    }, POLL_INTERVAL_MS)
    return () => window.clearInterval(id)
  }, [fetchDashboard])

  // «Actualizar» y «Reintentar»: las cifras y el estado del modelo, a la vez.
  const actualizar = () => {
    setSeguimientos(0)
    fetchDashboard()
    comprobarModelo()
  }

  const kpis = useMemo(() => (data ? pickKpis(data) : null), [data])

  const sessionsSeries = useMemo(
    () => data?.sessions_per_day_30d ?? data?.sessions_per_day ?? [],
    [data],
  )
  const latencySeries = useMemo(
    () => data?.latency_per_day_30d ?? data?.latency_per_day ?? [],
    [data],
  )

  // Distribucion del animo agrupada por las 5 caritas del formulario
  // actual (2026-05-23). Si el backend devuelve el shape antiguo
  // (bajo/medio/alto) lo expandimos lo mejor posible al de 5 buckets
  // — durante hot-reload puede coexistir y no queremos romper el
  // render.
  const moodData = useMemo(() => {
    const raw = data?.mood_distribution_30d
    if (!raw) return []

    // Definicion ordenada de las 5 caritas para que el bar chart las
    // rendera en orden semantico (peor → mejor) y no alfabetico.
    const buckets: Array<{ key: string; label: string }> = [
      { key: 'muy_mal', label: 'Muy mal' },
      { key: 'mal', label: 'Mal' },
      { key: 'neutral', label: 'Neutral' },
      { key: 'bien', label: 'Bien' },
      { key: 'excelente', label: 'Excelente' },
    ]

    if (Array.isArray(raw)) {
      // Si viene como array [{bucket, count}], asumimos que las keys
      // ya son las nuevas o legacy y mapeamos al label correspondiente.
      const lookup: Record<string, string> = {
        muy_mal: 'Muy mal',
        mal: 'Mal',
        neutral: 'Neutral',
        bien: 'Bien',
        excelente: 'Excelente',
        bajo: 'Mal',
        medio: 'Neutral',
        alto: 'Bien',
        '0-3': 'Mal',
        '4-6': 'Neutral',
        '7-10': 'Bien',
      }
      const arrayRows = raw.map((b) => ({
        bucket: lookup[b.bucket] ?? b.bucket,
        count: b.count,
      }))
      // Mismo criterio que abajo: cinco columnas en cero no son una
      // medición de cero, son la ausencia de mediciones.
      return arrayRows.some((r) => (r.count ?? 0) > 0) ? arrayRows : []
    }

    // Shape objeto. Soporta tanto el nuevo (muy_mal/mal/...) como el
    // legacy (bajo/medio/alto) durante la transicion.
    const obj = raw as Record<string, number | undefined>
    const rows =
      'muy_mal' in obj || 'excelente' in obj
        ? buckets.map((b) => ({ bucket: b.label, count: obj[b.key] ?? 0 }))
        : // Fallback legacy: mapeamos al subset que aplica.
          [
            { bucket: 'Mal', count: obj.bajo ?? 0 },
            { bucket: 'Neutral', count: obj.medio ?? 0 },
            { bucket: 'Bien', count: obj.alto ?? 0 },
          ]

    // Si NADIE ha hecho check-in, los `?? 0` de arriba fabrican cinco
    // ceros y el gráfico dibuja cinco columnas a ras del eje: se lee
    // como «todo el mundo respondió y salió cero», que es una medición,
    // cuando la verdad es que no hay ninguna. Devolvemos vacío para que
    // la tarjeta lo diga con palabras.
    const total = rows.reduce((acc, r) => acc + (r.count ?? 0), 0)
    return total > 0 ? rows : []
  }, [data])

  const guardrailsData = useMemo(
    () =>
      (data?.guardrails_activations_14d ?? []).map((p) => ({
        date: p.date,
        count: p.count,
      })),
    [data],
  )

  const safetyByType = useMemo(() => {
    const items = data?.safety_events_by_type_30d ?? []
    return items.map((t) => {
      const key = t.event_type ?? t.type ?? ''
      return {
        name: EVENT_TYPE_LABEL_COMPACT[key] ?? key,
        value: t.count,
      }
    })
  }, [data])

  const safetyTotal = safetyByType.reduce((acc, d) => acc + d.value, 0)

  const lastEvents = data?.last_5_safety_events ?? []
  // Group the recent flat events into sessions so the widget reflects
  // distinct incidents rather than the noisy 1:1 pre/post-filter pair.
  const recentSessions = useMemo(() => groupRecentEventsBySession(lastEvents, 5), [lastEvents])

  return (
    <div
      className="fade-in"
      style={{
        padding: 32,
        maxWidth: 1440,
        margin: '0 auto',
        fontFamily: 'var(--font-sans)',
      }}
    >
      {/* Editorial header */}
      <header
        className="flex items-end justify-between flex-wrap"
        style={{ gap: 16, marginBottom: 28 }}
      >
        <div>
          <p
            style={{
              fontSize: 10.5,
              fontWeight: 700,
              textTransform: 'uppercase',
              letterSpacing: '0.18em',
              color: 'var(--mabel-700)',
              opacity: 0.85,
              margin: 0,
            }}
          >
            Vista general
          </p>
          <h1
            style={{
              fontSize: 30,
              fontWeight: 800,
              color: 'var(--ink-900)',
              marginTop: 6,
              marginBottom: 0,
              letterSpacing: '-0.02em',
              lineHeight: 1.15,
            }}
          >
            Resumen
          </h1>
          <p
            style={{
              fontSize: 13.5,
              color: 'var(--ink-500)',
              marginTop: 6,
              marginBottom: 0,
              lineHeight: 1.5,
            }}
          >
            Indicadores en tiempo real del piloto Mabel IA en la UMB.
          </p>
        </div>
        <div className="flex items-center" style={{ gap: 12 }}>
          {/* Chip live del estado del LLM activo. Visible siempre — el
              admin necesita ver el motor warm/cold/down como
              indicador operacional permanente. Distinto del student
              donde solo muestra warnings. */}
          <LlmStatusChip status={llm.status} provider={llm.provider} />
          {lastUpdated && (
            <p
              style={{
                fontSize: 11.5,
                color: 'var(--ink-500)',
                margin: 0,
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              Actualizado{' '}
              {lastUpdated.toLocaleTimeString('es-CO', {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              })}
            </p>
          )}
          <button
            type="button"
            onClick={actualizar}
            className="inline-flex items-center"
            style={{
              gap: 6,
              padding: '8px 14px',
              borderRadius: 9999,
              fontSize: 12.5,
              fontWeight: 600,
              background: 'var(--white)',
              border: '1px solid var(--ink-200)',
              color: 'var(--ink-700)',
              cursor: 'pointer',
              transition:
                'background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out)',
            }}
            onMouseEnter={(e) => {
              ;(e.currentTarget as HTMLElement).style.background = 'var(--ink-50)'
              ;(e.currentTarget as HTMLElement).style.color = 'var(--mabel-700)'
              ;(e.currentTarget as HTMLElement).style.borderColor = 'var(--mabel-200)'
            }}
            onMouseLeave={(e) => {
              ;(e.currentTarget as HTMLElement).style.background = 'var(--white)'
              ;(e.currentTarget as HTMLElement).style.color = 'var(--ink-700)'
              ;(e.currentTarget as HTMLElement).style.borderColor = 'var(--ink-200)'
            }}
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M2.5 8a5.5 5.5 0 0 1 9.6-3.6M13.5 8a5.5 5.5 0 0 1-9.6 3.6M12 2v3h-3M4 14v-3h3"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            Actualizar
          </button>
        </div>
      </header>

      {errorMsg && (
        <div
          role="alert"
          style={{
            marginBottom: 16,
            border: '1px solid var(--danger-200)',
            background: 'var(--danger-50)',
            borderRadius: 'var(--r-lg)',
            padding: '12px 16px',
            fontSize: 13,
            color: 'var(--danger-700)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={actualizar}
            style={{
              fontSize: 12,
              fontWeight: 600,
              color: 'var(--danger-700)',
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              textDecoration: 'underline',
            }}
          >
            Reintentar
          </button>
        </div>
      )}

      {/* Rejilla de indicadores — 2 / 3 / 4 columnas. Llegó a tener 7 en
          pantallas anchas: a ~190 px por tarjeta, los títulos en español no
          caben y se recortaban. Dos filas de cuatro se leen; una fila de
          siete con rótulos a medias, no. */}
      <section
        aria-label="Indicadores clave"
        className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4"
        style={{ gap: 12, marginBottom: 28 }}
      >
        <MetricCard
          label="Usuarios registrados"
          value={loading && !kpis ? '—' : (kpis?.total_users ?? 0).toLocaleString('es-CO')}
          badge={
            kpis && kpis.users_new_this_week > 0
              ? `+${kpis.users_new_this_week} esta semana`
              : undefined
          }
          hint="Cuentas activas en la plataforma"
          info="Cuentas con acceso a Mabel IA: estudiantes y personal del panel. Las cuentas eliminadas desaparecen de la cuenta, porque se borran de verdad y no queda rastro de ellas."
        />
        <MetricCard
          label="Sesiones hoy"
          value={loading && !kpis ? '—' : (kpis?.sessions_today ?? 0).toLocaleString('es-CO')}
          hint="Conversaciones abiertas hoy"
          info="Cuántas conversaciones con Mabel se abrieron desde la medianoche de hoy, hora de Bogotá. Una misma persona puede abrir varias."
        />
        {/* La tarjeta de eventos muestra lo PENDIENTE, no lo reciente.
            Antes mostraba las últimas 24 h y la píldora roja del menú
            lateral mostraba lo que nadie ha revisado todavía: dos cifras
            distintas, sin explicación, para lo que quien mira lee como
            la misma cosa. De las dos, la que se puede atender es la
            pendiente — un evento del martes que sigue sin revisar es más
            urgente, no menos, y desaparecía del resumen al cumplir un
            día. Los de hoy se conservan debajo, en pequeño y con su
            propio nombre, porque responden a otra pregunta: si hoy está
            pasando algo fuera de lo normal. Son los de hoy y no los de
            las últimas 24 horas desde el 2026-10-13: ver el tipo. */}
        <MetricCard
          label="Eventos sin revisar"
          value={
            loading || kpis?.safety_events_active == null
              ? '—'
              : kpis.safety_events_active.toLocaleString('es-CO')
          }
          threshold={
            kpis?.safety_events_active == null
              ? undefined
              : kpis.safety_events_active > 0
                ? 'red'
                : 'green'
          }
          hint={
            loading && !kpis
              ? 'Cargando…'
              : kpis?.safety_events_active == null
                ? // Un guion sin explicación se lee como «cero». Si el
                  // servidor no mandó la cifra hay que decirlo, porque
                  // puede haber trabajo pendiente y no verse.
                  'El servidor no envió esta cifra'
                : `${(kpis?.safety_events_today ?? 0).toLocaleString('es-CO')} ocurrieron hoy`
          }
          onClick={() => navigate('/admin/safety-events')}
          info="Señales de riesgo que nadie ha marcado como revisadas, ocurrieran cuando ocurrieran. Es el mismo número que la píldora roja del menú lateral. Debajo, aparte, cuántas ocurrieron hoy, desde la medianoche de Bogotá: mide actividad reciente, no trabajo pendiente. Toca la tarjeta para ver el detalle."
        />
        <MetricCard
          label="Reportes sin atender"
          value={loading && !kpis ? '—' : (kpis?.reports_pending ?? 0).toLocaleString('es-CO')}
          threshold={kpis && kpis.reports_pending > 0 ? 'red' : 'green'}
          hint="Esperando revisión"
          onClick={() => navigate('/admin/reports')}
          info="Mensajes de Mabel que un estudiante marcó como problemáticos y que todavía nadie ha revisado. Toca la tarjeta para abrirlos."
        />
        <MetricCard
          label="Tiempo de respuesta"
          value={
            kpis?.latency_avg_ms == null ? '—' : `${(kpis.latency_avg_ms / 1000).toFixed(1)} s`
          }
          threshold={latencyThreshold(kpis?.latency_avg_ms)}
          hint={
            kpis?.latency_avg_ms == null
              ? 'Aún no hay respuestas medidas'
              : 'Objetivo: 20 s o menos'
          }
          info="Cuánto tarda Mabel de media en responder, durante los últimos 30 días. El objetivo del estudio son 20 segundos. El detalle por día y por caso extremo está en Métricas → Técnicas."
        />
        <MetricCard
          label="Usabilidad (SUS)"
          value={kpis?.sus_avg == null ? '—' : kpis.sus_avg.toFixed(1)}
          threshold={susThreshold(kpis?.sus_avg)}
          hint={kpis?.sus_avg == null ? 'Faltan las encuestas del piloto' : 'Objetivo: 70 o más'}
          info="Puntaje de la encuesta de usabilidad SUS, de 0 a 100: 70 se considera aceptable y 80 o más, bueno. Estará vacío mientras no se carguen a la plataforma las respuestas de las encuestas del piloto, que hoy se recogen fuera de ella."
        />
        <MetricCard
          label="Satisfacción"
          value={kpis?.rating_avg_30d == null ? '—' : `${kpis.rating_avg_30d.toFixed(2)} / 5`}
          hint={
            kpis?.rating_count_30d && kpis.rating_count_30d > 0
              ? plural(
                  kpis.rating_count_30d,
                  'calificación en 30 días',
                  'calificaciones en 30 días',
                )
              : 'Nadie ha calificado todavía'
          }
          info="Media de los corazones (de 1 a 5) con que los estudiantes calificaron sus conversaciones en los últimos 30 días. Calificar es voluntario, así que con pocas calificaciones la media se mueve mucho."
        />
      </section>

      {/* Charts grid 2x2 */}
      <section className="grid grid-cols-1 lg:grid-cols-2" style={{ gap: 16, marginBottom: 16 }}>
        <ChartCard
          title="Sesiones por día"
          subtitle="Últimos 30 días"
          info="Cuántas conversaciones con Mabel se abrieron cada día del último mes. Sirve para ver si el uso crece, se mantiene o cae de golpe."
        >
          {(() => {
            const rows = sessionsSeries.map((p) => ({ date: p.date, sesiones: p.count }))
            return hasPlottableValues(rows, ['sesiones']) ? (
              <LineChartWrapper
                data={rows}
                lines={[{ key: 'sesiones', label: 'Sesiones', color: CHART_COLORS.primary }]}
                yLabel="Sesiones"
                height={240}
              />
            ) : (
              <EmptyChart
                height={240}
                title="Todavía no hay conversaciones"
                detail="Nadie ha abierto una conversación con Mabel en los últimos 30 días. El gráfico aparecerá con la primera."
              />
            )
          })()}
        </ChartCard>

        <ChartCard
          title="Cómo se sienten"
          subtitle="Respuestas del check-in de los últimos 30 días"
          info="Antes de conversar, Mabel pregunta cómo está la persona y esta es la respuesta, de «Muy mal» a «Excelente». Muestra si en conjunto predomina el malestar o el bienestar. Las respuestas antiguas, que usaban una escala de 0 a 10, se agrupan en la carita más cercana."
        >
          {moodData.length > 0 ? (
            <BarChartWrapper
              data={moodData}
              bars={[{ key: 'count', label: 'Estudiantes', color: CHART_COLORS.primary }]}
              xKey="bucket"
              yLabel="Estudiantes"
              height={240}
            />
          ) : (
            <EmptyChart
              height={240}
              title="Nadie ha respondido el check-in"
              detail="Responderlo es opcional: se puede empezar a conversar sin pasar por ahí. Sin respuestas no hay nada que comparar."
            />
          )}
        </ChartCard>

        <ChartCard
          title="Tiempo de respuesta por día"
          subtitle="Promedio diario · objetivo 20 s"
          info="Cuánto tardó Mabel de media cada día en contestar. La línea roja marca los 20 segundos que se fijaron como objetivo; superarla varios días seguidos indica que el servicio va lento."
        >
          {(() => {
            const rows = latencySeries.map((p) => ({ date: p.date, latencia: p.avg_ms }))
            return hasPlottableValues(rows, ['latencia']) ? (
              <MetricLineWithReference
                data={rows}
                lines={[
                  { key: 'latencia', label: 'Tiempo de respuesta', color: CHART_COLORS.accent },
                ]}
                reference={20000}
                referenceLabel="20 s"
                yLabel="Segundos"
                height={240}
                formatY={(v) => `${(v / 1000).toFixed(0)}s`}
              />
            ) : (
              <EmptyChart
                height={240}
                title="Sin tiempos medidos"
                detail="No hay respuestas de Mabel en los últimos 30 días, así que no hay nada que cronometrar."
              />
            )
          })()}
        </ChartCard>

        <ChartCard
          title="Señales de riesgo detectadas"
          subtitle="Últimos 14 días"
          info="Cuántas veces al día el sistema reconoció en la conversación una expresión asociada a riesgo y reaccionó. Muchas seguidas pueden significar una época de más tensión, o que la lista de expresiones vigiladas es demasiado amplia y salta de más; esa lista se ajusta en Configuración."
        >
          {hasPlottableValues(guardrailsData, ['count']) ? (
            <BarChartWrapper
              data={guardrailsData}
              bars={[{ key: 'count', label: 'Detecciones', color: CHART_COLORS.warning }]}
              xKey="date"
              formatXAsDate
              yLabel="Detecciones"
              height={240}
            />
          ) : (
            <EmptyChart
              height={240}
              title="Ninguna señal en 14 días"
              detail="No se detectó ninguna expresión de riesgo en las conversaciones de las últimas dos semanas."
            />
          )}
        </ChartCard>
      </section>

      {/* Donut + last events row */}
      <section className="grid grid-cols-1 lg:grid-cols-5" style={{ gap: 16 }}>
        <div className="lg:col-span-2">
          <ChartCard
            title="Eventos de seguridad por tipo"
            subtitle={
              // Se avisa de que «Señal de riesgo» y «Se ofreció ayuda»
              // van casi siempre en pareja: cada detección abre el panel
              // de ayuda y eso deja un segundo registro. La proporción
              // entre ambos no dice nada, es cómo está hecho.
              'Últimos 30 días · cada señal detectada suele dejar también un «Se ofreció ayuda»'
            }
            info="De qué tipo fueron los eventos de seguridad del último mes. «Señal de riesgo» es una expresión preocupante reconocida en la conversación; «Se ofreció ayuda» es el panel con las líneas de atención que aparece a continuación, casi siempre a la vez; «Reporte del estudiante» es cuando alguien marca a mano una respuesta de Mabel como problemática."
          >
            {safetyTotal > 0 ? (
              <DonutChartWrapper
                data={safetyByType}
                height={280}
                centerLabel={safetyTotal.toLocaleString('es-CO')}
                centerSubLabel="Eventos"
              />
            ) : (
              <EmptyChart
                height={280}
                title="Ningún evento en 30 días"
                detail="No se registró ninguna señal de riesgo ni ningún reporte en el último mes."
              />
            )}
          </ChartCard>
        </div>

        <div className="lg:col-span-3">
          <div
            style={{
              background: 'var(--white)',
              border: '1px solid var(--ink-200)',
              borderRadius: 'var(--r-lg)',
              height: '100%',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            <div
              className="flex items-center justify-between"
              style={{
                padding: '14px 18px',
                borderBottom: '1px solid var(--ink-100)',
              }}
            >
              <div>
                <p
                  style={{
                    fontSize: 10,
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    letterSpacing: '0.16em',
                    color: 'var(--mabel-700)',
                    opacity: 0.85,
                    margin: 0,
                  }}
                >
                  Seguimiento
                </p>
                <h2
                  style={{
                    fontSize: 14,
                    fontWeight: 700,
                    color: 'var(--ink-900)',
                    marginTop: 4,
                    marginBottom: 0,
                  }}
                >
                  Últimas conversaciones con eventos de seguridad
                </h2>
              </div>
              {/* Enlace y no botón: navega. Es además el camino de teclado a la
                  cola: las filas de abajo llevan al mismo sitio, pero solo con
                  el ratón. */}
              <Link
                to="/admin/safety-events"
                style={{
                  fontSize: 12,
                  fontWeight: 700,
                  color: 'var(--mabel-700)',
                  textDecoration: 'none',
                }}
                onMouseEnter={(e) => {
                  ;(e.currentTarget as HTMLElement).style.textDecoration = 'underline'
                }}
                onMouseLeave={(e) => {
                  ;(e.currentTarget as HTMLElement).style.textDecoration = 'none'
                }}
              >
                Ver todos <span aria-hidden="true">→</span>
              </Link>
            </div>
            {recentSessions.length === 0 ? (
              <div
                style={{
                  padding: '40px 16px',
                  textAlign: 'center',
                  fontSize: 13,
                  color: 'var(--ink-500)',
                  lineHeight: 1.55,
                }}
              >
                Ninguna conversación ha generado eventos de seguridad.
                <br />
                <span style={{ color: 'var(--ink-500)' }}>
                  Cuando ocurra, aparecerá aquí y en el menú lateral.
                </span>
              </div>
            ) : (
              <table className="w-full" style={{ fontSize: 13, borderCollapse: 'collapse' }}>
                <thead style={{ background: 'var(--ink-50)' }}>
                  <tr>
                    {['Último evento', 'Conversación', 'Severidad', 'Eventos', 'Estado'].map(
                      (h) => (
                        <th
                          key={h}
                          style={{
                            textAlign: 'left',
                            fontSize: 10,
                            fontWeight: 700,
                            color: 'var(--ink-500)',
                            textTransform: 'uppercase',
                            letterSpacing: '0.14em',
                            padding: '10px 16px',
                            borderBottom: '1px solid var(--ink-200)',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {h}
                        </th>
                      ),
                    )}
                    {/* La columna solo lleva el «›» que anuncia que la fila se
                        pulsa: es decoración, así que se oculta al lector en vez
                        de inventarle una cabecera (axe: `empty-table-header`). */}
                    <td
                      aria-hidden="true"
                      style={{ width: 48, borderBottom: '1px solid var(--ink-200)' }}
                    />
                  </tr>
                </thead>
                <tbody>
                  {recentSessions.map((s) => {
                    // La severidad se mostraba como un número pelado: un
                    // «4» que solo significa algo si te sabes la escala
                    // de memoria. Se acompaña de su palabra, y la
                    // definición completa queda al pasar el ratón.
                    const sevInRubric = s.maxSeverity >= 1 && s.maxSeverity <= 5
                    const sevLabel = sevInRubric
                      ? `${s.maxSeverity} · ${SEVERITY_LABELS[s.maxSeverity as SeverityLevel]}`
                      : '—'
                    const sevTitle = sevInRubric
                      ? severityLong(s.maxSeverity as SeverityLevel)
                      : 'Estos eventos no llevan severidad: se registran al ofrecer ayuda o al reportar un mensaje.'
                    const sevKey = String(s.maxSeverity)
                    const statusKey = String(s.overallStatus).toLowerCase()
                    return (
                      <tr
                        key={s.clave}
                        onClick={() => navigate('/admin/safety-events')}
                        style={{
                          cursor: 'pointer',
                          transition: 'background var(--dur-fast) var(--ease-out)',
                        }}
                        onMouseEnter={(e) => {
                          ;(e.currentTarget as HTMLElement).style.background =
                            'rgba(244, 237, 236, 0.55)'
                        }}
                        onMouseLeave={(e) => {
                          ;(e.currentTarget as HTMLElement).style.background = 'transparent'
                        }}
                      >
                        <td
                          style={{
                            padding: '10px 16px',
                            color: 'var(--ink-700)',
                            fontVariantNumeric: 'tabular-nums',
                            borderBottom: '1px solid var(--ink-100)',
                          }}
                        >
                          {diaSinHora(s.latestOn)}
                        </td>
                        <td
                          style={{
                            padding: '10px 16px',
                            color: 'var(--ink-900)',
                            fontFamily: 'var(--font-mono, monospace)',
                            fontSize: 12,
                            borderBottom: '1px solid var(--ink-100)',
                          }}
                        >
                          {s.sessionIdTruncated ?? 'Sin conversación'}
                        </td>
                        <td
                          style={{ padding: '10px 16px', borderBottom: '1px solid var(--ink-100)' }}
                        >
                          <Chip
                            label={sevLabel}
                            title={sevTitle}
                            style={SEVERITY_CHIP[sevKey] ?? {}}
                          />
                        </td>
                        <td
                          style={{
                            padding: '10px 16px',
                            color: 'var(--ink-700)',
                            fontVariantNumeric: 'tabular-nums',
                            borderBottom: '1px solid var(--ink-100)',
                          }}
                        >
                          {s.eventCount}
                        </td>
                        <td
                          style={{ padding: '10px 16px', borderBottom: '1px solid var(--ink-100)' }}
                        >
                          {/* En español: la columna mostraba `active`,
                              `reviewed` o `resolved` tal como los guarda
                              el sistema. */}
                          <Chip label={nombreDelEstado(statusKey)} style={STATUS_CHIP[statusKey]} />
                        </td>
                        <td
                          aria-hidden="true"
                          style={{
                            padding: '10px 16px',
                            color: 'var(--ink-300)',
                            fontSize: 14,
                            borderBottom: '1px solid var(--ink-100)',
                          }}
                        >
                          ›
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </section>
    </div>
  )
}

/**
 * Hueco de un gráfico que no tiene nada que dibujar.
 *
 * Los envoltorios de Recharts ya evitan pintar ejes vacíos, pero todos
 * dicen lo mismo —«Sin datos suficientes»—, que no distingue «esto no ha
 * pasado nunca» de «esto está mal configurado» ni sugiere qué hacer.
 * Aquí cada gráfico explica su propia ausencia con sus palabras.
 */
function EmptyChart({ height, title, detail }: { height: number; title: string; detail: string }) {
  return (
    <div
      className="flex flex-col items-center justify-center text-center"
      style={{
        height,
        gap: 6,
        padding: '0 24px',
        border: '1px dashed var(--ink-200)',
        borderRadius: 'var(--r-md)',
        background: 'var(--ink-50)',
      }}
    >
      <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-600)', margin: 0 }}>{title}</p>
      <p
        style={{
          fontSize: 12,
          color: 'var(--ink-500)',
          margin: 0,
          maxWidth: 380,
          lineHeight: 1.5,
        }}
      >
        {detail}
      </p>
    </div>
  )
}

function ChartCard({
  title,
  subtitle,
  info,
  children,
}: {
  title: string
  subtitle?: string
  /** Optional contextual help surfaced as a hover tooltip next to the title. */
  info?: string
  children: React.ReactNode
}) {
  return (
    <div
      style={{
        background: 'var(--white)',
        border: '1px solid var(--ink-200)',
        borderRadius: 'var(--r-lg)',
        padding: 18,
        fontFamily: 'var(--font-sans)',
      }}
    >
      <div style={{ marginBottom: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <h2
            style={{
              fontSize: 14,
              fontWeight: 700,
              color: 'var(--ink-900)',
              margin: 0,
              letterSpacing: '-0.005em',
            }}
          >
            {title}
          </h2>
          {info && <InfoHint text={info} />}
        </div>
        {subtitle && (
          <p
            style={{
              fontSize: 11.5,
              color: 'var(--ink-500)',
              marginTop: 3,
              marginBottom: 0,
            }}
          >
            {subtitle}
          </p>
        )}
      </div>
      {children}
    </div>
  )
}
