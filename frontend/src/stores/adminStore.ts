import { create } from 'zustand'
import apiClient from '../api/client'
import { useAuthStore } from './authStore'

/**
 * Qué se sabe de los contadores, para la cuenta que está dentro:
 * - `sin-medir`: todavía no ha llegado ninguna medida. Valen 0 sin saberlo.
 * - `medidos`: la última medida llegó, con sus dos cifras.
 * - `fallo`: la última no llegó, o llegó sin la cifra.
 *
 * El panel nunca afirma que no hay nada pendiente con una medida vieja o
 * fallida: la cola solo dice «Nada sin revisar» con `medidos`, y el menú, con
 * `fallo`, enseña un «?» que dice que no se pudo comprobar. Hasta el
 * 2026-10-18 era un `countsLoaded` que solo pasaba de no a sí: un sondeo que
 * fallaba después de un cero dejaba el cero en pie, y en la misma pestaña la
 * cuenta siguiente heredaba lo medido para la anterior (revisión de código de
 * la rama `repaso-del-panel`, hallazgo 3).
 */
export type EstadoDeLosContadores = 'sin-medir' | 'medidos' | 'fallo'

interface AdminState {
  pendingReports: number
  activeSafetyEvents: number
  estadoDeLosContadores: EstadoDeLosContadores
  /** Vuelve a `sin-medir`, con los dos contadores a 0. */
  reiniciarContadores: () => void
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
  estadoDeLosContadores: 'sin-medir',
  polling: false,
  intervalId: null,
  mobileNavOpen: false,
  toggleMobileNav: () => set((s) => ({ mobileNavOpen: !s.mobileNavOpen })),
  closeMobileNav: () => set({ mobileNavOpen: false }),
  reiniciarContadores: () =>
    set({ pendingReports: 0, activeSafetyEvents: 0, estadoDeLosContadores: 'sin-medir' }),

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
    const usuario = useAuthStore.getState().user
    const role = usuario?.role
    // Una respuesta que llega cuando ya entró otra cuenta, o nadie, no es de
    // la cuenta que está dentro: se descarta.
    const quien = usuario?.id ?? null
    const sigueLaMisma = () => (useAuthStore.getState().user?.id ?? null) === quien

    if (role === 'clinical_reviewer') {
      try {
        const res = await apiClient.get('/admin/safety-events/pending-count')
        if (!sigueLaMisma()) return
        const count = res.data?.count
        if (typeof count !== 'number') {
          set({ estadoDeLosContadores: 'fallo' })
          return
        }
        set({ pendingReports: 0, activeSafetyEvents: count, estadoDeLosContadores: 'medidos' })
      } catch {
        if (sigueLaMisma()) set({ estadoDeLosContadores: 'fallo' })
      }
      return
    }

    try {
      const res = await apiClient.get('/admin/dashboard')
      if (!sigueLaMisma()) return
      const data = res.data ?? {}
      // `activeSafetyEvents` MUST reflect events with `status='active'` so
      // the sidebar badge actually represents pending triage work. The
      // first mapping used a 24 h count, which hid older unreviewed events
      // from the admin's attention. That count no longer exists (the
      // dashboard gives today's, `safety_events_today`), and it was never
      // the same question. Sin una de las dos cifras no hay medida: un cero
      // puesto en su lugar diría que no hay nada pendiente.
      if (
        typeof data.safety_events_active !== 'number' ||
        typeof data.reports_pending !== 'number'
      ) {
        set({ estadoDeLosContadores: 'fallo' })
        return
      }
      set({
        pendingReports: data.reports_pending,
        activeSafetyEvents: data.safety_events_active,
        estadoDeLosContadores: 'medidos',
      })
    } catch {
      if (sigueLaMisma()) set({ estadoDeLosContadores: 'fallo' })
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

// Al cerrar la sesión, o al entrar otra cuenta en la misma pestaña, lo medido
// para la anterior no vale: los contadores vuelven a `sin-medir`.
useAuthStore.subscribe((estado, anterior) => {
  if ((estado.user?.id ?? null) !== (anterior.user?.id ?? null)) {
    useAdminStore.getState().reiniciarContadores()
  }
})
