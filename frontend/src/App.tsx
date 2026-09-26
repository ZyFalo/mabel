import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import ConsentGuard from './guards/ConsentGuard'
import OnboardingGuard from './guards/OnboardingGuard'
import ProtectedRoute from './guards/ProtectedRoute'
import PublicRoute from './guards/PublicRoute'
import RoleGuard from './guards/RoleGuard'
import ErrorBoundary from './components/ui/ErrorBoundary'
import StudentLayout from './components/layout/StudentLayout'
import OfflineBanner from './components/layout/OfflineBanner'
import SessionExpiredModal from './components/ui/SessionExpiredModal'
import ToastContainer from './components/ui/Toast'
import { setOnSessionExpired } from './api/client'
import AccessDenied from './pages/AccessDenied'
import Chat from './pages/Chat'
import CheckIn from './pages/CheckIn'
import Consent from './pages/Consent'
import ConsentRejected from './pages/ConsentRejected'
import ConsentRequired from './pages/ConsentRequired'
import ForgotPassword from './pages/ForgotPassword'
import Home from './pages/Home'
import Landing from './pages/Landing'
import Onboarding from './pages/Onboarding'
import Login from './pages/Login'
import Register from './pages/Register'
import ResetPassword from './pages/ResetPassword'
import SessionDetail from './pages/SessionDetail'
import SessionEnd from './pages/SessionEnd'
import Voice from './pages/Voice'
import { useAuthStore } from './stores/authStore'
import { conRecargaSiFaltaElTrozo } from './utils/cargaDiferida'

/**
 * El panel de administración se carga aparte (E-3a, 2026-09-26).
 *
 * Hasta esa fecha se importaba de forma estática y viajaba, con `recharts`,
 * en el único trozo del build: cada estudiante descargaba 1,3 MB de panel al
 * entrar, desde su móvil. Ahora llega solo a quien lo abre, y sus trozos
 * quedan fuera del precache del service worker (`vite.config.js`).
 *
 * Las rutas del estudiante NO se difieren, a propósito: pesan entre 7 y
 * 16 KB, las recorre todo el mundo, y diferirlas solo añadiría parpadeos.
 * `scripts/comprobar-carga-inicial.mjs` vigila, tras cada build, que el panel
 * siga fuera de la carga inicial.
 *
 * Cada trozo va envuelto en `conRecargaSiFaltaElTrozo`: tras un despliegue,
 * una pestaña abierta desde antes pide trozos que ya no existen, y sin la
 * envoltura el panel no abría hasta recargar a mano (`utils/cargaDiferida.ts`).
 * Cada uno con su nombre, distinto: la guarda contra los bucles es de cada
 * trozo, y si la compartieran, el marco la borraría al cargar antes que su
 * página.
 */
const AdminLayout = lazy(
  conRecargaSiFaltaElTrozo('AdminLayout', () => import('./components/admin/AdminLayout')),
)
const AdminDashboard = lazy(
  conRecargaSiFaltaElTrozo('Dashboard', () => import('./pages/admin/Dashboard')),
)
const AdminMetrics = lazy(
  conRecargaSiFaltaElTrozo('Metrics', () => import('./pages/admin/Metrics')),
)
const AdminUsers = lazy(conRecargaSiFaltaElTrozo('Users', () => import('./pages/admin/Users')))
const AdminReports = lazy(
  conRecargaSiFaltaElTrozo('Reports', () => import('./pages/admin/Reports')),
)
const AdminSafetyEvents = lazy(
  conRecargaSiFaltaElTrozo('SafetyEvents', () => import('./pages/admin/SafetyEvents')),
)
const AdminConfig = lazy(conRecargaSiFaltaElTrozo('Config', () => import('./pages/admin/Config')))
const AdminStudyImports = lazy(
  conRecargaSiFaltaElTrozo('StudyImports', () => import('./pages/admin/StudyImports')),
)
const AdminAuditLogs = lazy(
  conRecargaSiFaltaElTrozo('AuditLogs', () => import('./pages/admin/AuditLogs')),
)

/**
 * Mientras llega un trozo del panel. Uno alrededor del marco y otro por
 * página: así, al cambiar de página, el marco se queda y solo espera el
 * contenido. En red local tarda milisegundos.
 */
function Panel({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <div
          role="status"
          style={{
            padding: 32,
            fontSize: 'var(--text-sm)',
            color: 'var(--ink-500)',
            fontFamily: 'var(--font-sans)',
          }}
        >
          Cargando el panel…
        </div>
      }
    >
      {children}
    </Suspense>
  )
}

/**
 * Barrera de errores atada a la ruta.
 *
 * El `resetKey` es la ruta actual: así, si una pantalla revienta al
 * pintarse, navegar a otra limpia el error en vez de dejar a la persona
 * encerrada en el cartel. Va DENTRO de `BrowserRouter` porque `useLocation`
 * lo exige, y FUERA de `Routes` para cubrir también lo que se rompa en un
 * guardia o en un layout.
 */
function RoutedErrorBoundary({ children }: { children: React.ReactNode }) {
  const location = useLocation()
  return <ErrorBoundary resetKey={location.pathname}>{children}</ErrorBoundary>
}

function SessionExpiredHandler() {
  const [showExpired, setShowExpired] = useState(false)
  const navigate = useNavigate()
  const logout = useAuthStore((s) => s.logout)

  useEffect(() => {
    setOnSessionExpired(() => setShowExpired(true))
  }, [])

  return (
    <SessionExpiredModal
      open={showExpired}
      onLogin={() => {
        setShowExpired(false)
        // Bug fix 2026-05-26: además de navigate, sincronizar el Zustand
        // con la limpieza de localStorage que ya hizo el axios
        // interceptor. Sin esto, el store seguía con
        // `isAuthenticated:true`, PublicRoute redirigía al /home según
        // role, /home disparaba otro 401, el modal volvía a aparecer
        // → loop visible reportado por usuario en /consent-required
        // tras revocar consent. `logout()` resetea el store y permite
        // que PublicRoute deje pasar a /login limpio.
        logout()
        navigate('/login')
      }}
    />
  )
}

export default function App() {
  const initialize = useAuthStore((s) => s.initialize)

  useEffect(() => {
    initialize()
  }, [initialize])

  return (
    <BrowserRouter>
      <OfflineBanner />
      <ToastContainer />
      <SessionExpiredHandler />
      <RoutedErrorBoundary>
        <Routes>
          {/* Public routes */}
          <Route element={<PublicRoute />}>
            <Route path="/" element={<Landing />} />
            <Route path="/register" element={<Register />} />
            <Route path="/login" element={<Login />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/reset-password/:token" element={<ResetPassword />} />
          </Route>

          {/* Protected: consent flow (no ConsentGuard) */}
          <Route element={<ProtectedRoute />}>
            <Route path="/consent" element={<Consent />} />
            <Route path="/consent-required" element={<ConsentRequired />} />
            <Route path="/consent/rejected" element={<ConsentRejected />} />
            <Route path="/403" element={<AccessDenied />} />
          </Route>

          {/* Protected + RoleGuard(student) + ConsentGuard: student routes.
            The RoleGuard wraps the consent flow because staff (admin
            and clinical reviewer) should never see /onboarding, /home,
            /session/* etc. — the RoleGuard sends any staff member who
            lands here to their own home instead of the dead-end /403
            (better UX, see RoleGuard.tsx). */}
          <Route element={<ProtectedRoute />}>
            <Route element={<RoleGuard roles={['student']} />}>
              <Route element={<ConsentGuard />}>
                {/* Onboarding: ConsentGuard sí, pero SIN StudentLayout — el
                  flujo es full-screen guiado (3 pasos: brújula → voz →
                  accesibilidad) y mostrar el sidebar con links a /home,
                  chats activos, etc. permitiría al estudiante escaparse
                  a medio camino y nunca crear su fila en `preferences`.
                  Consistente con las pantallas hermanas pre-experiencia
                  (/login, /consent, /consent-required) que también van
                  sin sidebar. */}
                <Route path="/onboarding" element={<Onboarding />} />

                {/* All other student routes: sidebar + require preferences */}
                <Route element={<StudentLayout />}>
                  <Route element={<OnboardingGuard />}>
                    <Route path="/home" element={<Home />} />
                    {/* /settings is no longer a route — Settings is a global
                      modal opened via Outlet context `openSettings(tab?)`.
                      Legacy URLs redirect to /home so bookmarked /settings
                      deeplinks at least land somewhere usable. */}
                    <Route path="/settings" element={<Navigate to="/home" replace />} />
                    {/* Lazy session creation (2026-05-23): /checkin/new
                      renderiza el formulario en modo draft — no hay
                      `id`, así que CheckIn crea la sesión + check-in
                      atómicamente al submit. "Saltar todo" vuelve al
                      Home sin crear nada. */}
                    <Route path="/checkin/new" element={<CheckIn />} />
                    <Route path="/session/:id/checkin" element={<CheckIn />} />
                    <Route path="/session/:id/chat" element={<Chat />} />
                    <Route path="/session/:id/voice" element={<Voice />} />
                    <Route path="/session/:id/end" element={<SessionEnd />} />
                    <Route path="/session/:id/detail" element={<SessionDetail />} />
                  </Route>
                </Route>
              </Route>
            </Route>
          </Route>

          {/* Zona de personal (`/admin/*`), partida en dos bloques hermanos
            porque dentro de ella conviven dos oficios con permisos
            distintos: el administrador técnico y el revisor clínico
            (personal de bienestar). El revisor solo entra al módulo de
            crisis; configuración, métricas, bitácora y acciones sobre
            cuentas no son suyas, y el guardia le responde /403 si las
            pide a mano.

            La alternativa era un guardia único con un filtro por ruta
            dentro, pero eso deja la política de acceso repartida entre
            el router y un `if`; así cada bloque declara en su propia
            cabecera quién pasa, y leer el router basta para saberlo.

            Los dos bloques tienen a propósito la MISMA profundidad y los
            mismos componentes (ProtectedRoute → RoleGuard → Panel →
            AdminLayout).
            React reconcilia el árbol por posición y tipo — react-router
            no pone `key` en las rutas renderizadas —, así que al saltar
            de un bloque al otro solo cambia la página de dentro:
            AdminLayout conserva su instancia y no reinicia el polling
            del contador ni el estado del cajón móvil. Si alguien anida
            un bloque un nivel más hondo que el otro, eso se rompe y el
            síntoma es un parpadeo del panel al navegar. */}

          {/* Compartido: admin + revisor clínico */}
          <Route element={<ProtectedRoute />}>
            <Route element={<RoleGuard roles={['admin', 'clinical_reviewer']} />}>
              <Route
                element={
                  <Panel>
                    <AdminLayout />
                  </Panel>
                }
              >
                <Route
                  path="/admin/safety-events"
                  element={
                    <Panel>
                      <AdminSafetyEvents />
                    </Panel>
                  }
                />
              </Route>
            </Route>
          </Route>

          {/* Solo administrador */}
          <Route element={<ProtectedRoute />}>
            <Route element={<RoleGuard roles={['admin']} />}>
              <Route
                element={
                  <Panel>
                    <AdminLayout />
                  </Panel>
                }
              >
                <Route
                  path="/admin"
                  element={
                    <Panel>
                      <AdminDashboard />
                    </Panel>
                  }
                />
                <Route
                  path="/admin/users"
                  element={
                    <Panel>
                      <AdminUsers />
                    </Panel>
                  }
                />
                <Route
                  path="/admin/reports"
                  element={
                    <Panel>
                      <AdminReports />
                    </Panel>
                  }
                />
                <Route
                  path="/admin/metrics"
                  element={
                    <Panel>
                      <AdminMetrics />
                    </Panel>
                  }
                />
                {/* Carga de los instrumentos del estudio (SUS, bienestar
                  antes/después y la rúbrica de empatía). Va en el bloque
                  de solo administrador a propósito: escribe en las tablas
                  de investigación y puede SUSTITUIR respuestas ya
                  guardadas, así que no es trabajo del revisor clínico. */}
                <Route
                  path="/admin/study-imports"
                  element={
                    <Panel>
                      <AdminStudyImports />
                    </Panel>
                  }
                />
                <Route
                  path="/admin/config"
                  element={
                    <Panel>
                      <AdminConfig />
                    </Panel>
                  }
                />
                <Route
                  path="/admin/logs"
                  element={
                    <Panel>
                      <AdminAuditLogs />
                    </Panel>
                  }
                />
              </Route>
            </Route>
          </Route>

          {/* Catch-all */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </RoutedErrorBoundary>
    </BrowserRouter>
  )
}
