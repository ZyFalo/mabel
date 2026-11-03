/**
 * La cola de reportes del panel (`/admin/reports`).
 *
 * El listado paginado de la página va por `listados.ts`; aquí, la página suelta que piden
 * las tarjetas de arriba y el cambio de estado. Los reportes que hace el estudiante están
 * en `reportes.ts`.
 */
import apiClient from '../client'
import type {
  EstadoAlQuePasaUnReporte,
  EstadoDeReporte,
  ListadoDeReportes,
  ReporteDelPanel,
} from '../tipos'

/** El listado paginado de reportes, que pide `useListadoAdmin`. */
export const RUTA_DE_REPORTES = '/admin/reports'

/** El CSV de reportes, con los filtros de la pantalla. */
export const RUTA_DEL_CSV_DE_REPORTES = '/admin/reports/export.csv'

/** Una página de reportes, con los parámetros que pida quien llama (estado, página, tamaño). */
export async function leerPaginaDeReportes(parametros: {
  status?: EstadoDeReporte
  page: number
  page_size: number
}): Promise<ListadoDeReportes> {
  const res = await apiClient.get<ListadoDeReportes>(RUTA_DE_REPORTES, { params: parametros })
  return res.data
}

/** Pasa un reporte a otro estado, con la nota de quien lo revisa. Devuelve el reporte ya cambiado. */
export async function cambiarEstadoDeReporte(
  reporteId: string,
  estado: EstadoAlQuePasaUnReporte,
  notas: string | undefined,
): Promise<ReporteDelPanel> {
  const res = await apiClient.patch<ReporteDelPanel>(`/admin/reports/${reporteId}`, {
    status: estado,
    notes: notas,
  })
  return res.data
}
