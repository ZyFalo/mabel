import { useCallback, useEffect, useRef, useState } from 'react'
import { Navigate, Outlet, useOutletContext } from 'react-router-dom'
import { leerSituacionDelConsentimiento } from '../api/consentimiento'
import { READ_REQUEST_TIMEOUT_SECONDS } from '../constants/llmWait'
import { useReintentoSinRed } from '../hooks/useReintentoSinRed'
import { esFalloDeRed } from '../utils/apiError'
import { hayHistorialGuardado, purgarCachesDeLaApi } from '../utils/sesionEnElDispositivo'

/**
 * Sin red no se puede preguntar por el consentimiento. Hasta el 2026-12-07 eso
 * contaba como «sin consentimiento»: al abrir la aplicación instalada sin
 * conexión, el estudiante caía en «necesitas aceptar el consentimiento»
 * mientras el aviso de abajo le decía que podía revisar su historial.
 *
 * Ahora, si la petición no llegó y el navegador guarda historial de la cuenta
 * (`hayHistorialGuardado`: la lista y los mensajes de alguna conversación, que
 * el servidor solo entrega con un consentimiento vigente), se deja entrar a
 * releerlo y se vuelve a preguntar en cuanto hay red, con un tope por petición
 * (una colgada detendría los reintentos). Al volver a preguntar solo decide una
 * respuesta del servidor:
 * sin red, con el tope agotado o con un error del servidor (un despliegue, por
 * ejemplo) se sigue releyendo. Sin ese historial, o ante cualquier otro error
 * en la primera pregunta, se decide como siempre.
 *
 * Cuando el servidor dice que el consentimiento no está vigente (no lo hay, se
 * revocó o hay una versión nueva por aceptar), se borran las cachés de la API:
 * sin un consentimiento vigente no se usa la aplicación, y sin borrarlas, la
 * próxima vez sin red dejarían releer el historial. Se vuelve a guardar en
 * cuanto se acepta y se abre.
 */
const OFFLINE = 'offline'

export default function ConsentGuard() {
  // Forward whatever context the parent layout passes (e.g. StudentLayout's
  // `openCrisis`) so deeper children can still consume it via
  // `useOutletContext`. Without this, the intermediate <Outlet /> drops it.
  const parentContext = useOutletContext()
  const [status, setStatus] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const mounted = useRef(true)

  const checkConsent = useCallback(async (isRetry: boolean) => {
    try {
      const consent = await leerSituacionDelConsentimiento(
        isRetry ? READ_REQUEST_TIMEOUT_SECONDS * 1000 : undefined,
      )
      if (consent.status !== 'ok') void purgarCachesDeLaApi()
      if (mounted.current) setStatus(consent.status)
    } catch (err: unknown) {
      if (isRetry) return
      const canReread = esFalloDeRed(err) && (await hayHistorialGuardado())
      if (mounted.current) setStatus(canReread ? OFFLINE : 'error')
    } finally {
      if (mounted.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    void checkConsent(false)
    return () => {
      mounted.current = false
    }
  }, [checkConsent])

  useReintentoSinRed(status === OFFLINE, () => checkConsent(true))

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  if (status !== 'ok' && status !== OFFLINE) {
    return <Navigate to="/consent-required" replace />
  }

  return <Outlet context={parentContext} />
}
