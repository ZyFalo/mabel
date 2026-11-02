/**
 * El Resumen del panel, ordenado por preguntas (cambio `repaso-del-panel`,
 * P11 y decisión 50 del PO).
 *
 * Quien lo abre cada mañana viene a saber, por este orden: si hay algo que
 * atender, si Mabel responde y si se está usando. Hasta el 2026-10-17 pintaba
 * siete tarjetas del mismo peso, con «Eventos sin revisar» y «Reportes sin
 * atender» —que son el trabajo del día— en la tercera y la cuarta posición,
 * y las gráficas en el orden en que se programaron. Ahora son cuatro
 * secciones, cada una con su `h2`:
 *
 * 1. Lo que pide atención: las dos cifras de trabajo, grandes y con su enlace,
 *    y los últimos eventos al lado.
 * 2. Cómo responde Mabel: el tiempo de respuesta y su gráfica.
 * 3. Cómo se usa: cuentas, conversaciones de hoy y satisfacción.
 * 4. Señales de riesgo: las detecciones de 14 días y el reparto por tipo.
 *
 * Las cifras son las mismas, y no se pide nada nuevo al servidor: el
 * administrador recibe exactamente lo que recibía (D-29, A2, A3). La
 * usabilidad (SUS) salió el 2026-10-18 con la carga del estudio (decisión
 * 63): los cuestionarios se pasan y se analizan fuera de la aplicación.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { RefreshCw } from 'lucide-react'
import apiClient from '../../api/client'
import InfoHint from '../../components/admin/InfoHint'
import MetricCard from '../../components/admin/MetricCard'
import PaginaDelPanel, { CabeceraDePagina } from '../../components/admin/PaginaDelPanel'
import TarjetaDeAtencion from '../../components/admin/TarjetaDeAtencion'
import PanelVacio from '../../components/admin/PanelVacio'
import BannerDeError from '../../components/admin/BannerDeError'
import Chip from '../../components/admin/Chip'
import DataTable, { type DataTableColumn } from '../../components/admin/DataTable'
import { DistintivoDeSeveridad } from '../../components/admin/Severidad'
import { plural } from '../../utils/plural'
import BarChartWrapper from '../../components/admin/charts/BarChartWrapper'
import DonutChartWrapper from '../../components/admin/charts/DonutChartWrapper'
import LineChartWrapper from '../../components/admin/charts/LineChartWrapper'
import MetricLineWithReference from '../../components/admin/charts/MetricLineWithReference'
import { hasPlottableValues } from '../../components/admin/charts/chartData'
import { CHART_COLORS } from '../../components/admin/charts/chartTheme'
import LlmStatusChip from '../../components/chat/LlmStatusChip'
import useLlmPrewarm from '../../hooks/useLlmPrewarm'
import useSondeoVisible from '../../hooks/useSondeoVisible'
import { formatApiError } from '../../utils/apiError'
import { diaSinHora, horaConSegundos } from '../../utils/formatoDeFechas'
import { conDecimales } from '../../utils/formatoDeNumeros'
import { REFERENCIA_DE_LATENCIA_MS, ejeDeLatencia } from '../../utils/ejesDeGraficas'
import { EVENT_TYPE_LABEL_COMPACT } from '../../constants/eventTypes'
import { nombreDelEstado, tonoDelEstado } from '../../constants/estadosDeEventos'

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
  // Eventos que siguen SIN REVISAR, sin importar cuándo ocurrieron. Es la
  // misma cifra que alimenta la píldora roja del menú lateral.
  safety_events_active?: number
  reports_pending: number
  latency_avg_ms: number | null
  // KPI nuevo 2026-05-23 (mig 011): rating de corazones promedio en los
  // últimos 30d. null cuando nadie ha calificado todavía.
  rating_avg_30d?: number | null
  rating_count_30d?: number
}

// Las series diarias llegan con las claves que produce el backend, no con un
// `value` genérico: `_sessions_per_day` devuelve `count` y `_latency_per_day`
// devuelve `avg_ms` (backend/app/services/admin/metrics_service.py). Tipar la
// forma real evita volver a leer una propiedad inexistente: Recharts no falla
// con eso, simplemente dibuja un gráfico vacío con ejes y nadie se entera.
interface SessionsSeriesPoint {
  date: string
  count: number
}

interface LatencySeriesPoint {
  date: string
  avg_ms: number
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
  rating_avg_30d?: number | null
  rating_count_30d?: number
  // Series
  sessions_per_day_30d?: SessionsSeriesPoint[]
  sessions_per_day?: SessionsSeriesPoint[]
  latency_per_day_30d?: LatencySeriesPoint[]
  latency_per_day?: LatencySeriesPoint[]
  safety_events_by_type_30d?: SafetyTypePoint[] | null
  guardrails_activations_14d?: GuardrailsPoint[] | null
  last_5_safety_events?: SafetyEventMini[] | null
}

function latencyThreshold(ms: number | null | undefined): 'green' | 'yellow' | 'red' | undefined {
  if (ms == null) return undefined
  if (ms <= REFERENCIA_DE_LATENCIA_MS) return 'green'
  if (ms <= 30000) return 'yellow'
  return 'red'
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
    rating_avg_30d: d.rating_avg_30d ?? null,
    rating_count_30d: d.rating_count_30d ?? 0,
  }
}

/**
 * El color de cada tipo de evento en el reparto, fijo: la señal de riesgo en el
 * rojo de marca, las líneas de ayuda en tinta y el reporte en ámbar. Antes el
 * color salía del orden en que llegaban los datos, y la señal de riesgo podía
 * pintarse en gris mientras las líneas de ayuda iban en rojo.
 */
const COLOR_DEL_TIPO: Record<string, string> = {
  risk_detected: CHART_COLORS.primary,
  redirect_shown: CHART_COLORS.accent,
  user_report: CHART_COLORS.warning,
}

export default function Dashboard() {
  // Estado del modelo en la cabecera (GAP-3, 2026-05-26): el admin ve si
  // Mabel está warm/cold/down sin ir a /admin/config, con el motor activo.
  //
  // Se comprueba al entrar y al pulsar «Actualizar», SIN sondeo (PER3-03,
  // 2026-10-13). La ruta de salud pregunta al servidor del modelo, y esa
  // pregunta lo despierta si dormía: con un sondeo de 30 s, Modal no se
  // apagaba nunca mientras alguien tuviera el Resumen abierto.
  const llm = useLlmPrewarm()
  const { status: estadoDelModelo, recheck: comprobarModelo } = llm

  // Mientras el modelo despierta, se le vuelve a preguntar: cada 30 s y ocho
  // veces como mucho. En cuanto responde otra cosa se detiene. Con la pestaña
  // oculta no se pregunta ni se gasta un intento: cada pregunta llega al servidor
  // del modelo, y quien vuelve se quedaría con el chip en «despertando».
  const [seguimientos, setSeguimientos] = useState(0)
  useEffect(() => {
    if (estadoDelModelo !== 'cold' || seguimientos >= SEGUIMIENTOS_EN_FRIO) return
    const id = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return
      setSeguimientos((n) => n + 1)
      comprobarModelo()
    }, SEGUIMIENTO_EN_FRIO_MS)
    return () => window.clearInterval(id)
  }, [estadoDelModelo, seguimientos, comprobarModelo])

  const navigate = useNavigate()
  const [data, setData] = useState<DashboardResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)

  // Solo la última carga escribe: el sondeo silencioso y «Actualizar» pueden
  // cruzarse, y una respuesta atrasada pisaría las cifras nuevas.
  const ultimaCarga = useRef(0)
  const fetchDashboard = useCallback(async (silent = false) => {
    const esta = ++ultimaCarga.current
    if (!silent) setLoading(true)
    try {
      const res = await apiClient.get<DashboardResponse>('/admin/dashboard')
      if (esta !== ultimaCarga.current) return
      setData(res.data)
      setLastUpdated(new Date())
      setErrorMsg(null)
    } catch (err: unknown) {
      if (esta !== ultimaCarga.current) return
      // `formatApiError` y no `err.response.data.detail`: ese campo es una
      // LISTA de objetos cuando el servidor rechaza los parámetros (422), y
      // metida tal cual en el JSX tumba el panel entero.
      setErrorMsg(formatApiError(err, 'No se pudo cargar el resumen.'))
    } finally {
      if (!silent) setLoading(false)
    }
  }, [])

  // La carga con la que se abre la pantalla, esté o no la pestaña a la vista.
  useEffect(() => {
    fetchDashboard()
  }, [fetchDashboard])

  // El refresco de las cifras cada 30 s, SOLO con la pestaña visible; al volver a
  // ella refresca en el acto (PER2-05). Es solo la consulta de las cifras: el
  // estado del modelo no entra aquí, porque preguntar por él despierta Modal
  // (PER3-03) y se comprueba únicamente al entrar y al pulsar «Actualizar».
  useSondeoVisible(() => fetchDashboard(true), POLL_INTERVAL_MS)

  // «Actualizar» y «Reintentar»: las cifras y el estado del modelo, a la vez.
  const actualizar = () => {
    setSeguimientos(0)
    fetchDashboard()
    comprobarModelo()
  }

  const kpis = useMemo(() => (data ? pickKpis(data) : null), [data])
  const cargandoCifras = loading && !kpis

  const sessionsSeries = useMemo(
    () => data?.sessions_per_day_30d ?? data?.sessions_per_day ?? [],
    [data],
  )
  const latencySeries = useMemo(
    () => data?.latency_per_day_30d ?? data?.latency_per_day ?? [],
    [data],
  )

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
        color: COLOR_DEL_TIPO[key],
      }
    })
  }, [data])

  const safetyTotal = safetyByType.reduce((acc, d) => acc + d.value, 0)

  // Los cinco últimos eventos, uno por fila, en el orden en que los manda el
  // servidor (por día y, dentro del día, sin seguir la hora). Hasta el
  // 2026-10-13 se agrupaban por conversación; el administrador ya no recibe
  // la de ningún evento (cambio `eventos-sueltos`).
  const recentEvents = data?.last_5_safety_events ?? []

  const columnasDeEventos: DataTableColumn<SafetyEventMini>[] = useMemo(
    () => [
      {
        key: 'fecha',
        header: 'Fecha',
        className: 'whitespace-nowrap',
        accessor: (ev) => (
          <span style={{ color: 'var(--ink-700)', fontVariantNumeric: 'tabular-nums' }}>
            {diaSinHora(ev.created_on)}
          </span>
        ),
      },
      {
        key: 'tipo',
        header: 'Tipo',
        enTarjeta: 'titulo',
        accessor: (ev) => (
          <span style={{ fontWeight: 600 }}>
            {EVENT_TYPE_LABEL_COMPACT[ev.event_type] ?? ev.event_type}
          </span>
        ),
      },
      {
        key: 'severidad',
        header: 'Severidad',
        // «4 · Alta»: el Resumen no tiene la leyenda de la cola al lado.
        accessor: (ev) => <DistintivoDeSeveridad severidad={ev.severity} conEtiqueta />,
      },
      {
        key: 'estado',
        header: 'Estado',
        // En español: la columna mostraba `active`, `reviewed` o `resolved`.
        accessor: (ev) => (
          <Chip tono={tonoDelEstado(String(ev.status))}>{nombreDelEstado(String(ev.status))}</Chip>
        ),
      },
    ],
    [],
  )

  // El eje del tiempo de respuesta, en segundos que no se repiten (DEF-10:
  // marcaba «1 s, 1 s, 0 s, 0 s») y con la línea de 20 s siempre dentro: con
  // el eje de los datos, una media de 12 s dejaba la línea fuera, y Recharts
  // no la pintaba (hallazgo 2 de la revisión).
  const ejeDelTiempo = useMemo(
    () => ejeDeLatencia(latencySeries.map((p) => p.avg_ms)),
    [latencySeries],
  )

  const idAtencion = useId()
  const idServicio = useId()
  const idUso = useId()
  const idRiesgo = useId()
  const idUltimos = useId()

  return (
    <PaginaDelPanel>
      <CabeceraDePagina
        antetitulo="Vista general"
        titulo="Resumen"
        descripcion="Lo que pide atención hoy, cómo responde Mabel y cómo se está usando. Las cifras se actualizan solas cada 30 segundos."
        acciones={
          <div className="linea-de-estado">
            {/* El motor activo y si está despierto: para el administrador es
                un indicador permanente, no solo un aviso. */}
            <LlmStatusChip status={llm.status} provider={llm.provider} />
            {lastUpdated && (
              <p
                style={{
                  fontSize: 'var(--text-xs)',
                  color: 'var(--ink-500)',
                  margin: 0,
                  fontVariantNumeric: 'tabular-nums',
                  whiteSpace: 'nowrap',
                }}
              >
                Actualizado {horaConSegundos(lastUpdated)}
              </p>
            )}
            <button type="button" onClick={actualizar} className="boton-del-panel">
              <RefreshCw size={14} aria-hidden="true" />
              Actualizar
            </button>
          </div>
        }
      />

      {errorMsg && (
        <BannerDeError mensaje={errorMsg} onReintentar={actualizar} queSeReintenta="el resumen" />
      )}

      {/* 1. Lo que pide atención */}
      <section className="seccion-del-panel" aria-labelledby={idAtencion}>
        <h2 id={idAtencion} className="seccion-del-panel__titulo">
          Lo que pide atención
        </h2>
        <p className="seccion-del-panel__descripcion">
          Lo que alguien tiene que revisar. Con todo atendido, las dos cifras se quedan en cero.
        </p>
        <div className="grid grid-cols-1 lg:grid-cols-12" style={{ gap: 16 }}>
          <div
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 lg:col-span-5"
            style={{ gap: 16 }}
          >
            {/* Lo PENDIENTE, no lo reciente: un evento del martes sin revisar
                es más urgente, no menos. Los de hoy van debajo, aparte, porque
                responden a otra pregunta: si hoy pasa algo fuera de lo normal.
                Son los de hoy y no los de las últimas 24 horas desde el
                2026-10-13: ver el tipo. */}
            <TarjetaDeAtencion
              titulo="Eventos sin revisar"
              valor={kpis?.safety_events_active ?? null}
              cargando={cargandoCifras}
              detalle={`${(kpis?.safety_events_today ?? 0).toLocaleString('es-CO')} ocurrieron hoy`}
              enlace={{ a: '/admin/safety-events', texto: 'Abrir la cola de eventos' }}
              info="Señales de riesgo que nadie ha marcado como revisadas, ocurrieran cuando ocurrieran. Es el mismo número que la píldora roja del menú lateral. Debajo, aparte, cuántas ocurrieron hoy, desde la medianoche de Bogotá: mide actividad reciente, no trabajo pendiente."
            />
            <TarjetaDeAtencion
              titulo="Reportes sin atender"
              valor={kpis ? kpis.reports_pending : null}
              cargando={cargandoCifras}
              detalle="Respuestas de Mabel que un estudiante marcó y nadie ha revisado"
              enlace={{ a: '/admin/reports', texto: 'Abrir los reportes' }}
              info="Mensajes de Mabel que un estudiante marcó como problemáticos y que todavía nadie ha revisado."
            />
          </div>

          {/* La lista aparece con los datos. Mientras llegan, un hueco que dice
              que carga, sin su título: una tabla vacía con el título de los
              últimos eventos se leería como «no hay ninguno». */}
          {!data && !errorMsg ? (
            <div
              className="tarjeta-del-panel lg:col-span-7"
              aria-busy="true"
              style={{
                minHeight: 240,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--ink-500)',
                fontSize: 'var(--text-sm)',
              }}
            >
              Cargando…
            </div>
          ) : (
            <section aria-labelledby={idUltimos} className="lg:col-span-7" style={{ minWidth: 0 }}>
              <DataTable<SafetyEventMini>
                columns={columnasDeEventos}
                rows={recentEvents}
                rowKey={(ev) => ev.id}
                error={!!errorMsg && !data}
                titulo="Eventos de seguridad más recientes"
                anchoMinimoDeTabla={420}
                onRowClick={() => navigate('/admin/safety-events')}
                emptyMessage="Todavía no hay eventos de seguridad. Cuando ocurra uno, aparecerá aquí y en el menú lateral."
                toolbar={
                  <>
                    <div style={{ minWidth: 0 }}>
                      <p
                        style={{
                          fontSize: 'var(--text-xs)',
                          fontWeight: 700,
                          textTransform: 'uppercase',
                          letterSpacing: '0.16em',
                          color: 'var(--mabel-700)',
                          margin: 0,
                        }}
                      >
                        Seguimiento
                      </p>
                      <h3
                        id={idUltimos}
                        style={{
                          fontSize: 'var(--text-base)',
                          fontWeight: 700,
                          color: 'var(--ink-900)',
                          margin: '2px 0 0',
                        }}
                      >
                        Últimos eventos de seguridad
                      </h3>
                    </div>
                    {/* Enlace y no botón: navega. Es además el camino de teclado
                      a la cola: las filas llevan al mismo sitio, pero solo con
                      el ratón. */}
                    <Link
                      to="/admin/safety-events"
                      className="inline-flex items-center"
                      style={{
                        minHeight: 28,
                        fontSize: 'var(--text-sm)',
                        fontWeight: 700,
                        color: 'var(--mabel-700)',
                        textDecoration: 'none',
                      }}
                    >
                      Ver todos <span aria-hidden="true">&nbsp;→</span>
                    </Link>
                  </>
                }
              />
            </section>
          )}
        </div>
      </section>

      {/* 2. Cómo responde Mabel */}
      <section className="seccion-del-panel" aria-labelledby={idServicio}>
        <h2 id={idServicio} className="seccion-del-panel__titulo">
          Cómo responde Mabel
        </h2>
        <p className="seccion-del-panel__descripcion">
          Cuánto tarda en contestar. El objetivo del estudio son 20 segundos o menos.
        </p>
        {/* Una sola tarjeta: la cifra en su cabecera y la gráfica debajo. Eran
            dos tarjetas lado a lado, y la de la cifra se estiraba a la altura
            de la gráfica con un hueco blanco debajo. */}
        <ChartCard
          title="Tiempo de respuesta por día"
          subtitle="Promedio diario · objetivo 20 s"
          info="Cuánto tardó Mabel de media cada día en contestar, sin contar el saludo con que abre la conversación. La línea roja marca los 20 segundos que se fijaron como objetivo; superarla varios días seguidos indica que el servicio va lento. El detalle por caso extremo está en Métricas → Rendimiento."
          cifra={
            <CifraDeLaGrafica
              valor={kpis?.latency_avg_ms == null ? '—' : segundos(kpis.latency_avg_ms)}
              color={latencyThreshold(kpis?.latency_avg_ms)}
              pie={
                kpis?.latency_avg_ms == null
                  ? 'Aún no hay respuestas medidas'
                  : 'de media en los últimos 30 días'
              }
            />
          }
        >
          {(() => {
            const rows = latencySeries.map((p) => ({ date: p.date, latencia: p.avg_ms }))
            return hasPlottableValues(rows, ['latencia']) ? (
              <MetricLineWithReference
                data={rows}
                lines={[
                  { key: 'latencia', label: 'Tiempo de respuesta', color: CHART_COLORS.accent },
                ]}
                reference={REFERENCIA_DE_LATENCIA_MS}
                referenceLabel="20 s"
                yLabel="Segundos"
                height={220}
                marcas={ejeDelTiempo.marcas}
                formatY={ejeDelTiempo.formato}
              />
            ) : (
              <PanelVacio altura={220} titulo="Sin tiempos medidos">
                No hay respuestas de Mabel en los últimos 30 días, así que no hay nada que
                cronometrar.
              </PanelVacio>
            )
          })()}
        </ChartCard>
      </section>

      {/* 3. Cómo se usa */}
      <section className="seccion-del-panel" aria-labelledby={idUso}>
        <h2 id={idUso} className="seccion-del-panel__titulo">
          Cómo se usa
        </h2>
        <p className="seccion-del-panel__descripcion">
          Cuántas personas tienen cuenta, cuánto se conversa y cómo lo valoran.
        </p>
        {/* Tres cifras (`cifras-de-uso`, panel.css). La cuarta era la
            usabilidad (SUS) de las encuestas del piloto, que se retiró con
            la carga de los datos del estudio (decisión 63, 2026-10-18): los
            cuestionarios se pasan y se analizan fuera de la aplicación. */}
        <div className="cifras-de-uso">
          <MetricCard
            label="Usuarios registrados"
            value={cargandoCifras ? '—' : (kpis?.total_users ?? 0).toLocaleString('es-CO')}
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
            value={cargandoCifras ? '—' : (kpis?.sessions_today ?? 0).toLocaleString('es-CO')}
            hint="Conversaciones abiertas hoy"
            info="Cuántas conversaciones con Mabel se abrieron desde la medianoche de hoy, hora de Bogotá. Una misma persona puede abrir varias."
          />
          <MetricCard
            label="Satisfacción"
            value={
              kpis?.rating_avg_30d == null ? '—' : `${conDecimales(kpis.rating_avg_30d, 2)} / 5`
            }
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
        </div>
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
                height={220}
              />
            ) : (
              <PanelVacio altura={220} titulo="Todavía no hay conversaciones">
                Nadie ha abierto una conversación con Mabel en los últimos 30 días. El gráfico
                aparecerá con la primera.
              </PanelVacio>
            )
          })()}
        </ChartCard>
      </section>

      {/* 4. Señales de riesgo */}
      <section className="seccion-del-panel" aria-labelledby={idRiesgo}>
        <h2 id={idRiesgo} className="seccion-del-panel__titulo">
          Señales de riesgo
        </h2>
        <p className="seccion-del-panel__descripcion">
          Cuántas veces reaccionó la detección y de qué tipo fue cada evento. Lo que hay que atender
          está arriba.
        </p>
        <div className="grid grid-cols-1 lg:grid-cols-12" style={{ gap: 16 }}>
          <div className="lg:col-span-7" style={{ minWidth: 0 }}>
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
                <PanelVacio altura={240} titulo="Ninguna señal en 14 días">
                  No se detectó ninguna expresión de riesgo en las conversaciones de las últimas dos
                  semanas.
                </PanelVacio>
              )}
            </ChartCard>
          </div>
          <div className="lg:col-span-5" style={{ minWidth: 0 }}>
            <ChartCard
              title="Eventos de seguridad por tipo"
              subtitle="Últimos 30 días · cada señal de riesgo suele dejar también unas «Líneas de ayuda»"
              info="De qué tipo fueron los eventos de seguridad del último mes. «Señal de riesgo» es una expresión preocupante reconocida en la conversación; «Líneas de ayuda» es el panel con las líneas de atención que aparece a continuación, casi siempre a la vez; «Reporte» es cuando un estudiante marca a mano una respuesta de Mabel como problemática."
            >
              {safetyTotal > 0 ? (
                <DonutChartWrapper
                  data={safetyByType}
                  height={240}
                  centerLabel={safetyTotal.toLocaleString('es-CO')}
                  centerSubLabel="Eventos"
                />
              ) : (
                <PanelVacio altura={240} titulo="Ningún evento en 30 días">
                  No se registró ninguna señal de riesgo ni ningún reporte en el último mes.
                </PanelVacio>
              )}
            </ChartCard>
          </div>
        </div>
      </section>
    </PaginaDelPanel>
  )
}

/** Un tiempo en segundos: con dos decimales por debajo de uno, con uno encima. */
function segundos(ms: number): string {
  return `${conDecimales(ms / 1000, ms < 1000 ? 2 : 1)} s`
}

const COLOR_DEL_PUNTO = {
  green: 'var(--success-600)',
  yellow: 'var(--warn-600)',
  red: 'var(--danger-600)',
} as const

/** La cifra que resume una gráfica, en la cabecera de su tarjeta. */
function CifraDeLaGrafica({
  valor,
  pie,
  color,
}: {
  valor: string
  pie: string
  color?: keyof typeof COLOR_DEL_PUNTO
}) {
  return (
    <p className="flex items-baseline flex-wrap" style={{ margin: 0, gap: '2px 8px' }}>
      <span className="inline-flex items-center" style={{ gap: 8 }}>
        {color && (
          <span
            aria-hidden="true"
            style={{
              width: 8,
              height: 8,
              borderRadius: '50%',
              background: COLOR_DEL_PUNTO[color],
              display: 'inline-block',
            }}
          />
        )}
        <span
          style={{
            fontSize: 'var(--text-3xl)',
            fontWeight: 800,
            letterSpacing: '-0.02em',
            fontVariantNumeric: 'tabular-nums',
            color: color === 'red' ? 'var(--danger-700)' : 'var(--ink-900)',
          }}
        >
          {valor}
        </span>
      </span>
      <span style={{ fontSize: 'var(--text-xs)', color: 'var(--ink-500)' }}>{pie}</span>
    </p>
  )
}

/** Una gráfica con su título (`h3`, bajo el `h2` de su sección) y su ayuda. */
function ChartCard({
  title,
  subtitle,
  info,
  cifra,
  children,
}: {
  title: string
  subtitle?: string
  /** La ayuda que se abre junto al título. */
  info?: string
  /** La cifra que resume la gráfica, a la derecha del título (o debajo). */
  cifra?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="tarjeta-del-panel" style={{ height: '100%', boxSizing: 'border-box' }}>
      <div
        className="flex flex-wrap items-start justify-between"
        style={{ gap: '8px 16px', marginBottom: 12 }}
      >
        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <h3
              style={{
                fontSize: 'var(--text-base)',
                fontWeight: 700,
                color: 'var(--ink-900)',
                margin: 0,
                letterSpacing: '-0.005em',
              }}
            >
              {title}
            </h3>
            {info && <InfoHint text={info} />}
          </div>
          {subtitle && (
            <p
              style={{
                fontSize: 'var(--text-xs)',
                color: 'var(--ink-500)',
                marginTop: 3,
                marginBottom: 0,
                lineHeight: 1.45,
              }}
            >
              {subtitle}
            </p>
          )}
        </div>
        {cifra}
      </div>
      {children}
    </div>
  )
}
