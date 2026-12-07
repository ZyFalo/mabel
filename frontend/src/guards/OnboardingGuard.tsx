import { useEffect } from 'react'
import { Navigate, Outlet, useLocation, useOutletContext } from 'react-router-dom'
import { READ_REQUEST_TIMEOUT_SECONDS } from '../constants/llmWait'
import { useReintentoSinRed } from '../hooks/useReintentoSinRed'
import { usePreferencesStore } from '../stores/preferencesStore'

export default function OnboardingGuard() {
  // Forward parent layout context (e.g. StudentLayout `openCrisis`) so
  // deeper page components can still consume it.
  const parentContext = useOutletContext()
  const { hasPreferences, offlineReread, loading, loadPreferences } = usePreferencesStore()
  const location = useLocation()

  useEffect(() => {
    loadPreferences()
  }, [loadPreferences])

  // Sin red no se sabe si falta la configuración inicial (ver `offlineReread`): se deja entrar a
  // releer el historial y se vuelve a preguntar en cuanto hay red, con un tope por petición.
  useReintentoSinRed(offlineReread, () => loadPreferences(READ_REQUEST_TIMEOUT_SECONDS * 1000))

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  if (!hasPreferences && !offlineReread && location.pathname !== '/onboarding') {
    return <Navigate to="/onboarding" replace />
  }

  return <Outlet context={parentContext} />
}
