import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Lock, Volume2, User, Database } from 'lucide-react'
import { usePreferencesStore } from '../../stores/preferencesStore'
import { useAuthStore } from '../../stores/authStore'
import { TEXTO_DE_SECCION } from './textosDeAjustes'
import ResumenDeLaCuenta from './ResumenDeLaCuenta'
import { useToastStore } from '../../stores/toastStore'
import { useKeyboardShortcuts } from '../../hooks/useKeyboardShortcuts'
import { useDialogoModal } from '../../hooks/useDialogoModal'
import { useAutoguardado } from '../../hooks/useAutoguardado'
import DeleteAccountModal from './DeleteAccountModal'
import DeleteHistoryModal from './DeleteHistoryModal'
import RevokeConsentModal from './RevokeConsentModal'
import ArcoExportModal from './ArcoExportModal'
import ChangePasswordModal from './ChangePasswordModal'
import ConfirmHideHistoryModal from './ConfirmHideHistoryModal'
import type { TabId } from '../../types/studentOutlet'

// Settings overlay primitives (Cap 6.4)
import SettingsNavItem from './primitives/SettingsNavItem'
import Scrollable from '../ui/Scrollable'
import CloseButton from './CloseButton'
import { useHistorialYAlcance } from '../../hooks/useHistorialYAlcance'
import { useVistaPreviaDeLaVoz } from '../../hooks/useVistaPreviaDeLaVoz'
import { useDesplazamientoDeAvisos } from '../../hooks/useDesplazamientoDeAvisos'
import PrivacidadSection from './PrivacidadSection'
import VoiceSection from './VoiceSection'
import CuentaSection from './CuentaSection'
import ArcoSection from './ArcoSection'

// Un enlace con una pestaña que no existe (como la de Accesibilidad, que se
// retiró con la decisión 25) cae en la primera. Desde 2026-09-15 es 'account'.
const VALID_TABS: ReadonlySet<TabId> = new Set(['privacy', 'voice', 'account', 'arco'])

interface SectionDef {
  id: TabId
  icon: ReactNode
  title: string
  subtitle: string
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
    title: TEXTO_DE_SECCION.account.titulo,
    subtitle: TEXTO_DE_SECCION.account.subtitulo,
  },
  {
    id: 'privacy',
    icon: <Lock size={16} />,
    title: TEXTO_DE_SECCION.privacy.titulo,
    subtitle: TEXTO_DE_SECCION.privacy.subtitulo,
  },
  // Hubo una pestaña «Accesibilidad» con alto contraste, tamaño de letra y
  // subtítulos. Los dos primeros nunca tuvieron efecto y se retiraron con el
  // resaltado de palabras, que ahora está siempre encendido (decisiones 25 y
  // 49 del PO, 2026-10-17).
  {
    id: 'voice',
    icon: <Volume2 size={16} />,
    title: TEXTO_DE_SECCION.voice.titulo,
    subtitle: TEXTO_DE_SECCION.voice.subtitulo,
  },
  {
    id: 'arco',
    icon: <Database size={16} />,
    title: TEXTO_DE_SECCION.arco.titulo,
    subtitle: TEXTO_DE_SECCION.arco.subtitulo,
  },
]

/** Lo que Privacidad guarda sola. `save_history` no está aquí a propósito. */
interface ParchePrivacidad {
  checkinEnabled: boolean
}

/** Lo que Voz guarda solo. Se persiste coercido por el maestro. */
interface ParcheVoz {
  voiceEnabled: boolean
  voiceModeEnabled: boolean
  ttsEnabled: boolean
}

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
  const {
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
  } = useHistorialYAlcance(open)
  const [checkinEnabled, setCheckinEnabled] = useState(true)
  // Voice gating (paquete 2026-05-23): voice_enabled master + sub
  // voice_mode_enabled. Defaults a TRUE para no romper cuentas pre-existentes.
  const [voiceEnabled, setVoiceEnabled] = useState(true)
  const [voiceModeEnabled, setVoiceModeEnabled] = useState(true)
  const [ttsEnabled, setTtsEnabled] = useState(true)
  const { previewPlaying, previewVoice } = useVistaPreviaDeLaVoz()

  // Active tab — start with the prop value; the parent can change it
  // between mounts via `initialTab` and we react to that.
  const [activeTab, setActiveTab] = useState<TabId>(
    VALID_TABS.has(initialTabProp) ? initialTabProp : 'privacy',
  )

  // When the parent re-opens the modal with a different `initialTab`,
  // jump to it. (e.g. UserMenu deeplinks "account" vs "privacy".)
  useEffect(() => {
    if (open && VALID_TABS.has(initialTabProp)) {
      // Deuda conocida de `eslint.config.js`: la regla no analizaba este componente mientras era un solo
      // bloque (el compilador de React no lo entendía) y, al partirlo, la ve. Es la sincronización de siempre.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setActiveTab(initialTabProp)
    }
  }, [open, initialTabProp])

  // Modal states
  const [showDelete, setShowDelete] = useState(false)
  const [showRevoke, setShowRevoke] = useState(false)
  const [showArco, setShowArco] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [showDeleteHistory, setShowDeleteHistory] = useState(false)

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

  const navRef = useDesplazamientoDeAvisos(open, activeTab)

  // Hydrate from preferences
  useEffect(() => {
    if (preferences && !guardadoEnCurso) {
      setSaveHistory(preferences.save_history)
      // Deuda conocida de `eslint.config.js`: la regla no analizaba este componente mientras era un solo
      // bloque (el compilador de React no lo entendía) y, al partirlo, la ve. Es la sincronización de siempre.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCheckinEnabled(preferences.checkin_enabled)
      const acc = preferences.accessibility as Record<string, unknown> | null
      // OPT-IN para autoplay TTS en chat texto (bug 2026-05-23: antes
      // era opt-out, leia mensajes sin permiso a usuarios nuevos).
      setTtsEnabled(acc?.tts_enabled === true)
      // Voice gating — defaults TRUE para no romper usuarios legacy.
      setVoiceEnabled(acc?.voice_enabled !== false)
      setVoiceModeEnabled(acc?.voice_mode_enabled !== false)
    }
  }, [preferences, guardadoEnCurso, setSaveHistory])

  // Reset sub-modal flags when the parent Settings is dismissed. Without
  // this, the component stays mounted (returns null when !open) and any
  // sub-modal that was open at close time would re-appear on next reopen.
  // Especially important for destructive sub-modals: an aborted
  // "Eliminar cuenta" or "Cambiar contraseña" shouldn't ambush the user
  // the next time they open Settings.
  useEffect(() => {
    if (!open) {
      // Deuda conocida de `eslint.config.js`: la regla no analizaba este componente mientras era un solo
      // bloque (el compilador de React no lo entendía) y, al partirlo, la ve. Es la sincronización de siempre.
      // eslint-disable-next-line react-hooks/set-state-in-effect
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

  async function persistirVoz(parche: Partial<ParcheVoz>) {
    // El parche manda sobre el estado: al cerrar Ajustes se envía lo
    // pendiente en el acto, y ahí React puede no haber re-renderizado
    // todavía con el valor que se acaba de tocar.
    const v = { voiceEnabled, voiceModeEnabled, ttsEnabled, ...parche }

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
    // Sin `tts_voice` ni `preferred_chat_mode`: la voz no se elige (decisión
    // 24) y el modo al abrir no tiene control. El servidor conserva lo que
    // hubiera, porque solo escribe lo que llega.
    await updatePreferences({
      accessibility: {
        ...((preferences?.accessibility as Record<string, unknown>) || {}),
        voice_enabled: v.voiceEnabled,
        voice_mode_enabled: v.voiceModeEnabled,
        tts_enabled: v.ttsEnabled,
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
          // 980 px y contenido a todo el ancho (decisión del equipo de desarrollo, 2026-12-02).
          width: 'min(100%, 980px)',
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
              padding: 'var(--space-3) 18px',
              borderBottom: '1px solid var(--ink-200)',
              display: 'flex',
              alignItems: 'center',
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
                queda visible siempre. En desktop, el close vive en la
                cabecera del contenido, junto al título de la sección.
                Redesign mobile 2026-05-26. */}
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
          <ResumenDeLaCuenta nombre={user?.display_name ?? null} correo={user?.email ?? ''} />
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
          {/* Título y descripción de la sección, a la altura de «Ajustes» (2026-12-02);
              en el móvil se oculta y el título va en la sección. */}
          <div
            className="settings-content-header"
            style={{
              padding: 'var(--space-3) var(--space-7)',
              borderBottom: '1px solid var(--ink-200)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 16,
              flexShrink: 0,
            }}
          >
            <div style={{ minWidth: 0 }}>
              <h2 className="settings-content-header-title">{currentSection.title}</h2>
              <p className="settings-content-header-desc">
                {TEXTO_DE_SECCION[currentSection.id].descripcion}
              </p>
            </div>
            <CloseButton onClose={handleClose} />
          </div>

          {/* Content scrollable */}
          <Scrollable
            className="settings-content-inner"
            wrapperStyle={{ flex: 1 }}
            style={{ padding: 'var(--space-6) var(--space-7) var(--space-7)' }}
          >
            <div>
              {activeTab === 'privacy' && (
                <PrivacidadSection
                  saveHistory={saveHistory}
                  setSaveHistory={handleSaveHistoryChange}
                  checkinEnabled={checkinEnabled}
                  setCheckinEnabled={cambiarCheckin}
                  onIrAMisDatos={() => setActiveTab('arco')}
                />
              )}

              {activeTab === 'voice' && (
                <VoiceSection
                  voiceEnabled={voiceEnabled}
                  setVoiceEnabled={cambiarVozMaestro}
                  voiceModeEnabled={voiceModeEnabled}
                  setVoiceModeEnabled={cambiarModoVoz}
                  ttsEnabled={ttsEnabled}
                  setTtsEnabled={cambiarLecturaEnChat}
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
        onAlcanceReducido={pedirAlcance}
      />
      <ArcoExportModal open={showArco} onClose={() => setShowArco(false)} />
      <ChangePasswordModal open={showPassword} onClose={() => setShowPassword(false)} />
      <ConfirmHideHistoryModal
        open={showHideHistory}
        scope={consentScope}
        alApagar={alApagarHistorial}
        comprobacion={comprobacionDelAlcance}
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

// ---------------------------------------------------------------------------
// Privacidad
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Voz
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Cuenta
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// ARCO (Mis datos)
// ---------------------------------------------------------------------------
