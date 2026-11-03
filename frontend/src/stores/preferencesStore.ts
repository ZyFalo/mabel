import { create } from 'zustand'
import { guardarPreferencias, leerPreferencias } from '../api/preferencias'
import type { Preferencias } from '../api/tipos'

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
  loadPreferences: () => Promise<void>
  updatePreferences: (data: Partial<PreferencesData>) => Promise<PreferencesData>
  clear: () => void
}

export const usePreferencesStore = create<PreferencesState>((set) => ({
  preferences: null,
  loading: true,
  hasPreferences: false,

  loadPreferences: async () => {
    try {
      const preferences = await leerPreferencias()
      set({ preferences, hasPreferences: true, loading: false })
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response?.status
      if (status === 404) {
        set({ preferences: null, hasPreferences: false, loading: false })
      } else {
        set({ loading: false })
      }
    }
  },

  updatePreferences: async (data) => {
    const preferences = await guardarPreferencias(data)
    set({ preferences, hasPreferences: true })
    return preferences
  },

  clear: () => set({ preferences: null, hasPreferences: false, loading: true }),
}))
