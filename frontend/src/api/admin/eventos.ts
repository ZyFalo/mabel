/**
 * La cola de eventos de seguridad (`/admin/safety-events`), que ven administración y
 * revisión clínica.
 *
 * El listado paginado de la cola va por `listados.ts`.
 */
import apiClient from '../client'
import type { EstadoAlQuePasaUnEvento, EventoDelPanel } from '../tipos'

/** El listado paginado de la cola de crisis, que pide `useListadoAdmin`. */
export const RUTA_DE_EVENTOS = '/admin/safety-events'

/** El CSV de la cola de crisis, con los filtros de la pantalla. */
export const RUTA_DEL_CSV_DE_EVENTOS = '/admin/safety-events/export.csv'

/** Cuántos eventos siguen sin revisar. Es lo que pide revisión clínica para la píldora del menú. */
export async function contarEventosSinRevisar(): Promise<{ count: number }> {
  const res = await apiClient.get<{ count: number }>(`${RUTA_DE_EVENTOS}/pending-count`)
  return res.data
}

/** Marca un evento como revisado o resuelto, con la nota de quien lo revisa. Devuelve el evento ya cambiado. */
export async function cambiarEstadoDeEvento(
  eventoId: string,
  estado: EstadoAlQuePasaUnEvento,
  notas: string | undefined,
): Promise<EventoDelPanel> {
  const res = await apiClient.patch<EventoDelPanel>(`${RUTA_DE_EVENTOS}/${eventoId}`, {
    status: estado,
    notes: notas,
  })
  return res.data
}
