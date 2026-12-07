import { useCallback, useEffect, useRef, useState } from 'react'
import { leerSituacionDelConsentimiento } from '../api/consentimiento'
import { apagarElHistorial, reactivarElHistorial } from '../api/controlDeDatos'
import { leerPreferencias } from '../api/preferencias'
import { usePreferencesStore } from '../stores/preferencesStore'
import { purgarCachesDeLaApi } from '../utils/sesionEnElDispositivo'
import { useToastStore } from '../stores/toastStore'
import { useChatStore } from '../stores/chatStore'
import { READ_REQUEST_TIMEOUT_SECONDS } from '../constants/llmWait'
import type {
  AlApagarHistorial,
  ComprobacionDelAlcance,
} from '../components/settings/ConfirmHideHistoryModal'

/**
 * Lo que Ajustes sabe del historial y del consentimiento: el interruptor
 * «Guardar historial», el diálogo que pregunta antes de apagarlo y el alcance del
 * consentimiento que ese diálogo (y el de revocar) necesitan.
 *
 * Vive aparte de `Settings.tsx` porque es una sola cosa con un solo recorrido:
 * apagar el historial puede borrar conversaciones, y lo que se anuncia depende de
 * lo que el servidor dijo del consentimiento hace un momento.
 */
export function useHistorialYAlcance(open: boolean) {
  const addToast = useToastStore((s) => s.addToast)
  // Local form state for each section
  const [saveHistory, setSaveHistory] = useState(false)
  // El consentimiento vigente y lo que hará apagar el historial, los dos
  // según el servidor (`al_apagar_historial` en `GET /users/me/consent-status`).
  // Mientras no se sabe (`comprobacionDelAlcance` distinto de `lista`), el
  // diálogo de apagarlo no deja confirmar: ni el texto de ocultar ni el de
  // borrar serían verdad seguro (Ley 1581, art. 4).
  //
  // Hasta el 2026-10-17 el «no sé» se trataba como «se borra». Con una
  // carrera entre abrir Ajustes y la respuesta lo sería, pero si la consulta
  // fallaba a alguien con «También para el estudio…», el diálogo le anunciaba
  // un borrado que el servidor no iba a hacer (P06).
  const [consentScope, setConsentScope] = useState<string | null>(null)
  const [alApagarHistorial, setAlApagarHistorial] = useState<AlApagarHistorial | null>(null)
  const [comprobacionDelAlcance, setComprobacionDelAlcance] =
    useState<ComprobacionDelAlcance>('comprobando')

  // Modal de confirmacion del toggle "Guardar historial" → OFF
  // (paquete control de datos 2026-05-23). Solo se abre cuando el
  // usuario intenta desactivar el toggle, no al activarlo.
  const [showHideHistory, setShowHideHistory] = useState(false)
  const [hideHistorySubmitting, setHideHistorySubmitting] = useState(false)
  const loadSessions = useChatStore((s) => s.loadSessions)

  // Load consent scope (for RevokeConsentModal). Lazy: only fires the
  // first time the user actually opens Settings, not on every authenticated
  // page load — Settings is now permanently mounted inside StudentLayout.
  const consentScopeLoadedRef = useRef(false)
  // Pide el consentimiento. El estado solo cambia al responder (o fallar):
  // quien vuelve a preguntar pone antes «comprobando». Solo vale la respuesta a
  // la última pregunta: una vieja que llegue tarde diría lo de antes.
  const ultimaPeticionDelAlcanceRef = useRef(0)
  const pedirAlcance = useCallback(() => {
    const esta = ++ultimaPeticionDelAlcanceRef.current
    leerSituacionDelConsentimiento(READ_REQUEST_TIMEOUT_SECONDS * 1000)
      .then((situacion) => {
        if (esta !== ultimaPeticionDelAlcanceRef.current) return
        setConsentScope(situacion?.scope ?? null)
        const alApagar = situacion?.al_apagar_historial
        if (alApagar === 'soft_hide' || alApagar === 'hard_delete') {
          setAlApagarHistorial(alApagar)
          setComprobacionDelAlcance('lista')
        } else {
          setComprobacionDelAlcance('fallo')
        }
      })
      .catch(() => {
        if (esta === ultimaPeticionDelAlcanceRef.current) setComprobacionDelAlcance('fallo')
      })
  }, [])
  useEffect(() => {
    if (!open || consentScopeLoadedRef.current) return
    consentScopeLoadedRef.current = true
    pedirAlcance()
  }, [open, pedirAlcance])

  /**
   * Interceptor del toggle "Guardar historial". Disparo dos paths:
   *  - OFF (true → false): abre modal CONFIRMAR. El state solo
   *    cambia DESPUES de que el backend confirma el hide/delete.
   *  - ON  (false → true): llama directo al endpoint toggle-on
   *    (audit log + cambio de pref atomico). Sin confirmacion
   *    porque no es destructivo.
   */
  function handleSaveHistoryChange(next: boolean) {
    if (saveHistory === next) return // no-op
    if (!next) {
      // Going OFF — abrir modal de confirmacion. Se pregunta cada vez que se
      // abre, y hasta que responda el diálogo no deja confirmar: lo que dijo el
      // servidor hace un rato puede no valer ya, y lo que anuncia puede ser un
      // borrado para siempre. Antes se preguntaba una vez por montaje, y quien
      // reducía su consentimiento leía «No se borran» y el servidor borraba.
      setComprobacionDelAlcance('comprobando')
      pedirAlcance()
      setShowHideHistory(true)
      return
    }
    // Going ON — llamada directa.
    reactivarElHistorial()
      .then(async () => {
        setSaveHistory(true)
        // code-review #8 (2026-05-23): re-hidratar el preferencesStore
        // para que la prop `save_history` global quede coherente con
        // el cambio. Sin esto, otros componentes que leen del store
        // ven el valor stale (false) hasta el próximo reload.
        try {
          usePreferencesStore.setState({ preferences: await leerPreferencias() })
        } catch {
          // No critico — el local state ya es correcto, el store se
          // re-hidrata en el proximo loadPreferences global.
        }
        addToast({
          type: 'success',
          message: 'Historial reactivado para conversaciones nuevas',
        })
      })
      .catch(() => {
        addToast({
          type: 'error',
          message: 'No pudimos reactivar el historial. Intenta de nuevo.',
        })
      })
  }

  async function handleConfirmHideHistory() {
    setHideHistorySubmitting(true)
    try {
      const data = await apagarElHistorial()
      setSaveHistory(false)
      setShowHideHistory(false)
      addToast({
        type: 'success',
        message:
          data.behavior === 'hard_delete'
            ? `Tu historial se borró (${data.affected_sessions} conversación${data.affected_sessions === 1 ? '' : 'es'})`
            : `Tu historial se ocultó (${data.affected_sessions} conversación${data.affected_sessions === 1 ? '' : 'es'})`,
      })
      // Lo que la caché guardaba de esas conversaciones (sus mensajes, hasta
      // siete días) se va con ellas: quien apaga el historial no quiere que se
      // pueda releer sin red (2026-12-07). Antes de pedir la lista otra vez,
      // para que esa respuesta nueva sea lo único que quede.
      await purgarCachesDeLaApi()
      // Refrescar la lista en el sidebar para que las conversaciones
      // ocultas/eliminadas desaparezcan inmediatamente.
      await loadSessions()
      // code-review #8: re-hidratar el preferencesStore para que
      // save_history quede coherente con el backend en el resto de
      // componentes que lo consumen.
      try {
        usePreferencesStore.setState({ preferences: await leerPreferencias() })
      } catch {
        // ignored — local setSaveHistory ya es correcto
      }
    } catch {
      addToast({
        type: 'error',
        message: 'No pudimos procesar la acción. Intenta de nuevo.',
      })
    } finally {
      setHideHistorySubmitting(false)
    }
  }

  return {
    saveHistory,
    setSaveHistory,
    consentScope,
    alApagarHistorial,
    comprobacionDelAlcance,
    pedirAlcance,
    showHideHistory,
    setShowHideHistory,
    hideHistorySubmitting,
    handleSaveHistoryChange,
    handleConfirmHideHistory,
  }
}
