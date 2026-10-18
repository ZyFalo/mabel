import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Lock, Volume2, User, Database, X, Shield, AlertTriangle, Trash2, Mail } from 'lucide-react'
import { usePreferencesStore } from '../stores/preferencesStore'
import { useAuthStore } from '../stores/authStore'
import { useToastStore } from '../stores/toastStore'
import { useKeyboardShortcuts } from '../hooks/useKeyboardShortcuts'
import { useDialogoModal } from '../hooks/useDialogoModal'
import { useAutoguardado } from '../hooks/useAutoguardado'
import apiClient from '../api/client'
import { formatApiError } from '../utils/apiError'
import Input from '../components/settings/primitives/Input'
import Segmented from '../components/ui/Segmented'
import DeleteAccountModal from '../components/settings/DeleteAccountModal'
import DeleteHistoryModal from '../components/settings/DeleteHistoryModal'
import RevokeConsentModal from '../components/settings/RevokeConsentModal'
import ArcoExportModal from '../components/settings/ArcoExportModal'
import ChangePasswordModal from '../components/settings/ChangePasswordModal'
import ConfirmHideHistoryModal from '../components/settings/ConfirmHideHistoryModal'
import { useChatStore } from '../stores/chatStore'

// Settings overlay primitives (Cap 6.4)
import SettingsField from '../components/settings/primitives/SettingsField'
import Toggle from '../components/settings/primitives/Toggle'
import PrimaryButton from '../components/settings/primitives/PrimaryButton'
import SaveBar from '../components/settings/primitives/SaveBar'
import SettingsNavItem from '../components/settings/primitives/SettingsNavItem'
import SectionHeader from '../components/settings/primitives/SectionHeader'
import SettingsGroup from '../components/settings/primitives/SettingsGroup'
import SettingsRow from '../components/settings/primitives/SettingsRow'
import Interruptor from '../components/settings/primitives/Interruptor'
import SecondaryButton from '../components/settings/primitives/SecondaryButton'
import Scrollable from '../components/ui/Scrollable'

export type TabId = 'privacy' | 'accessibility' | 'voice' | 'account' | 'arco'

// 'accessibility' queda en el TYPE para no romper tipos en callers
// viejos, pero NO en VALID_TABS — cualquier intento de deeplink a esa
// tab cae al fallback en useState y abre la primera sección. Audit
// 2026-05-23; desde 2026-09-15 la primera es 'account'.
const VALID_TABS: ReadonlySet<TabId> = new Set(['privacy', 'voice', 'account', 'arco'])

interface SectionDef {
  id: TabId
  icon: ReactNode
  title: string
  subtitle: string
}

/** Lo que Privacidad guarda sola. `save_history` no está aquí a propósito. */
interface ParchePrivacidad {
  checkinEnabled: boolean
}

/** Lo que Voz guarda solo. Se persiste coercido por el maestro. */
interface ParcheVoz {
  voiceEnabled: boolean
  voiceModeEnabled: boolean
  ttsEnabled: boolean
  subtitles: boolean
}

const SECTIONS: SectionDef[] = [
  // «Cuenta» va primera desde 2026-09-15: es donde el estudiante gestiona
  // lo suyo —su nombre, su contraseña, su cuenta— y es lo que espera
  // encontrar al abrir Ajustes. Privacidad y datos vienen después porque
  // se consultan de vez en cuando, no cada vez.
  //
  // El orden importa más de lo que parece: la primera sección es también
  // la que abre el atajo genérico «Ajustes» del menú de la cuenta y la
  // que recibe cualquier enlace profundo con pestaña inválida.
  {
    id: 'account',
    icon: <User size={16} />,
    title: 'Cuenta',
    subtitle: 'Tu perfil y seguridad',
  },
  {
    id: 'privacy',
    icon: <Lock size={16} />,
    title: 'Privacidad',
    subtitle: 'Historial y check-in',
  },
  // Tab "Accesibilidad" oculta del menu (audit 2026-05-23): sus 3
  // controles originales — contrast, font_size, subtitles — estaban
  // incompletos. contrast/font_size nunca tuvieron handler de DOM y
  // subtitles depende del TTS, asi que se movio a la tab Voz junto al
  // resto de toggles relacionados. La TabId sigue en VALID_TABS para
  // no crashear bookmarks viejos (Settings cae a Privacy si llega).
  // Si reactivamos contrast/font_size, descomentar aqui y la seccion
  // AccesibilidadSection (que se mantiene en el archivo).
  // {
  //   id: 'accessibility',
  //   icon: <Eye size={16} />,
  //   title: 'Accesibilidad',
  //   subtitle: 'Personalizar experiencia',
  // },
  {
    id: 'voice',
    icon: <Volume2 size={16} />,
    title: 'Voz',
    subtitle: 'Lectura en voz alta y modo voz',
  },
  {
    id: 'arco',
    icon: <Database size={16} />,
    title: 'Mis datos',
    subtitle: 'Consultar o retirar tus datos',
  },
]

// ---------------------------------------------------------------------------
// Settings — modal overlay (Cap 6.4)
// ---------------------------------------------------------------------------

interface SettingsProps {
  /** Controls visibility. When false, the component returns null. */
  open: boolean
  /** Called when the user dismisses the modal (backdrop, Esc, or close button). */
  onClose: () => void
  /** Pestaña inicial. Por defecto 'account', la primera de la lista. */
  initialTab?: TabId
}

export default function Settings({
  open,
  onClose,
  initialTab: initialTabProp = 'account',
}: SettingsProps) {
  const preferences = usePreferencesStore((s) => s.preferences)
  const updatePreferences = usePreferencesStore((s) => s.updatePreferences)
  const loadPreferences = usePreferencesStore((s) => s.loadPreferences)
  const user = useAuthStore((s) => s.user)
  const addToast = useToastStore((s) => s.addToast)

  // Local form state for each section
  const [saveHistory, setSaveHistory] = useState(false)
  const [checkinEnabled, setCheckinEnabled] = useState(true)
  // Voice gating (paquete 2026-05-23): voice_enabled master + sub
  // voice_mode_enabled. Defaults a TRUE para no romper cuentas pre-existentes.
  const [voiceEnabled, setVoiceEnabled] = useState(true)
  const [voiceModeEnabled, setVoiceModeEnabled] = useState(true)
  const [contrast, setContrast] = useState(false)
  const [fontSize, setFontSize] = useState<'small' | 'normal' | 'large'>('normal')
  const [subtitles, setSubtitles] = useState(true)
  const [ttsVoice, setTtsVoice] = useState('')
  const [ttsEnabled, setTtsEnabled] = useState(true)
  const [chatMode, setChatMode] = useState<'chat' | 'avatar'>('chat')
  const [previewPlaying, setPreviewPlaying] = useState(false)
  // CRÍTICO (code-review 2026-05-23 #1): consentScope arranca como
  // `null` (no como `''`) para que el modal de ConfirmHideHistory
  // interprete "scope desconocido" como el caso mas restrictivo
  // (hard delete = lo que backend ACTUALMENTE va a ejecutar para
  // scope solo_uso o sin consentimiento). Sin esto, una race entre
  // abrir Settings y la fetch de /users/me/consent-status hace que
  // un usuario solo_uso vea el copy de soft-hide mientras el backend
  // hard-deletea — viola Ley 1581 art. 4 lit. d (no engaño).
  const [consentScope, setConsentScope] = useState<string | null>(null)

  // Active tab — start with the prop value; the parent can change it
  // between mounts via `initialTab` and we react to that.
  const [activeTab, setActiveTab] = useState<TabId>(
    VALID_TABS.has(initialTabProp) ? initialTabProp : 'privacy',
  )

  // When the parent re-opens the modal with a different `initialTab`,
  // jump to it. (e.g. UserMenu deeplinks "account" vs "privacy".)
  useEffect(() => {
    if (open && VALID_TABS.has(initialTabProp)) {
      setActiveTab(initialTabProp)
    }
  }, [open, initialTabProp])

  // Modal states
  const [showDelete, setShowDelete] = useState(false)
  const [showRevoke, setShowRevoke] = useState(false)
  const [showArco, setShowArco] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [showDeleteHistory, setShowDeleteHistory] = useState(false)
  // Modal de confirmacion del toggle "Guardar historial" → OFF
  // (paquete control de datos 2026-05-23). Solo se abre cuando el
  // usuario intenta desactivar el toggle, no al activarlo.
  const [showHideHistory, setShowHideHistory] = useState(false)
  const [hideHistorySubmitting, setHideHistorySubmitting] = useState(false)
  const loadSessions = useChatStore((s) => s.loadSessions)

  // ── Guardado automático ────────────────────────────────────────────────
  // Privacidad y Voz ya no tienen botón: se guardan al tocarlos. El motivo
  // es lo que pasaba sin él — se cambiaba un interruptor, se cerraba el
  // panel, y el cambio no estaba guardado; quien lo vivía concluía que la
  // opción no servía y no volvía a intentarlo.
  //
  // Toda la mecánica delicada (valores obsoletos, carreras entre
  // peticiones, avisos apilados, cambios perdidos al cerrar) vive en
  // `useAutoguardado`. Aquí solo se dice QUÉ se persiste y qué avisar.
  //
  // Si falla, no se revierte a mano: se vuelve a pedir la verdad al
  // servidor y el efecto de hidratación de abajo devuelve los
  // interruptores a su sitio. Un camino en vez de dos.
  const alFallarGuardado = () => {
    addToast({
      type: 'error',
      message: 'No pudimos guardar el cambio. Revisa tu conexión.',
    })
    void loadPreferences()
  }

  const autoPrivacidad = useAutoguardado<ParchePrivacidad>({
    persistir: persistirPrivacidad,
    alGuardar: () => addToast({ type: 'success', message: 'Preferencias guardadas' }),
    alFallar: alFallarGuardado,
  })
  const autoVoz = useAutoguardado<ParcheVoz>({
    persistir: persistirVoz,
    alGuardar: () => addToast({ type: 'success', message: 'Preferencias guardadas' }),
    alFallar: alFallarGuardado,
  })

  // Mientras algo espera o viaja, la hidratación de abajo se queda quieta:
  // la respuesta de un guardado no trae los interruptores que se tocaron
  // después de enviarlo, y re-hidratar con ella los devolvería un instante
  // a su valor anterior, a la vista del estudiante.
  const guardadoEnCurso = autoPrivacidad.estado !== 'quieto' || autoVoz.estado !== 'quieto'

  function cambiarCheckin(v: boolean) {
    setCheckinEnabled(v)
    autoPrivacidad.programar({ checkinEnabled: v })
  }
  function cambiarVozMaestro(v: boolean) {
    setVoiceEnabled(v)
    autoVoz.programar({ voiceEnabled: v })
  }
  function cambiarModoVoz(v: boolean) {
    setVoiceModeEnabled(v)
    autoVoz.programar({ voiceModeEnabled: v })
  }
  function cambiarLecturaEnChat(v: boolean) {
    setTtsEnabled(v)
    autoVoz.programar({ ttsEnabled: v })
  }
  function cambiarSubtitulos(v: boolean) {
    setSubtitles(v)
    autoVoz.programar({ subtitles: v })
  }

  // Mientras Ajustes está abierto, los avisos se apartan de sus pestañas.
  //
  // El contenedor de avisos se coloca a `--header-height + 8px` del borde, y
  // en móvil esa cabecera de 64 px no existe: `StudentLayout` solo pinta la
  // banda del notch y el botón flotante del menú. El aviso caía justo encima
  // de la tira de pestañas y tapaba tres de las cuatro —Cuenta, Voz y Mis
  // datos—, medido con `elementFromPoint` el 2026-09-17.
  //
  // Se publica la posición en una variable del documento porque el
  // contenedor de avisos vive en `App.tsx`, fuera de este árbol, así que no
  // hay manera de pasárselo por props. Mismo recurso que `OfflineBanner` con
  // `--offline-banner-h`. En escritorio la tira es una columna dentro del
  // modal centrado y el valor sale negativo: se normaliza a cero y nada se
  // mueve.
  //
  // El `removeProperty` al cerrar NO es opcional: sin él, todos los avisos de
  // la aplicación quedarían desplazados para siempre.
  const navRef = useRef<HTMLElement>(null)
  useEffect(() => {
    const raiz = document.documentElement
    const limpiar = () => raiz.style.removeProperty('--desplazamiento-aviso')
    if (!open) {
      limpiar()
      return
    }
    const medir = () => {
      const nav = navRef.current
      if (!nav) return
      const alto = document.documentElement.clientHeight
      const cabecera = 64 // `--header-height`, que es de donde parte el aviso
      const desplazamiento = Math.max(0, Math.round(nav.getBoundingClientRect().bottom - cabecera))
      // Nunca empujar el aviso fuera de la pantalla.
      raiz.style.setProperty('--desplazamiento-aviso', `${Math.min(desplazamiento, alto / 2)}px`)
    }
    medir()
    window.addEventListener('resize', medir)
    return () => {
      window.removeEventListener('resize', medir)
      limpiar()
    }
  }, [open, activeTab])

  // Hydrate from preferences
  useEffect(() => {
    if (preferences && !guardadoEnCurso) {
      setSaveHistory(preferences.save_history)
      setCheckinEnabled(preferences.checkin_enabled)
      const acc = preferences.accessibility as Record<string, unknown> | null
      setContrast(!!acc?.contrast)
      const fs = acc?.font_size as string | undefined
      setFontSize(fs === 'small' || fs === 'normal' || fs === 'large' ? fs : 'normal')
      setSubtitles(acc?.subtitles !== false)
      setTtsVoice(preferences.tts_voice || '')
      // OPT-IN para autoplay TTS en chat texto (bug 2026-05-23: antes
      // era opt-out, leia mensajes sin permiso a usuarios nuevos).
      setTtsEnabled(acc?.tts_enabled === true)
      // Voice gating — defaults TRUE para no romper usuarios legacy.
      setVoiceEnabled(acc?.voice_enabled !== false)
      setVoiceModeEnabled(acc?.voice_mode_enabled !== false)
      setChatMode(preferences.preferred_chat_mode)
    }
  }, [preferences, guardadoEnCurso])

  // Load consent scope (for RevokeConsentModal). Lazy: only fires the
  // first time the user actually opens Settings, not on every authenticated
  // page load — Settings is now permanently mounted inside StudentLayout.
  const consentScopeLoadedRef = useRef(false)
  useEffect(() => {
    if (!open || consentScopeLoadedRef.current) return
    consentScopeLoadedRef.current = true
    apiClient
      .get('/users/me/consent-status')
      .then((res) => {
        if (res.data.scope) {
          setConsentScope(res.data.scope)
        }
      })
      .catch(() => {})
  }, [open])

  // Reset sub-modal flags when the parent Settings is dismissed. Without
  // this, the component stays mounted (returns null when !open) and any
  // sub-modal that was open at close time would re-appear on next reopen.
  // Especially important for destructive sub-modals: an aborted
  // "Eliminar cuenta" or "Cambiar contraseña" shouldn't ambush the user
  // the next time they open Settings.
  useEffect(() => {
    if (!open) {
      setShowDelete(false)
      setShowRevoke(false)
      setShowArco(false)
      setShowPassword(false)
      setShowDeleteHistory(false)
    }
  }, [open])

  // Cerrar Ajustes envía primero lo que estuviera esperando: entre tocar
  // un interruptor y que venza la espera del guardado caben de sobra un
  // clic en la X y una tecla Esc.
  const handleClose = () => {
    autoPrivacidad.vaciar()
    autoVoz.vaciar()
    onClose()
  }

  // Click en el backdrop. Solo dispara si el click fue DIRECTO sobre el
  // backdrop (no bubbleado desde submodales/contenido). Sin esta guard,
  // cerrar un submodal (DeleteAccount, RevokeConsent, etc.) cerraba
  // tambien el Settings padre porque el evento subia por el DOM hasta
  // el outer div con onClick={handleClose}. Bug reportado 2026-05-23.
  const handleBackdropClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return
    if (anySubModalOpen) return
    handleClose()
  }

  // Esc shortcut: only fires when Settings is open AND no sub-modal is
  // active. Sub-modals (DeleteAccount, RevokeConsent, ChangePassword,
  // ArcoExport, ConfirmHideHistory) handle their own Esc keypresses.
  const anySubModalOpen =
    showDelete || showRevoke || showArco || showPassword || showHideHistory || showDeleteHistory
  useKeyboardShortcuts(open && !anySubModalOpen ? { esc: handleClose } : {})
  // La trampa de foco CEDE cuando hay un sub-modal abierto, con el mismo
  // predicado que el Escape de arriba. Si no cediera, el foco se quedaría
  // preso en el panel de Ajustes y nadie podría confirmar la eliminación de
  // su cuenta ni la revocación del consentimiento, que es justo lo que estos
  // sub-modales piden confirmar.
  const panelAjustesRef = useRef<HTMLDivElement>(null)
  useDialogoModal(open && !anySubModalOpen, panelAjustesRef, handleClose)

  // -------------------------------------------------------------------------
  // Save handlers (PRESERVED EXACTLY from previous implementation)
  // -------------------------------------------------------------------------

  // NOTA (2026-05-23): `save_history` NO se persiste por aquí. El
  // interruptor del historial tiene su propio recorrido atómico (modal
  // con CONFIRMAR + POST /users/me/history/toggle-off|on en
  // data_control_router.py) que ramifica según el alcance del
  // consentimiento, y sigue siendo así a propósito: apagarlo puede
  // borrar conversaciones, y eso se pregunta antes de hacerlo. Aquí solo
  // va `checkin_enabled`, que no arrastra datos consigo.
  async function persistirPrivacidad(parche: Partial<ParchePrivacidad>) {
    const v = { checkinEnabled, ...parche }
    await updatePreferences({ checkin_enabled: v.checkinEnabled })
  }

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
      // Going OFF — abrir modal de confirmacion.
      setShowHideHistory(true)
      return
    }
    // Going ON — llamada directa.
    apiClient
      .post('/users/me/history/toggle-on')
      .then(async () => {
        setSaveHistory(true)
        // code-review #8 (2026-05-23): re-hidratar el preferencesStore
        // para que la prop `save_history` global quede coherente con
        // el cambio. Sin esto, otros componentes que leen del store
        // ven el valor stale (false) hasta el próximo reload.
        try {
          const res = await apiClient.get('/preferences/me')
          usePreferencesStore.setState({ preferences: res.data })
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
      const res = await apiClient.post('/users/me/history/toggle-off')
      const data = res.data as {
        behavior: 'soft_hide' | 'hard_delete'
        affected_sessions: number
        deleted_messages: number
      }
      setSaveHistory(false)
      setShowHideHistory(false)
      addToast({
        type: 'success',
        message:
          data.behavior === 'hard_delete'
            ? `Tu historial se eliminó (${data.affected_sessions} conversación${data.affected_sessions === 1 ? '' : 'es'})`
            : `Tu historial se ocultó (${data.affected_sessions} conversación${data.affected_sessions === 1 ? '' : 'es'})`,
      })
      // Refrescar la lista en el sidebar para que las conversaciones
      // ocultas/eliminadas desaparezcan inmediatamente.
      await loadSessions()
      // code-review #8: re-hidratar el preferencesStore para que
      // save_history quede coherente con el backend en el resto de
      // componentes que lo consumen.
      try {
        const prefRes = await apiClient.get('/preferences/me')
        usePreferencesStore.setState({ preferences: prefRes.data })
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

  // Guion bajo: late a la espera del avatar 2D con voz, igual que
  // `AccesibilidadSection` y los estados `_ttsVoice`/`_chatMode`. La marca
  // dice «esto espera», no «esto sobra» — borrarlo perdería trabajo hecho.
  async function _saveAccessibility() {
    try {
      await updatePreferences({
        accessibility: { contrast, font_size: fontSize, subtitles },
      })
      addToast({ type: 'success', message: 'Cambios guardados' })
    } catch {
      addToast({ type: 'error', message: 'Error al guardar' })
    }
  }

  function previewVoice() {
    if (previewPlaying) return

    if (!('speechSynthesis' in window)) {
      addToast({
        type: 'error',
        message: 'La síntesis de voz no está disponible en este navegador.',
      })

      return
    }

    window.speechSynthesis.cancel()

    const utterance = new SpeechSynthesisUtterance('Hola, soy Mabel')

    utterance.lang = 'es-CO'
    utterance.rate = 0.95
    utterance.pitch = 1

    const voices = window.speechSynthesis.getVoices()

    const selectedVoice =
      voices.find((voice) => voice.name === ttsVoice || voice.voiceURI === ttsVoice) ||
      voices.find((voice) => voice.lang.toLowerCase() === 'es-co') ||
      voices.find((voice) => voice.lang.toLowerCase().startsWith('es'))

    if (selectedVoice) {
      utterance.voice = selectedVoice
    }

    setPreviewPlaying(true)

    utterance.onend = () => {
      setPreviewPlaying(false)
    }

    utterance.onerror = () => {
      setPreviewPlaying(false)

      addToast({
        type: 'error',
        message: 'Error al reproducir la voz.',
      })
    }

    window.speechSynthesis.speak(utterance)
  }

  async function persistirVoz(parche: Partial<ParcheVoz>) {
    // El parche manda sobre el estado: al cerrar Ajustes se envía lo
    // pendiente en el acto, y ahí React puede no haber re-renderizado
    // todavía con el valor que se acaba de tocar.
    const v = { voiceEnabled, voiceModeEnabled, ttsEnabled, subtitles, ...parche }

    // Se guarda lo que el estudiante eligió, también con la voz apagada.
    // Hasta el 2026-09-17 aquí se escribía `false` en las tres dependientes:
    // apagar «Voz de Mabel» y volver a encenderla borraba el modo voz —el
    // botón desaparecía de la cabecera y `/voice` expulsaba al chat—, sin
    // aviso y sin haberlo tocado. Medido en producción.
    //
    // Lo que aquella coerción protegía —que nadie hable en voz alta sin
    // permiso— no se pierde: vive donde se consume la preferencia
    // (`Chat.tsx`, `Home.tsx`), que exigen el maestro además de
    // `tts_enabled`. Apagar la voz silencia; ya no borra lo elegido.
    await updatePreferences({
      tts_voice: ttsVoice || null,
      preferred_chat_mode: chatMode,
      accessibility: {
        ...((preferences?.accessibility as Record<string, unknown>) || {}),
        voice_enabled: v.voiceEnabled,
        voice_mode_enabled: v.voiceModeEnabled,
        tts_enabled: v.ttsEnabled,
        subtitles: v.subtitles,
      },
    })
  }

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------

  const currentSection = SECTIONS.find((s) => s.id === activeTab) ?? SECTIONS[0]

  // Modal pattern: when closed, render nothing. Matches SosPanel/ReportModal.
  if (!open) return null

  return (
    <div
      className="fade-in settings-modal-backdrop"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 55,
        background: 'rgba(26,17,16,0.45)',
        backdropFilter: 'blur(4px)',
        WebkitBackdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
      }}
      onClick={handleBackdropClick}
      role="presentation"
    >
      <div
        ref={panelAjustesRef}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="scale-in settings-modal-shell dialogo-sin-anillo"
        role="dialog"
        aria-modal="true"
        // El nombre lo pone el título que ya está en pantalla, en vez de una
        // etiqueta aparte: dos fuentes para lo mismo acaban divergiendo, y
        // quien usa lector de pantalla oiría algo distinto de lo que se lee.
        aria-labelledby="ajustes-titulo"
        style={{
          background: '#fff',
          width: 'min(100%, 1100px)',
          height: 'min(100%, 720px)',
          borderRadius: 18,
          boxShadow: 'var(--shadow-xl)',
          display: 'flex',
          overflow: 'hidden',
          border: '1px solid var(--ink-200)',
        }}
      >
        {/* LEFT 280px sidebar — en mobile se vuelve barra superior */}
        <div
          className="settings-sidebar"
          style={{
            width: 280,
            flexShrink: 0,
            background: 'var(--ink-50)',
            borderRight: '1px solid var(--ink-200)',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          <div
            className="settings-sidebar-header"
            style={{
              padding: '20px 18px 14px',
              borderBottom: '1px solid var(--ink-200)',
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'space-between',
              gap: 12,
            }}
          >
            <div style={{ flex: 1, minWidth: 0 }}>
              <div
                id="ajustes-titulo"
                className="settings-sidebar-header-title"
                style={{
                  fontSize: 18,
                  fontWeight: 700,
                  color: 'var(--ink-900)',
                  letterSpacing: '-0.015em',
                }}
              >
                Ajustes
              </div>
            </div>
            {/* Close × visible solo en mobile (CSS @media). El header
                del sidebar es la barra superior fija en mobile, así que
                queda visible siempre. En desktop, el close vive en el
                breadcrumb del content area (más coherente con split
                layout). Redesign mobile 2026-05-26. */}
            <div className="settings-sidebar-close-mobile">
              <CloseButton onClose={handleClose} />
            </div>
          </div>
          <nav
            ref={navRef}
            aria-label="Secciones de configuración"
            className="settings-nav-list"
            style={{
              flex: 1,
              overflowY: 'auto',
              padding: 10,
              display: 'flex',
              flexDirection: 'column',
              gap: 2,
            }}
          >
            {SECTIONS.map((s) => (
              <SettingsNavItem
                key={s.id}
                icon={s.icon}
                title={s.title}
                subtitle={s.subtitle}
                active={activeTab === s.id}
                onClick={() => setActiveTab(s.id)}
              />
            ))}
          </nav>
        </div>

        {/* RIGHT content area */}
        <div
          className="settings-content-area"
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            minWidth: 0,
          }}
        >
          {/* Breadcrumb header */}
          <div
            className="settings-breadcrumb-header"
            style={{
              padding: '16px 28px',
              borderBottom: '1px solid var(--ink-200)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexShrink: 0,
            }}
          >
            <div style={{ fontSize: 12.5, color: 'var(--ink-500)' }}>
              <span style={{ color: 'var(--ink-500)' }}>Ajustes</span>
              <span style={{ margin: '0 8px', color: 'var(--ink-400)' }}>/</span>
              <span style={{ color: 'var(--ink-800)', fontWeight: 600 }}>
                {currentSection.title}
              </span>
            </div>
            <CloseButton onClose={handleClose} />
          </div>

          {/* Content scrollable */}
          <Scrollable
            className="settings-content-inner"
            wrapperStyle={{ flex: 1 }}
            style={{ padding: '28px 32px 32px' }}
          >
            <div style={{ maxWidth: 580 }}>
              {activeTab === 'privacy' && (
                <PrivacidadSection
                  saveHistory={saveHistory}
                  setSaveHistory={handleSaveHistoryChange}
                  checkinEnabled={checkinEnabled}
                  setCheckinEnabled={cambiarCheckin}
                  onIrAMisDatos={() => setActiveTab('arco')}
                />
              )}

              {/* Tab 'accessibility' eliminada del UI activo. Si llega
                  un deeplink con activeTab='accessibility', VALID_TABS
                  ya no lo acepta y caemos a 'privacy' en el useState
                  inicial. La funcion AccesibilidadSection y los estados
                  contrast/font_size/subtitles se mantienen en el
                  archivo por si se reactivan en el futuro (subtitles
                  ahora se gestiona desde la tab Voz). */}

              {activeTab === 'voice' && (
                <VoiceSection
                  voiceEnabled={voiceEnabled}
                  setVoiceEnabled={cambiarVozMaestro}
                  voiceModeEnabled={voiceModeEnabled}
                  setVoiceModeEnabled={cambiarModoVoz}
                  ttsEnabled={ttsEnabled}
                  setTtsEnabled={cambiarLecturaEnChat}
                  subtitles={subtitles}
                  setSubtitles={cambiarSubtitulos}
                  ttsVoice={ttsVoice}
                  setTtsVoice={setTtsVoice}
                  chatMode={chatMode}
                  setChatMode={setChatMode}
                  previewPlaying={previewPlaying}
                  previewVoice={previewVoice}
                />
              )}

              {activeTab === 'account' && (
                <CuentaSection
                  email={user?.email ?? ''}
                  onChangePassword={() => setShowPassword(true)}
                  onDeleteAccount={() => setShowDelete(true)}
                />
              )}

              {activeTab === 'arco' && (
                <ArcoSection
                  onOpenExport={() => setShowArco(true)}
                  onRevokeConsent={() => setShowRevoke(true)}
                  onDeleteHistory={() => setShowDeleteHistory(true)}
                  onIrACuenta={() => setActiveTab('account')}
                />
              )}
            </div>
          </Scrollable>
        </div>
      </div>

      {/* Modals — APIs preserved exactly (open/onClose + currentScope) */}
      <DeleteAccountModal open={showDelete} onClose={() => setShowDelete(false)} />
      <DeleteHistoryModal
        open={showDeleteHistory}
        onClose={() => setShowDeleteHistory(false)}
        onDeleted={() => {
          // Ya se borró: el diálogo y Ajustes se cierran y el diálogo lleva a Inicio.
          setShowDeleteHistory(false)
          handleClose()
        }}
      />
      <RevokeConsentModal
        open={showRevoke}
        onClose={() => setShowRevoke(false)}
        currentScope={consentScope || 'solo_uso'}
      />
      <ArcoExportModal open={showArco} onClose={() => setShowArco(false)} />
      <ChangePasswordModal open={showPassword} onClose={() => setShowPassword(false)} />
      <ConfirmHideHistoryModal
        open={showHideHistory}
        scope={consentScope}
        onCancel={() => {
          if (!hideHistorySubmitting) setShowHideHistory(false)
        }}
        onConfirm={handleConfirmHideHistory}
        submitting={hideHistorySubmitting}
      />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Header X close button (with hover state)
// ---------------------------------------------------------------------------

function CloseButton({ onClose }: { onClose: () => void }) {
  const [hover, setHover] = useState(false)
  return (
    <button
      type="button"
      onClick={onClose}
      title="Cerrar"
      aria-label="Cerrar ajustes"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        width: 32,
        height: 32,
        borderRadius: 8,
        background: hover ? 'var(--ink-100)' : 'transparent',
        border: 'none',
        cursor: 'pointer',
        color: 'var(--ink-500)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        transition: 'background var(--dur-fast) var(--ease-out)',
      }}
    >
      <X size={18} />
    </button>
  )
}

// ---------------------------------------------------------------------------
// Privacidad
// ---------------------------------------------------------------------------

interface PrivacidadSectionProps {
  saveHistory: boolean
  setSaveHistory: (v: boolean) => void
  checkinEnabled: boolean
  setCheckinEnabled: (v: boolean) => void
  onIrAMisDatos: () => void
}

function PrivacidadSection({
  saveHistory,
  setSaveHistory,
  checkinEnabled,
  setCheckinEnabled,
  onIrAMisDatos,
}: PrivacidadSectionProps) {
  // Una sola constante para el nombre de la región y para el encabezado que
  // se ve. `SectionHeader` ya pinta un `<h2>` con este mismo texto, pero no
  // le pone `id`, así que desde aquí no hay nada a lo que apuntar con
  // `aria-labelledby` sin tocar ese primitivo compartido —y este encargo se
  // limita a las cuatro vistas—. Con la constante, el nombre anunciado y el
  // encabezado visible no pueden separarse aunque uno cambie.
  const sectionTitle = 'Privacidad'
  return (
    <section aria-label={sectionTitle}>
      <SectionHeader title={sectionTitle} desc="Qué guarda Mabel de ti y cómo lo usa." />

      <SettingsGroup titulo="Qué guarda Mabel">
        <SettingsRow
          etiqueta="Guardar historial de conversaciones"
          ayuda="Tus conversaciones quedan en la barra lateral para volver a leerlas, y aportan al estudio. Si lo apagas, te preguntamos antes de ocultarlas o borrarlas."
          control={
            <Interruptor
              checked={saveHistory}
              onChange={setSaveHistory}
              etiqueta="Guardar historial de conversaciones"
            />
          }
        />
        <SettingsRow
          etiqueta="Check-in emocional al inicio"
          ayuda="Una pregunta breve sobre cómo te sientes al empezar una conversación."
          control={
            <Interruptor
              checked={checkinEnabled}
              onChange={setCheckinEnabled}
              etiqueta="Check-in emocional al inicio"
            />
          }
        />
      </SettingsGroup>

      {/* Antes, una nota de texto con el nombre de la pestaña en negrita: se
          leía como un enlace y no llevaba a ningún sitio. */}
      <SettingsGroup titulo="Tus datos">
        <SettingsRow
          etiqueta="Descargar tus datos o revocar tu consentimiento"
          control={<SecondaryButton onClick={onIrAMisDatos}>Ir a Mis datos</SecondaryButton>}
        />
      </SettingsGroup>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Accesibilidad
// ---------------------------------------------------------------------------

interface AccesibilidadSectionProps {
  contrast: boolean
  setContrast: (v: boolean) => void
  fontSize: 'small' | 'normal' | 'large'
  setFontSize: (v: 'small' | 'normal' | 'large') => void
  subtitles: boolean
  setSubtitles: (v: boolean) => void
  onSave: () => void
}

function AccesibilidadSection({
  contrast,
  setContrast,
  fontSize,
  setFontSize,
  subtitles,
  setSubtitles,
  onSave,
}: AccesibilidadSectionProps) {
  const sectionTitle = 'Accesibilidad'
  return (
    <section aria-label={sectionTitle}>
      <SectionHeader title={sectionTitle} desc="Ajusta la presentación visual y auditiva." />
      <Toggle
        checked={contrast}
        onChange={setContrast}
        label="Alto contraste"
        hint="Mejora la visibilidad de textos y elementos."
      />
      <div style={{ paddingTop: 22 }}>
        <SettingsField
          label="Tamaño de fuente"
          hint="Afecta el cuerpo del texto. Persiste entre sesiones."
        >
          <Segmented<'small' | 'normal' | 'large'>
            value={fontSize}
            onChange={setFontSize}
            options={[
              { value: 'small', label: 'Pequeña' },
              { value: 'normal', label: 'Normal' },
              { value: 'large', label: 'Grande' },
            ]}
            ariaLabel="Tamaño de fuente"
          />
        </SettingsField>
      </div>
      <Toggle
        checked={subtitles}
        onChange={setSubtitles}
        label="Subtítulos TTS"
        hint="Resaltado word-by-word durante reproducción de voz."
      />
      <SaveBar onClick={onSave} />
    </section>
  )
}

// ---------------------------------------------------------------------------
// Voz
// ---------------------------------------------------------------------------

interface VoiceSectionProps {
  voiceEnabled: boolean
  setVoiceEnabled: (v: boolean) => void
  voiceModeEnabled: boolean
  setVoiceModeEnabled: (v: boolean) => void
  ttsEnabled: boolean
  setTtsEnabled: (v: boolean) => void
  subtitles: boolean
  setSubtitles: (v: boolean) => void
  // Campos LATENTES — el form sigue cargando/guardando estos valores
  // por compatibilidad con la BD pero no se renderizan en el UI hasta
  // que existan voces multiples (ttsVoice) o auto-open en avatar
  // (chatMode). Ver comentario abajo en el bloque comentado.
  ttsVoice: string
  setTtsVoice: (v: string) => void
  chatMode: 'chat' | 'avatar'
  setChatMode: (v: 'chat' | 'avatar') => void
  previewPlaying: boolean
  previewVoice: () => void
}

function VoiceSection({
  voiceEnabled,
  setVoiceEnabled,
  voiceModeEnabled,
  setVoiceModeEnabled,
  ttsEnabled,
  setTtsEnabled,
  subtitles,
  setSubtitles,
  // Latentes — no usados en el render hoy, ver bloque comentado abajo
  ttsVoice: _ttsVoice,
  setTtsVoice: _setTtsVoice,
  chatMode: _chatMode,
  setChatMode: _setChatMode,
  previewPlaying,
  previewVoice,
}: VoiceSectionProps) {
  const sectionTitle = 'Voz'
  return (
    <section aria-label={sectionTitle}>
      <SectionHeader title={sectionTitle} desc="Si Mabel te habla en voz alta, y cómo." />

      {/* Un solo grupo: la voz general arriba y, colgando de ella, lo que
          depende de ella. Hasta el 2026-09-15 los cuatro controles iban en
          una lista plana y la dependencia solo se expresaba bajando la
          opacidad —0,5 del envoltorio por 0,55 del interruptor—, con el
          texto en un contraste de 1,5:1 y «Probar voz» como el botón rojo
          más llamativo del panel.

          Con la voz apagada los hijos no se muestran. No hay nada que
          previsualizar: al apagarla se guardan en falso y no recuperan su
          valor al volver a encenderla. */}
      <SettingsGroup>
        <SettingsRow
          etiqueta="Voz de Mabel"
          ayuda={
            voiceEnabled
              ? 'Mabel puede leerte sus respuestas en voz alta.'
              : 'Actívala para que Mabel lea sus respuestas, resalte lo que dice y abra el modo voz.'
          }
          control={
            <Interruptor
              checked={voiceEnabled}
              onChange={setVoiceEnabled}
              etiqueta="Voz de Mabel"
            />
          }
        />
        {voiceEnabled && (
          <>
            <SettingsRow
              anidada
              etiqueta="Escuchar un ejemplo"
              ayuda="Así suena Mabel en este dispositivo."
              control={
                <SecondaryButton
                  onClick={previewVoice}
                  disabled={previewPlaying}
                  icon={<Volume2 size={14} />}
                >
                  {previewPlaying ? 'Sonando…' : 'Probar voz'}
                </SecondaryButton>
              }
            />
            <SettingsRow
              anidada
              etiqueta="Mabel lee sus respuestas en el chat"
              ayuda="Lee en voz alta cada respuesta sin que se lo pidas. Es lo mismo que el botón «Voz activa» del chat."
              control={
                <Interruptor
                  checked={ttsEnabled}
                  onChange={setTtsEnabled}
                  etiqueta="Mabel lee sus respuestas en el chat"
                />
              }
            />
            <SettingsRow
              anidada
              etiqueta="Resaltar palabras en el chat"
              ayuda="Resalta la palabra que Mabel está diciendo. En el modo voz está siempre activo."
              control={
                <Interruptor
                  checked={subtitles}
                  onChange={setSubtitles}
                  etiqueta="Resaltar palabras en el chat"
                />
              }
            />
            <SettingsRow
              anidada
              etiqueta="Modo voz"
              ayuda="Muestra el botón «Modo voz» en la cabecera del chat, para conversar hablando."
              control={
                <Interruptor
                  checked={voiceModeEnabled}
                  onChange={setVoiceModeEnabled}
                  etiqueta="Modo voz"
                />
              }
            />
          </>
        )}
      </SettingsGroup>

      {/*
        CONTROLES LATENTES (audit 2026-05-23) — se descomentan cuando:
        a) Tengamos un selector de voces del navegador
           (`speechSynthesis.getVoices()`). El selector mostraba IDs ficticios
           (es-female-1, es-female-2, es-male-1) que el backend ignoraba.
        b) Implementemos auto-open en avatar: hoy preferred_chat_mode
           ='avatar' se guarda pero ChatStore.createSession siempre
           abre en /chat. El segmented daba la ilusion de un toggle
           operativo cuando en realidad no hacia nada.

        El form sigue cargando y guardando ambos campos para no romper
        el shape del POST /preferences ni el endpoint admin que los lee.

        <SettingsField label="Voz del asistente" hint="Elige el timbre...">
          <NativeSelect value={_ttsVoice} onChange={_setTtsVoice} ariaLabel="Voz del asistente">
            <option value="">Por defecto</option>
            <option value="es-female-1">Femenina 1</option>
            ...
          </NativeSelect>
        </SettingsField>
        <SettingsField label="Modo de interacción" hint="Chat clásico o avatar.">
          <Segmented value={_chatMode} onChange={_setChatMode}
            options={[
              { value: 'chat', label: 'Chat clasico' },
              { value: 'avatar', label: 'Avatar 2D' },
            ]}
          />
        </SettingsField>
      */}
    </section>
  )
}

// ---------------------------------------------------------------------------
// Cuenta
// ---------------------------------------------------------------------------

interface CuentaSectionProps {
  email: string
  onChangePassword: () => void
  onDeleteAccount: () => void
}

function CuentaSection({ email, onChangePassword, onDeleteAccount }: CuentaSectionProps) {
  const sectionTitle = 'Cuenta'
  const usuario = useAuthStore((s) => s.user)
  const setUser = useAuthStore((s) => s.setUser)
  const addToast = useToastStore((s) => s.addToast)
  const [nombre, setNombre] = useState(usuario?.display_name ?? '')
  const [guardando, setGuardando] = useState(false)

  const nombreGuardado = usuario?.display_name ?? ''
  const nombreLimpio = nombre.trim()
  // Mismas reglas que el registro y que `validar_nombre_visible` en el
  // backend. Si divergen, el campo deja guardar algo que el servidor
  // rechaza y el estudiante ve un error que la pantalla juraba imposible.
  const nombreValido = nombreLimpio.length >= 2 && nombreLimpio.length <= 100
  const hayCambios = nombreLimpio !== nombreGuardado

  async function guardarNombre() {
    if (!nombreValido || !hayCambios || guardando) return
    setGuardando(true)
    try {
      const { data } = await apiClient.patch('/users/me', { display_name: nombreLimpio })
      setUser(data)
      addToast({ type: 'success', message: 'Nombre actualizado' })
    } catch (e) {
      addToast({ type: 'error', message: formatApiError(e, 'No pudimos guardar tu nombre') })
    } finally {
      setGuardando(false)
    }
  }

  return (
    <section aria-label={sectionTitle}>
      <SectionHeader title={sectionTitle} desc="Tu nombre, tu correo y tu contraseña." />

      {/* El nombre es el único dato personal que el estudiante puede
          cambiar. Da soporte al derecho de rectificación (Ley 1581 art. 8.c),
          y por eso el cambio queda en la bitácora con el valor anterior. */}
      <SettingsGroup titulo="Perfil">
        <SettingsRow
          etiqueta="Nombre"
          ayuda="Así te saluda Mabel."
          debajo={
            <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'flex-start' }}>
              <Input
                value={nombre}
                onChange={setNombre}
                placeholder="Tu nombre"
                ariaLabel="Tu nombre"
                prefix={<User size={16} style={{ color: 'var(--ink-500)' }} />}
                error={
                  nombreLimpio.length > 0 && !nombreValido
                    ? 'El nombre debe tener entre 2 y 100 caracteres.'
                    : undefined
                }
              />
              {/* Solo aparece cuando hay algo que guardar. Deshabilitado se
                  pintaba en blanco sobre gris claro, con un contraste de
                  1,19:1: un botón que no se leía. */}
              {hayCambios && (
                <PrimaryButton onClick={guardarNombre} disabled={!nombreValido || guardando}>
                  {guardando ? 'Guardando…' : 'Guardar'}
                </PrimaryButton>
              )}
            </div>
          }
        />
        <SettingsRow
          etiqueta="Correo institucional"
          ayuda={<>{email || '—'} · No se puede cambiar.</>}
        />
      </SettingsGroup>

      <SettingsGroup titulo="Seguridad">
        <SettingsRow
          etiqueta="Contraseña"
          control={
            <SecondaryButton onClick={onChangePassword} icon={<Lock size={14} />}>
              Cambiar contraseña
            </SecondaryButton>
          }
        />
      </SettingsGroup>

      {/* Solo lo irreversible va aquí. */}
      <SettingsGroup titulo="Zona de peligro" tono="peligro">
        <SettingsRow
          etiqueta="Eliminar tu cuenta"
          ayuda="Se borran tu cuenta y tus datos personales. No se puede deshacer."
          control={
            <SecondaryButton tono="peligro" onClick={onDeleteAccount} icon={<Trash2 size={14} />}>
              Eliminar cuenta
            </SecondaryButton>
          }
        />
      </SettingsGroup>
    </section>
  )
}

// ---------------------------------------------------------------------------
// ARCO (Mis datos)
// ---------------------------------------------------------------------------

interface ArcoSectionProps {
  onOpenExport: () => void
  onRevokeConsent: () => void
  onDeleteHistory: () => void
  onIrACuenta: () => void
}

function ArcoSection({
  onOpenExport,
  onRevokeConsent,
  onDeleteHistory,
  onIrACuenta,
}: ArcoSectionProps) {
  const sectionTitle = 'Mis datos'
  return (
    <section aria-label={sectionTitle}>
      <SectionHeader title={sectionTitle} desc="Consulta o retira lo que Mabel guarda de ti." />

      <SettingsGroup titulo="Consultar">
        <SettingsRow
          etiqueta="Tus datos"
          ayuda="Tu perfil, tu consentimiento, tus preferencias y cuántas conversaciones, mensajes y reportes tienes. Puedes descargarlos en JSON o CSV."
          control={<SecondaryButton onClick={onOpenExport}>Ver mis datos</SecondaryButton>}
        />
      </SettingsGroup>

      {/* Revocar es reversible: no va en zona de peligro ni en amarillo.
          Hasta el 2026-09-15 era una tarjeta amarilla —el único amarillo de la
          aplicación— que además decía que revocar borraba los datos. */}
      <SettingsGroup titulo="Consentimiento">
        <SettingsRow
          etiqueta="Consentimiento informado"
          ayuda="Puedes revocarlo cuando quieras. Mientras esté revocado no podrás usar Mabel, pero tus datos no se borran y puedes volver a aceptarlo."
          control={<SecondaryButton onClick={onRevokeConsent}>Cambiar o revocar</SecondaryButton>}
        />
      </SettingsGroup>

      {/* Derecho de supresión (Ley 1581 art. 8 lit. e): la ruta existía sin
          botón. La fila es como las demás de la sección; el peso lo lleva el
          diálogo, que dice qué se borra y qué se conserva antes de pedir nada. */}
      <SettingsGroup titulo="Borrar">
        <SettingsRow
          etiqueta="Borrar todas mis conversaciones"
          control={
            <SecondaryButton onClick={onDeleteHistory} icon={<Trash2 size={14} />}>
              Borrar conversaciones
            </SecondaryButton>
          }
        />
      </SettingsGroup>

      {/* Los dos botones dicen lo mismo a la vista, porque la fila ya dice para
          qué; al lector de pantalla, que los lista por su nombre, cada uno le
          dice el suyo (DEF-20, 2026-10-17). */}
      <SettingsGroup titulo="Otros derechos">
        <SettingsRow
          etiqueta="Corregir tu nombre"
          control={
            <SecondaryButton onClick={onIrACuenta} ariaLabel="Ir a Cuenta para corregir tu nombre">
              Ir a Cuenta
            </SecondaryButton>
          }
        />
        <SettingsRow
          etiqueta="Eliminar tu cuenta y tus datos"
          control={
            <SecondaryButton onClick={onIrACuenta} ariaLabel="Ir a Cuenta para eliminar tu cuenta">
              Ir a Cuenta
            </SecondaryButton>
          }
        />
      </SettingsGroup>

      <p className="ajustes-pie">
        Derechos de acceso, rectificación, cancelación y oposición · Ley 1581 de 2012
      </p>
    </section>
  )
}
