import { useEffect, useState } from 'react'
import { leerMetricas } from '../../../api/admin/metricas'
import { formatApiError } from '../../../utils/apiError'
import { DateRange } from './tipos'

/**
 * Hueco dentro de una tarjeta cuando ese gráfico concreto no tiene nada
 * que dibujar. Todos decían «Sin datos suficientes», que suena a que el
 * dato existe pero no llega al mínimo. Casi siempre la causa real es que
 * esa pregunta es opcional y nadie la respondió, y eso hay que decirlo.
 */
export function useTabFetch<T>(
  endpoint: string,
  range: DateRange,
  refreshKey: number,
  cohort: string,
) {
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    const params: Record<string, string> = { from: range.from, to: range.to }
    if (cohort.trim()) params.cohort = cohort.trim()
    leerMetricas<T>(endpoint, params)
      .then((metricas) => {
        if (!cancelled) setData(metricas)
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
