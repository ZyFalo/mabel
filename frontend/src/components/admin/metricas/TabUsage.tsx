import FranjaDeCifras from '../FranjaDeCifras'
import BarChartWrapper from '../charts/BarChartWrapper'
import LineChartWrapper from '../charts/LineChartWrapper'
import { CHART_COLORS } from '../charts/chartTheme'
import { conDecimales } from '../../../utils/formatoDeNumeros'
import { DateRange } from './tipos'
import ChartCard from './ChartCard'
import { useTabFetch } from './useTabFetch'
import EstadoDeLaPestana from './EstadoDeLaPestana'

interface UsageResponse {
  active_users_per_day: Array<{ date: string; count: number }>
  sessions_per_user_distribution: Array<{ bucket: string; count: number }>
  avg_messages_per_session: number | null
  avg_session_duration_minutes: number | null
}

export default function TabUsage({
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
