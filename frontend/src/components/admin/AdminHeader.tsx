import { useEffect, type RefObject } from 'react'
import { Link, useNavigate, useLocation } from 'react-router-dom'
import { LogOut, Menu } from 'lucide-react'
import { useAuthStore } from '../../stores/authStore'
import { useAdminStore } from '../../stores/adminStore'
import { ROLE_LABEL_COMPACT, formatRole } from '../../constants/roles'

/**
 * Cómo se llama cada sección en la miga de pan. Debe decir lo MISMO que
 * el menú lateral: quien lee este panel es personal de bienestar sin
 * formación técnica, y ver «Eventos de seguridad» a la izquierda y
 * «Safety events» arriba le hace dudar de si está en la misma pantalla.
 */
const SECTION_LABELS: Record<string, string> = {
  '/admin': 'Resumen',
  '/admin/safety-events': 'Eventos de seguridad',
  '/admin/reports': 'Reportes',
  '/admin/metrics': 'Métricas',
  '/admin/users': 'Usuarios',
  '/admin/study-imports': 'Cargar datos del estudio',
  '/admin/config': 'Configuración',
  '/admin/logs': 'Bitácora',
}

interface Crumb {
  label: string
  /** When set, the crumb renders as a link to this path. The last crumb
   * (current view) leaves `to` undefined so it renders as plain text. */
  to?: string
}

/**
 * Build the breadcrumb trail for the current admin route.
 *
 * Designed to read naturally: "Panel administrativo › Usuarios › Detalle
 * del usuario". The first crumb (Panel administrativo) is rendered by the
 * header outside this function; we return only the trail from the section
 * onwards. Intermediate crumbs are clickable to the parent list view; the
 * last one is plain text representing the current page.
 */
function getBreadcrumb(pathname: string): Crumb[] {
  // Exact root pages
  if (SECTION_LABELS[pathname]) {
    return [{ label: SECTION_LABELS[pathname] }]
  }

  // Detail / nested routes per section. Usuarios no aparece aquí: el
  // detalle del usuario es un panel lateral sobre `/admin/users`, no una
  // ruta propia, así que la miga de pan no cambia al abrirlo.
  if (pathname.startsWith('/admin/safety-events/')) {
    return [
      { label: SECTION_LABELS['/admin/safety-events'], to: '/admin/safety-events' },
      { label: 'Detalle del evento' },
    ]
  }
  if (pathname.startsWith('/admin/reports/')) {
    return [
      { label: SECTION_LABELS['/admin/reports'], to: '/admin/reports' },
      { label: 'Detalle del reporte' },
    ]
  }

  // Fallback por prefijo (p. ej. /admin/metrics?tab=usage sigue siendo
  // «Métricas»; la pestaña es un parámetro, no un segmento de ruta).
  // Se resuelve contra SECTION_LABELS en vez de repetir los textos: la
  // lista de arriba y estos fallbacks ya habían divergido una vez, y el
  // síntoma era una miga de pan con un nombre que no existía en el menú.
  const section = Object.keys(SECTION_LABELS).find(
    (path) => path !== '/admin' && pathname.startsWith(path),
  )
  if (section) return [{ label: SECTION_LABELS[section] }]

  return [{ label: SECTION_LABELS['/admin'] }]
}

function getInitials(name?: string | null, email?: string | null): string {
  const source = (name && name.trim()) || (email && email.split('@')[0]) || ''
  if (!source) return 'A'
  const parts = source
    .trim()
    .split(/[\s.]+/)
    .slice(0, 2)
  return (parts.map((p) => p.charAt(0).toUpperCase()).join('') || 'A').slice(0, 2)
}

interface AdminHeaderProps {
  /**
   * El botón que abre el menú en móvil. `AdminLayout` le lleva el foco cuando
   * una acción del menú cierra el cajón y abre un diálogo: es lo que queda a
   * la vista para devolvérselo al cerrar.
   */
  menuButtonRef?: RefObject<HTMLButtonElement | null>
}

export default function AdminHeader({ menuButtonRef }: AdminHeaderProps) {
  const navigate = useNavigate()
  const location = useLocation()
  const toggleMobileNav = useAdminStore((s) => s.toggleMobileNav)
  const { user, logout } = useAuthStore()

  // El título de la pestaña dice dónde se está (WCAG 2.4.2). Era «Mabel» en
  // las ocho páginas: ni el historial, ni las pestañas, ni un lector de
  // pantalla distinguían Usuarios de la Bitácora. Sale de la misma miga de
  // pan, así que no puede decir otra cosa que lo que dice la cabecera.
  //
  // Va ANTES del `return null` de abajo: un hook después de una salida
  // condicional cambiaría el orden de los hooks entre renders.
  const trail = getBreadcrumb(location.pathname)
  const paginaActual = trail[trail.length - 1]?.label ?? SECTION_LABELS['/admin']
  useEffect(() => {
    const anterior = document.title
    document.title = `${paginaActual} · Panel administrativo · Mabel IA`
    return () => {
      document.title = anterior
    }
  }, [paginaActual])

  function handleLogout() {
    logout()
    navigate('/login')
  }

  if (!user) return null

  const initials = getInitials(user.display_name, user.email)
  const displayName =
    user.display_name || (user.email ? user.email.split('@')[0] : formatRole(user.role))

  return (
    <header
      className="shrink-0 flex items-center justify-between"
      style={{
        // Notch/Dynamic Island (iPhone 13 Pro+): el AdminHeader es el
        // primer elemento del AdminLayout (h-screen), sin safe-area
        // queda pegado bajo el notch en mobile. Reemplazamos `height`
        // fijo por `minHeight` dinámico para que el header crezca y
        // mantenga sus 64px internos. Patrón unificado de los 3
        // headers (CR-A10 review 2026-05-26).
        minHeight: 'calc(64px + var(--safe-top))',
        paddingTop: 'var(--safe-top)',
        background: 'var(--white)',
        borderBottom: '1px solid var(--ink-200)',
        paddingLeft: 'max(24px, var(--safe-left))',
        paddingRight: 'max(24px, var(--safe-right))',
      }}
    >
      {/* Mobile hamburger — solo visible <768px via CSS. Toggle del
          drawer del sidebar admin. Desktop usa sidebar fijo y no
          renderea este boton (display: none). */}
      <button
        ref={menuButtonRef}
        type="button"
        onClick={toggleMobileNav}
        className="admin-mobile-hamburger"
        aria-label="Abrir menú lateral"
        style={{
          display: 'none', // CSS @media lo muestra en mobile
          background: 'transparent',
          border: 'none',
          color: 'var(--ink-700)',
          cursor: 'pointer',
          padding: '8px',
          marginRight: 4,
          borderRadius: 8,
        }}
      >
        <Menu size={20} />
      </button>

      {/* Miga de pan: lista ordenada dentro del `<nav>`, que es el patrón
          WAI-ARIA —el lector anuncia «lista, 2 elementos» y la posición de
          cada tramo—, y enlaces en vez de botones: navegan, así que se
          anuncian como lo que son y se pueden abrir en otra pestaña. */}
      <nav aria-label="Ubicación" className="min-w-0">
        <ol className="flex items-center min-w-0" style={{ gap: 6 }}>
          {/* Bajo 640 px la raíz no se pinta, y el tramo actual puede
              partirse en dos líneas en vez de cortarse en «Eventos de
              segu…» (`panel.css`, `.miga-del-panel__…`). El título de la
              página dice lo mismo debajo, completo, pero la miga es el `nav`
              de «Ubicación» que usa quien navega con lector de pantalla. */}
          <li className="miga-del-panel__raiz flex items-center min-w-0">
            <Link
              to="/admin"
              className="truncate"
              style={{
                fontSize: 12,
                color: 'var(--ink-500)',
                fontWeight: 500,
                letterSpacing: '0.01em',
                padding: '4px 0',
                textDecoration: 'none',
              }}
            >
              Panel administrativo
            </Link>
          </li>
          {trail.map((crumb, idx) => {
            const isLast = idx === trail.length - 1
            return (
              <li key={`${crumb.label}-${idx}`} className="flex items-center min-w-0">
                <span
                  aria-hidden
                  style={{
                    color: 'var(--ink-400)',
                    fontSize: 14,
                    lineHeight: 1,
                    margin: '0 4px',
                  }}
                >
                  ›
                </span>
                {isLast || !crumb.to ? (
                  <span
                    aria-current={isLast ? 'page' : undefined}
                    style={{
                      fontSize: 14,
                      color: 'var(--ink-900)',
                      fontWeight: 600,
                      fontFamily: 'var(--font-sans)',
                    }}
                    className={isLast ? 'miga-del-panel__actual truncate' : 'truncate'}
                  >
                    {crumb.label}
                  </span>
                ) : (
                  <Link
                    to={crumb.to}
                    className="truncate"
                    style={{
                      fontSize: 12,
                      color: 'var(--ink-500)',
                      fontWeight: 500,
                      letterSpacing: '0.01em',
                      padding: '4px 0',
                      textDecoration: 'none',
                    }}
                    onMouseEnter={(e) => {
                      ;(e.currentTarget as HTMLElement).style.color = 'var(--mabel-700)'
                    }}
                    onMouseLeave={(e) => {
                      ;(e.currentTarget as HTMLElement).style.color = 'var(--ink-500)'
                    }}
                  >
                    {crumb.label}
                  </Link>
                )}
              </li>
            )
          })}
        </ol>
      </nav>

      {/* Right: user pill */}
      <div
        className="flex items-center"
        style={{
          gap: 8,
          padding: '6px 8px 6px 6px',
          background: 'var(--white)',
          border: '1px solid var(--ink-200)',
          borderRadius: 9999,
          transition:
            'background var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out)',
        }}
      >
        <span
          aria-hidden
          style={{
            width: 28,
            height: 28,
            borderRadius: '50%',
            background: 'var(--mabel-100)',
            color: 'var(--mabel-700)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 11,
            fontWeight: 700,
            letterSpacing: '-0.01em',
          }}
        >
          {initials}
        </span>
        <div className="hidden sm:flex flex-col leading-none" style={{ fontSize: 12 }}>
          <span style={{ color: 'var(--ink-900)', fontWeight: 600 }}>{displayName}</span>
          <span
            style={{
              color: 'var(--mabel-700)',
              fontSize: 10,
              fontWeight: 600,
              textTransform: 'uppercase',
              letterSpacing: '0.08em',
              marginTop: 2,
            }}
          >
            {/* El rol real, no un literal 'Admin'. Le decía «ADMIN» a la
                psicóloga de bienestar en la única pantalla que usa: además
                de ser falso, sugiere permisos que no tiene. */}
            {ROLE_LABEL_COMPACT[user.role] ?? formatRole(user.role)}
          </span>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="inline-flex items-center gap-1"
          style={{
            background: 'transparent',
            border: 'none',
            cursor: 'pointer',
            padding: '4px 10px',
            borderRadius: 9999,
            fontSize: 12,
            fontWeight: 600,
            color: 'var(--ink-600)',
            transition:
              'background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out)',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.background = 'var(--ink-100)'
            e.currentTarget.style.color = 'var(--mabel-700)'
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = 'transparent'
            e.currentTarget.style.color = 'var(--ink-600)'
          }}
          aria-label="Cerrar sesión"
          title="Cerrar sesión"
        >
          <LogOut size={13} />
          <span className="hidden sm:inline">Salir</span>
        </button>
      </div>
    </header>
  )
}
