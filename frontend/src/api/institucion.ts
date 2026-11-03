/** Lo que la institución publica sin sesión: hoy, los dominios de correo que acepta. */
import apiClient from './client'
import type { InstitucionPublica } from './tipos'

/** `GET /system-config/institution`: pública, no necesita sesión ni toca la base de datos. */
export async function leerInstitucion(): Promise<InstitucionPublica> {
  const res = await apiClient.get<InstitucionPublica>('/system-config/institution')
  return res.data
}
