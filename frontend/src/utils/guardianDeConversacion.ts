import type { NavigateFunction } from 'react-router-dom'
import type { Toast } from '../stores/toastStore'
import { estadoDeError } from './apiError'

/**
 * Qué hacer cuando una conversación no se puede abrir: un enlace viejo, una
 * conversación borrada, la de otra persona o un identificador mal escrito.
 *
 * Hasta el 2026-10-17 cada pantalla lo resolvía a su manera (DEF-14): el chat
 * volvía a Inicio sin decir nada, el modo voz se quedaba en su pantalla con
 * «No se pudo cargar la sesión», y el cierre se quedaba también y decía
 * «Gracias por conversar conmigo» ante un id ajeno. Ahora el chat, el modo voz,
 * el cierre y el detalle de una conversación terminada usan este guardián:
 * avisan y llevan a Inicio. El detalle mostraba «Acceso denegado» con cualquier
 * fallo, también un corte de red, hasta el 2026-12-02 (el Manual de Usuario,
 * §6.8, promete el aviso y la vuelta a Inicio).
 *
 * El servidor responde 404 si no existe, 403 si es de otra persona y 422 si
 * el identificador no es un UUID. Al estudiante las tres le dicen lo mismo,
 * y a propósito: distinguir «no existe» de «es de otra persona» le contaría a
 * quien pruebe enlaces que esa conversación existe.
 */
export const AVISO_CONVERSACION_NO_ENCONTRADA = 'No encontramos esa conversación'
export const AVISO_CONVERSACION_SIN_CONEXION =
  'No pudimos abrir esa conversación. Revisa tu conexión e inténtalo de nuevo.'

/**
 * El aviso que toca, o `null` cuando otro ya lo da: con un 401 la sesión
 * caducó y aparece «Sesión expirada»; con el 403 del consentimiento, el
 * cliente lleva a aceptarlo (`api/client.ts`, `atenderErrorDeSesion`).
 */
export function avisoDeConversacionInaccesible(err: unknown): string | null {
  const estado = estadoDeError(err)
  if (estado === 401) return null
  const detalle = (err as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail
  const delConsentimiento =
    typeof detalle === 'object' && detalle !== null && 'consent_status' in detalle
  if (estado === 403 && delConsentimiento) return null
  if (estado === 403 || estado === 404 || estado === 422) return AVISO_CONVERSACION_NO_ENCONTRADA
  return AVISO_CONVERSACION_SIN_CONEXION
}

/** Avisa y lleva a Inicio, salvo que el error ya lo atienda otro. */
export function salirDeUnaConversacionInaccesible(
  err: unknown,
  navigate: NavigateFunction,
  addToast: (toast: Omit<Toast, 'id'>) => void,
): void {
  const aviso = avisoDeConversacionInaccesible(err)
  if (aviso === null) return
  addToast({ type: 'error', message: aviso })
  navigate('/home', { replace: true })
}
