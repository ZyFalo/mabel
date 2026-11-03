import { Info } from 'lucide-react'
import MetricCard from '../MetricCard'
import PanelVacio from '../PanelVacio'
import DonutChartWrapper from '../charts/DonutChartWrapper'
import LineChartWrapper from '../charts/LineChartWrapper'
import { CHART_COLORS } from '../charts/chartTheme'
import { porcentaje } from '../../../utils/formatoDeNumeros'
import { EVENT_TYPE_LABEL_COMPACT } from '../../../constants/eventTypes'
import { DateRange } from './tipos'
import ChartCard from './ChartCard'
import { useTabFetch } from './useTabFetch'
import EstadoDeLaPestana from './EstadoDeLaPestana'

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

export default function TabSafety({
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
