import { create } from 'zustand'
import { guardarPreferencias, leerPreferencias } from '../api/preferencias'
import type { Preferencias } from '../api/tipos'
import { READ_REQUEST_TIMEOUT_SECONDS } from '../constants/llmWait'
import { sinRespuestaDelServidor } from '../utils/apiError'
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
   * Las preferencias no tienen respuesta (no hay red, un 5xx, o el servidor no contesta en 20 s)
   * y el navegador guarda historial de la cuenta (`hayHistorialGuardado`: la lista y los mensajes
   * de alguna conversación, de menos de siete días). Esa cuenta ya conversó con red y con el
   * historial encendido. `OnboardingGuard` deja entonces entrar a releerlo en vez de mandar a la
   * configuración inicial, y vuelve a cargarlas en cuanto hay red; `StudentSidebarV3` muestra esa
   * lista en vez de «Historial desactivado»; `createSession` y `sendMessage` no empiezan una
   * conversación ni envían un mensaje sin confirmarlas. Solo una respuesta del servidor (las
   * preferencias o un 404) lo apaga; otro fallo lo deja como estaba.
   */
  offlineReread: boolean
  /**
   * Las preferencias no tienen respuesta y no hay historial que releer: `OnboardingGuard` y
   * `Onboarding` esperan y vuelven a preguntar, y nadie va a la configuración inicial, porque solo
   * un 404 dice que no las hay (2026-12-07). Antes, cualquier fallo que no fuera un 404 (un 5xx en
   * un despliegue, por ejemplo) mandaba allí a quien ya las tenía, y completarla sobrescribía lo
   * que había guardado.
   */
  waitingForServer: boolean
  /**
   * Sin `timeoutMs`, la petición no se corta: a los 20 s sin respuesta se decide como sin respuesta
   * (releer o esperar), y si contesta después, manda lo que conteste, salvo que ya haya en pantalla
   * la respuesta de una petición posterior; así una red lenta pero viva sigue funcionando. Con
   * `timeoutMs` (los reintentos) se corta, para que una colgada no detenga los siguientes. Otro
   * 4xx de la API (una sesión que ya no vale, una cuenta deshabilitada) deja de cargar, como antes:
   * ahí el servidor tampoco deja guardar.
   */
  loadPreferences: (timeoutMs?: number) => Promise<void>
  updatePreferences: (data: Partial<PreferencesData>) => Promise<PreferencesData>
  clear: () => void
}

export const usePreferencesStore = create<PreferencesState>((set, get) => {
  // Cuenta lo que decide el estado: cada respuesta del servidor y cada `clear`. Si algo de eso
  // llega mientras se mira la caché tras un fallo, manda eso y no ella (2026-12-07).
  let decisions = 0
  // Cada `clear` (entrar, salir) empieza otra cuenta: lo que responda el servidor a una petición
  // de la cuenta anterior ya no se aplica (2026-12-07).
  let account = 0
  // Si el servidor ya respondió para esta cuenta (las preferencias o un 404): entonces un fallo
  // posterior no cambia nada, ni la pone a esperar (2026-12-07).
  let answered = false
  // Cada petición lleva un número al salir, y una respuesta solo se aplica si no hay en pantalla la
  // de una petición posterior: la primera carga no se corta y puede contestar tarde, después de un
  // reintento o de un guardado (2026-12-07).
  let requests = 0
  let shownFrom = 0
  function isLatest(request: number): boolean {
    if (request < shownFrom) return false
    shownFrom = request
    return true
  }

  // Sin respuesta del servidor: a releer si hay historial guardado; si no, a esperar. Ya dentro
  // sin red, otro fallo no la saca: aunque la lista guardada haya caducado, solo una respuesta del
  // servidor decide.
  async function withoutAnswer(mine: number) {
    if (account !== mine) return
    if (answered) {
      set({ loading: false })
      return
    }
    const before = decisions
    const reread = get().offlineReread || (await hayHistorialGuardado())
    if (decisions !== before || account !== mine) return
    set({ loading: false, offlineReread: reread, waitingForServer: !reread })
  }

  return {
    preferences: null,
    loading: true,
    hasPreferences: false,
    offlineReread: false,
    waitingForServer: false,

    loadPreferences: async (timeoutMs) => {
      const mine = account
      const request = ++requests
      // La primera carga no se corta: a los 20 s sin respuesta se decide como sin respuesta, y la
      // petición sigue.
      const noAnswerTimer =
        timeoutMs === undefined
          ? setTimeout(() => {
              if (get().loading) void withoutAnswer(mine)
            }, READ_REQUEST_TIMEOUT_SECONDS * 1000)
          : undefined
      try {
        const preferences = await leerPreferencias(timeoutMs)
        if (account !== mine || !isLatest(request)) return
        decisions++
        answered = true
        // Con el historial apagado no queda nada que releer sin red. Si la caché aún guarda lo de
        // antes (se apagó desde otro aparato, o mientras este no tenía red), se borra en cuanto se
        // sabe (2026-12-07).
        if (preferences.save_history === false) void purgarCachesDeLaApi()
        set({
          preferences,
          hasPreferences: true,
          loading: false,
          offlineReread: false,
          waitingForServer: false,
        })
      } catch (err: unknown) {
        if (account !== mine) return
        const status = (err as { response?: { status?: number } })?.response?.status
        if (sinRespuestaDelServidor(err)) {
          // Sin respuesta (sin red, el tope, un 5xx, un 4xx que no viene de la API, también un 404
          // del borde): no dice si las hay.
          await withoutAnswer(mine)
        } else if (status === 404) {
          if (!isLatest(request)) return
          decisions++
          answered = true
          set({
            preferences: null,
            hasPreferences: false,
            loading: false,
            offlineReread: false,
            waitingForServer: false,
          })
        } else if (isLatest(request)) {
          // Otro 4xx de la API (una sesión que ya no vale, una cuenta deshabilitada): deja de
          // cargar, como antes. Ahí el servidor tampoco deja guardar, así que la configuración
          // inicial no sobrescribe nada; el interceptor atiende la sesión.
          set({ loading: false })
        }
      } finally {
        clearTimeout(noAnswerTimer)
      }
    },

    updatePreferences: async (data) => {
      // Sin conocer lo guardado (todavía cargando, releyendo sin red o esperando al servidor), no
      // se guarda nada: el cambio se armó sin conocerlo, y `accessibility` se reemplaza entera, así
      // que borraría lo que no viniera en él (2026-12-07). Se guarda con las preferencias a la
      // vista, o sabiendo que no las hay (un 404: la configuración inicial). Quien llamó lo dice
      // como cualquier fallo al guardar.
      const { preferences: known, loading, offlineReread, waitingForServer } = get()
      if (known === null && (loading || offlineReread || waitingForServer)) {
        throw new Error('Las preferencias no se pudieron confirmar')
      }
      const mine = account
      const preferences = await guardarPreferencias(data)
      if (account !== mine) return preferences
      // Lo guardado es lo último que dijo el servidor: una lectura que salió antes de esta
      // respuesta, y conteste después, no lo pisa (pudo leer antes de que se guardara).
      shownFrom = requests + 1
      // También es una respuesta del servidor: ya no hay nada que confirmar.
      decisions++
      answered = true
      set({ preferences, hasPreferences: true, offlineReread: false, waitingForServer: false })
      return preferences
    },

    clear: () => {
      decisions++
      account++
      answered = false
      set({
        preferences: null,
        hasPreferences: false,
        loading: true,
        offlineReread: false,
        waitingForServer: false,
      })
    },
  }
})
