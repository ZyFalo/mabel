import { useMemo } from 'react'
import { Info } from 'lucide-react'
import InfoHint from '../InfoHint'
import PanelVacio from '../PanelVacio'
import BarChartWrapper from '../charts/BarChartWrapper'
import { CHART_COLORS } from '../charts/chartTheme'
import { conDecimales } from '../../../utils/formatoDeNumeros'
import { DateRange } from './tipos'
import ChartCard from './ChartCard'
import { useTabFetch } from './useTabFetch'
import EstadoDeLaPestana from './EstadoDeLaPestana'
import SectionHeading from './SectionHeading'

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

export default function TabWellbeing({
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
