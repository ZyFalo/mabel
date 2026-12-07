import { useEffect, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, MessageCircle, Plus, Search } from 'lucide-react'
import { useChatStore } from '../../stores/chatStore'
import { useAuthStore } from '../../stores/authStore'
import { usePreferencesStore } from '../../stores/preferencesStore'
import { useToastStore } from '../../stores/toastStore'
import EscudoDeLaInstitucion from '../ui/EscudoDeLaInstitucion'
import { INSTITUCION } from '../../constants/institucion'
import SessionSearchModal from '../chat/SessionSearchModal'
import ListaDeSesiones from './barraLateral/ListaDeSesiones'
import PieDeLaBarra from './barraLateral/PieDeLaBarra'
import ConfirmDeleteSessionModal from '../chat/ConfirmDeleteSessionModal'
import { eliminarSesion, ocultarSesion } from '../../api/sesiones'
import { purgarCachesDeLaApi } from '../../utils/sesionEnElDispositivo'
import type { TabId as SettingsTabId } from '../../types/studentOutlet'
import { COLLAPSE_DURATION, SIDEBAR_COLLAPSED, SIDEBAR_EXPANDED } from './barraLateral/constantes'
import { SessionItem, getInitials, groupByDate, nombrePorDefecto } from './barraLateral/ayudas'
import Label from './barraLateral/Label'
import SidebarItem from './barraLateral/SidebarItem'

interface StudentSidebarV3Props {
  open: boolean
  onToggle: () => void
  onNewChat?: () => void
  /**
   * Open the Settings modal. Accepts an optional `tab` so UserMenu shortcuts
   * (Perfil → 'account', Privacidad → 'privacy') can deeplink.
   */
  onOpenSettings?: (tab?: SettingsTabId) => void
  /** Opens the shared CrisisOverlay hosted by StudentLayout. */
  /** When true, sidebar renders as mobile drawer (always 268px, fixed position). */
  mobileDrawer?: boolean
}

// ----- Inline primitives --------------------------------------------------

// ----- Main component ----------------------------------------------------

export default function StudentSidebarV3({
  open,
  onToggle,
  onNewChat,
  onOpenSettings,
  mobileDrawer = false,
}: StudentSidebarV3Props) {
  const navigate = useNavigate()
  const params = useParams()
  const user = useAuthStore((s) => s.user)
  const [userMenuOpen, setUserMenuOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const profileButtonRef = useRef<HTMLButtonElement | null>(null)
  // Solo los campos que esta barra pinta o usa, con `useShallow`: la barra está
  // montada durante toda la conversación, y con el almacén entero cada token de
  // la respuesta (`streamingText`) la repintaba (E-5). Un campo nuevo que pinte
  // tiene que entrar aquí; `barra-lateral-sin-repintados.test.tsx` vigila los
  // que ya están.
  const { sessions, loadSessions, isLoadingSessions, saveHistoryEnabled, renameSession } =
    useChatStore(
      useShallow((s) => ({
        sessions: s.sessions,
        loadSessions: s.loadSessions,
        isLoadingSessions: s.isLoadingSessions,
        saveHistoryEnabled: s.saveHistoryEnabled,
        renameSession: s.renameSession,
      })),
    )
  const preferences = usePreferencesStore((s) => s.preferences)
  const offlineReread = usePreferencesStore((s) => s.offlineReread)
  const waitingForServer = usePreferencesStore((s) => s.waitingForServer)
  const addToast = useToastStore((s) => s.addToast)

  // Estado del flujo "eliminar sesión" — el modal de confirmación se
  // dispara desde el menú 3-puntos. Mantenemos `pendingDelete` para
  // saber qué sesión confirmar y `submittingDelete` para deshabilitar
  // el botón mientras el DELETE está en vuelo.
  const [pendingDelete, setPendingDelete] = useState<SessionItem | null>(null)
  const [submittingDelete, setSubmittingDelete] = useState(false)
  // Qué fila se está renombrando, por id. Null = ninguna.
  const [pendingRename, setPendingRename] = useState<string | null>(null)

  async function handleHideSession(s: SessionItem) {
    // Soft hide: la sesión deja de aparecer en el sidebar pero queda
    // en BD. Re-fetch para reflejar la lista nueva (con índice parcial
    // del backend, no debería traerla más).
    try {
      await ocultarSesion(s.id)
      addToast({
        type: 'success',
        message: 'Conversación quitada de tu barra lateral',
      })
      // Si estabas viendo esta sesión, navegar al Home (ya no la verás
      // en el listado, mejor sacar al usuario del estado huérfano).
      if (params.id === s.id) navigate('/home')
      // Lo que la caché guardaba de ella se va con ella: si no, sin red se
      // podría releer (2026-12-07). Antes de volver a pedir la lista.
      await purgarCachesDeLaApi()
      await loadSessions()
    } catch {
      addToast({
        type: 'error',
        message: 'No pudimos ocultar la conversación. Intenta de nuevo.',
      })
    }
  }

  function handleRequestDelete(s: SessionItem) {
    setPendingDelete(s)
  }

  // Renombrar desde la lista. Se edita SOBRE la propia fila y no en un
  // modal: ya hay doce en la aplicación, y para cambiar tres palabras no
  // hace falta tapar la pantalla. Tampoco `window.prompt`, que ignora el
  // diseño y deja fuera a quien usa lector de pantalla.
  function handleRequestRename(s: SessionItem) {
    setPendingRename(s.id)
  }

  async function handleRename(sessionId: string, nombre: string) {
    const limpio = nombre.trim()
    setPendingRename(null)
    // Sin cambios no se llama al servidor: renombrar a lo mismo gastaría
    // una petición y escribiría una fila igual a la que ya estaba.
    const actual = sessions.find((s) => s.id === sessionId)?.topic_hint ?? ''
    if (!limpio || limpio === actual) return
    try {
      await renameSession(sessionId, limpio)
    } catch {
      addToast({
        type: 'error',
        message: 'No pudimos cambiar el nombre. Intenta de nuevo.',
      })
    }
  }

  async function handleConfirmDelete() {
    if (!pendingDelete) return
    setSubmittingDelete(true)
    try {
      await eliminarSesion(pendingDelete.id)
      addToast({
        type: 'success',
        message: 'Conversación eliminada definitivamente',
      })
      if (params.id === pendingDelete.id) navigate('/home')
      await purgarCachesDeLaApi() // Como al ocultarla (2026-12-07).
      await loadSessions()
      setPendingDelete(null)
    } catch {
      addToast({
        type: 'error',
        message: 'No pudimos eliminar la conversación. Intenta de nuevo.',
      })
    } finally {
      setSubmittingDelete(false)
    }
  }

  useEffect(() => {
    loadSessions()
  }, [loadSessions])

  // Sin red, al abrir la aplicación, las preferencias no se pueden leer y no se
  // sabe si el historial está encendido. Si el navegador guarda la lista de la
  // cuenta (`offlineReread`), se muestra esa lista, que es lo que promete el
  // aviso de «Sin conexión», en vez de decir «Historial desactivado» (2026-12-07).
  // Al volver la red manda la preferencia.
  const historyEnabled =
    preferences && typeof preferences.save_history === 'boolean'
      ? preferences.save_history
      : offlineReread || waitingForServer || saveHistoryEnabled

  function handleNewSession() {
    // Lazy session creation (2026-05-23): el sidebar "Nueva sesión"
    // ya NO crea sesión en BD. Navega al Home para que el estudiante
    // decida cómo arrancar (mensaje directo o check-in primero). La
    // sesión nace solo cuando hay acción real: submit del check-in o
    // primer mensaje. Esto evita el patrón previo donde cada click
    // en "Nueva sesión" creaba una sesión que muchas veces quedaba
    // sin uso, ensuciando el sidebar y las métricas.
    if (onNewChat) {
      onNewChat()
      return
    }
    navigate('/home')
  }

  function handleSessionClick(s: SessionItem) {
    if (s.ended_at) {
      navigate(`/session/${s.id}/detail`)
    } else {
      navigate(`/session/${s.id}/chat`)
    }
  }

  function handleSettings() {
    // Settings is no longer a route — it's a modal opened via the prop.
    onOpenSettings?.()
  }

  // Mobile drawer always renders the expanded variant.
  const isOpen = open || mobileDrawer
  const groups = groupByDate(sessions as SessionItem[])
  const initials = getInitials(user?.display_name, user?.email)
  const displayName = user?.display_name || user?.email || 'Usuario'
  const email = user?.email || ''

  return (
    <>
      <SessionSearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        sessions={sessions as SessionItem[]}
      />
      <aside
        style={{
          width: isOpen ? SIDEBAR_EXPANDED : SIDEBAR_COLLAPSED,
          height: '100%',
          flexShrink: 0,
          background: 'var(--ink-50)',
          borderRight: '1px solid var(--ink-200)',
          display: 'flex',
          flexDirection: 'column',
          position: 'relative',
          zIndex: 30,
          transition: mobileDrawer ? undefined : `width ${COLLAPSE_DURATION}ms var(--ease-out)`,
          fontFamily: 'var(--font-sans)',
          // Sin conexión, el aviso de `OfflineBanner` (fijo abajo, por encima)
          // tapaba el pie de la barra: el menú de la cuenta, con Ajustes y
          // Cerrar sesión, no se podía pulsar (2026-12-07). Como el <main>,
          // la barra reserva su alto; con red la variable no existe y vale 0.
          paddingBottom: 'var(--offline-banner-h, 0px)',
          // NOTE: NO overflow:hidden here. The floating collapse toggle
          // overflows 12px to the right (right: -12px) and must remain
          // visible. Internal overflow is handled per-section (sessions
          // list has overflow-y auto + overflow-x hidden; labels clip via
          // their own grid-template-columns trick).
        }}
      >
        {/* Mini-banda brand SOLO en mobileDrawer: cubre el área del notch
          DENTRO del sidebar para que cuando el drawer está abierto y
          tapa la mini-banda externa del StudentLayout, el status bar
          de iOS siga teniendo fondo brand red.
          Comparte la clase `.pwa-notch-band` con la banda externa —
          ambas se renderizan solo cuando `@media (display-mode:
          standalone)` (CR-C3 review 2026-05-27). */}
        {mobileDrawer && (
          <div
            aria-hidden
            className="pwa-notch-band"
            style={{
              height: 'var(--safe-top)',
              background:
                'linear-gradient(160deg, var(--mabel-700) 0%, var(--mabel-600) 60%, var(--mabel-800) 100%)',
              flexShrink: 0,
            }}
          />
        )}
        {/* Brand header — Avatar M anchored left, label fades.
          En mobileDrawer NO añadimos safe-top al padding porque la
          mini-banda de arriba ya empuja el header debajo del notch.

          Es un `<Link>` y no un `div` con `onClick`: el logo lleva al
          inicio —donde se empieza una conversación—, que es lo que la
          gente intenta al pulsarlo, y como enlace de verdad se alcanza con
          el tabulador y se anuncia como enlace. El aro de foco lo pone la
          regla global de `index.css` para `a[href]`, así que aquí no hay
          nada que estilar; lo único que se quita es el subrayado.

          El `aria-label` fija el nombre accesible en los dos estados:
          plegado, el rótulo va con `aria-hidden` y el enlace se quedaría
          llamándose «Escudo <nombre de la institución>» (el `alt` de la
          imagen), que no dice a dónde lleva. */}
        <Link
          to="/home"
          aria-label="Mabel — ir al inicio"
          title={isOpen ? undefined : 'Inicio'}
          style={{
            padding: isOpen ? '14px 16px' : '14px 0',
            display: 'flex',
            alignItems: 'center',
            gap: isOpen ? 10 : 0,
            justifyContent: isOpen ? 'flex-start' : 'center',
            textDecoration: 'none',
            color: 'inherit',
            // El enlace se ajusta a su contenido en vez de ocupar la franja
            // entera, y `alignSelf` lo coloca (el `<aside>` es una columna
            // flexible, así que aquí sí manda).
            //
            // Por qué: el botón flotante de plegar vive en `right: -12` con
            // 24 px de lado, así que invade 12 px de la barra —plegada
            // ocupa de x48 a x72 sobre 60 de ancho; abierta, de x256 a x280
            // sobre 268—. Con el enlace a todo lo ancho, esos 12 px caían
            // DENTRO de su área pulsable: 288 px² en los que el estudiante
            // cree pulsar el logo y pulsa el botón de plegar, o al revés.
            //
            // El cruce venía del rediseño de la barra y nadie lo veía
            // porque la marca era un `div`, y el detector de solapamientos
            // solo mide elementos interactivos. Al volverla enlace apareció.
            // Medido a 768 px: 12 × 24 px antes, 0 después. No se mueve
            // nada de lo que se ve; solo deja de ser pulsable lo que no es
            // el logo.
            width: 'fit-content',
            alignSelf: isOpen ? 'flex-start' : 'center',
            transition: `padding ${COLLAPSE_DURATION}ms var(--ease-out), gap ${COLLAPSE_DURATION}ms var(--ease-out)`,
          }}
        >
          <EscudoDeLaInstitucion size={32} />
          <Label open={isOpen}>
            <span
              style={{
                display: 'flex',
                flexDirection: 'column',
                lineHeight: 1.1,
                minWidth: 0,
              }}
            >
              <span
                style={{
                  fontWeight: 700,
                  fontSize: 15,
                  color: 'var(--ink-900)',
                  letterSpacing: '-0.01em',
                }}
              >
                Mabel
              </span>
              <span
                style={{
                  fontSize: 11,
                  color: 'var(--ink-500)',
                  fontWeight: 500,
                  whiteSpace: 'nowrap',
                }}
              >
                {`${INSTITUCION.nombreCorto} · Bienestar`}
              </span>
            </span>
          </Label>
        </Link>

        {/* Nueva sesión — primary CTA */}
        <div
          style={{
            padding: isOpen ? '0 12px' : '0 10px',
            transition: `padding ${COLLAPSE_DURATION}ms var(--ease-out)`,
          }}
        >
          <button
            type="button"
            onClick={handleNewSession}
            title={isOpen ? undefined : 'Nueva conversación'}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: isOpen ? 8 : 0,
              padding: isOpen ? '10px 14px' : '10px 0',
              background: 'var(--mabel-600)',
              color: '#fff',
              border: 'none',
              borderRadius: 10,
              fontSize: 13.5,
              fontWeight: 600,
              fontFamily: 'var(--font-sans)',
              cursor: 'pointer',
              letterSpacing: '-0.005em',
              boxShadow: 'var(--shadow-sm)',
              transition: `background var(--dur-fast) var(--ease-out), padding ${COLLAPSE_DURATION}ms var(--ease-out), gap ${COLLAPSE_DURATION}ms var(--ease-out)`,
            }}
            onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--mabel-700)')}
            onMouseLeave={(e) => (e.currentTarget.style.background = 'var(--mabel-600)')}
          >
            <Plus size={16} strokeWidth={2.25} style={{ flexShrink: 0 }} />
            <Label open={isOpen}>Nueva conversación</Label>
          </button>
        </div>

        {/* Nav items */}
        <div
          style={{
            padding: isOpen ? '8px 12px' : '8px 10px',
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
            transition: `padding ${COLLAPSE_DURATION}ms var(--ease-out)`,
          }}
        >
          <SidebarItem
            icon={Search}
            label="Buscar conversaciones"
            open={isOpen}
            onClick={() => setSearchOpen(true)}
          />
          <SidebarItem
            icon={MessageCircle}
            label="Mis conversaciones"
            open={isOpen}
            active
            onClick={() => navigate('/home')}
          />
        </div>

        {/* Sessions list — fades and collapses height when sidebar is closed.
          El envoltorio lleva la opacidad y el `flex: 1` porque es quien ocupa
          el hueco; plegado, `indicadorOculto` retira la barra dibujada, que
          si no seguiría asomando sobre el panel de 60 px. */}
        <ListaDeSesiones
          isOpen={isOpen}
          historyEnabled={historyEnabled}
          handleSettings={handleSettings}
          isLoadingSessions={isLoadingSessions}
          sessions={sessions}
          groups={groups}
          activeId={params.id}
          handleSessionClick={handleSessionClick}
          handleHideSession={handleHideSession}
          handleRequestDelete={handleRequestDelete}
          handleRequestRename={handleRequestRename}
          pendingRename={pendingRename}
          handleRename={handleRename}
        />

        {/* SOS access lives in each page's top bar (SosButton component) —
          no longer duplicated in the sidebar. */}

        {/* Profile pill footer.
          Decisión 2026-05-26 (revertido): NO reservar safe-area-bottom
          aquí. El usuario prefiere que el card se extienda hasta el
          borde físico inferior del drawer en lugar de tener una franja
          blanca vacía bajo el home indicator de iOS. El padding interno
          del button (8px 10px en su propio estilo) sigue siendo
          suficiente tap-target — el área del home indicator se
          superpone visualmente pero el gesto del sistema solo se
          dispara con swipe-up, no con tap simple. */}
        <PieDeLaBarra
          isOpen={isOpen}
          userMenuOpen={userMenuOpen}
          setUserMenuOpen={setUserMenuOpen}
          profileButtonRef={profileButtonRef}
          displayName={displayName}
          email={email}
          initials={initials}
          onOpenSettings={onOpenSettings}
        />

        {/* Floating collapse toggle */}
        {!mobileDrawer && (
          <button
            type="button"
            onClick={onToggle}
            title={isOpen ? 'Colapsar' : 'Expandir'}
            aria-label={isOpen ? 'Colapsar sidebar' : 'Expandir sidebar'}
            style={{
              position: 'absolute',
              top: 18,
              right: -12,
              zIndex: 6,
              width: 24,
              height: 24,
              borderRadius: 999,
              background: '#fff',
              border: '1px solid var(--ink-200)',
              boxShadow: 'var(--shadow-sm)',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--ink-500)',
              transition: 'color var(--dur-fast) var(--ease-out)',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.color = 'var(--mabel-600)')}
            onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--ink-500)')}
          >
            {isOpen ? (
              <ChevronLeft size={14} strokeWidth={2.25} />
            ) : (
              <ChevronRight size={14} strokeWidth={2.25} />
            )}
          </button>
        )}
      </aside>
      {/* Modal de confirmación hard-delete. Vive a nivel del Fragment
        para que no se vea afectado por el overflow/transform del
        aside (sin esto, el modal puede recortarse). */}
      <ConfirmDeleteSessionModal
        open={pendingDelete !== null}
        sessionTitle={
          pendingDelete?.topic_hint ||
          (pendingDelete ? nombrePorDefecto(pendingDelete.started_at) : '')
        }
        onCancel={() => setPendingDelete(null)}
        onConfirm={handleConfirmDelete}
        submitting={submittingDelete}
      />
    </>
  )
}
