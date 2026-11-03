/**
 * Las descargas CSV del panel.
 *
 * Cuatro rutas devuelven un archivo y no un JSON (`/admin/reports/export.csv`,
 * `/admin/safety-events/export.csv`, `/admin/metrics/export.csv` y `/admin/logs/export.csv`),
 * así que OpenAPI no declara su respuesta. El botón de exportar las pide por la ruta que
 * le pasa cada página.
 */
import apiClient from '../client'

/** El CSV de una ruta de exportación, como archivo, con los filtros de la pantalla. */
export async function descargarCsv(
  ruta: string,
  parametros: Record<string, string | number | boolean> | undefined,
): Promise<Blob> {
  const res = await apiClient.get<Blob>(ruta, { params: parametros, responseType: 'blob' })
  return res.data
}
