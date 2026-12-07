import { useEffect } from 'react'
import { Navigate, Outlet, useLocation, useOutletContext } from 'react-router-dom'
import EsperandoRespuesta from '../components/ui/EsperandoRespuesta'
import { READ_REQUEST_TIMEOUT_SECONDS } from '../constants/llmWait'
import { useReintentoSinRed } from '../hooks/useReintentoSinRed'
import { usePreferencesStore } from '../stores/preferencesStore'

export default function OnboardingGuard() {
  // Forward parent layout context (e.g. StudentLayout `openCrisis`) so
  // deeper page components can still consume it.
  const parentContext = useOutletContext()
  const { hasPreferences, offlineReread, waitingForServer, loading, loadPreferences } =
    usePreferencesStore()
  const location = useLocation()

  // Sin cortar: a los 20 s sin respuesta el almacén decide como sin respuesta (ver `loadPreferences`).
  useEffect(() => {
    loadPreferences()
  }, [loadPreferences])

  // Sin respuesta no se sabe si falta la configuración inicial: solo un 404 manda a ella (2026-12-07).
  // Con historial guardado se deja entrar a releerlo (`offlineReread`); sin él, se espera
  // (`waitingForServer`). Y se vuelve a preguntar en cuanto hay red.
  useReintentoSinRed(offlineReread || waitingForServer, () =>
    loadPreferences(READ_REQUEST_TIMEOUT_SECONDS * 1000),
  )

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  if (waitingForServer) {
    return (
      <EsperandoRespuesta
        className="h-full"
        texto="Aún no pudimos cargar tus preferencias. Lo seguimos intentando."
      />
    )
  }

  if (!hasPreferences && !offlineReread && location.pathname !== '/onboarding') {
    return <Navigate to="/onboarding" replace />
  }

  return <Outlet context={parentContext} />
}
