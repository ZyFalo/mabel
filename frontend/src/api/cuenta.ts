/**
 * La cuenta del estudiante: entrar, registrarse, recuperar y cambiar la contraseña, y el nombre.
 *
 * Las rutas de `/auth` que se llaman sin sesión (`login`, `register`, `forgot-password`,
 * `reset-password`) las lista `client.ts`: un 401 ahí es «credenciales inválidas», no
 * «sesión caducada».
 */
import apiClient from './client'
import type {
  ComprobacionDelEnlace,
  ContrasenaCambiada,
  DatosDeInicioDeSesion,
  DatosDeRegistro,
  SesionIniciada,
  UsuarioDeLaSesion,
} from './tipos'

/** Entra con correo y contraseña; devuelve el token y la cuenta. */
export async function iniciarSesion(datos: DatosDeInicioDeSesion): Promise<SesionIniciada> {
  const res = await apiClient.post<SesionIniciada>('/auth/login', datos)
  return res.data
}

/** Crea una cuenta de estudiante. */
export async function registrarCuenta(datos: DatosDeRegistro): Promise<void> {
  await apiClient.post('/auth/register', datos)
}

/** Pide el enlace para elegir una contraseña nueva; `plazoMs` es el tope de la petición. */
export async function pedirEnlaceDeRecuperacion(email: string, plazoMs?: number): Promise<void> {
  if (plazoMs === undefined) await apiClient.post('/auth/forgot-password', { email })
  else await apiClient.post('/auth/forgot-password', { email }, { timeout: plazoMs })
}

/** Si el enlace de recuperación sirve todavía. */
export async function comprobarEnlaceDeRecuperacion(token: string): Promise<ComprobacionDelEnlace> {
  const res = await apiClient.get<ComprobacionDelEnlace>(`/auth/reset-password/${token}`)
  return res.data
}

/** Elige la contraseña nueva con el token del enlace. */
export async function restablecerContrasena(token: string, nuevaContrasena: string): Promise<void> {
  await apiClient.post('/auth/reset-password', { token, new_password: nuevaContrasena })
}

/**
 * Cambia la contraseña. Cierra todas las sesiones de la cuenta y devuelve el token nuevo
 * para este dispositivo.
 */
export async function cambiarContrasena(
  actual: string,
  nueva: string,
  plazoMs: number,
): Promise<ContrasenaCambiada> {
  const res = await apiClient.put<ContrasenaCambiada>(
    '/auth/change-password',
    { current_password: actual, new_password: nueva },
    { timeout: plazoMs },
  )
  return res.data
}

/** Cambia el nombre que Mabel usa para llamar al estudiante. */
export async function cambiarNombre(nombre: string): Promise<UsuarioDeLaSesion> {
  const res = await apiClient.patch<UsuarioDeLaSesion>('/users/me', { display_name: nombre })
  return res.data
}
