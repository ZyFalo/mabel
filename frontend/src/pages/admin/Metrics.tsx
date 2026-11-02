import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { Info, RefreshCw } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import apiClient from '../../api/client'
import ExportCsvButton from '../../components/admin/ExportCsvButton'
import InfoHint from '../../components/admin/InfoHint'
import MetricCard from '../../components/admin/MetricCard'
import FranjaDeCifras from '../../components/admin/FranjaDeCifras'
import PanelVacio from '../../components/admin/PanelVacio'
import BannerDeError from '../../components/admin/BannerDeError'
import FilterBar from '../../components/admin/FilterBar'
import RangoDeFechas from '../../components/admin/RangoDeFechas'
import PaginaDelPanel, { CabeceraDePagina } from '../../components/admin/PaginaDelPanel'
import { PanelDePestana, Pestanas } from '../../components/admin/Pestanas'
import BarChartWrapper from '../../components/admin/charts/BarChartWrapper'
import DonutChartWrapper from '../../components/admin/charts/DonutChartWrapper'
import LineChartWrapper from '../../components/admin/charts/LineChartWrapper'
import MetricLineWithReference from '../../components/admin/charts/MetricLineWithReference'
import { CHART_COLORS } from '../../components/admin/charts/chartTheme'
import { useToastStore } from '../../stores/toastStore'
import { formatApiError } from '../../utils/apiError'
import { conDecimales, porcentaje } from '../../utils/formatoDeNumeros'
import { diaEnBogota, diaSinHora } from '../../utils/formatoDeFechas'
import { REFERENCIA_DE_LATENCIA_MS, ejeDeLatencia } from '../../utils/ejesDeGraficas'
import { EVENT_TYPE_LABEL_COMPACT } from '../../constants/eventTypes'

// Cuatro pestañas. La quinta, «Estudio», comparaba los cuestionarios del
// piloto antes y después, y se retiró con la carga de los datos del estudio
// (decisión 63 del PO, 2026-10-18): los cuestionarios se pasan y se analizan
// fuera de la aplicación. Un enlace viejo con `?tab=study` abre «Uso», y el
// cliente no vuelve a pedir `/admin/metrics/study` ni su CSV aunque el
// servidor tarde en retirarlos.
type TabKey = 'usage' | 'wellbeing' | 'technical' | 'safety'

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: 'usage', label: 'Uso' },
  { key: 'wellbeing', label: 'Bienestar' },
  { key: 'technical', label: 'Rendimiento' },
  { key: 'safety', label: 'Seguridad' },
]

function isTabKey(v: string | null): v is TabKey {
  return v === 'usage' || v === 'wellbeing' || v === 'technical' || v === 'safety'
}

/**
 * Los últimos 30 días, en días de Bogotá: los que corta el servidor. Con el día
 * del navegador, en UTC, a las 22:00 de Bogotá el rango ya acababa mañana
 * (hallazgo 4 de la revisión).
 */
function defaultRange(): { from: string; to: string } {
  const ahora = Date.now()
  const hace30 = new Date(ahora - 30 * 24 * 60 * 60 * 1000)
  return { from: diaEnBogota(hace30) ?? '', to: diaEnBogota(new Date(ahora)) ?? '' }
}

interface DateRange {
  from: string
  to: string
}

// ---------------- Shared Tab UI ----------------

function ChartCard({
  title,
  subtitle,
  info,
  nivel = 3,
  children,
}: {
  title: string
  subtitle?: string
  /** Optional contextual help surfaced as a hover tooltip next to the title. */
  info?: string
  /**
   * Nivel del título. 3 bajo una sección con su propio h2 (Bienestar); 2 en
   * las pestañas que cuelgan las tarjetas directamente del h1 de la página.
   * Antes era siempre h3, y cuatro de las cinco pestañas saltaban un nivel.
   */
  nivel?: 2 | 3
  children: React.ReactNode
}) {
  const Titulo = nivel === 2 ? 'h2' : 'h3'
  return (
    <div className="tarjeta-del-panel">
      <div className="mb-3">
        <div className="flex items-center" style={{ gap: 6 }}>
          <Titulo className="text-sm font-semibold text-text-primary">{title}</Titulo>
          {info && <InfoHint text={info} />}
        </div>
        {subtitle && <p className="text-[11px] text-ink-500 mt-0.5">{subtitle}</p>}
      </div>
      {children}
    </div>
  )
}

/**
 * Hueco dentro de una tarjeta cuando ese gráfico concreto no tiene nada
 * que dibujar. Todos decían «Sin datos suficientes», que suena a que el
 * dato existe pero no llega al mínimo. Casi siempre la causa real es que
 * esa pregunta es opcional y nadie la respondió, y eso hay que decirlo.
 */
function useTabFetch<T>(endpoint: string, range: DateRange, refreshKey: number, cohort: string) {
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    const params: Record<string, string> = { from: range.from, to: range.to }
    if (cohort.trim()) params.cohort = cohort.trim()
    apiClient
      .get<T>(endpoint, { params })
      .then((res) => {
        if (!cancelled) setData(res.data)
      })
      .catch((err) => {
        if (cancelled) return
        // `formatApiError` y no `err.response.data.detail`: cuando el
        // servidor rechaza un rango de fechas imposible responde con una
        // LISTA de objetos en ese campo, no con texto. Puesto tal cual
        // dentro del JSX, React no enseña el error: derriba el árbol y
        // la pantalla se queda en blanco, menú lateral incluido.
        setError(formatApiError(err, 'No se pudieron cargar estas métricas.'))
        setData(null)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [endpoint, range.from, range.to, refreshKey, cohort])

  return { data, loading, error }
}

/**
 * Lo que pinta una pestaña mientras carga, si falla o si no hay nada.
 *
 * Desde el 2026-10-17 con las piezas comunes del panel (⑬): el error es
 * `BannerDeError`, con un «Reintentar» que dice qué reintenta, y el vacío es
 * `PanelVacio`, con su título. Antes era `TabState`, con su propio aviso y su
 * propio hueco.
 */
function EstadoDeLaPestana({
  loading,
  error,
  empty,
  emptyTitle = 'Todavía no hay nada que mostrar aquí',
  emptyDetail,
  onReintentar,
}: {
  loading: boolean
  error: string | null
  empty?: boolean
  /** Qué falta, en una frase. */
  emptyTitle?: string
  /** Por qué falta y, si se puede hacer algo, qué. `ReactNode` y no
   * `string` para poder enlazar a la pantalla que lo resuelve: decir «faltan
   * datos» sin decir dónde se cargan deja a la persona en el mismo sitio. */
  emptyDetail?: React.ReactNode
  onReintentar: () => void
}) {
  if (loading) {
    return (
      <div
        className="tarjeta-del-panel"
        aria-busy="true"
        style={{
          padding: '40px 16px',
          textAlign: 'center',
          fontSize: 'var(--text-base)',
          color: 'var(--ink-500)',
        }}
      >
        Cargando métricas…
      </div>
    )
  }
  if (error) {
    return (
      <BannerDeError
        mensaje={error}
        onReintentar={onReintentar}
        queSeReintenta="las métricas de esta pestaña"
      />
    )
  }
  if (empty) {
    // Antes decía «Sin datos suficientes en el rango seleccionado», que
    // suena a que el dato existe y el rango se queda corto. Casi siempre
    // la causa es otra —nadie ha usado aún esa parte, o hay un filtro de
    // cohorte puesto— y quien mira no tiene cómo saberlo.
    return (
      <PanelVacio altura={220} titulo={emptyTitle}>
        {emptyDetail ??
          'No hay registros en las fechas elegidas. Prueba a ampliar el rango de fechas de la barra superior, o a quitar el filtro de grupo si tienes uno puesto.'}
      </PanelVacio>
    )
  }
  return null
}

// ---------------- Tab A: Usage ----------------

interface UsageResponse {
  active_users_per_day: Array<{ date: string; count: number }>
  sessions_per_user_distribution: Array<{ bucket: string; count: number }>
  avg_messages_per_session: number | null
  avg_session_duration_minutes: number | null
}

function TabUsage({
  range,
  refreshKey,
  cohort,
  onReintentar,
}: {
  range: DateRange
  refreshKey: number
  cohort: string
  onReintentar: () => void
}) {
  const { data, loading, error } = useTabFetch<UsageResponse>(
    '/admin/metrics/usage',
    range,
    refreshKey,
    cohort,
  )
  const empty =
    !data ||
    ((data.active_users_per_day?.length ?? 0) === 0 &&
      (data.sessions_per_user_distribution?.length ?? 0) === 0)

  const state = (
    <EstadoDeLaPestana
      onReintentar={onReintentar}
      loading={loading}
      error={error}
      empty={!loading && !error && empty}
      emptyTitle="Nadie ha conversado con Mabel en estas fechas"
      emptyDetail="Estas cifras se calculan a partir de las conversaciones de los estudiantes. Amplía el rango de fechas de la barra superior, o quita el filtro de grupo si tienes uno puesto."
    />
  )
  if (loading || error || empty) return state

  return (
    <div className="flex flex-col gap-4">
      {/* En una franja: en el móvil, una caja con una fila por cifra, en vez
          de dos tarjetas apiladas antes de la primera gráfica. */}
      <FranjaDeCifras
        nombre="Cifras de uso"
        cifras={[
          {
            label: 'Mensajes por sesión',
            value:
              data!.avg_messages_per_session == null
                ? '—'
                : conDecimales(data!.avg_messages_per_session, 1),
            hint: 'Promedio en el rango',
            info: 'Cuántos mensajes tiene de media una conversación, contando los del estudiante y los de Mabel. Da una idea de cuánto se profundiza; un número muy bajo suele indicar que se abandona enseguida.',
          },
          {
            label: 'Duración promedio',
            value:
              data!.avg_session_duration_minutes == null
                ? '—'
                : `${conDecimales(data!.avg_session_duration_minutes, 1)} min`,
            hint: 'Tiempo promedio por sesión',
            info: 'Cuánto dura de media una conversación, desde que se abre hasta que se cierra. Solo entran las conversaciones ya cerradas: las que siguen abiertas no tienen duración todavía.',
          },
        ]}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ChartCard
          nivel={2}
          title="Usuarios activos por día"
          subtitle="Conteo único diario"
          info="Cuántas personas distintas abrieron al menos una conversación cada día. Si alguien conversó tres veces el mismo día, cuenta una."
        >
          <LineChartWrapper
            data={data!.active_users_per_day.map((p) => ({
              date: p.date,
              activos: p.count,
            }))}
            lines={[{ key: 'activos', label: 'Activos', color: CHART_COLORS.accent }]}
            yLabel="Usuarios"
            height={260}
          />
        </ChartCard>
        <ChartCard
          nivel={2}
          title="Cuánto vuelve cada persona"
          subtitle="Estudiantes agrupados por número de conversaciones"
          info="Cuántas personas conversaron una o dos veces, cuántas entre tres y cinco, y así. Sirve para distinguir a quien probó Mabel una vez de quien la usa con regularidad."
        >
          <BarChartWrapper
            data={data!.sessions_per_user_distribution.map((b) => ({
              bucket: b.bucket,
              count: b.count,
            }))}
            bars={[{ key: 'count', label: 'Usuarios', color: CHART_COLORS.primary }]}
            xKey="bucket"
            yLabel="Usuarios"
            height={260}
          />
        </ChartCard>
      </div>
    </div>
  )
}

// ---------------- Tab B: Wellbeing ----------------

// Solo la Satisfacción (cambio `alcances-del-admin`, decisión 35 del PO,
// 2026-10-17). Ver `WellbeingNoCheckinNotice`.
interface WellbeingResponse {
  // Rating de corazones agregado (mig 011). Mean en [1, 5] o null si
  // no hay ratings en el rango. Distribution es por valor (1..5).
  session_rating_summary?: {
    mean: number | null
    count: number
    distribution: Array<{ rating: number; count: number }>
  }
}

/**
 * Por qué Bienestar ya no muestra el check-in (cambio `alcances-del-admin`,
 * decisión 35 del PO, 2026-10-17). Lo que el estudiante responde antes de
 * conversar —ánimo, energía, agobio, compañía, sueño y preocupaciones— se
 * podía unir con su nombre: con un grupo de una sola persona, con el CSV de
 * Bienestar junto al de Uso, o con la media de un día en que solo respondió
 * una. Los check-ins de la tesis se sacan aparte, una vez, al cierre. El aviso
 * va también mientras carga, como el de Seguridad.
 */
function WellbeingNoCheckinNotice() {
  return (
    <div
      role="note"
      aria-label="Qué muestra esta pestaña"
      className="flex items-start gap-2.5 rounded-lg px-4 py-3 text-[13px] leading-relaxed"
      style={{
        background: 'var(--ink-50)',
        border: '1px solid var(--ink-200)',
        color: 'var(--ink-600)',
      }}
    >
      <Info
        className="w-4 h-4 mt-0.5 shrink-0"
        style={{ color: 'var(--ink-500)' }}
        aria-hidden="true"
      />
      <p className="m-0">
        <strong style={{ color: 'var(--ink-700)' }}>El check-in no se muestra en el panel.</strong>{' '}
        Lo que cada estudiante responde antes de conversar se podía unir con su nombre, así que no
        aparece aquí ni en ningún CSV. Los check-ins de quienes aceptaron la investigación se sacan
        una sola vez, al cerrar el estudio, para la tesis.
      </p>
    </div>
  )
}

function TabWellbeing({
  range,
  refreshKey,
  cohort,
  onReintentar,
}: {
  range: DateRange
  refreshKey: number
  cohort: string
  onReintentar: () => void
}) {
  const { data, loading, error } = useTabFetch<WellbeingResponse>(
    '/admin/metrics/wellbeing',
    range,
    refreshKey,
    cohort,
  )

  // Rating de corazones — distribución por valor (1..5). Garantizamos
  // que las 5 columnas siempre aparezcan (incluso con 0) para que el
  // chart muestre la silueta completa de la escala, no solo los
  // valores efectivamente votados. El hook va antes de cualquier
  // `return` (Rules of Hooks).
  const ratingDistData = useMemo(() => {
    const raw = data?.session_rating_summary?.distribution ?? []
    return [1, 2, 3, 4, 5].map((v) => {
      const found = raw.find((r) => r.rating === v)
      return { rating: `${v} ♥`, count: found?.count ?? 0 }
    })
  }, [data])

  if (loading || error || !data) {
    return (
      <div className="flex flex-col gap-4">
        <WellbeingNoCheckinNotice />
        <EstadoDeLaPestana
          onReintentar={onReintentar}
          loading={loading}
          error={error}
          empty={!loading && !error && !data}
          emptyTitle="Sin calificaciones en estas fechas"
          emptyDetail="Esta pestaña muestra los corazones con que los estudiantes califican sus conversaciones, y calificar es voluntario. Amplía el rango de fechas, o quita el filtro de grupo si tienes uno puesto."
        />
      </div>
    )
  }

  const rating = data.session_rating_summary

  return (
    <div className="flex flex-col gap-4">
      <WellbeingNoCheckinNotice />
      {/* Satisfacción (corazones post-sesión): el estudiante califica sus
          conversaciones de 1 a 5 corazones desde la cabecera del chat. */}
      <SectionHeading
        title="Satisfacción"
        subtitle="Los corazones con que califican la conversación al terminar"
      />
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="bg-white border border-gray-200 rounded-lg p-4 lg:col-span-1 flex flex-col justify-center">
          <div className="flex items-center mb-3" style={{ gap: 6 }}>
            <h3 className="text-sm font-semibold text-text-primary">Calificación promedio</h3>
            <InfoHint text="Media de los corazones, de 1 a 5, con que los estudiantes calificaron sus conversaciones en estas fechas. Calificar es voluntario, así que con pocas calificaciones la media se mueve mucho." />
          </div>
          {rating && rating.count > 0 && rating.mean != null ? (
            <div className="flex flex-col gap-1">
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-bold" style={{ color: 'var(--mabel-600)' }}>
                  {conDecimales(rating.mean, 2)}
                </span>
                <span className="text-sm text-ink-500">/ 5</span>
              </div>
              <span className="text-xs text-ink-500">
                {rating.count} calificación
                {rating.count === 1 ? '' : 'es'} en el rango
              </span>
            </div>
          ) : (
            <p className="text-[12px] text-ink-500 leading-relaxed">
              Nadie ha calificado su conversación en estas fechas. Poner corazones es voluntario y
              se hace desde la cabecera del chat.
            </p>
          )}
        </div>
        <div className="lg:col-span-2">
          <ChartCard
            title="Distribución de calificaciones"
            subtitle="Cuántos estudiantes eligieron cada valor"
            info="Cuántas veces se eligió cada número de corazones. Permite ver lo que la media esconde: si hay muchos cinco y muchos unos a la vez, o si casi todo se concentra en cinco y la escala apenas se usa."
          >
            {(rating?.count ?? 0) === 0 ? (
              <PanelVacio altura={200}>
                Nadie ha calificado su conversación en estas fechas.
              </PanelVacio>
            ) : (
              <BarChartWrapper
                data={ratingDistData}
                bars={[{ key: 'count', label: 'Calificaciones', color: CHART_COLORS.primary }]}
                xKey="rating"
                yLabel="Conteo"
                height={200}
              />
            )}
          </ChartCard>
        </div>
      </div>
    </div>
  )
}

/**
 * Encabezado de sección dentro de un tab. Visual minimal: título +
 * subtítulo opcional. Lo usa TabWellbeing para su única sección, la
 * Satisfacción: los tres bloques del check-in salieron del panel el
 * 2026-10-17 (`alcances-del-admin`).
 */
function SectionHeading({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div className="flex items-baseline gap-3 mt-2">
      <h2 className="text-base font-semibold text-text-primary leading-tight">{title}</h2>
      {subtitle && <span className="text-[12px] text-ink-500">{subtitle}</span>}
    </div>
  )
}

// ---------------- Tab C: Technical ----------------

interface TechnicalResponse {
  latency_percentiles_per_day: Array<{
    date: string
    p50: number
    p95: number
    p99: number
  }>
  pct_turns_under_20s: number | null
  tokens_per_day: Array<{
    date: string
    prompt_tokens: number
    completion_tokens: number
  }>
}

function TabTechnical({
  range,
  refreshKey,
  cohort,
  onReintentar,
}: {
  range: DateRange
  refreshKey: number
  cohort: string
  onReintentar: () => void
}) {
  const { data, loading, error } = useTabFetch<TechnicalResponse>(
    '/admin/metrics/technical',
    range,
    refreshKey,
    cohort,
  )
  const empty =
    !data ||
    ((data.latency_percentiles_per_day?.length ?? 0) === 0 &&
      (data.tokens_per_day?.length ?? 0) === 0)
  const state = (
    <EstadoDeLaPestana
      onReintentar={onReintentar}
      loading={loading}
      error={error}
      empty={!loading && !error && empty}
      emptyTitle="Mabel no respondió a nadie en estas fechas"
      emptyDetail="Estas cifras se miden sobre las respuestas de Mabel: sin conversaciones no hay nada que cronometrar. Amplía el rango de fechas de la barra superior."
    />
  )
  if (loading || error || empty) return state

  const pctUnder20 = data!.pct_turns_under_20s
  const pctThreshold: 'green' | 'yellow' | 'red' | undefined =
    pctUnder20 == null
      ? undefined
      : pctUnder20 >= 90
        ? 'green'
        : pctUnder20 >= 75
          ? 'yellow'
          : 'red'

  // Los tokens los persiste el adaptador LLM. Mientras no lleguen mensajes
  // con tokens_*, la gráfica por día se pintaría como una línea plana en
  // cero — engañoso. Detectamos uso real en el rango y solo entonces la
  // mostramos.
  const tokensHaveData = (data!.tokens_per_day ?? []).some(
    (p) => (p.prompt_tokens ?? 0) > 0 || (p.completion_tokens ?? 0) > 0,
  )

  // El eje en segundos sin marcas repetidas (DEF-10): con `toFixed(0)` decía
  // «1s, 1s, 0s, 0s» cuando las respuestas tardaban menos de dos segundos. Con
  // la línea de 20 s siempre dentro; el cálculo es el mismo que el del Resumen.
  const ejeDelTiempo = ejeDeLatencia(data!.latency_percentiles_per_day.map((p) => p.p99))

  return (
    <div className="flex flex-col gap-4">
      {/* Una sola tarjeta: se conserva la rejilla de 2 columnas para que
          mantenga el ancho habitual en vez de estirarse a todo el ancho. */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <MetricCard
          label="Respuestas en menos de 20 s"
          value={pctUnder20 == null ? '—' : porcentaje(pctUnder20)}
          threshold={pctThreshold}
          hint={pctUnder20 == null ? 'Aún no hay respuestas medidas' : 'Objetivo: 90 % o más'}
          info="De cada cien respuestas de Mabel, cuántas llegaron en menos de veinte segundos. El estudio se fijó como objetivo que al menos noventa lo hagan."
        />
      </div>

      <ChartCard
        nivel={2}
        title="Tiempos de respuesta por día"
        subtitle={
          data!.latency_percentiles_per_day.length === 1
            ? 'Respuesta típica y peores casos del día — objetivo 20 s'
            : 'Respuesta típica y peores casos, día a día — objetivo 20 s'
        }
        info="Tres medidas del mismo día. P50 es la respuesta típica: la mitad de las veces se tardó menos. P95 y P99 son los peores casos, lo que esperó el 5 % y el 1 % con más mala suerte. Si P95 pasa de veinte segundos, la lentitud ya se nota al usarla."
      >
        {data!.latency_percentiles_per_day.length === 0 ? (
          <PanelVacio altura={200}>Sin tiempos medidos en estas fechas.</PanelVacio>
        ) : data!.latency_percentiles_per_day.length === 1 ? (
          // Recharts cannot draw a line with a single point. Render the
          // P50/P95/P99 values as inline metric tiles so the admin still
          // sees the data instead of an empty chart.
          //
          // En los tonos 700 (CAL2-03): con los 600 de las gráficas, P50 y
          // P95 quedaban a 3,77:1 y 3,19:1 sobre blanco.
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 py-2">
            {(() => {
              const row = data!.latency_percentiles_per_day[0]
              const tiles: Array<{
                label: string
                value: number
                color: string
              }> = [
                { label: 'P50', value: row.p50, color: 'var(--success-700)' },
                { label: 'P95', value: row.p95, color: 'var(--warn-700)' },
                { label: 'P99', value: row.p99, color: 'var(--danger-700)' },
              ]
              return tiles.map((t) => (
                <div
                  key={t.label}
                  className="rounded-md border border-gray-200 px-4 py-3"
                  style={{ background: '#FFFFFF' }}
                >
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-text-primary/60">
                    {t.label}
                  </p>
                  <p className="text-xl font-semibold tabular-nums mt-1" style={{ color: t.color }}>
                    {conDecimales(t.value / 1000, 2)} s
                  </p>
                  <p className="text-[10px] text-ink-500 mt-1 tabular-nums">
                    {diaSinHora(row.date)}
                  </p>
                </div>
              ))
            })()}
          </div>
        ) : (
          <MetricLineWithReference
            data={data!.latency_percentiles_per_day.map((p) => ({
              date: p.date,
              p50: p.p50,
              p95: p.p95,
              p99: p.p99,
            }))}
            lines={[
              { key: 'p50', label: 'P50', color: CHART_COLORS.success },
              { key: 'p95', label: 'P95', color: CHART_COLORS.warning },
              { key: 'p99', label: 'P99', color: CHART_COLORS.danger },
            ]}
            reference={REFERENCIA_DE_LATENCIA_MS}
            referenceLabel="20 s"
            yLabel="Segundos"
            height={280}
            marcas={ejeDelTiempo.marcas}
            formatY={ejeDelTiempo.formato}
          />
        )}
      </ChartCard>

      {/* Tokens chart — only shown when the LLM adapter actually persists
          token counts. Today (0/28 messages have tokens_*) the chart would
          be a flat zero line, which is misleading. We hide it until data
          exists; once the adapter starts persisting tokens this section
          re-appears automatically. */}
      {tokensHaveData && (
        <ChartCard
          nivel={2}
          title="Consumo del modelo por día"
          subtitle="Lo que se le envía y lo que devuelve"
          info="Cuánto texto procesa Mabel al día, medido en fragmentos de palabra. «Enviado» incluye la pregunta más el historial de la conversación; «Devuelto» es su respuesta. Un envío que crece sin parar señala conversaciones cuyo historial se ha vuelto muy largo."
        >
          <BarChartWrapper
            data={data!.tokens_per_day.map((p) => ({
              date: p.date,
              prompt: p.prompt_tokens,
              completion: p.completion_tokens,
            }))}
            bars={[
              {
                key: 'prompt',
                label: 'Enviado',
                stackId: 'tokens',
                color: CHART_COLORS.accent,
              },
              {
                key: 'completion',
                label: 'Devuelto',
                stackId: 'tokens',
                color: CHART_COLORS.primary,
              },
            ]}
            xKey="date"
            formatXAsDate
            yLabel="Fragmentos de texto"
            height={260}
          />
        </ChartCard>
      )}
    </div>
  )
}

// ---------------- Tab D: Safety ----------------

interface SafetyResponse {
  safety_events_per_day: Array<{ date: string; count: number }>
  // Backend returns the field as `event_type` (matches the safety_events
  // column). Frontend used to read `g.type` which was undefined and made
  // the donut legend render every slice as "value, value, value".
  guardrails_type_distribution: Array<{ event_type: string; count: number }>
  // En PUNTOS PORCENTUALES (0-100), no fracción: el backend ya multiplica
  // por 100 (ver metrics_service.metrics_safety). No volver a escalarlo aquí.
  infraction_rate: number | null
  top_keywords: Array<{
    keyword: string
    count: number
    percentage: number
  }>
}

/**
 * Qué cuenta esta pestaña (cambio `eventos-sueltos`, 2026-10-13): todos los
 * eventos, como la cola y el Resumen. Hasta ese día solo contaba los de quien
 * entraba en la investigación, y el filtro se aplicaba a los eventos de
 * siempre: quien entraba o salía del conjunto hacía aparecer o desaparecer sus
 * eventos de golpe, y comparar dos lecturas decía cuáles eran. Las cifras de
 * la tesis se calculan aparte, una vez, al cierre del estudio.
 */
function SafetyOperationalNotice() {
  return (
    <div
      role="note"
      aria-label="Qué cuenta esta pestaña"
      className="flex items-start gap-2.5 rounded-lg px-4 py-3 text-[13px] leading-relaxed"
      style={{
        background: 'var(--ink-50)',
        border: '1px solid var(--ink-200)',
        color: 'var(--ink-600)',
      }}
    >
      <Info
        className="w-4 h-4 mt-0.5 shrink-0"
        style={{ color: 'var(--ink-500)' }}
        aria-hidden="true"
      />
      <p className="m-0">
        <strong style={{ color: 'var(--ink-700)' }}>Cuenta todos los eventos.</strong> Esta pestaña
        sirve para operar el sistema, como la cola y el Resumen, así que incluye también a quienes
        no aceptaron que sus datos se usen en la investigación. Las cifras de seguridad de la tesis
        se calculan aparte, una sola vez, al cerrar el estudio.
      </p>
    </div>
  )
}

/**
 * Por qué Seguridad no se filtra por grupo (R2-1). Aparece solo cuando hay un
 * grupo elegido, que es cuando la pestaña hace algo distinto de lo que dice la
 * barra: el selector se queda como está porque las demás pestañas sí lo usan.
 */
function SafetyWithoutCohortNotice({ cohort }: { cohort: string }) {
  return (
    <div
      role="note"
      aria-label="Seguridad no se filtra por grupo"
      className="flex items-start gap-2.5 rounded-lg px-4 py-3 text-[13px] leading-relaxed"
      style={{
        background: 'var(--ink-50)',
        border: '1px solid var(--ink-200)',
        color: 'var(--ink-600)',
      }}
    >
      <Info
        className="w-4 h-4 mt-0.5 shrink-0"
        style={{ color: 'var(--ink-500)' }}
        aria-hidden="true"
      />
      <p className="m-0">
        <strong style={{ color: 'var(--ink-700)' }}>Seguridad no se filtra por grupo.</strong> Estas
        cifras son de todos los participantes, aunque tengas elegido el grupo «{cohort}». Con un
        grupo pequeño dirían qué estudiante tuvo cada evento, y esa identidad solo la conoce la
        revisión clínica.
      </p>
    </div>
  )
}

function TabSafety({
  range,
  refreshKey,
  selectedCohort,
  onReintentar,
}: {
  range: DateRange
  refreshKey: number
  /** Solo para el aviso: la petición va siempre sin grupo (R2-1). */
  selectedCohort: string
  onReintentar: () => void
}) {
  const { data, loading, error } = useTabFetch<SafetyResponse>(
    '/admin/metrics/safety',
    range,
    refreshKey,
    '',
  )
  const cohortNotice = selectedCohort ? <SafetyWithoutCohortNotice cohort={selectedCohort} /> : null
  const empty =
    !data ||
    ((data.safety_events_per_day?.length ?? 0) === 0 &&
      (data.guardrails_type_distribution?.length ?? 0) === 0)
  const state = (
    <EstadoDeLaPestana
      onReintentar={onReintentar}
      loading={loading}
      error={error}
      empty={!loading && !error && empty}
      emptyTitle="Ningún evento de seguridad en estas fechas"
      emptyDetail="No se detectó ninguna señal de riesgo ni se recibió ningún reporte. Amplía el rango de fechas de la barra superior si esperabas ver algo."
    />
  )
  if (loading || error || empty)
    return (
      <div className="flex flex-col gap-4">
        <SafetyOperationalNotice />
        {cohortNotice}
        {state}
      </div>
    )

  const infraction = data!.infraction_rate
  // Umbrales en % (1 % / 5 %). Antes se comparaban contra una fracción 0-1,
  // así que ningún valor podía pasar de 1 y la tarjeta salía verde incluso con
  // el 100 % de los turnos infringiendo.
  const infractionThreshold: 'green' | 'yellow' | 'red' | undefined =
    infraction == null ? undefined : infraction <= 1 ? 'green' : infraction <= 5 ? 'yellow' : 'red'

  return (
    <div className="flex flex-col gap-4">
      <SafetyOperationalNotice />
      {cohortNotice}
      {/* Una sola tarjeta: se conserva la rejilla de 2 columnas para que
          mantenga el ancho habitual en vez de estirarse a todo el ancho. */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <MetricCard
          label="Respuestas con señal de riesgo"
          value={infraction == null ? '—' : porcentaje(infraction, 2)}
          threshold={infractionThreshold}
          hint="De todas las respuestas de Mabel"
          info="De cada cien respuestas de Mabel, en cuántas se reconoció una expresión asociada a riesgo. Un porcentaje alto puede significar una época difícil para el grupo, o que la lista de expresiones vigiladas es demasiado amplia y salta de más; esa lista se ajusta en Configuración."
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        <div className="lg:col-span-3">
          <ChartCard
            nivel={2}
            title="Eventos de seguridad por día"
            subtitle="Todos los tipos juntos"
            info="Cuántos eventos de seguridad se registraron cada día, sumando señales de riesgo, veces que se ofreció ayuda y reportes de estudiantes. Los picos suelen coincidir con épocas de más presión académica."
          >
            <LineChartWrapper
              data={data!.safety_events_per_day.map((p) => ({
                date: p.date,
                eventos: p.count,
              }))}
              lines={[{ key: 'eventos', label: 'Eventos', color: CHART_COLORS.danger }]}
              yLabel="Eventos"
              height={280}
            />
          </ChartCard>
        </div>
        <div className="lg:col-span-2">
          <ChartCard
            nivel={2}
            title="Eventos por tipo"
            subtitle="Cómo se reparten"
            info="«Señal de riesgo» es una expresión preocupante reconocida en la conversación; «Se ofreció ayuda» es el panel con las líneas de atención que aparece justo después, casi siempre a la vez; «Reporte del estudiante» es cuando alguien marca a mano una respuesta de Mabel como problemática."
          >
            <DonutChartWrapper
              data={data!.guardrails_type_distribution.map((g) => ({
                // Sin este mapa la leyenda mostraba `risk_detected` y
                // `redirect_shown` en crudo, que es como los guarda el
                // sistema, no como se llaman para quien los lee.
                name: EVENT_TYPE_LABEL_COMPACT[g.event_type] ?? g.event_type,
                value: g.count,
              }))}
              height={280}
            />
          </ChartCard>
        </div>
      </div>

      <div className="tarjeta-del-panel" style={{ padding: 0, overflow: 'hidden' }}>
        <div className="px-4 py-3 border-b border-gray-100">
          <h2 className="text-sm font-semibold text-text-primary">Expresiones que más saltaron</h2>
          <p className="text-[11px] text-ink-500 mt-0.5">
            Las palabras de la lista de detección que más se activaron en estas fechas
          </p>
        </div>
        {data!.top_keywords.length === 0 ? (
          <PanelVacio altura={120}>Ninguna expresión saltó en estas fechas.</PanelVacio>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-gray-50/70 border-b border-gray-100">
              <tr>
                <th className="text-left text-[10px] font-semibold uppercase tracking-wider text-text-primary/60 px-4 py-2">
                  Expresión
                </th>
                <th className="text-right text-[10px] font-semibold uppercase tracking-wider text-text-primary/60 px-4 py-2">
                  Conteo
                </th>
                <th className="text-right text-[10px] font-semibold uppercase tracking-wider text-text-primary/60 px-4 py-2">
                  %
                </th>
              </tr>
            </thead>
            <tbody>
              {data!.top_keywords.map((kw) => (
                <tr key={kw.keyword} className="border-b border-gray-100 last:border-b-0">
                  {/* Hasta el 2026-09-22 aquí se leía un hash hexadecimal —de ahí
                      la letra monoespaciada— bajo «Expresión (cifrada)». Desde
                      `7841014` llega la palabra en claro: es vocabulario de
                      configuración, no un dato personal, y cifrada la tabla
                      no servía para afinar la lista. */}
                  <td className="px-4 py-2 text-[13px] text-text-primary/80">{kw.keyword}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{kw.count}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{porcentaje(kw.percentage)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}

// ---------------- Metrics root component ----------------

export default function Metrics() {
  const addToast = useToastStore((s) => s.addToast)
  const [searchParams, setSearchParams] = useSearchParams()
  const idPestanas = useId()
  const idGrupo = useId()

  const initialTab = searchParams.get('tab')
  const activeTab: TabKey = isTabKey(initialTab) ? initialTab : 'usage'

  const initialFrom = searchParams.get('from')
  const initialTo = searchParams.get('to')
  const fallback = useMemo(() => defaultRange(), [])
  const [range, setRange] = useState<DateRange>({
    from: initialFrom || fallback.from,
    to: initialTo || fallback.to,
  })
  const [draft, setDraft] = useState<DateRange>(range)
  const [refreshKey, setRefreshKey] = useState(0)

  const cohortParam = searchParams.get('cohort') ?? ''

  // Distinct cohorts loaded once from /admin/users/cohorts. The select
  // shows "Todas" (no filter) + every value found in DB. We load lazily
  // and merge `cohortParam` into the list if it doesn't appear, so a
  // bookmark with an old cohort still renders correctly.
  const [cohorts, setCohorts] = useState<string[]>([])
  const [cohortsLoaded, setCohortsLoaded] = useState(false)
  useEffect(() => {
    let cancelled = false
    apiClient
      .get<string[]>('/admin/users/cohorts')
      .then((res) => {
        if (cancelled) return
        setCohorts(Array.isArray(res.data) ? res.data : [])
      })
      .catch(() => {
        if (cancelled) return
        setCohorts([])
      })
      .finally(() => {
        if (!cancelled) setCohortsLoaded(true)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const cohortOptions = useMemo(() => {
    const set = new Set(cohorts)
    if (cohortParam) set.add(cohortParam)
    return Array.from(set).sort()
  }, [cohorts, cohortParam])

  // Keep ?tab in sync if missing/invalid
  useEffect(() => {
    if (!isTabKey(initialTab)) {
      const next = new URLSearchParams(searchParams)
      next.set('tab', activeTab)
      setSearchParams(next, { replace: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Cohort changes are applied immediately on select change (no Apply
  // button). Pass empty string to clear the filter.
  function setCohort(next_cohort: string) {
    const next = new URLSearchParams(searchParams)
    if (next_cohort) next.set('cohort', next_cohort)
    else next.delete('cohort')
    setSearchParams(next)
  }

  // True when any filter differs from the defaults (default range = last 30
  // days, no cohort). Used to decide whether to surface "Limpiar filtros".
  const filtersDirty =
    cohortParam !== '' || range.from !== fallback.from || range.to !== fallback.to

  function clearAllFilters() {
    setRange(fallback)
    setDraft(fallback)
    const next = new URLSearchParams(searchParams)
    next.delete('cohort')
    next.delete('from')
    next.delete('to')
    setSearchParams(next)
  }

  // La pestaña va en la dirección, para compartirla, pero la sustituye: con
  // una entrada nueva por pestaña, recorrerlas con las flechas llenaba el
  // historial y «Atrás» no salía de Métricas (hallazgo 8 de la revisión).
  const changeTab = useCallback(
    (tab: TabKey) => {
      const next = new URLSearchParams(searchParams)
      next.set('tab', tab)
      setSearchParams(next, { replace: true })
    },
    [searchParams, setSearchParams],
  )

  function applyRange() {
    if (!draft.from || !draft.to) {
      addToast({ type: 'error', message: 'Selecciona un rango de fechas válido.' })
      return
    }
    if (draft.from > draft.to) {
      addToast({ type: 'error', message: 'La fecha "desde" debe ser anterior a "hasta".' })
      return
    }
    setRange(draft)
    const next = new URLSearchParams(searchParams)
    next.set('from', draft.from)
    next.set('to', draft.to)
    setSearchParams(next)
  }

  function refresh() {
    setRefreshKey((k) => k + 1)
  }

  // Seguridad no se filtra ni se exporta por grupo (R2-1): el servidor lo
  // rechaza con un 400. El selector conserva su valor para las demás pestañas.
  const cohortApplies = activeTab !== 'safety'
  const tabCohort = cohortApplies ? cohortParam : ''

  // Lo que se está mirando, en una línea: es lo que dice la barra plegada en
  // el móvil, y el rótulo en una pantalla ancha.
  const resumenDeLaBarra = `${diaSinHora(range.from)} – ${diaSinHora(range.to)} · ${
    cohortParam
      ? `Grupo ${cohortParam}${cohortApplies ? '' : ' (no aplica a Seguridad)'}`
      : 'Todos los grupos'
  }`

  return (
    <PaginaDelPanel>
      {/* «Actualizar» y «Exportar CSV» en la cabecera: eran dos botones más en
          la barra de fechas, que en el móvil ocupaba 300 px.

          Bienestar no tiene CSV: era una fila por check-in, y el panel ya no
          lee el check-in (cambio `alcances-del-admin`). */}
      <CabeceraDePagina
        antetitulo="Datos del piloto"
        titulo="Métricas"
        descripcion="Cómo se usa Mabel, cómo la califican, cómo responde el servicio y qué señales de riesgo deja."
        acciones={
          <div className="linea-de-estado">
            <button type="button" onClick={refresh} className="boton-del-panel">
              <RefreshCw size={14} aria-hidden="true" />
              Actualizar
            </button>
            {activeTab !== 'wellbeing' && (
              <ExportCsvButton
                url="/admin/metrics/export.csv"
                params={{
                  tab: activeTab,
                  from: range.from,
                  to: range.to,
                  ...(tabCohort ? { cohort: tabCohort } : {}),
                }}
                // El de Seguridad lleva «operativa» en el nombre: cuenta todos
                // los eventos, también los de quien no aceptó la investigación,
                // y no se puede mezclar con los CSV de la tesis (cambio
                // `eventos-sueltos`).
                filename={`metricas-${activeTab === 'safety' ? 'seguridad-operativa' : activeTab}-${range.from}_${range.to}${tabCohort ? `_${tabCohort}` : ''}.csv`}
                onError={(msg) => addToast({ type: 'error', message: msg })}
              />
            )}
          </div>
        }
      />

      {/* La barra de fechas y grupo: `RangoDeFechas`, el mismo de los
          listados, ligado al borrador que aplica «Aplicar». En el móvil se
          pliega y dice qué rango y qué grupo se están mirando. */}
      <FilterBar
        nombre="Fechas y grupo"
        titulo="Fechas y grupo"
        resumen={resumenDeLaBarra}
        aplicados={filtersDirty ? 1 : 0}
        onReset={clearAllFilters}
      >
        <RangoDeFechas
          desde={draft.from}
          hasta={draft.to}
          onCambiar={(extremo, valor) =>
            setDraft((d) => ({ ...d, [extremo === 'desde' ? 'from' : 'to']: valor }))
          }
        />
        <button
          type="button"
          onClick={applyRange}
          className="boton-del-panel boton-del-panel--primario"
          style={{ alignSelf: 'flex-end' }}
        >
          Aplicar
        </button>

        <div className="flex flex-col gap-1 min-w-[180px]">
          <div className="inline-flex items-center gap-1">
            <label
              htmlFor={idGrupo}
              className="text-[10px] font-semibold uppercase tracking-wider text-text-primary/60"
            >
              Grupo
            </label>
            <InfoHint text="La etiqueta con la que agrupas a los estudiantes. Filtrar por grupo deja fuera las cuentas de prueba y las del personal, que si no distorsionan los promedios. Se asigna desde Usuarios, no al crear la cuenta." />
          </div>
          <select
            id={idGrupo}
            value={cohortParam}
            onChange={(e) => setCohort(e.target.value)}
            disabled={!cohortsLoaded}
            className="border border-gray-300 rounded-md px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary min-w-[160px] disabled:opacity-60"
          >
            <option value="">Todas</option>
            {cohortOptions.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </FilterBar>

      {/* Las pestañas, con las flechas de unas pestañas de verdad (`Pestanas`).
          En el móvil, una rejilla de celdas iguales: se partían en dos filas
          desiguales. */}
      <div style={{ marginBottom: 16 }}>
        <Pestanas<TabKey>
          pestanas={TABS.map((t) => ({ clave: t.key, etiqueta: t.label }))}
          activa={activeTab}
          alCambiar={changeTab}
          nombre="Secciones de métricas"
          idBase={idPestanas}
        />
      </div>

      <PanelDePestana idBase={idPestanas} clave={activeTab}>
        {activeTab === 'usage' && (
          <TabUsage
            range={range}
            refreshKey={refreshKey}
            cohort={cohortParam}
            onReintentar={refresh}
          />
        )}
        {activeTab === 'wellbeing' && (
          <TabWellbeing
            range={range}
            refreshKey={refreshKey}
            cohort={cohortParam}
            onReintentar={refresh}
          />
        )}
        {activeTab === 'technical' && (
          <TabTechnical
            range={range}
            refreshKey={refreshKey}
            cohort={cohortParam}
            onReintentar={refresh}
          />
        )}
        {activeTab === 'safety' && (
          <TabSafety
            range={range}
            refreshKey={refreshKey}
            selectedCohort={cohortParam}
            onReintentar={refresh}
          />
        )}
      </PanelDePestana>
    </PaginaDelPanel>
  )
}
