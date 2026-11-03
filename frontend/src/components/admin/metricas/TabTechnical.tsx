import MetricCard from '../MetricCard'
import PanelVacio from '../PanelVacio'
import BarChartWrapper from '../charts/BarChartWrapper'
import MetricLineWithReference from '../charts/MetricLineWithReference'
import { CHART_COLORS } from '../charts/chartTheme'
import { conDecimales, porcentaje } from '../../../utils/formatoDeNumeros'
import { diaSinHora } from '../../../utils/formatoDeFechas'
import { REFERENCIA_DE_LATENCIA_MS, ejeDeLatencia } from '../../../utils/ejesDeGraficas'
import { DateRange } from './tipos'
import ChartCard from './ChartCard'
import { RUTA_DE_METRICAS_TECNICAS } from '../../../api/admin/metricas'
import type { MetricasTecnicas } from '../../../api/tipos'
import { useTabFetch } from './useTabFetch'
import EstadoDeLaPestana from './EstadoDeLaPestana'

export default function TabTechnical({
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
  const { data, loading, error } = useTabFetch<MetricasTecnicas>(
    RUTA_DE_METRICAS_TECNICAS,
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
              // El contrato admite `null` en un percentil (un día sin tiempos medidos); con un día
              // en la lista siempre hay alguno, pero si faltara se pinta «—» y no un 0 inventado.
              const tiles: Array<{
                label: string
                value: number | null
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
                    {t.value == null ? '—' : `${conDecimales(t.value / 1000, 2)} s`}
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
