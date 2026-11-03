/**
 * El Resumen del panel y las métricas (`/admin/dashboard`, `/admin/metrics/*`).
 *
 * Los CSV de las métricas van por `exportaciones.ts`.
 */
import apiClient from '../client'
import type { ResumenDelPanel } from '../tipos'

/** El CSV de las métricas de la pestaña que se mira, con el rango y el grupo de la pantalla. */
export const RUTA_DEL_CSV_DE_METRICAS = '/admin/metrics/export.csv'

/** El Resumen: las cifras de hoy, las series y los últimos eventos. Solo administración. */
export async function leerResumenDelPanel(): Promise<ResumenDelPanel> {
  const res = await apiClient.get<ResumenDelPanel>('/admin/dashboard')
  return res.data
}
