/**
 * El Resumen del panel y las métricas (`/admin/dashboard`, `/admin/metrics/*`).
 *
 * Los CSV de las métricas van por `exportaciones.ts`.
 */
import apiClient from '../client'
import type { ResumenDelPanel } from '../tipos'

/** Las cuatro pestañas de Métricas. Cada una responde con su tipo del contrato (`MetricasDe…`). */
export const RUTA_DE_METRICAS_DE_USO = '/admin/metrics/usage'
export const RUTA_DE_METRICAS_DE_BIENESTAR = '/admin/metrics/wellbeing'
export const RUTA_DE_METRICAS_TECNICAS = '/admin/metrics/technical'
export const RUTA_DE_METRICAS_DE_SEGURIDAD = '/admin/metrics/safety'

/** El CSV de las métricas de la pestaña que se mira, con el rango y el grupo de la pantalla. */
export const RUTA_DEL_CSV_DE_METRICAS = '/admin/metrics/export.csv'

/**
 * Las métricas de una pestaña, en el rango de fechas y, si lo hay, del grupo. Las cuatro se
 * piden igual y las lee un solo hook (`useTabFetch`); cada pestaña le pasa su ruta y el tipo
 * generado de su respuesta.
 */
export async function leerMetricas<T>(
  ruta: string,
  parametros: Record<string, string>,
): Promise<T> {
  const res = await apiClient.get<T>(ruta, { params: parametros })
  return res.data
}

/** El Resumen: las cifras de hoy, las series y los últimos eventos. Solo administración. */
export async function leerResumenDelPanel(): Promise<ResumenDelPanel> {
  const res = await apiClient.get<ResumenDelPanel>('/admin/dashboard')
  return res.data
}
