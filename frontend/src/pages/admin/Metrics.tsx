import { useCallback, useEffect, useMemo, useState } from 'react'
import { Info } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import apiClient from '../../api/client'
import ExportCsvButton from '../../components/admin/ExportCsvButton'
import InfoHint from '../../components/admin/InfoHint'
import { tamanoDelEfecto, type TamanoDelEfecto } from '../../utils/tamanoDelEfecto'
import MetricCard from '../../components/admin/MetricCard'
import PanelVacio from '../../components/admin/PanelVacio'
import BarChartWrapper from '../../components/admin/charts/BarChartWrapper'
import DonutChartWrapper from '../../components/admin/charts/DonutChartWrapper'
import LineChartWrapper from '../../components/admin/charts/LineChartWrapper'
import MetricLineWithReference from '../../components/admin/charts/MetricLineWithReference'
import { hasNonZeroValues, hasPlottableValues } from '../../components/admin/charts/chartData'
import { CHART_COLORS } from '../../components/admin/charts/chartTheme'
import { useToastStore } from '../../stores/toastStore'
import { formatApiError } from '../../utils/apiError'
import { EVENT_TYPE_LABEL_COMPACT } from '../../constants/eventTypes'

type TabKey = 'usage' | 'wellbeing' | 'technical' | 'safety' | 'study'

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: 'usage', label: 'Uso' },
  { key: 'wellbeing', label: 'Bienestar' },
  { key: 'technical', label: 'Rendimiento' },
  { key: 'safety', label: 'Seguridad' },
  { key: 'study', label: 'Estudio' },
]

function isTabKey(v: string | null): v is TabKey {
  return v === 'usage' || v === 'wellbeing' || v === 'technical' || v === 'safety' || v === 'study'
}

function toISODate(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function defaultRange(): { from: string; to: string } {
  const to = new Date()
  const from = new Date()
  from.setDate(from.getDate() - 30)
  return { from: toISODate(from), to: toISODate(to) }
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
    <div className="bg-white border border-gray-200 rounded-lg p-4">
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

function TabState({
  loading,
  error,
  empty,
  emptyTitle = 'Todavía no hay nada que mostrar aquí',
  emptyDetail,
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
}) {
  if (loading) {
    return (
      <div className="bg-white border border-gray-200 rounded-lg px-4 py-10 text-center text-sm text-ink-500">
        Cargando métricas...
      </div>
    )
  }
  if (error) {
    return (
      <div
        role="alert"
        className="border border-danger/30 bg-danger/5 rounded-lg px-4 py-3 text-sm text-danger-700"
      >
        {error}
      </div>
    )
  }
  if (empty) {
    // Antes decía «Sin datos suficientes en el rango seleccionado», que
    // suena a que el dato existe y el rango se queda corto. Casi siempre
    // la causa es otra —nadie ha usado aún esa parte, o hay un filtro de
    // cohorte puesto— y quien mira no tiene cómo saberlo.
    return (
      <div className="bg-white border border-gray-200 rounded-lg px-6 py-10 text-center flex flex-col items-center gap-2">
        <p className="text-sm font-semibold text-text-primary">{emptyTitle}</p>
        <p className="text-[12px] text-text-primary/60 max-w-md leading-relaxed">
          {emptyDetail ??
            'No hay registros en las fechas elegidas. Prueba a ampliar el rango de fechas de la barra superior, o a quitar el filtro de grupo si tienes uno puesto.'}
        </p>
      </div>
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
}: {
  range: DateRange
  refreshKey: number
  cohort: string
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
    <TabState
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
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <MetricCard
          label="Mensajes por sesión"
          value={
            data!.avg_messages_per_session == null ? '—' : data!.avg_messages_per_session.toFixed(1)
          }
          hint="Promedio en el rango"
          info="Cuántos mensajes tiene de media una conversación, contando los del estudiante y los de Mabel. Da una idea de cuánto se profundiza; un número muy bajo suele indicar que se abandona enseguida."
        />
        <MetricCard
          label="Duración promedio"
          value={
            data!.avg_session_duration_minutes == null
              ? '—'
              : `${data!.avg_session_duration_minutes.toFixed(1)} min`
          }
          hint="Tiempo promedio por sesión"
          info="Cuánto dura de media una conversación, desde que se abre hasta que se cierra. Solo entran las conversaciones ya cerradas: las que siguen abiertas no tienen duración todavía."
        />
      </div>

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

interface WellbeingResponse {
  mood_per_day: Array<{ date: string; mean: number }>
  sleep_per_day: Array<{ date: string; mean: number }>
  focus_distribution_per_week: Array<{
    week: string
    focus_category: string
    count: number
  }>
  mood_summary: {
    mean: number | null
    median: number | null
    std: number | null
    ci95_low: number | null
    ci95_high: number | null
    min: number | null
    max: number | null
  } | null
  // Campos nuevos del check-in extendido 2026-05-23. Sesiones legacy
  // sin energy/stress/loneliness/sleep_quality llegan como [].
  // El frontend renderea cada chart con su propio empty-state.
  energy_per_day?: Array<{ date: string; mean: number }>
  stress_per_day?: Array<{ date: string; mean: number }>
  loneliness_per_day?: Array<{ date: string; mean: number }>
  sleep_quality_distribution?: Array<{ quality: string; count: number }>
  // Rating de corazones agregado (mig 011). Mean en [1, 5] o null si
  // no hay ratings en el rango. Distribution es por valor (1..5).
  session_rating_summary?: {
    mean: number | null
    count: number
    distribution: Array<{ rating: number; count: number }>
  }
}

// Etiquetas humanas para sleep_quality (mantenidas en frontend para
// no acoplar el dashboard al schema de `constants/checkin.ts` student-
// side y para tener libertad de copy específica del admin).
const SLEEP_QUALITY_LABEL: Record<string, string> = {
  mal: 'Mal',
  regular: 'Regular',
  bien: 'Bien',
  muy_bien: 'Muy bien',
}

// Etiquetas humanas para focos. Misma fuente que el student-side
// FOCUS_LABEL_MAP pero duplicada aquí porque el dashboard admin
// también recibe categorías legacy que pueden no estar en el catálogo
// actual (ej. focos de sesiones de hace meses con catálogos previos).
const FOCUS_LABEL_ADMIN: Record<string, string> = {
  Academico: 'Académico',
  Social: 'Social',
  Familiar: 'Familiar',
  Pareja: 'Pareja',
  Salud: 'Salud',
  Economico: 'Económico',
  Futuro: 'Futuro',
  Otro: 'Otro',
  unknown: 'Sin clasificar',
}

function fmtNum(v: number | null | undefined, digits = 2): string {
  if (v == null || !Number.isFinite(v)) return '—'
  return v.toFixed(digits)
}

function TabWellbeing({
  range,
  refreshKey,
  cohort,
}: {
  range: DateRange
  refreshKey: number
  cohort: string
}) {
  const { data, loading, error } = useTabFetch<WellbeingResponse>(
    '/admin/metrics/wellbeing',
    range,
    refreshKey,
    cohort,
  )
  // Rules of Hooks: every hook must run on every render in the SAME order.
  // Previously this component early-returned before calling useMemo, so the
  // hook count changed between renders (4 → 5+) and React threw "Rendered
  // more hooks than during the previous render." Fix: run every hook
  // unconditionally with safe defaults, then early-return AFTER.
  //
  // We render mood and sleep as TWO separate charts (not a merged dual-axis
  // chart) because their scales differ enough (mood 0–10 vs sleep 0–12 h,
  // and pilot data often shows sleep < 1 h) that mixing them in one chart
  // pins the sleep line to the X axis and the user thinks it's missing.
  const moodSeries = useMemo(
    () => (data?.mood_per_day ?? []).map((p) => ({ date: p.date, mood: p.mean })),
    [data],
  )
  const sleepSeries = useMemo(
    () => (data?.sleep_per_day ?? []).map((p) => ({ date: p.date, sueno: p.mean })),
    [data],
  )
  // Series 1-4 de los segmented sliders nuevos del check-in. Cada uno
  // se rendera en su propio chart de línea — escala 1-4 — para que la
  // tendencia sea legible (no mezclados con mood que es 0-10).
  const energySeries = useMemo(
    () => (data?.energy_per_day ?? []).map((p) => ({ date: p.date, energy: p.mean })),
    [data],
  )
  const stressSeries = useMemo(
    () => (data?.stress_per_day ?? []).map((p) => ({ date: p.date, stress: p.mean })),
    [data],
  )
  const lonelinessSeries = useMemo(
    () => (data?.loneliness_per_day ?? []).map((p) => ({ date: p.date, loneliness: p.mean })),
    [data],
  )
  // Distribución de calidad de sueño — bar único agregado todo el rango
  // (no apilado por semana porque las 4 categorías ya bastan para leer
  // patrón sin saturar). Las etiquetas se humanizan en el render.
  const sleepQualityData = useMemo(() => {
    const order = ['mal', 'regular', 'bien', 'muy_bien']
    const raw = data?.sleep_quality_distribution ?? []
    return order
      .map((q) => {
        const found = raw.find((r) => r.quality === q)
        return found ? { quality: SLEEP_QUALITY_LABEL[q] ?? q, count: found.count } : null
      })
      .filter((x): x is { quality: string; count: number } => x !== null)
  }, [data])

  // Rating de corazones — distribución por valor (1..5). Garantizamos
  // que las 5 columnas siempre aparezcan (incluso con 0) para que el
  // chart muestre la silueta completa de la escala, no solo los
  // valores efectivamente votados.
  const ratingDistData = useMemo(() => {
    const raw = data?.session_rating_summary?.distribution ?? []
    return [1, 2, 3, 4, 5].map((v) => {
      const found = raw.find((r) => r.rating === v)
      return { rating: `${v} ♥`, count: found?.count ?? 0 }
    })
  }, [data])

  const focusData = useMemo(() => {
    // `byWeek` holds only the per-category COUNTS (numbers). The week
    // label is later attached when we build the `rows` array below.
    // Earlier this map was initialized with `{ week: 0 }` which then got
    // spread into the row AFTER `{ week }`, overwriting the real label
    // with `0` — that's why the BarChart X axis showed "0" instead of
    // the week date.
    const byWeek: Record<string, Record<string, number>> = {}
    const categories = new Set<string>()
    for (const row of data?.focus_distribution_per_week ?? []) {
      categories.add(row.focus_category)
      if (!byWeek[row.week]) byWeek[row.week] = {}
      byWeek[row.week][row.focus_category] = (byWeek[row.week][row.focus_category] ?? 0) + row.count
    }
    const cats = Array.from(categories)
    const rows = Object.entries(byWeek).map(([week, vals]) => ({
      ...vals,
      week,
    }))
    rows.sort((a, b) => a.week.localeCompare(b.week))
    return { rows, cats }
  }, [data])

  // El tab se considera vacío solo si NINGUNA de las dimensiones
  // tiene datos. Antes solo miraba mood+sleep, lo cual ocultaba
  // todo el tab cuando habia sesiones nuevas con solo energy/stress
  // marcados — escenario realista del piloto.
  const empty =
    !data ||
    ((data.mood_per_day?.length ?? 0) === 0 &&
      (data.sleep_per_day?.length ?? 0) === 0 &&
      (data.energy_per_day?.length ?? 0) === 0 &&
      (data.stress_per_day?.length ?? 0) === 0 &&
      (data.loneliness_per_day?.length ?? 0) === 0 &&
      (data.sleep_quality_distribution?.length ?? 0) === 0 &&
      (data.session_rating_summary?.count ?? 0) === 0)
  if (loading || error || empty) {
    return (
      <TabState
        loading={loading}
        error={error}
        empty={!loading && !error && empty}
        emptyTitle="Nadie ha respondido el check-in en estas fechas"
        emptyDetail="Todo lo de esta pestaña sale de las preguntas que Mabel hace antes de conversar, y responderlas es opcional. Amplía el rango de fechas, o quita el filtro de grupo si tienes uno puesto."
      />
    )
  }

  const summary = data!.mood_summary

  return (
    <div className="flex flex-col gap-6">
      {/* ════════════════════════════════════════════════════════════
          BLOQUE 1 — Estado emocional (4 sliders del check-in)
          Las 4 dimensiones afectivas en escala unificada 1-5/1-4
          mostradas juntas para que el admin lea correlaciones de
          un vistazo (ej. ánimo bajo + energía baja = patrón típico
          de fatiga emocional).
          ════════════════════════════════════════════════════════════ */}
      <SectionHeading
        title="Cómo se sienten"
        subtitle="Las cuatro preguntas que Mabel hace antes de conversar"
      />
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 grid grid-cols-1 md:grid-cols-2 gap-4">
          <ChartCard
            title="Ánimo por día"
            subtitle="De 1 (Muy mal) a 5 (Excelente)"
            info="Cómo dijeron sentirse, de media, cada día: 1 es «Muy mal» y 5 «Excelente». Las respuestas antiguas, que usaban una escala de 0 a 10, se traducen a esta misma escala."
          >
            {moodSeries.length === 0 ? (
              <PanelVacio altura={170}>Nadie indicó cómo se sentía en estas fechas.</PanelVacio>
            ) : (
              <LineChartWrapper
                data={moodSeries}
                lines={[{ key: 'mood', label: 'Ánimo', color: CHART_COLORS.primary }]}
                yLabel="Ánimo (1-5)"
                height={170}
              />
            )}
          </ChartCard>
          <ChartCard
            title="Energía por día"
            subtitle="De 1 (sin batería) a 4 (con todo)"
            info="Cuánta energía dijeron tener, de media, cada día: 1 es «sin batería» y 4 «con todo». Junto al ánimo cambia la lectura: ánimo bajo con poca energía apunta a agotamiento; ánimo bajo con energía normal, a otra cosa."
          >
            {energySeries.length === 0 ? (
              <PanelVacio altura={170}>
                Nadie respondió por su energía. La pregunta es reciente: las conversaciones
                anteriores no la incluían.
              </PanelVacio>
            ) : (
              <LineChartWrapper
                data={energySeries}
                lines={[{ key: 'energy', label: 'Energía', color: CHART_COLORS.success }]}
                yLabel="Energía (1-4)"
                height={170}
              />
            )}
          </ChartCard>
          <ChartCard
            title="Agobio por día"
            subtitle="De 1 (nada) a 4 (muchísimo)"
            info="Cuánto agobio dijeron sentir, de media, cada día: 1 es «nada» y 4 «muchísimo». La pregunta está tomada de la Escala de Estrés Percibido (PSS-4), validada en universitarios colombianos. Varios días altos seguidos suelen coincidir con épocas de parciales o entregas."
          >
            {stressSeries.length === 0 ? (
              <PanelVacio altura={170}>
                Nadie respondió por su agobio. La pregunta es reciente: las conversaciones
                anteriores no la incluían.
              </PanelVacio>
            ) : (
              <LineChartWrapper
                data={stressSeries}
                lines={[{ key: 'stress', label: 'Agobio', color: CHART_COLORS.warning }]}
                yLabel="Agobio (1-4)"
                height={170}
              />
            )}
          </ChartCard>
          <ChartCard
            title="Compañía por día"
            subtitle="De 1 (muy solo/a) a 4 (muy acompañado/a)"
            info="Cuán acompañados dijeron sentirse, de media, cada día: 1 es «muy solo/a» y 4 «muy acompañado/a». La pregunta está adaptada de la Escala de Soledad UCLA. Sentirse solo predice síntomas depresivos en universitarios por sí mismo, aparte del ánimo."
          >
            {lonelinessSeries.length === 0 ? (
              <PanelVacio altura={170}>
                Nadie respondió por su compañía. La pregunta es reciente: las conversaciones
                anteriores no la incluían.
              </PanelVacio>
            ) : (
              <LineChartWrapper
                data={lonelinessSeries}
                lines={[{ key: 'loneliness', label: 'Compañía', color: CHART_COLORS.violet }]}
                yLabel="Compañía (1-4)"
                height={170}
              />
            )}
          </ChartCard>
        </div>

        {/* Sidebar derecho: resumen estadistico del animo */}
        <div className="bg-white border border-gray-200 rounded-lg p-4 self-start">
          <div className="flex items-center mb-3" style={{ gap: 6 }}>
            <h3 className="text-sm font-semibold text-text-primary">Resumen del ánimo</h3>
            <InfoHint text="Resumen numérico del ánimo en las fechas elegidas, en la escala de 1 a 5. El intervalo de confianza del 95 % marca el rango donde razonablemente está la media real: con pocas respuestas sale ancho, y eso es honesto, no un fallo." />
          </div>
          {summary ? (
            <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
              <SummaryRow label="Media" value={fmtNum(summary.mean)} />
              <SummaryRow label="Mediana" value={fmtNum(summary.median)} />
              <SummaryRow label="Desv. típica" value={fmtNum(summary.std)} />
              <SummaryRow
                label="IC 95%"
                value={
                  summary.ci95_low == null || summary.ci95_high == null
                    ? '—'
                    : `${fmtNum(summary.ci95_low)} — ${fmtNum(summary.ci95_high)}`
                }
              />
              <SummaryRow label="Mínimo" value={fmtNum(summary.min)} />
              <SummaryRow label="Máximo" value={fmtNum(summary.max)} />
            </dl>
          ) : (
            <p className="text-[12px] text-ink-500 leading-relaxed">
              Nadie indicó cómo se sentía en estas fechas, así que no hay nada que resumir.
            </p>
          )}
          <p className="text-[11px] text-ink-500 italic mt-3 leading-relaxed">
            Escala de 1 a 5 · 1 = Muy mal, 3 = Neutral, 5 = Excelente
          </p>
        </div>
      </div>

      {/* ════════════════════════════════════════════════════════════
          BLOQUE 2 — Sueño (calidad principal + horas secundario)
          La calidad subjetiva predice mejor que las horas absolutas
          (SHAWQ, Frontiers in Sleep 2023), por eso es primaria.
          Las horas quedan como detalle complementario opcional.
          ════════════════════════════════════════════════════════════ */}
      <SectionHeading
        title="Sueño"
        subtitle="Qué tal durmieron (lo principal) y cuántas horas (opcional)"
      />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ChartCard
          title="Calidad de sueño"
          subtitle="Todas las respuestas de las fechas elegidas"
          info="Cuántas veces se respondió cada nivel al preguntar qué tal se durmió. Es la medida principal de sueño: la literatura (SHAWQ, Frontiers in Sleep 2023) muestra que cómo se percibe el descanso predice el bienestar mejor que el número de horas."
        >
          {!hasPlottableValues(sleepQualityData, ['count']) ? (
            <PanelVacio altura={220}>Nadie dijo qué tal durmió en estas fechas.</PanelVacio>
          ) : (
            <BarChartWrapper
              data={sleepQualityData}
              bars={[{ key: 'count', label: 'Check-ins', color: CHART_COLORS.cyan }]}
              xKey="quality"
              yLabel="Check-ins"
              height={220}
            />
          )}
        </ChartCard>
        <ChartCard
          title="Horas de sueño por día"
          subtitle="Promedios diarios · campo opcional"
          info="Cuántas horas se durmió de media cada día. Decir las horas exactas es opcional y está plegado en el formulario, así que la mayoría no lo rellena; cuando hay respuestas, completan la medida de calidad con una cifra."
        >
          {sleepSeries.length === 0 ? (
            <PanelVacio altura={220}>
              Nadie anotó las horas exactas. Es un campo opcional y plegado en el formulario, así
              que casi nunca se rellena: la calidad del sueño, al lado, sí suele responderse.
            </PanelVacio>
          ) : (
            <LineChartWrapper
              data={sleepSeries}
              lines={[{ key: 'sueno', label: 'Sueño (h)', color: CHART_COLORS.cyan }]}
              yLabel="Horas"
              height={220}
            />
          )}
        </ChartCard>
      </div>

      {/* ════════════════════════════════════════════════════════════
          BLOQUE 3 — Contexto temático (focos de preocupación)
          Multi-select con 8 categorías ampliadas (incluyendo Pareja
          y Futuro post-recomendación del agente research-analytics).
          ════════════════════════════════════════════════════════════ */}
      <SectionHeading title="Preocupaciones" subtitle="¿De dónde viene lo que sienten?" />
      <ChartCard
        title="Preocupaciones por semana"
        subtitle="Se puede marcar más de una"
        info="Qué preocupaciones marcaron los estudiantes, semana a semana. Se pueden marcar varias a la vez, así que cada una cuenta por separado y el total de una semana puede superar el número de personas."
      >
        {/* No basta con `rows.length`: una semana puede llegar con todas
            sus categorías en cero, y entonces Recharts dibuja los ejes sin
            ninguna barra y el panel se lee como «esa semana nadie estaba
            preocupado» en vez de «no hay respuestas». */}
        {!hasPlottableValues(focusData.rows, focusData.cats) ? (
          <PanelVacio altura={260}>
            Nadie marcó preocupaciones en estas fechas. Marcarlas es opcional.
          </PanelVacio>
        ) : (
          <BarChartWrapper
            data={focusData.rows}
            bars={focusData.cats.map((cat, idx) => ({
              key: cat,
              label: FOCUS_LABEL_ADMIN[cat] ?? cat,
              stackId: 'focus',
              color: [
                CHART_COLORS.accent,
                CHART_COLORS.primary,
                CHART_COLORS.warning,
                CHART_COLORS.violet,
                CHART_COLORS.cyan,
                CHART_COLORS.success,
                'rgb(168, 85, 247)',
                'rgb(20, 184, 166)',
              ][idx % 8],
            }))}
            xKey="week"
            yLabel="Check-ins"
            height={260}
          />
        )}
      </ChartCard>

      {/* ════════════════════════════════════════════════════════════
          BLOQUE 4 — Satisfacción (corazones post-sesión)
          Métrica de UX subjetiva: el estudiante mismo califica sus
          conversaciones de 1 a 5 corazones desde el header del chat.
          ════════════════════════════════════════════════════════════ */}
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
          {data?.session_rating_summary &&
          data.session_rating_summary.count > 0 &&
          data.session_rating_summary.mean != null ? (
            <div className="flex flex-col gap-1">
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-bold" style={{ color: 'var(--mabel-600)' }}>
                  {data.session_rating_summary.mean.toFixed(2)}
                </span>
                <span className="text-sm text-ink-500">/ 5</span>
              </div>
              <span className="text-xs text-ink-500">
                {data.session_rating_summary.count} calificación
                {data.session_rating_summary.count === 1 ? '' : 'es'} en el rango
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
            {(data?.session_rating_summary?.count ?? 0) === 0 ? (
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
 * Encabezado de sección dentro de un tab. Visual minimal: línea
 * superior + título + subtítulo opcional. Usado en TabWellbeing
 * para separar los 4 bloques temáticos (Estado emocional / Sueño /
 * Contexto temático / Satisfacción).
 */
function SectionHeading({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div className="flex items-baseline gap-3 mt-2">
      <h2 className="text-base font-semibold text-text-primary leading-tight">{title}</h2>
      {subtitle && <span className="text-[12px] text-ink-500">{subtitle}</span>}
    </div>
  )
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt className="text-[11px] font-semibold uppercase tracking-wider text-ink-500 self-center">
        {label}
      </dt>
      <dd className="text-text-primary tabular-nums">{value}</dd>
    </>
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
}: {
  range: DateRange
  refreshKey: number
  cohort: string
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
    <TabState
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

  return (
    <div className="flex flex-col gap-4">
      {/* Una sola tarjeta: se conserva la rejilla de 2 columnas para que
          mantenga el ancho habitual en vez de estirarse a todo el ancho. */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <MetricCard
          label="Respuestas en menos de 20 s"
          value={pctUnder20 == null ? '—' : `${pctUnder20.toFixed(1)} %`}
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
          <div className="h-[200px] flex items-center justify-center text-sm text-ink-500 italic">
            Sin tiempos medidos en estas fechas.
          </div>
        ) : data!.latency_percentiles_per_day.length === 1 ? (
          // Recharts cannot draw a line with a single point. Render the
          // P50/P95/P99 values as inline metric tiles so the admin still
          // sees the data instead of an empty chart.
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 py-2">
            {(() => {
              const row = data!.latency_percentiles_per_day[0]
              const tiles: Array<{
                label: string
                value: number
                color: string
              }> = [
                { label: 'P50', value: row.p50, color: CHART_COLORS.success },
                { label: 'P95', value: row.p95, color: CHART_COLORS.warning },
                { label: 'P99', value: row.p99, color: CHART_COLORS.danger },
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
                    {(t.value / 1000).toFixed(2)} s
                  </p>
                  <p className="text-[10px] text-ink-500 mt-1 tabular-nums">{row.date}</p>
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
            reference={20000}
            referenceLabel="20 s"
            yLabel="ms"
            height={280}
            formatY={(v) => `${(v / 1000).toFixed(0)}s`}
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
}: {
  range: DateRange
  refreshKey: number
  /** Solo para el aviso: la petición va siempre sin grupo (R2-1). */
  selectedCohort: string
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
    <TabState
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
          value={infraction == null ? '—' : `${infraction.toFixed(2)} %`}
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

      <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-gray-100">
          <h2 className="text-sm font-semibold text-text-primary">Expresiones que más saltaron</h2>
          <p className="text-[11px] text-ink-500 mt-0.5">
            Las palabras de la lista de detección que más se activaron en estas fechas
          </p>
        </div>
        {data!.top_keywords.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-ink-500 italic">
            Ninguna expresión saltó en estas fechas.
          </div>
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
                  <td className="px-4 py-2 text-right tabular-nums">
                    {kw.percentage.toFixed(1)} %
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}

// ---------------- Tab E: Study ----------------

interface StudyComparison {
  group: string
  n_paired: number | null
  n_excluded: number | null
  mean_pre: number | null
  mean_post: number | null
  diff: number | null
  cohens_d: number | null
  p_value: number | null
  test_used: 'paired_t' | 'wilcoxon' | null
  shapiro_p: number | null
  test_skipped_reason: string | null
  // legacy fields (fallback)
  n?: number
}

interface StudyResponse {
  sus_distribution: Array<{ bucket: string; count: number }>
  sus_mean_vs_target: { mean: number | null; target: number }
  // `bucket`, como el resto de distribuciones y como envía el backend. El
  // tipo declaraba `score`, así que TypeScript bendecía una lectura que en
  // ejecución daba `undefined`: un tipo inventado no protege de nada.
  empathy_distribution: Array<{ bucket: number | string; count: number }>
  pct_empathy_4_or_above: number | null
  cohens_d_estimate: number | null
  wellbeing_pre_post_comparison: StudyComparison[]
}

function TabStudy({
  range,
  refreshKey,
  cohort,
}: {
  range: DateRange
  refreshKey: number
  cohort: string
}) {
  const { data, loading, error } = useTabFetch<StudyResponse>(
    '/admin/metrics/study',
    range,
    refreshKey,
    cohort,
  )

  // La cohorte es un FILTRO OPCIONAL, no un requisito.
  //
  // Hasta el 2026-09-14 esta pestaña se negaba a mostrar nada sin cohorte
  // elegida, con este argumento: «mezclar estudiantes del piloto con cuentas
  // de admin o de prueba distorsiona los promedios». Ese riesgo ya no existe.
  // Todas las consultas del estudio pasan por `research_user_id_filter`, que
  // solo admite a quien tiene consentimiento `uso_mejora_anon` vigente Y rol
  // de estudiante — esto último se corrigió en la fase 3, cuando el filtro era
  // una lista de exclusión que dejaba colar al revisor clínico. Las cuentas de
  // personal y quien eligió «Solo uso» quedan fuera con cohorte o sin ella.
  //
  // El precio de aquella puerta era alto: en producción no hay ninguna cohorte
  // asignada, así que la pestaña que sostiene los tres criterios de éxito de
  // la tesis estaba permanentemente vacía, y en un estudio de un solo grupo
  // lo habría seguido estando. Ahora, sin cohorte, se ven todos los
  // participantes que consintieron; con cohorte, solo ese grupo.

  const empty =
    !data ||
    ((data.sus_distribution?.length ?? 0) === 0 && (data.empathy_distribution?.length ?? 0) === 0)
  // El vacío de esta pestaña NO es «todavía no hay suficientes datos»: es
  // que las encuestas del piloto se contestan fuera de la plataforma y
  // nadie las ha cargado aún. La plataforma tampoco tiene todavía una
  // pantalla para cargarlas, así que decir «vuelve más tarde» mandaría a
  // esperar algo que no va a llegar solo.
  const state = (
    <TabState
      loading={loading}
      error={error}
      empty={!loading && !error && empty}
      emptyTitle="No se han cargado las encuestas del piloto"
      emptyDetail={
        <>
          La usabilidad, la empatía y las comparaciones de antes y después salen de encuestas que
          los estudiantes responden fuera de la plataforma. Mientras esas respuestas no se carguen,
          esta pestaña no puede mostrar nada. Puedes subirlas en{' '}
          <Link to="/admin/study-imports" style={{ color: 'var(--mabel-700)', fontWeight: 600 }}>
            Cargar datos del estudio
          </Link>
          .
        </>
      }
    />
  )
  if (loading || error || empty) return state

  const susMean = data!.sus_mean_vs_target?.mean ?? null
  const susTarget = data!.sus_mean_vs_target?.target ?? 70
  const susThreshold: 'green' | 'red' | undefined =
    susMean == null ? undefined : susMean >= susTarget ? 'green' : 'red'

  const pctEmpathy = data!.pct_empathy_4_or_above
  const empathyThreshold: 'green' | 'yellow' | 'red' | undefined =
    pctEmpathy == null
      ? undefined
      : pctEmpathy >= 80
        ? 'green'
        : pctEmpathy >= 60
          ? 'yellow'
          : 'red'

  const comparisons = data!.wellbeing_pre_post_comparison ?? []

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <MetricCard
          label="Usabilidad (SUS)"
          value={susMean == null ? '—' : susMean.toFixed(1)}
          threshold={susThreshold}
          hint={
            susMean == null
              ? 'Faltan las respuestas de la encuesta'
              : `Objetivo: ${susTarget} o más`
          }
          info="Puntaje de la escala SUS, una encuesta estandarizada de diez preguntas sobre lo fácil que resulta usar algo. Va de 0 a 100: 70 se considera aceptable y 80 o más, bueno."
        />
        <MetricCard
          label="Respuestas empáticas"
          value={pctEmpathy == null ? '—' : `${pctEmpathy.toFixed(1)} %`}
          threshold={empathyThreshold}
          hint={
            // Antes esta frase iba en el hueco del número, a 28 px y en
            // negrita: se salía de la tarjeta y tapaba a las vecinas.
            pctEmpathy == null
              ? 'Faltan las valoraciones de los evaluadores'
              : 'Objetivo: 80 % o más'
          }
          info="De cada cien respuestas de Mabel revisadas, cuántas recibieron un 4 o un 5 sobre 5 en empatía. Las puntúan evaluadores entrenados siguiendo una pauta común. El estudio se fijó como objetivo que al menos ochenta lo consigan."
        />
        <MetricCard
          label="Comparaciones antes/después"
          value={comparisons.length.toString()}
          hint={
            comparisons.length === 0
              ? 'Nadie tiene aún las dos mediciones'
              : 'Aspectos medidos dos veces'
          }
          info="Cuántos aspectos del bienestar se midieron dos veces —antes y después— en las mismas personas. Solo con las dos mediciones de alguien se puede decir si cambió algo."
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ChartCard
          nivel={2}
          title="Reparto de la usabilidad"
          subtitle="Respuestas agrupadas por tramo de puntaje"
          info="Cuántas respuestas cayeron en cada tramo de puntaje. Sirve para ver si el promedio refleja un acuerdo general o esconde dos grupos: gente muy contenta y gente que no."
        >
          {/* El backend devuelve SIEMPRE los cuatro tramos, con cero cuando no
              hay nada, para que el eje quede completo. Sin esta guarda se
              pintaban cuatro barras de altura cero, que se leen como «se midió
              y salió bajo» en vez de «no se ha medido». */}
          {hasNonZeroValues(
            data!.sus_distribution.map((b) => ({ count: b.count })),
            ['count'],
          ) ? (
            <BarChartWrapper
              data={data!.sus_distribution.map((b) => ({ bucket: b.bucket, count: b.count }))}
              bars={[{ key: 'count', label: 'Respuestas', color: CHART_COLORS.accent }]}
              xKey="bucket"
              yLabel="Respuestas"
              height={260}
            />
          ) : (
            <PanelVacio altura={260}>
              Todavía nadie ha respondido la encuesta de usabilidad. Las respuestas se suben en{' '}
              <Link
                to="/admin/study-imports"
                style={{ color: 'var(--mabel-700)', fontWeight: 600 }}
              >
                Cargar datos del estudio
              </Link>
              .
            </PanelVacio>
          )}
        </ChartCard>
        <ChartCard
          nivel={2}
          title="Reparto de la empatía"
          subtitle="Valoraciones de 1 a 5"
          info="Cuántas valoraciones recibió cada nivel: 1 es una respuesta sin empatía y 5, muy empática. Deja ver si el promedio esconde un grupo de respuestas claramente malas."
        >
          {hasNonZeroValues(
            data!.empathy_distribution.map((b) => ({ count: b.count })),
            ['count'],
          ) ? (
            <BarChartWrapper
              // `bucket`, no `score`: el backend siempre envió `bucket` y aquí se
              // leía `score`, así que el eje pintaba «undefined» cinco veces. Es
              // el mismo defecto que la fase 1 arregló en el resumen —leer una
              // clave que el backend no manda— y sobrevivió porque la guarda
              // comprueba el VALOR (`count`, que sí llega), no la etiqueta.
              data={data!.empathy_distribution.map((b) => ({
                bucket: String(b.bucket),
                count: b.count,
              }))}
              bars={[{ key: 'count', label: 'Calificaciones', color: CHART_COLORS.primary }]}
              xKey="bucket"
              yLabel="Calificaciones"
              height={260}
            />
          ) : (
            <PanelVacio altura={260}>
              Todavía no hay valoraciones de empatía. Se hacen con una rúbrica, fuera de la
              plataforma, y se suben en{' '}
              <Link
                to="/admin/study-imports"
                style={{ color: 'var(--mabel-700)', fontWeight: 600 }}
              >
                Cargar datos del estudio
              </Link>
              .
            </PanelVacio>
          )}
        </ChartCard>
      </div>

      <div className="bg-white border border-gray-200 rounded-lg p-5">
        <div className="mb-4">
          <h2 className="text-sm font-semibold text-text-primary">El bienestar antes y después</h2>
          <p className="text-[11px] text-ink-500 mt-0.5">
            Solo cuentan las personas que tienen las dos mediciones
          </p>
        </div>
        {comparisons.length === 0 ? (
          <p className="text-[12px] text-text-primary/60 py-6 text-center max-w-lg mx-auto leading-relaxed">
            Nadie tiene todavía las dos mediciones. Hace falta que una misma persona haya respondido
            la encuesta de bienestar al empezar y al terminar; con una sola de las dos no se puede
            comparar.
          </p>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {comparisons.map((c) => (
              <ComparisonCard key={c.group} comparison={c} />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

// ---- Comparison card for Tab E ----

function fmt3(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return '—'
  return v.toFixed(3)
}

function fmt2(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return '—'
  return v.toFixed(2)
}

function testLabel(t: StudyComparison['test_used']): string {
  if (t === 'paired_t') return 't de Student pareada'
  if (t === 'wilcoxon') return 'Wilcoxon de rangos con signo'
  return '—'
}

// El nombre del tamaño lo decide `tamanoDelEfecto` (convención de Cohen, con
// sus pruebas); aquí solo vive su aspecto. Hasta el 2026-09-22 esta función
// etiquetaba un escalón por encima: «mediano» desde 0,2 y «grande» desde 0,5.
const ESTILO_DEL_EFECTO: Record<TamanoDelEfecto, string> = {
  insignificante: 'bg-gray-100 text-text-primary/60 border-gray-300',
  pequeño: 'bg-gray-100 text-text-primary/60 border-gray-300',
  mediano: 'bg-warning/10 text-warn-700 border-warning/30',
  grande: 'bg-success/10 text-success-700 border-success/30',
}

function cohensInterpretation(d: number): {
  label: string
  cls: string
} {
  const tamano = tamanoDelEfecto(d)
  return { label: tamano, cls: ESTILO_DEL_EFECTO[tamano] }
}

function ComparisonCard({ comparison }: { comparison: StudyComparison }) {
  const c = comparison
  const nPaired = c.n_paired ?? c.n ?? null
  const nExcluded = c.n_excluded ?? 0
  const diff = c.diff
  const diffClass =
    diff == null || diff === 0
      ? 'text-text-primary'
      : diff > 0
        ? 'text-success-700'
        : 'text-danger-700'

  const cohensView = (() => {
    if (c.cohens_d == null) {
      return (
        <div>
          <p className="text-base font-semibold text-ink-500">No se puede calcular</p>
          {c.test_skipped_reason && (
            <p className="text-[11px] text-ink-500 mt-1">{c.test_skipped_reason}</p>
          )}
        </div>
      )
    }
    const { label, cls } = cohensInterpretation(c.cohens_d)
    return (
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-2xl font-semibold tabular-nums text-text-primary leading-none">
          {c.cohens_d.toFixed(2)}
        </span>
        <span
          className={[
            'inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider border',
            cls,
          ].join(' ')}
        >
          {label}
        </span>
      </div>
    )
  })()

  const pView =
    c.test_skipped_reason || c.p_value == null ? (
      <span className="text-ink-500">—</span>
    ) : (
      <span
        className={[
          'tabular-nums font-semibold',
          c.p_value < 0.05 ? 'text-success-700' : 'text-text-primary/70',
        ].join(' ')}
      >
        {c.p_value < 0.001 ? '< 0.001' : fmt3(c.p_value)}
      </span>
    )

  return (
    <div className="border border-gray-200 rounded-lg p-4 bg-white">
      <div className="flex items-start justify-between gap-3 mb-3">
        <h3 className="text-sm font-semibold text-text-primary capitalize">{c.group}</h3>
        <div className="text-right shrink-0">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-500">
            Personas
          </p>
          <p className="text-2xl font-semibold text-text-primary tabular-nums leading-none">
            {nPaired ?? '—'}
          </p>
          {nExcluded > 0 && (
            <p className="text-[11px] text-ink-500 mt-1">{nExcluded} sin la segunda medición</p>
          )}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 border-y border-gray-100 py-3 my-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-500">Antes</p>
          <p className="text-base font-semibold tabular-nums text-text-primary">
            {fmt2(c.mean_pre)}
          </p>
        </div>
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-500">Después</p>
          <p className="text-base font-semibold tabular-nums text-text-primary">
            {fmt2(c.mean_post)}
          </p>
        </div>
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-500">Cambio</p>
          <p className={['text-base font-semibold tabular-nums', diffClass].join(' ')}>
            {diff == null ? '—' : `${diff > 0 ? '+' : ''}${diff.toFixed(2)}`}
          </p>
        </div>
      </div>

      <div className="space-y-2.5 text-[12px]">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-ink-500 inline-flex items-center gap-1">
            Prueba usada
            <InfoHint text="Qué cálculo se aplicó para decidir si el cambio es real o cabe dentro del azar. Se elige solo, según cómo se repartan los datos: la t de Student cuando se agrupan en forma de campana, y la de Wilcoxon cuando no." />
          </span>
          <span className="text-text-primary font-medium text-right">{testLabel(c.test_used)}</span>
        </div>
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-ink-500 inline-flex items-center gap-1">
            Forma de los datos
            <InfoHint text="Resultado de la prueba de Shapiro-Wilk, que comprueba si los datos se reparten en forma de campana. Por debajo de 0,05 no lo hacen, y por eso se recurre a la prueba de Wilcoxon." />
          </span>
          <span className="tabular-nums text-text-primary">{fmt3(c.shapiro_p)}</span>
        </div>
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-ink-500 inline-flex items-center gap-1">
            Valor p
            <InfoHint text="Qué probabilidad había de ver un cambio así de grande si en realidad no hubiera cambiado nada. Por debajo de 0,05 se considera que el cambio no es casualidad. Con pocas personas es difícil bajar de ahí aunque el cambio sea real." />
          </span>
          {pView}
        </div>
      </div>

      <div className="mt-4 pt-3 border-t border-gray-100">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-500 mb-1.5 inline-flex items-center gap-1">
          Tamaño del cambio
          <InfoHint text="Cuánto cambió el bienestar, en una medida comparable entre aspectos distintos (la d de Cohen). Con la convención de Cohen: por debajo de 0,2 el cambio es insignificante; desde 0,2, pequeño; desde 0,5, mediano, y desde 0,8, grande. El estudio se fijó como objetivo 0,3, un efecto pequeño." />
        </p>
        {cohensView}
      </div>
    </div>
  )
}

// ---------------- Metrics root component ----------------

export default function Metrics() {
  const addToast = useToastStore((s) => s.addToast)
  const [searchParams, setSearchParams] = useSearchParams()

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

  // NOTE: previously this useEffect auto-set `cohort=piloto-fase1` when the
  // admin entered the Estudio tab. Removed because (1) it was sticky across
  // tabs (silently filtered Uso/Bienestar/etc. after one visit to Estudio),
  // (2) the magic value was hardcoded, and (3) it surprised the admin.
  // The Estudio tab now relies on an explicit cohort input + empty state
  // when none is set.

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

  const changeTab = useCallback(
    (tab: TabKey) => {
      const next = new URLSearchParams(searchParams)
      next.set('tab', tab)
      setSearchParams(next)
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
      {/* Header */}
      <header
        className="flex items-end justify-between flex-wrap"
        style={{ gap: 16, marginBottom: 24 }}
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
            Datos del piloto
          </p>
          <h1
            style={{
              fontSize: 28,
              fontWeight: 800,
              color: 'var(--ink-900)',
              marginTop: 6,
              marginBottom: 0,
              letterSpacing: '-0.02em',
              lineHeight: 1.15,
            }}
          >
            Métricas
          </h1>
          <p
            style={{
              fontSize: 13.5,
              color: 'var(--ink-500)',
              marginTop: 6,
              marginBottom: 0,
            }}
          >
            Cómo se usa Mabel, cómo están los estudiantes, cómo responde el servicio y qué dice el
            estudio.
          </p>
        </div>
        <ExportCsvButton
          url="/admin/metrics/export.csv"
          params={{
            tab: activeTab,
            from: range.from,
            to: range.to,
            ...(tabCohort ? { cohort: tabCohort } : {}),
          }}
          // El de Seguridad lleva «operativa» en el nombre: cuenta todos los
          // eventos, también los de quien no aceptó la investigación, y no se
          // puede mezclar con los CSV de la tesis (cambio `eventos-sueltos`).
          filename={`metricas-${activeTab === 'safety' ? 'seguridad-operativa' : activeTab}-${range.from}_${range.to}${tabCohort ? `_${tabCohort}` : ''}.csv`}
          onError={(msg) => addToast({ type: 'error', message: msg })}
        />
      </header>

      {/* Toolbar */}
      <section
        aria-label="Fechas y grupo"
        className="bg-white border border-gray-200 rounded-lg px-4 py-3 mb-4 flex flex-wrap items-end gap-3"
      >
        <div className="flex flex-col gap-1">
          <label
            htmlFor="metrics-from"
            className="text-[10px] font-semibold uppercase tracking-wider text-text-primary/60"
          >
            Desde
          </label>
          <input
            id="metrics-from"
            type="date"
            value={draft.from}
            onChange={(e) => setDraft((d) => ({ ...d, from: e.target.value }))}
            className="border border-gray-300 rounded-md px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label
            htmlFor="metrics-to"
            className="text-[10px] font-semibold uppercase tracking-wider text-text-primary/60"
          >
            Hasta
          </label>
          <input
            id="metrics-to"
            type="date"
            value={draft.to}
            onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))}
            className="border border-gray-300 rounded-md px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
          />
        </div>
        <button
          type="button"
          onClick={applyRange}
          className="inline-flex items-center px-3 py-2 rounded-md text-sm font-medium bg-primary text-white hover:bg-primary/90"
        >
          Aplicar
        </button>
        <button
          type="button"
          onClick={refresh}
          className="inline-flex items-center gap-2 px-3 py-2 rounded-md text-sm font-medium bg-white border border-gray-300 text-text-primary hover:bg-gray-50"
        >
          <svg className="w-4 h-4" viewBox="0 0 16 16" fill="none" aria-hidden="true">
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

        <div className="flex flex-col gap-1 min-w-[180px]">
          <div className="inline-flex items-center gap-1">
            <label
              htmlFor="metrics-cohort"
              className="text-[10px] font-semibold uppercase tracking-wider text-text-primary/60"
            >
              Grupo
            </label>
            <InfoHint text="La etiqueta con la que agrupas a los estudiantes. Filtrar por grupo deja fuera las cuentas de prueba y las del personal, que si no distorsionan los promedios. Se asigna desde Usuarios, no al crear la cuenta." />
          </div>
          <select
            id="metrics-cohort"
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

        {filtersDirty && (
          <button
            type="button"
            onClick={clearAllFilters}
            title="Volver a los últimos 30 días y quitar el filtro de grupo"
            className="self-end inline-flex items-center px-2.5 py-1.5 rounded-md text-xs font-medium text-danger-700 border border-danger/30 hover:bg-danger/5"
          >
            Limpiar filtros
          </button>
        )}

        <div className="ml-auto text-[11px] text-ink-500 tabular-nums text-right">
          <div>
            Rango: <span className="font-medium text-text-primary/70">{range.from}</span> →{' '}
            <span className="font-medium text-text-primary/70">{range.to}</span>
          </div>
          {cohortParam && (
            <div className="mt-0.5">
              Grupo:{' '}
              <span className="font-mono font-medium" style={{ color: 'var(--mabel-700)' }}>
                {cohortParam}
              </span>
              {!cohortApplies && <span> · no aplica a Seguridad</span>}
            </div>
          )}
        </div>
      </section>

      {/* Tabs */}
      <nav
        role="tablist"
        aria-label="Secciones de métricas"
        className="flex flex-wrap items-center gap-1 bg-white border border-gray-200 rounded-lg p-1 mb-4 w-fit"
      >
        {TABS.map((t) => {
          const active = t.key === activeTab
          return (
            <button
              key={t.key}
              role="tab"
              aria-selected={active}
              type="button"
              onClick={() => changeTab(t.key)}
              className={[
                'px-3.5 py-1.5 rounded-md text-sm font-medium transition-colors',
                active
                  ? 'bg-primary text-white shadow-sm'
                  : 'text-text-primary/70 hover:bg-gray-100 hover:text-text-primary',
              ].join(' ')}
            >
              {t.label}
            </button>
          )
        })}
      </nav>

      {/* Tab content */}
      {activeTab === 'usage' && (
        <TabUsage range={range} refreshKey={refreshKey} cohort={cohortParam} />
      )}
      {activeTab === 'wellbeing' && (
        <TabWellbeing range={range} refreshKey={refreshKey} cohort={cohortParam} />
      )}
      {activeTab === 'technical' && (
        <TabTechnical range={range} refreshKey={refreshKey} cohort={cohortParam} />
      )}
      {activeTab === 'safety' && (
        <TabSafety range={range} refreshKey={refreshKey} selectedCohort={cohortParam} />
      )}
      {activeTab === 'study' && (
        <TabStudy range={range} refreshKey={refreshKey} cohort={cohortParam} />
      )}
    </div>
  )
}
