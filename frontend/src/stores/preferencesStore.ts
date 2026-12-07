import { create } from 'zustand'
import { guardarPreferencias, leerPreferencias } from '../api/preferencias'
import type { Preferencias } from '../api/tipos'
import { esFalloDeRed } from '../utils/apiError'
import { hayHistorialGuardado, purgarCachesDeLaApi } from '../utils/sesionEnElDispositivo'

/**
 * Las preferencias de la cuenta, como las manda el servidor (`Preferencias`).
 *
 * `tts_voice` está inerte desde la decisión 24 (2026-10-17): la voz es femenina por defecto y
 * sin selector, y la elige `utils/vozDeMabel`. El servidor la sigue devolviendo (la columna se
 * queda), pero el cliente no la lee ni la escribe.
 */
export type PreferencesData = Preferencias

interface PreferencesState {
  preferences: PreferencesData | null
  loading: boolean
  hasPreferences: boolean
  /**
   * Las preferencias no se pudieron leer porque no hay red, y el navegador guarda historial de la
   * cuenta (`hayHistorialGuardado`: la lista y los mensajes de alguna conversación, de menos de
   * siete días). Esa cuenta ya conversó con red y con el historial encendido. `OnboardingGuard`
   * deja entonces entrar a releerlo en vez de mandar a la configuración inicial, y vuelve a
   * cargarlas en cuanto hay red; `StudentSidebarV3` muestra esa lista en vez de «Historial
   * desactivado», `createSession` y `sendMessage` no empiezan una conversación ni envían un
   * mensaje sin confirmarlas y `updatePreferences` no guarda nada sin conocerlas. Solo una respuesta del servidor (las
   * preferencias o un 404) lo apaga; otro error lo deja como estaba.
   * Con las preferencias ya cargadas no se enciende: no hay nada que confirmar.
   */
  offlineReread: boolean
  /** `timeoutMs` es el tope de la petición: lo pone el reintento sin red, que una colgada detendría. */
  loadPreferences: (timeoutMs?: number) => Promise<void>
  updatePreferences: (data: Partial<PreferencesData>) => Promise<PreferencesData>
  clear: () => void
}

export const usePreferencesStore = create<PreferencesState>((set, get) => {
  // Cuenta lo que decide el estado: cada respuesta del servidor y cada `clear`. Si algo de eso
  // llega mientras una lectura fallida por la red mira la caché, manda eso y no ella (2026-12-07).
  let decisions = 0
  // Cada `clear` (entrar, salir) empieza otra cuenta: lo que responda el servidor a una petición
  // de la cuenta anterior ya no se aplica (2026-12-07).
  let account = 0

  return {
    preferences: null,
    loading: true,
    hasPreferences: false,
    offlineReread: false,

    loadPreferences: async (timeoutMs) => {
      const mine = account
      try {
        const preferences = await leerPreferencias(timeoutMs)
        if (account !== mine) return
        decisions++
        // Con el historial apagado no queda nada que releer sin red. Si la caché aún guarda lo de
        // antes (se apagó desde otro aparato, o mientras este no tenía red), se borra en cuanto se
        // sabe (2026-12-07).
        if (preferences.save_history === false) void purgarCachesDeLaApi()
        set({ preferences, hasPreferences: true, loading: false, offlineReread: false })
      } catch (err: unknown) {
        if (account !== mine) return
        const status = (err as { response?: { status?: number } })?.response?.status
        if (status === 404) {
          decisions++
          set({ preferences: null, hasPreferences: false, loading: false, offlineReread: false })
        } else if (esFalloDeRed(err)) {
          // Ya dentro sin red, otro fallo de red no la saca: aunque mientras tanto la lista
          // guardada haya caducado, solo una respuesta del servidor decide.
          const before = decisions
          const { offlineReread, hasPreferences } = get()
          const reread = offlineReread || (!hasPreferences && (await hayHistorialGuardado()))
          if (decisions !== before) return
          set({ loading: false, offlineReread: reread })
        } else {
          set({ loading: false })
        }
      }
    },

    updatePreferences: async (data) => {
      // Sin conocer lo guardado (se entró sin red), no se guarda nada: el cambio se armó sin
      // conocerlo, y `accessibility` se reemplaza entera, así que borraría lo que no viniera en él
      // (2026-12-07). Quien llamó lo dice como cualquier fallo al guardar.
      if (get().offlineReread && get().preferences === null) {
        throw new Error('Las preferencias no se pudieron confirmar')
      }
      const mine = account
      const preferences = await guardarPreferencias(data)
      if (account !== mine) return preferences
      // También es una respuesta del servidor: ya no hay nada que confirmar.
      decisions++
      set({ preferences, hasPreferences: true, offlineReread: false })
      return preferences
    },

    clear: () => {
      decisions++
      account++
      set({ preferences: null, hasPreferences: false, loading: true, offlineReread: false })
    },
  }
})
