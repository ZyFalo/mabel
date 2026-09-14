import { create } from 'zustand'
import apiClient from '../api/client'
import { useAuthStore } from './authStore'

interface AdminState {
  pendingReports: number
  activeSafetyEvents: number
  polling: boolean
  intervalId: number | null
  // Mobile drawer (responsive 2026-05-23): el sidebar fijo de 220px no
  // cabe en mobile. En <768px se vuelve un drawer overlay controlado
  // por este flag. El hamburger del AdminHeader lo toggle.
  mobileNavOpen: boolean
  toggleMobileNav: () => void
  closeMobileNav: () => void
  fetchOnce: () => Promise<void>
  startPolling: () => void
  stopPolling: () => void
}

const POLL_INTERVAL_MS = 60000

export const useAdminStore = create<AdminState>((set, get) => ({
  pendingReports: 0,
  activeSafetyEvents: 0,
  polling: false,
  intervalId: null,
  mobileNavOpen: false,
  toggleMobileNav: () => set((s) => ({ mobileNavOpen: !s.mobileNavOpen })),
  closeMobileNav: () => set({ mobileNavOpen: false }),

  /**
   * Refresca los contadores del sidebar. Dos caminos, según el rol:
   *
   * `/admin/dashboard` es un endpoint de solo administrador. Al revisor
   * clínico le devuelve 403, el `catch` de abajo lo silencia y el
   * contador se queda clavado en cero para siempre — justo la única
   * señal que ese usuario tiene de que hay trabajo esperando. Por eso
   * el revisor pregunta por `/admin/safety-events/pending-count`, que
   * devuelve `{"count": N}` y es lo único que necesita: no tiene módulo
   * de reportes, así que `pendingReports` se fija en 0 en vez de
   * conservar un valor que nunca podría actualizar.
   *
   * El rol se lee con `getState()` y no por hook porque esto no es un
   * componente; el store de auth ya está hidratado desde localStorage
   * antes del primer render, así que aquí siempre hay valor.
   */
  fetchOnce: async () => {
    const role = useAuthStore.getState().user?.role

    if (role === 'clinical_reviewer') {
      try {
        const res = await apiClient.get('/admin/safety-events/pending-count')
        const count = res.data?.count
        set({
          pendingReports: 0,
          activeSafetyEvents: typeof count === 'number' ? count : get().activeSafetyEvents,
        })
      } catch {
        // Silenciado — se conserva el contador anterior
      }
      return
    }

    try {
      const res = await apiClient.get('/admin/dashboard')
      const data = res.data ?? {}
      // `activeSafetyEvents` MUST reflect events with `status='active'` so
      // the sidebar badge actually represents pending triage work. The
      // previous mapping used `safety_events_24h` which hid older
      // unreviewed events from the admin's attention. The backend now
      // provides `safety_events_active`; we fall back to the 24h count
      // only if the new field is missing (e.g. against an older backend).
      set({
        pendingReports:
          typeof data.reports_pending === 'number' ? data.reports_pending : get().pendingReports,
        activeSafetyEvents:
          typeof data.safety_events_active === 'number'
            ? data.safety_events_active
            : typeof data.safety_events_24h === 'number'
              ? data.safety_events_24h
              : get().activeSafetyEvents,
      })
    } catch {
      // Silenced — preserve previous counts on error
    }
  },

  startPolling: () => {
    if (get().polling) return
    // Fire immediately, then on interval
    get().fetchOnce()
    const id = window.setInterval(() => {
      get().fetchOnce()
    }, POLL_INTERVAL_MS)
    set({ polling: true, intervalId: id })
  },

  stopPolling: () => {
    const id = get().intervalId
    if (id !== null) {
      window.clearInterval(id)
    }
    set({ polling: false, intervalId: null })
  },
}))
