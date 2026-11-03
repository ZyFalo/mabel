/**
 * Las conversaciones del estudiante (`/sessions`).
 *
 * Cada función hace una petición con el `apiClient` y devuelve los datos con el
 * tipo del contrato (`tipos.ts`). Las rutas, los parámetros y las cabeceras son
 * los de siempre; quien llama decide qué hace con un error. El mensaje y el saludo
 * son streams y no están aquí: ver `eventosDelChat.ts` y `saludo.ts`.
 */
import apiClient from './client'
import type {
  CheckinDeSesion,
  DatosDeSesionNueva,
  MensajeGuardado,
  SesionConDetalle,
  SesionCreada,
  SesionEnLista,
  ValoracionDeSesion,
} from './tipos'

/** Las conversaciones del estudiante, en el orden en que las manda el servidor. */
export async function listarSesiones(): Promise<SesionEnLista[]> {
  const res = await apiClient.get<SesionEnLista[]>('/sessions')
  return res.data
}

/** Crea una conversación; con `checkin_payload` nace con el check-in hecho, en una sola transacción. */
export async function crearSesion(datos: DatosDeSesionNueva): Promise<SesionCreada> {
  const res = await apiClient.post<SesionCreada>('/sessions', datos)
  return res.data
}

/**
 * Una conversación con su check-in. Con `plazoMs`, la petición lleva ese tope; sin él, el de
 * siempre. El id va codificado para la ruta: los de verdad son UUID y no cambian.
 */
export async function leerSesion(sesionId: string, plazoMs?: number): Promise<SesionConDetalle> {
  const ruta = `/sessions/${encodeURIComponent(sesionId)}`
  const res =
    plazoMs === undefined
      ? await apiClient.get<SesionConDetalle>(ruta)
      : await apiClient.get<SesionConDetalle>(ruta, { timeout: plazoMs })
  return res.data
}

/** Los mensajes guardados de una conversación; vacíos si el estudiante no guarda historial. */
export async function leerMensajes(sesionId: string, plazoMs: number): Promise<MensajeGuardado[]> {
  const res = await apiClient.get<MensajeGuardado[]>(`/sessions/${sesionId}/messages`, {
    timeout: plazoMs,
  })
  return res.data
}

/** Pone nombre a una conversación. */
export async function renombrarSesion(sesionId: string, titulo: string): Promise<void> {
  await apiClient.patch(`/sessions/${sesionId}`, { topic_hint: titulo })
}

/** Da por terminada una conversación. */
export async function terminarSesion(sesionId: string): Promise<void> {
  await apiClient.patch(`/sessions/${sesionId}`, { action: 'end' })
}

/** Guarda el check-in de una conversación que nació sin él. */
export async function guardarCheckin(sesionId: string, checkin: CheckinDeSesion): Promise<void> {
  await apiClient.patch(`/sessions/${sesionId}`, { checkin_payload: checkin })
}

/** Quita una conversación de la barra lateral; el servidor la conserva. */
export async function ocultarSesion(sesionId: string): Promise<void> {
  await apiClient.patch(`/sessions/${sesionId}/hide`)
}

/** Borra una conversación y sus mensajes, para siempre. */
export async function eliminarSesion(sesionId: string): Promise<void> {
  await apiClient.delete(`/sessions/${sesionId}`)
}

/** La valoración de una conversación; `null` si nunca se valoró. */
export async function leerValoracion(sesionId: string): Promise<ValoracionDeSesion | null> {
  const res = await apiClient.get<ValoracionDeSesion | null>(`/sessions/${sesionId}/rating`)
  return res.data
}

/** Guarda la valoración de una conversación (de 1 a 5). */
export async function guardarValoracion(sesionId: string, valoracion: number): Promise<void> {
  await apiClient.put(`/sessions/${sesionId}/rating`, { rating: valoracion })
}
