import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Lock, Volume2, User, Database, X, Shield, AlertTriangle, Trash2, Mail } from 'lucide-react'
import { usePreferencesStore } from '../stores/preferencesStore'
import { useAuthStore } from '../stores/authStore'
import { useToastStore } from '../stores/toastStore'
import { useKeyboardShortcuts } from '../hooks/useKeyboardShortcuts'
import { useAutoguardado } from '../hooks/useAutoguardado'
import apiClient from '../api/client'
import { formatApiError } from '../utils/apiError'
import Input from '../components/settings/primitives/Input'
import Segmented from '../components/ui/Segmented'
import DeleteAccountModal from '../components/settings/DeleteAccountModal'
import RevokeConsentModal from '../components/settings/RevokeConsentModal'
import ArcoExportModal from '../components/settings/ArcoExportModal'
import ChangePasswordModal from '../components/settings/ChangePasswordModal'
import ConfirmHideHistoryModal from '../components/settings/ConfirmHideHistoryModal'
import { useChatStore } from '../stores/chatStore'

// Settings overlay primitives (Cap 6.4)
import SettingsField from '../components/settings/primitives/SettingsField'
import Toggle from '../components/settings/primitives/Toggle'
import Card from '../components/settings/primitives/Card'
import PrimaryButton from '../components/settings/primitives/PrimaryButton'
import SaveBar from '../components/settings/primitives/SaveBar'
import SettingsNavItem from '../components/settings/primitives/SettingsNavItem'
import SectionHeader from '../components/settings/primitives/SectionHeader'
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
    subtitle: 'Datos y consentimiento',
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
    subtitle: 'Modo voz, TTS y subtítulos',
  },
  {
    id: 'arco',
    icon: <Database size={16} />,
    title: 'Mis datos (ARCO)',
    subtitle: 'Tus datos personales',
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
  const anySubModalOpen = showDelete || showRevoke || showArco || showPassword || showHideHistory
  useKeyboardShortcuts(open && !anySubModalOpen ? { esc: handleClose } : {})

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

    // COERCIÓN CRÍTICA: con el maestro `voice_enabled` apagado, los tres
    // sub-interruptores se persisten en false. Sin esto quedaba guardado
    // un estado incoherente que `Chat.tsx` leía como `acc?.tts_enabled
    // === true` y usaba para hablar en voz alta sin permiso — la misma
    // regresión que el arreglo de opt-in buscaba evitar. Auditoría
    // 2026-05-23.
    const maestro = v.voiceEnabled
    await updatePreferences({
      tts_voice: ttsVoice || null,
      preferred_chat_mode: chatMode,
      accessibility: {
        ...((preferences?.accessibility as Record<string, unknown>) || {}),
        voice_enabled: maestro,
        voice_mode_enabled: maestro ? v.voiceModeEnabled : false,
        tts_enabled: maestro ? v.ttsEnabled : false,
        subtitles: maestro ? v.subtitles : false,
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
        onClick={(e) => e.stopPropagation()}
        className="scale-in settings-modal-shell"
        role="dialog"
        aria-modal="true"
        aria-label="Ajustes"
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
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  color: 'var(--ink-400)',
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                  marginBottom: 6,
                }}
              >
                Ajustes
              </div>
              <div
                className="settings-sidebar-header-title"
                style={{
                  fontSize: 18,
                  fontWeight: 700,
                  color: 'var(--ink-900)',
                  letterSpacing: '-0.015em',
                }}
              >
                Preferencias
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
              <span style={{ color: 'var(--ink-400)' }}>Ajustes</span>
              <span style={{ margin: '0 8px', color: 'var(--ink-300)' }}>/</span>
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
                />
              )}
            </div>
          </Scrollable>
        </div>
      </div>

      {/* Modals — APIs preserved exactly (open/onClose + currentScope) */}
      <DeleteAccountModal open={showDelete} onClose={() => setShowDelete(false)} />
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
      title="Cerrar (Esc)"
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

/**
 * Sustituye al botón «Guardar cambios» en las secciones que se guardan
 * solas. No es decoración: sin ninguna señal, la ausencia del botón se
 * lee como que falta algo, y quien no lo encuentra se va sin creer que
 * su cambio quedó hecho. El aviso emergente confirma cada guardado; esta
 * línea explica, antes de tocar nada, por qué no hay que buscar el botón.
 */
function NotaGuardadoAutomatico() {
  return (
    <p
      style={{
        marginTop: 24,
        paddingTop: 18,
        borderTop: '1px solid var(--ink-100)',
        margin: '24px 0 0',
        fontSize: 'var(--text-sm)',
        color: 'var(--ink-500)',
      }}
    >
      Los cambios se guardan solos.
    </p>
  )
}

interface PrivacidadSectionProps {
  saveHistory: boolean
  setSaveHistory: (v: boolean) => void
  checkinEnabled: boolean
  setCheckinEnabled: (v: boolean) => void
}

function PrivacidadSection({
  saveHistory,
  setSaveHistory,
  checkinEnabled,
  setCheckinEnabled,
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
      <SectionHeader title={sectionTitle} desc="Controla que guarda Mabel y como lo usa." />
      <Toggle
        checked={saveHistory}
        onChange={setSaveHistory}
        label="Guardar historial de conversaciones"
        hint="Si esta activo, las conversaciones quedan en tu historial para revisitas y aporta al estudio."
      />
      <Toggle
        checked={checkinEnabled}
        onChange={setCheckinEnabled}
        label="Check-in emocional al inicio"
        hint="Pregunta opcional sobre tu estado emocional cuando inicias sesión."
      />

      {/* Las cards de "Derechos ARCO" y "Consentimiento informado" se
          movieron exclusivamente a la tab "Mis datos (ARCO)" para
          eliminar duplicacion. Privacidad queda como el centro de los
          toggles cotidianos; ARCO concentra los derechos legales Ley
          1581. Auditoria UX 2026-05-23.

          Pista de discoverability: pequeño link debajo de los toggles
          que apunta a la tab ARCO, sin re-introducir la duplicacion. */}
      <p
        style={{
          marginTop: 16,
          fontSize: 12.5,
          color: 'var(--ink-500)',
          lineHeight: 1.5,
        }}
      >
        Para exportar tus datos o revocar tu consentimiento, consulta la pestaña{' '}
        <strong style={{ color: 'var(--ink-700)' }}>Mis datos (ARCO)</strong>.
      </p>

      <NotaGuardadoAutomatico />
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
          label="Tamano de fuente"
          hint="Afecta el cuerpo del texto. Persiste entre sesiones."
        >
          <Segmented<'small' | 'normal' | 'large'>
            value={fontSize}
            onChange={setFontSize}
            options={[
              { value: 'small', label: 'Pequena' },
              { value: 'normal', label: 'Normal' },
              { value: 'large', label: 'Grande' },
            ]}
            ariaLabel="Tamano de fuente"
          />
        </SettingsField>
      </div>
      <Toggle
        checked={subtitles}
        onChange={setSubtitles}
        label="Subtitulos TTS"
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
      <SectionHeader
        title={sectionTitle}
        desc="Decide si quieres oír a Mabel y cómo prefieres interactuar."
      />

      {/* Master: voice_enabled */}
      <Toggle
        checked={voiceEnabled}
        onChange={setVoiceEnabled}
        label="Voz de Mabel"
        hint="Permite que Mabel responda con voz sintetizada. Si lo desactivas, todas las respuestas serán solo texto y no podrás entrar al modo voz 2D."
      />

      {/* Preview de la voz — útil para que la persona escuche un sample
          antes de decidir si activa el TTS en chat texto. Funciona solo
          si voice_enabled = true. */}
      <div
        style={{
          marginTop: 10,
          opacity: voiceEnabled ? 1 : 0.5,
          pointerEvents: voiceEnabled ? 'auto' : 'none',
        }}
      >
        <PrimaryButton onClick={previewVoice} disabled={previewPlaying || !voiceEnabled}>
          {previewPlaying ? 'Reproduciendo...' : 'Probar voz'}
        </PrimaryButton>
      </div>

      {/* voice_mode_enabled — gated.
          A11y: pasamos `disabled={!voiceEnabled}` AL Toggle, no solo
          pointerEvents al wrapper, sino keyboard users (Tab + Space)
          pueden activarlo aunque visualmente parezca off. */}
      <div
        style={{
          paddingTop: 22,
          opacity: voiceEnabled ? 1 : 0.5,
        }}
      >
        <Toggle
          checked={voiceEnabled && voiceModeEnabled}
          onChange={setVoiceModeEnabled}
          label="Modo voz 2D"
          hint="Muestra el botón 'Modo voz' en la cabecera del chat para entrar al modo conversación por voz con avatar 2D animado de Mabel."
          disabled={!voiceEnabled}
        />
      </div>

      {/* tts_enabled — autoplay en chat texto, gated */}
      <div
        style={{
          paddingTop: 22,
          opacity: voiceEnabled ? 1 : 0.5,
        }}
      >
        <Toggle
          checked={voiceEnabled && ttsEnabled}
          onChange={setTtsEnabled}
          label="Mabel lee sus respuestas en chat texto"
          hint="Cuando Mabel responde en el chat de texto, su mensaje se reproduce automáticamente en voz alta sin que tengas que pedirlo."
          disabled={!voiceEnabled}
        />
      </div>

      {/* subtitles — movido desde Accesibilidad, gated */}
      <div
        style={{
          paddingTop: 22,
          opacity: voiceEnabled ? 1 : 0.5,
        }}
      >
        <Toggle
          checked={voiceEnabled && subtitles}
          onChange={setSubtitles}
          label="Resaltar palabras mientras Mabel habla"
          hint="En cualquier mensaje que se reproduzca por voz, resalta en su burbuja la palabra que está pronunciando ahora mismo — útil para seguir el ritmo y para baja audición."
          disabled={!voiceEnabled}
        />
      </div>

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

      <NotaGuardadoAutomatico />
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
      <SectionHeader title={sectionTitle} desc="Tu perfil y seguridad." />

      {/* El nombre es el único dato personal que el estudiante puede
          cambiar, y hasta 2026-09-15 no había forma de hacerlo: se fijaba
          al registrarse y quedaba así. Es el que encabeza el saludo del
          inicio y el que ve el revisor clínico, así que un error de
          escritura acompañaba para siempre.

          Da soporte al derecho de rectificación (Ley 1581 art. 8.c), y por
          eso el cambio queda en la bitácora con el valor anterior. */}
      <SettingsField
        label="Nombre"
        hint="Así te saluda Mabel. Puedes cambiarlo cuando quieras."
      >
        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
          <Input
            value={nombre}
            onChange={setNombre}
            placeholder="Tu nombre"
            ariaLabel="Tu nombre"
            prefix={<User size={16} style={{ color: 'var(--ink-400)' }} />}
            error={
              nombreLimpio.length > 0 && !nombreValido
                ? 'El nombre debe tener entre 2 y 100 caracteres.'
                : undefined
            }
          />
          <PrimaryButton
            onClick={guardarNombre}
            disabled={!nombreValido || !hayCambios || guardando}
          >
            {guardando ? 'Guardando…' : 'Guardar'}
          </PrimaryButton>
        </div>
      </SettingsField>

      <div style={{ marginTop: 28 }} />

      {/* Era un div que hacía de encabezado —texto corto, negrita, colgado
          encima de lo que presenta—. `<h3>` porque el título de la sección
          que pinta `SectionHeader` es un `<h2>`, y no se salta nivel.
          `margin: 0` delante anula el margen propio del navegador; el
          `marginBottom: 12` que ya había sigue mandando después. */}
      <h3
        style={{
          margin: 0,
          fontSize: 14,
          fontWeight: 700,
          color: 'var(--ink-900)',
          marginBottom: 12,
        }}
      >
        Cambiar contraseña
      </h3>
      <PrimaryButton onClick={onChangePassword} icon={<Lock size={15} />}>
        Cambiar contraseña
      </PrimaryButton>

      <div style={{ marginTop: 28 }}>
        <SettingsField label="Email" hint="No se puede cambiar el email asociado a tu cuenta.">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '10px 14px',
              background: 'var(--ink-50)',
              border: '1px solid var(--ink-200)',
              borderRadius: 10,
              color: 'var(--ink-700)',
              fontSize: 14,
            }}
          >
            <Mail size={16} style={{ color: 'var(--ink-400)' }} />
            <span>{email || '-'}</span>
          </div>
        </SettingsField>
      </div>

      {/* Danger zone */}
      {/* Bloque con encabezado propio → región con nombre, y el nombre lo
          pone ese encabezado. Aquí sí se puede usar `aria-labelledby`: el
          `<h3>` es de esta vista, no de un primitivo compartido. */}
      <section
        aria-labelledby="zona-de-peligro"
        style={{
          marginTop: 36,
          padding: 20,
          border: '1px solid var(--danger-200)',
          borderRadius: 14,
          background: 'var(--danger-50)',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            marginBottom: 6,
          }}
        >
          <AlertTriangle size={16} style={{ color: 'var(--danger-600)' }} />
          <h3
            id="zona-de-peligro"
            style={{
              margin: 0,
              fontSize: 14,
              fontWeight: 700,
              color: 'var(--danger-700)',
            }}
          >
            Zona de peligro
          </h3>
        </div>
        <p
          style={{
            fontSize: 13,
            color: 'var(--ink-700)',
            lineHeight: 1.5,
            margin: '0 0 14px',
          }}
        >
          Estas acciones son irreversibles. Procede con precaución.
        </p>
        <button
          type="button"
          onClick={onDeleteAccount}
          style={{
            padding: '9px 16px',
            border: '1px solid var(--danger-600)',
            color: 'var(--danger-600)',
            background: '#fff',
            borderRadius: 8,
            fontSize: 13,
            fontWeight: 600,
            cursor: 'pointer',
            fontFamily: 'var(--font-sans)',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <Trash2 size={14} /> Eliminar cuenta
        </button>
      </section>
    </section>
  )
}

// ---------------------------------------------------------------------------
// ARCO (Mis datos)
// ---------------------------------------------------------------------------

interface ArcoSectionProps {
  onOpenExport: () => void
  onRevokeConsent: () => void
}

function ArcoSection({ onOpenExport, onRevokeConsent }: ArcoSectionProps) {
  const sectionTitle = 'Mis datos (ARCO)'
  return (
    <section aria-label={sectionTitle}>
      <SectionHeader
        title={sectionTitle}
        desc="Ley 1581 de 2012 - derecho a Acceso, Rectificación, Cancelación y Oposición."
      />
      <p
        style={{
          fontSize: 14,
          color: 'var(--ink-600)',
          lineHeight: 1.5,
          marginBottom: 16,
        }}
      >
        Según la Ley 1581 de 2012, tienes derecho a acceder, rectificar, cancelar y oponerte al
        tratamiento de tus datos personales. Descarga tu información en formato JSON o CSV para
        revisarla.
      </p>
      <PrimaryButton onClick={onOpenExport}>Ver mis datos</PrimaryButton>

      <div style={{ marginTop: 36 }}>
        <Card
          style={{
            background: 'var(--warn-50)',
            borderColor: 'var(--warn-200)',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              marginBottom: 8,
            }}
          >
            <Shield size={16} style={{ color: 'var(--warn-600)' }} />
            {/* Otro div que hacía de encabezado. Se queda en `<h3>` —bajo el
                `<h2>` de la sección— y no se envuelve en `<section>`: el
                bloque lo dibuja `Card`, un primitivo compartido que no
                acepta `aria-labelledby`, y este encargo no toca esos
                ficheros. */}
            <h3 style={{ margin: 0, fontSize: 14.5, fontWeight: 700 }}>
              Consentimiento informado
            </h3>
          </div>
          <p
            style={{
              fontSize: 13,
              color: 'var(--ink-700)',
              lineHeight: 1.5,
              margin: '4px 0 14px',
            }}
          >
            Puedes revocar tu consentimiento en cualquier momento. Esto eliminara tus datos y
            finalizara tu acceso al servicio.
          </p>
          <button
            type="button"
            onClick={onRevokeConsent}
            style={{
              padding: '8px 14px',
              border: '1px solid var(--warn-600)',
              color: 'var(--warn-700)',
              background: 'transparent',
              borderRadius: 8,
              fontSize: 13,
              fontWeight: 600,
              cursor: 'pointer',
              fontFamily: 'var(--font-sans)',
            }}
          >
            Revocar consentimiento
          </button>
        </Card>
      </div>
    </section>
  )
}
