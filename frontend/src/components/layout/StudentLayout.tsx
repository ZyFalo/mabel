import { useCallback, useEffect, useState } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Menu } from 'lucide-react'
import StudentSidebarV3 from './StudentSidebarV3'
import SosPanel from '../sos/SosPanel'
import { useChatStore } from '../../stores/chatStore'
import Settings from '../settings/Settings'
import type { TabId as SettingsTabId } from '../../types/studentOutlet'
import { useKeyboardShortcuts } from '../../hooks/useKeyboardShortcuts'
// NOTE: previously imported `useChatStore` and `useToastStore` to create a
// session synchronously on "Nueva sesión" click. That eager-create flow was
// replaced by lazy-create — see `handleNewChat` below.

const SIDEBAR_STORAGE_KEY = 'mabel_sidebar_open'
const MOBILE_BREAKPOINT = '(max-width: 767px)'
const DESKTOP_BREAKPOINT = '(min-width: 1024px)'

/**
 * Sync read of the preferred initial state so first paint matches user choice
 * (avoids open->collapse flash on reload).
 */
function getDefaultSidebarOpen(): boolean {
  if (typeof window === 'undefined') return true
  const stored = window.localStorage.getItem(SIDEBAR_STORAGE_KEY)
  if (stored !== null) return stored === 'true'
  return window.matchMedia(DESKTOP_BREAKPOINT).matches
}

function getIsMobile(): boolean {
  if (typeof window === 'undefined') return false
  return window.matchMedia(MOBILE_BREAKPOINT).matches
}

export default function StudentLayout() {
  const navigate = useNavigate()
  const location = useLocation()

  // `useParams()` aquí devuelve {} SIEMPRE: StudentLayout cuelga de una ruta
  // sin `path` (<Route element={<StudentLayout />}>), así que su contexto de
  // rutas no incluye el `:id` que matchean las hijas. Antes del rediseño el
  // SosPanel vivía dentro de Chat y recibía el id correcto; al subirlo al
  // layout, todo POST /safety-events quedaba con session_id: null y los
  // eventos de riesgo perdían la traza a su sesión. Lo leemos de la URL, que
  // además es lo correcto fuera del chat (en Home no hay sesión que atribuir,
  // aunque el store conserve la última).
  const sessionId = location.pathname.match(/^\/session\/([^/]+)\//)?.[1]

  // Sidebar open state (desktop/tablet) AND drawer visibility (mobile).
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(getDefaultSidebarOpen)
  const [isMobile, setIsMobile] = useState<boolean>(getIsMobile)

  // Panel SOS — ÚNICA instancia para todas las rutas del estudiante. Lo abren
  // la píldora SOS del header de cada página y el sidebar (trigger 'manual'),
  // o el chat cuando detecta riesgo (trigger 'auto'). Antes Chat montaba un
  // segundo SosPanel propio: dos overlays y dos POST /safety-events posibles.
  const [crisisOpen, setCrisisOpen] = useState(false)
  const [crisisTrigger, setCrisisTrigger] = useState<'manual' | 'auto'>('manual')
  // Las pantallas saben si el panel está abierto (`sosOpen`), lo abra quien lo abra: mientras
  // lo está, Mabel no habla ni el micrófono escucha (2026-12-07, MT-21). Al salir, cerrado.
  const openCrisis = useCallback(() => {
    setCrisisTrigger('manual')
    setCrisisOpen(true)
    useChatStore.getState().setSosOpen(true)
  }, [])
  const openCrisisAuto = useCallback(() => {
    setCrisisTrigger('auto')
    setCrisisOpen(true)
    useChatStore.getState().setSosOpen(true)
  }, [])
  useEffect(() => () => useChatStore.getState().setSosOpen(false), [])
  const closeCrisis = useCallback(() => {
    setCrisisOpen(false)
    useChatStore.getState().setSosOpen(false)
    // Si se abrió por riesgo, limpiar la bandera del chat al cerrar.
    useChatStore.getState().clearRisk()
  }, [])

  // Settings — modal triggered by state (like SosPanel/ReportModal) rather
  // than a separate route. Lets the underlying page (chat, home, …) stay
  // rendered behind the backdrop instead of being unmounted.
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsTab, setSettingsTab] = useState<SettingsTabId | undefined>(undefined)
  const openSettings = useCallback((tab?: SettingsTabId) => {
    setSettingsTab(tab)
    setSettingsOpen(true)
  }, [])
  const closeSettings = useCallback(() => setSettingsOpen(false), [])

  // Sync `isMobile` with viewport changes.
  useEffect(() => {
    if (typeof window === 'undefined') return
    const mq = window.matchMedia(MOBILE_BREAKPOINT)
    const handler = (e: MediaQueryListEvent) => {
      setIsMobile(e.matches)
      // When entering mobile, the drawer should start hidden regardless of
      // the persisted desktop state.
      if (e.matches) setSidebarOpen(false)
    }
    // Modern browsers
    mq.addEventListener('change', handler)
    return () => mq.removeEventListener('change', handler)
  }, [])

  // Persist sidebar state (only the desktop/tablet preference — mobile is ephemeral).
  useEffect(() => {
    if (typeof window === 'undefined') return
    if (isMobile) return
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(sidebarOpen))
  }, [sidebarOpen, isMobile])

  const toggleSidebar = useCallback(() => {
    setSidebarOpen((prev) => !prev)
  }, [])

  const closeSidebar = useCallback(() => {
    setSidebarOpen(false)
  }, [])

  // Cmd+B / Ctrl+B despliega el panel lateral.
  //
  // Cmd+, (o Ctrl+,) abre Ajustes. Funciona, pero desde el 2026-09-15 no se
  // anuncia en la interfaz: Mabel es para cualquier estudiante, no solo para
  // quien usa Mac, y los atajos viven en la documentación técnica.
  useKeyboardShortcuts({ 'cmd+b': toggleSidebar, 'cmd+,': () => openSettings() })

  // Lazy-create — match ChatGPT/Claude/Gemini behavior: clicking "Nueva
  // sesión" does NOT create a session on the backend. It just sends the user
  // to the home/landing screen with the empty composer. The session is
  // created on the first send (or on check-in submit) inside Home.tsx, which
  // forwards the user's text as `pendingMessage` via router state. This
  // prevents the historical "empty sessions every click" basura.
  const handleNewChat = useCallback(() => {
    if (isMobile) setSidebarOpen(false)
    navigate('/home')
  }, [navigate, isMobile])

  const handleOpenSettings = useCallback(
    (tab?: SettingsTabId) => {
      if (isMobile) setSidebarOpen(false)
      openSettings(tab)
    },
    [openSettings, isMobile],
  )

  return (
    <div className="h-screen flex flex-col bg-[var(--ink-50)]">
      {/* Mini-banda brand para cubrir el área del notch en PWA mobile.
          StudentLayout NO renderiza header rojo en mobile (usa solo el
          FAB hamburger), así que sin esta banda el notch quedaría con
          el fondo claro del body y el status bar de iOS (black-
          translucent) tendría mal contraste.

          CR-C1 (review 2026-05-27): la banda es IN-FLOW (flexShrink: 0),
          NO `position: fixed`. Sin esto, el `<main>` empezaba en
          top:0 del viewport y los headers internos de las pages
          (Chat "Session header bar" con chip LLM + SOS + voz + menú;
          SessionDetail "Volver") quedaban tapados por la banda
          fixed en sus primeros ~44px (área del notch).

          CR-C3: gated por `@media (display-mode: standalone)` en CSS
          para evitar flicker pop-in en Safari iOS no-instalado, donde
          env(safe-area-inset-top) cambia al ocultar la URL bar. */}
      {isMobile && (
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
      {/* Mobile floating hamburger — solo cuando el sidebar esta cerrado en mobile.
          Desktop/tablet usan el toggle propio del sidebar; admin mantiene su header.
          `top: calc(12px + var(--safe-top))` posiciona el botón DEBAJO del notch,
          alineado con el área visible (sin el botón quedaría tapado por
          la mini-banda brand). */}
      {isMobile && !sidebarOpen && (
        <button
          onClick={toggleSidebar}
          aria-label="Abrir menú"
          title="Abrir menú"
          className="fixed left-3 z-30 p-2 rounded-lg shadow-sm transition-opacity hover:opacity-80"
          style={{
            top: 'calc(12px + var(--safe-top))',
            backgroundColor: '#fff',
            color: 'var(--ink-900)',
            borderWidth: '1px',
            borderStyle: 'solid',
            borderColor: 'var(--ink-200)',
          }}
        >
          <Menu className="w-5 h-5" />
        </button>
      )}
      <div className="flex flex-1 overflow-hidden relative">
        {isMobile ? (
          <>
            {/* Backdrop */}
            {sidebarOpen && (
              <div
                className="fixed inset-0 bg-black/50 z-40 fade-in"
                onClick={closeSidebar}
                aria-hidden="true"
              />
            )}
            {/* Drawer */}
            <div
              className={`fixed inset-y-0 left-0 z-50 w-[272px] transform transition-transform duration-300 ease-out ${
                sidebarOpen ? 'translate-x-0' : '-translate-x-full'
              }`}
              role="dialog"
              aria-label="Menú de navegación"
              // Cerrado, el cajón no desaparece: se desplaza fuera de la
              // pantalla. `aria-hidden` lo ocultaba al lector de pantalla,
              // pero no al teclado, y el foco seguía entrando en sus botones
              // invisibles. Medido el 2026-09-15 en Home a 375 px: 39 de 40
              // pulsaciones de Tab caían dentro del cajón cerrado, que tiene
              // más de 500 elementos enfocables con un historial largo.
              // `inert` saca el cajón del foco y de la tecnología de apoyo a
              // la vez.
              inert={!sidebarOpen}
            >
              <StudentSidebarV3
                open
                mobileDrawer
                onToggle={closeSidebar}
                onNewChat={handleNewChat}
                onOpenSettings={handleOpenSettings}
              />
            </div>
          </>
        ) : (
          <StudentSidebarV3
            open={sidebarOpen}
            onToggle={toggleSidebar}
            onNewChat={handleNewChat}
            onOpenSettings={handleOpenSettings}
          />
        )}
        <main
          className="flex-1 overflow-y-auto bg-bg-main relative flex flex-col"
          style={{ paddingBottom: 'var(--offline-banner-h, 0px)' }}
        >
          {/* SOS access moved from the floating bottom-right FAB into each
              page's top bar (see SosButton + useOutletContext below). The
              SosPanel modal stays here because it's overlay-level. */}
          <Outlet context={{ openCrisis, openCrisisAuto, openSettings }} />
        </main>
      </div>
      <SosPanel
        open={crisisOpen}
        trigger={crisisTrigger}
        sessionId={sessionId}
        onClose={closeCrisis}
      />
      {/* Settings — global modal triggered by `openSettings` via Outlet
          context. Lives at the layout level so the underlying page (chat,
          home, …) stays mounted behind the backdrop. */}
      <Settings open={settingsOpen} onClose={closeSettings} initialTab={settingsTab} />
    </div>
  )
}
