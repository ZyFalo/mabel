/** Las preferencias del estudiante (`/preferences`). */
import apiClient from './client'
import type { CambioDePreferencias, Preferencias } from './tipos'

/** Las preferencias de la cuenta; el servidor responde 404 mientras no se hayan guardado. */
export async function leerPreferencias(): Promise<Preferencias> {
  const res = await apiClient.get<Preferencias>('/preferences/me')
  return res.data
}

/** Guarda un cambio y devuelve las preferencias como quedaron. */
export async function guardarPreferencias(cambio: CambioDePreferencias): Promise<Preferencias> {
  const res = await apiClient.put<Preferencias>('/preferences', cambio)
  return res.data
}
