import { useCallback, useEffect, useRef, useState } from 'react'
import { Navigate, Outlet, useNavigate, useOutletContext } from 'react-router-dom'
import { leerSituacionDelConsentimiento } from '../api/consentimiento'
import EsperandoRespuesta from '../components/ui/EsperandoRespuesta'
import { READ_REQUEST_TIMEOUT_SECONDS } from '../constants/llmWait'
import { useReintentoSinRed } from '../hooks/useReintentoSinRed'
import { useAuthStore } from '../stores/authStore'
import { sinRespuestaDelServidor } from '../utils/apiError'
import { hayHistorialGuardado, purgarCachesDeLaApi } from '../utils/sesionEnElDispositivo'

/**
 * Solo una respuesta del servidor decide si el consentimiento está vigente.
 *
 * Hasta el 2026-12-07, que la pregunta no tuviera respuesta contaba como «sin
 * consentimiento»: al abrir la aplicación instalada sin conexión, o durante un
 * despliegue (un 5xx), el estudiante caía en «necesitas aceptar el
 * consentimiento», aunque lo hubiera aceptado; y en una red que no contesta (un
 * portal cautivo, la señal débil del celular) la pregunta se quedaba colgada y
 * la pantalla, cargando para siempre.
 *
 * Ahora, sin respuesta (sin red, un 5xx, o 20 s sin contestar), si el navegador
 * guarda historial de la cuenta (`hayHistorialGuardado`: la lista y los
 * mensajes de alguna conversación, que el servidor solo entrega con un
 * consentimiento vigente) se deja entrar a releerlo; si no, se espera, con un
 * aviso a la vista. En los dos casos se vuelve a preguntar en cuanto hay red.
 * Un 4xx sí es una respuesta (una cuenta deshabilitada, una sesión que ya no
 * vale) y decide como antes. La primera pregunta no se corta a los 20 s: en una
 * red lenta pero viva contesta después, y manda lo que conteste, salvo que ya
 * haya en pantalla la respuesta de una pregunta posterior. Las que se repiten
 * llevan un tope, para que una colgada no detenga las siguientes.
 *
 * Cuando el servidor dice que el consentimiento no está vigente (no lo hay, se
 * revocó o hay una versión nueva por aceptar), se borran las cachés de la API:
 * sin un consentimiento vigente no se usa la aplicación, y sin borrarlas, la
 * próxima vez sin red dejarían releer el historial. Se vuelve a guardar en
 * cuanto se acepta y se abre.
 */
const OFFLINE = 'offline'
const WAITING = 'waiting'

export default function ConsentGuard() {
  // Forward whatever context the parent layout passes (e.g. StudentLayout's
  // `openCrisis`) so deeper children can still consume it via
  // `useOutletContext`. Without this, the intermediate <Outlet /> drops it.
  const parentContext = useOutletContext()
  // null mientras no hay respuesta ni se decidió esperar.
  const [status, setStatus] = useState<string | null>(null)
  const mounted = useRef(true)
  // Cada pregunta lleva un número al salir, y una respuesta solo se aplica si no hay en pantalla
  // la de una pregunta posterior: la primera no se corta y puede contestar tarde.
  const asked = useRef(0)
  const shownFrom = useRef(0)

  const logout = useAuthStore((s) => s.logout)
  const navigate = useNavigate()

  // Lo que respondió el servidor (un estado, o 'error' ante un 4xx), si es lo más reciente. Todo lo
  // que no sea 'ok' borra las cachés de la API: tampoco una cuenta deshabilitada relee sin red.
  const applyAnswer = useCallback((question: number, answer: string) => {
    if (question < shownFrom.current) return
    shownFrom.current = question
    if (answer !== 'ok') void purgarCachesDeLaApi()
    if (mounted.current) setStatus(answer)
  }, [])

  useEffect(() => {
    mounted.current = true
    // Sin respuesta del servidor: a releer si hay historial guardado; si no, a esperar. Solo
    // mientras nada se decidió: una respuesta que ya llegó manda.
    const decideWithoutAnswer = () =>
      void hayHistorialGuardado().then((canReread) => {
        if (mounted.current) setStatus((current) => current ?? (canReread ? OFFLINE : WAITING))
      })
    // A los 20 s sin respuesta se decide como sin respuesta, sin cortar la pregunta.
    const noAnswerTimer = window.setTimeout(
      decideWithoutAnswer,
      READ_REQUEST_TIMEOUT_SECONDS * 1000,
    )
    const question = ++asked.current
    leerSituacionDelConsentimiento()
      .then((consent) => applyAnswer(question, consent.status))
      .catch((err: unknown) =>
        sinRespuestaDelServidor(err) ? decideWithoutAnswer() : applyAnswer(question, 'error'),
      )
      .finally(() => window.clearTimeout(noAnswerTimer))
    return () => {
      mounted.current = false
      window.clearTimeout(noAnswerTimer)
    }
  }, [applyAnswer])

  // Al volver a preguntar, con tope (una colgada detendría las siguientes), una respuesta decide;
  // sin respuesta, sigue como estaba.
  const askAgain = useCallback(async () => {
    const question = ++asked.current
    try {
      const consent = await leerSituacionDelConsentimiento(READ_REQUEST_TIMEOUT_SECONDS * 1000)
      applyAnswer(question, consent.status)
    } catch (err: unknown) {
      if (!sinRespuestaDelServidor(err)) applyAnswer(question, 'error')
    }
  }, [applyAnswer])

  useReintentoSinRed(status === OFFLINE || status === WAITING, askAgain)

  if (status === null) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  if (status === WAITING) {
    return (
      <EsperandoRespuesta
        className="min-h-screen"
        texto="Aún no pudimos comprobar tu consentimiento. Lo seguimos intentando."
      >
        {/* La espera puede durar lo que una caída: que se pueda salir (un equipo compartido). */}
        <button
          type="button"
          onClick={() => {
            logout()
            navigate('/')
          }}
          style={{
            marginTop: 'var(--space-2)',
            color: 'var(--ink-700)',
            fontSize: 'var(--text-sm)',
            textDecoration: 'underline',
          }}
        >
          Cerrar sesión
        </button>
      </EsperandoRespuesta>
    )
  }

  if (status !== 'ok' && status !== OFFLINE) {
    return <Navigate to="/consent-required" replace />
  }

  return <Outlet context={parentContext} />
}
