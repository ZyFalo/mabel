/**
 * Los reportes que el estudiante hace de un mensaje de Mabel (`/messages/{id}/reports`).
 *
 * La cola de reportes del panel está en `admin/reportes.ts`.
 */
import apiClient from './client'
import type { ComprobacionDeReporte, DatosDeReporte } from './tipos'

/** Reporta un mensaje. Si ya lo había reportado, el servidor responde 409 y quien llama lo trata. */
export async function reportarMensaje(mensajeId: string, datos: DatosDeReporte): Promise<void> {
  await apiClient.post(`/messages/${mensajeId}/reports`, datos)
}

/** Si el estudiante ya reportó este mensaje. */
export async function consultarReporte(mensajeId: string): Promise<ComprobacionDeReporte> {
  const res = await apiClient.get<ComprobacionDeReporte>(`/messages/${mensajeId}/reports/check`)
  return res.data
}
