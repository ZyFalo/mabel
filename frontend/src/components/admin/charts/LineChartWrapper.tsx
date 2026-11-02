import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import PanelVacio from '../PanelVacio'
import { hasPlottableValues } from './chartData'
import { anchoDelEje, formatoDeMiles, sonEnteros } from '../../../utils/ejesDeGraficas'
import {
  AXIS_TICK_STYLE,
  CHART_AXIS_STROKE,
  CHART_GRID_STROKE,
  CHART_PALETTE,
  TOOLTIP_CONTENT_STYLE,
  TOOLTIP_ITEM_STYLE,
  TOOLTIP_LABEL_STYLE,
  formatDateTick,
} from './chartTheme'

export interface LineSpec {
  key: string
  label?: string
  color?: string
}

interface LineChartWrapperProps {
  data: Array<{ date: string; [k: string]: unknown }>
  lines: LineSpec[]
  yLabel?: string
  referenceLine?: number
  referenceLabel?: string
  height?: number
  /** Disable XAxis date formatting if `dateKey` is not a date string. */
  xKey?: string
  formatY?: (v: number) => string
  /**
   * Las marcas del eje vertical, si las elige quien llama: el tiempo de
   * respuesta las pide a `ejeDeSegundos` para que no se repitan (DEF-10).
   */
  marcas?: number[]
}

export default function LineChartWrapper({
  data,
  lines,
  yLabel,
  referenceLine,
  referenceLabel,
  height = 260,
  xKey = 'date',
  formatY,
  marcas,
}: LineChartWrapperProps) {
  // Ojo: no basta con `data.length === 0`. Si las filas existen pero
  // ninguna trae un valor numérico bajo las claves de `lines` (típico
  // desalineamiento de nombres con el backend), Recharts pinta ejes y
  // rejilla sin ninguna serie: el gráfico se lee como «sin actividad»
  // cuando en realidad está roto. Ver `hasPlottableValues`.
  const seriesKeys = lines.map((l) => l.key)
  if (!hasPlottableValues(data, seriesKeys)) {
    // Una red de seguridad: quien llama ya comprueba si hay datos y explica
    // con sus palabras por qué no los hay. Si aun así llega aquí, el hueco es
    // el común (⑬, `PanelVacio`), no un aviso propio que no dice por qué.
    return <PanelVacio altura={height}>No hay datos que dibujar en estas fechas.</PanelVacio>
  }

  // Una serie que cuenta personas o eventos no marca decimales en su eje
  // («2,25 usuarios»); los números grandes llevan separador de miles; y el
  // eje mide lo que su marca más larga necesita, con sitio para su etiqueta.
  const escribir = formatY ?? formatoDeMiles
  const maximo = data.reduce((m, fila) => {
    for (const clave of seriesKeys) {
      const v = fila[clave]
      if (typeof v === 'number' && Number.isFinite(v)) m = Math.max(m, v)
    }
    return m
  }, 0)
  const anchoEje = anchoDelEje(
    (marcas ?? [maximo * 1.25]).map((v) => escribir(Math.round(v))),
    !!yLabel,
  )

  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 8, right: 16, left: yLabel ? 8 : 0, bottom: 4 }}>
        <CartesianGrid stroke={CHART_GRID_STROKE} strokeDasharray="3 4" vertical={false} />
        <XAxis
          dataKey={xKey}
          tick={AXIS_TICK_STYLE}
          tickLine={false}
          axisLine={{ stroke: CHART_AXIS_STROKE, strokeOpacity: 0.4 }}
          tickFormatter={xKey === 'date' ? formatDateTick : undefined}
          minTickGap={24}
        />
        <YAxis
          tick={AXIS_TICK_STYLE}
          tickLine={false}
          axisLine={false}
          width={anchoEje}
          allowDecimals={!sonEnteros(data, seriesKeys)}
          ticks={marcas}
          domain={marcas ? [0, marcas[marcas.length - 1]] : undefined}
          label={
            yLabel
              ? {
                  value: yLabel,
                  angle: -90,
                  position: 'insideLeft',
                  fontSize: 10,
                  fill: '#64748B',
                  offset: 0,
                }
              : undefined
          }
          tickFormatter={escribir}
        />
        <Tooltip
          contentStyle={TOOLTIP_CONTENT_STYLE}
          labelStyle={TOOLTIP_LABEL_STYLE}
          itemStyle={TOOLTIP_ITEM_STYLE}
          labelFormatter={
            xKey === 'date'
              ? (label: unknown) => formatDateTick(label as string | number)
              : undefined
          }
        />
        {lines.length > 1 && (
          <Legend wrapperStyle={{ fontSize: 11, paddingTop: 8 }} iconType="circle" iconSize={8} />
        )}
        {referenceLine !== undefined && (
          <ReferenceLine
            y={referenceLine}
            stroke="#DC2626"
            strokeDasharray="4 4"
            strokeOpacity={0.7}
            // La etiqueta, dentro del dibujo y encima de la línea: a su derecha
            // quedaba fuera, y el margen de 16 px la cortaba en «20».
            label={
              referenceLabel
                ? {
                    value: referenceLabel,
                    position: 'insideTopRight',
                    fill: '#DC2626',
                    fontSize: 10,
                    fontWeight: 600,
                  }
                : undefined
            }
          />
        )}
        {lines.map((line, idx) => {
          // When there is only a single data point Recharts cannot draw a
          // line (needs >= 2 points). The default small dot (r=2.5) is
          // often invisible against the grid. Force a larger filled marker
          // so the value still surfaces visually instead of looking like
          // an empty chart.
          const singlePoint = data.length === 1
          const color = line.color ?? CHART_PALETTE[idx % CHART_PALETTE.length]
          return (
            <Line
              key={line.key}
              type="monotone"
              dataKey={line.key}
              name={line.label ?? line.key}
              stroke={color}
              strokeWidth={2}
              dot={
                singlePoint
                  ? { r: 6, fill: color, stroke: '#FFFFFF', strokeWidth: 2 }
                  : { r: 2.5, strokeWidth: 0 }
              }
              activeDot={{ r: 5, strokeWidth: 2, stroke: '#FFFFFF' }}
              isAnimationActive={false}
            />
          )
        })}
      </LineChart>
    </ResponsiveContainer>
  )
}
