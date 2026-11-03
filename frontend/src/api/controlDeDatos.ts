/**
 * El control del estudiante sobre sus datos: historial, conversaciones, exportación y baja.
 *
 * Es lo que la Ley 1581 llama derechos ARCO. Ocultar o borrar *una* conversación está en
 * `sesiones.ts`.
 */
import apiClient from './client'
import type { HistorialApagado, MensajesBorrados } from './tipos'

/** Vuelve a guardar el historial de las conversaciones nuevas. */
export async function reactivarElHistorial(): Promise<void> {
  await apiClient.post('/users/me/history/toggle-on')
}

/** Deja de guardar el historial; según el consentimiento, oculta o borra lo que había. */
export async function apagarElHistorial(): Promise<HistorialApagado> {
  const res = await apiClient.post<HistorialApagado>('/users/me/history/toggle-off')
  return res.data
}

/** Borra todas las conversaciones. `confirmacion` es la palabra que la persona escribió. */
export async function borrarTodasLasConversaciones(
  confirmacion: string,
): Promise<MensajesBorrados> {
  const res = await apiClient.delete<MensajesBorrados>('/users/me/messages', {
    data: { confirmation: confirmacion },
  })
  return res.data
}

/** Da de baja la cuenta y todo lo suyo. `confirmacion` es la palabra que la persona escribió. */
export async function eliminarCuenta(confirmacion: string): Promise<void> {
  await apiClient.delete('/users/me', { data: { confirmation: confirmacion } })
}

/**
 * Lo que el servidor guarda de la persona, como se le enseña. Sin contrato: la ruta
 * responde un JSON o un CSV según `format`, y OpenAPI no declara ninguna de las dos formas.
 */
export interface DatosExportados {
  account: Record<string, unknown>
  consent: Record<string, unknown> | null
  preferences: Record<string, unknown> | null
  usage_stats: { total_sessions: number; total_messages: number; total_reports: number }
}

/** «Ver mis datos»: la exportación en JSON. */
export async function exportarMisDatos(): Promise<DatosExportados> {
  const res = await apiClient.get<DatosExportados>('/users/me/export', {
    params: { format: 'json' },
  })
  return res.data
}

/** «Descargar»: la exportación en CSV, como archivo. */
export async function exportarMisDatosEnCsv(): Promise<Blob> {
  const res = await apiClient.get<Blob>('/users/me/export', {
    params: { format: 'csv' },
    responseType: 'blob',
  })
  return res.data
}
