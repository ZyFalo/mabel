/**
 * Los listados paginados del panel (cuentas, reportes, eventos de seguridad, bitácora).
 *
 * Los cuatro se piden igual —una ruta, los filtros como parámetros— y los lee un solo hook,
 * `useListadoAdmin`, que recibe la ruta de la página. Por eso esta función es genérica y no
 * hay una por listado: cada página le pasa el tipo generado de su respuesta
 * (`ListadoDeUsuarios`, `ListadoDeReportes`…).
 */
import apiClient from '../client'

/** `GET {ruta}` con los filtros como parámetros de consulta. */
export async function leerListado<T>(
  ruta: string,
  parametros: Record<string, string | number>,
): Promise<T> {
  const res = await apiClient.get<T>(ruta, { params: parametros })
  return res.data
}
