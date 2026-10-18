import { useNavigate, NavLink } from 'react-router-dom'
import {
  LayoutDashboard,
  ShieldAlert,
  Flag,
  BarChart3,
  Users,
  Settings,
  ScrollText,
  Lock,
  LogOut,
  Stethoscope,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useAdminStore } from '../../stores/adminStore'
import { useAuthStore } from '../../stores/authStore'
import type { UserRole } from '../../stores/authStore'
import Scrollable from '../ui/Scrollable'
import useMediaQuery from '../../hooks/useMediaQuery'
import { ROLE_LABEL } from '../../constants/roles'
import { enmascararCorreo } from '../../utils/enmascaradoDeCorreo'
import { versionDeLaApp } from '../../utils/versionDeLaApp'

interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  end?: boolean
  badge?: 'reports' | 'safety'
  /**
   * Quién ve este elemento. Por omisión, solo el administrador: si
   * mañana se añade un módulo y nadie piensa en el revisor clínico, el
   * fallo seguro es que NO le aparezca, no que le aparezca una sección
   * que el backend le va a negar con un 403.
   */
  roles?: readonly UserRole[]
}

const ADMIN_ONLY: readonly UserRole[] = ['admin']

interface NavGroup {
  id: string
  label: string
  items: NavItem[]
}

/**
 * Menú del panel, en español y sin identificadores. Quien lo usa es
 * personal de bienestar de la UMB: nada aquí puede exigir saber cómo se
 * llama una tabla, un evento o una pantalla por dentro. Cada etiqueta
 * debe coincidir con la que muestra la miga de pan (`AdminHeader`) y,
 * en lo posible, con el título de la propia página.
 */
const NAV_GROUPS: NavGroup[] = [
  {
    id: 'op',
    // «Operación» describía el panel desde el lado de quien lo construyó.
    // Para quien atiende, el criterio que agrupa estas tres pantallas es
    // otro: son las que se miran cada día.
    label: 'Atención diaria',
    items: [
      // «Dashboard» era la única palabra en inglés que veía alguien que
      // acaba de entrar, y además nombraba un formato, no un contenido.
      { to: '/admin', label: 'Resumen', icon: LayoutDashboard, end: true },
      {
        to: '/admin/safety-events',
        // En español y completo: para el revisor clínico esta es su
        // navegación ENTERA. «Safety events» le pediría traducir una
        // etiqueta técnica para encontrar lo único que puede hacer.
        label: 'Eventos de seguridad',
        icon: ShieldAlert,
        badge: 'safety',
        roles: ['admin', 'clinical_reviewer'],
      },
      { to: '/admin/reports', label: 'Reportes', icon: Flag, badge: 'reports' },
    ],
  },
  {
    id: 'data',
    label: 'Datos',
    items: [
      { to: '/admin/metrics', label: 'Métricas', icon: BarChart3 },
      { to: '/admin/users', label: 'Usuarios', icon: Users },
      // «Cargar datos del estudio» se retiró el 2026-10-18 (decisión 63):
      // los cuestionarios del estudio se pasan y se analizan fuera.
    ],
  },
  {
    id: 'sys',
    label: 'Sistema',
    items: [
      { to: '/admin/config', label: 'Configuración', icon: Settings },
      // «Logs» es la palabra de quien lee servidores. La propia pantalla
      // se describe como una bitácora inmutable; ese es el nombre que
      // entiende alguien que busca «qué se hizo y quién lo hizo».
      { to: '/admin/logs', label: 'Bitácora', icon: ScrollText },
    ],
  },
]

function getInitials(name?: string | null, email?: string | null): string {
  const source = (name && name.trim()) || (email && email.split('@')[0]) || ''
  if (!source) return 'A'
  const parts = source
    .trim()
    .split(/[\s.]+/)
    .slice(0, 2)
  return (parts.map((p) => p.charAt(0).toUpperCase()).join('') || 'A').slice(0, 2)
}

/**
 * Cómo se nombra cada rol en la píldora de perfil del pie. Antes decía
 * «Admin» a secas y estaba escrito a mano, así que a un psicólogo le
 * habría dicho que es administrador. `student` no llega nunca hasta
 * aquí (el RoleGuard no deja entrar a `/admin/*`), pero el Record es
 * exhaustivo para que añadir un rol obligue a decidir cómo se llama.
 */

/**
 * Una acción de la cuenta en la píldora del pie: «Cambiar contraseña» y
 * «Cerrar sesión». Solo cambian el icono, el texto y lo que hacen.
 */
function AccountAction({
  icon: Icon,
  label,
  onClick,
}: {
  icon: LucideIcon
  label: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center w-full"
      style={{
        gap: 6,
        padding: '6px 8px',
        borderRadius: 8,
        fontSize: 'var(--text-xs)',
        fontWeight: 600,
        color: 'var(--ink-300)',
        background: 'transparent',
        border: 'none',
        cursor: 'pointer',
        transition:
          'background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out)',
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.background = 'var(--ink-900)'
        e.currentTarget.style.color = 'var(--white)'
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.background = 'transparent'
        e.currentTarget.style.color = 'var(--ink-300)'
      }}
    >
      <Icon size={12} style={{ flexShrink: 0 }} />
      <span>{label}</span>
    </button>
  )
}

interface AdminSidebarProps {
  /**
   * Abre «Cambiar contraseña». El diálogo lo pinta `AdminLayout` y no este
   * menú: en móvil el menú es un cajón con `transform`, y un `position:
   * fixed` de dentro se mediría contra el cajón, no contra la pantalla.
   */
  onChangePassword: () => void
}

export default function AdminSidebar({ onChangePassword }: AdminSidebarProps) {
  const navigate = useNavigate()
  const pendingReports = useAdminStore((s) => s.pendingReports)
  const activeSafetyEvents = useAdminStore((s) => s.activeSafetyEvents)
  const contadoresSinComprobar = useAdminStore((s) => s.estadoDeLosContadores === 'fallo')
  const mobileNavOpen = useAdminStore((s) => s.mobileNavOpen)
  const { user, logout } = useAuthStore()

  // En móvil el menú es un cajón que, cerrado, solo se desplaza fuera de la
  // pantalla, y seguía recibiendo el foco del teclado en enlaces que no se
  // ven. Medido el 2026-10-13 a 390 px: 10 de las 14 primeras pulsaciones del
  // tabulador caían dentro. `inert` lo saca del foco y de la tecnología de
  // apoyo a la vez, como al cajón del estudiante desde el 2026-09-15. La
  // consulta es la de la hoja de estilos que lo vuelve cajón (`.admin-sidebar`
  // en `index.css`): si una cambia, la otra también.
  const isDrawer = useMediaQuery('(max-width: 768px)')

  // Sin usuario no se renderiza este sidebar (RoleGuard va antes), pero
  // el fallback existe para no arrastrar `undefined` por los Record.
  const role: UserRole = user?.role ?? 'student'
  const isClinicalReviewer = role === 'clinical_reviewer'

  // Navegación según el rol. Los grupos que se quedan sin elementos
  // desaparecen enteros: un encabezado «Datos» o «Sistema» sin nada
  // debajo se lee como un panel roto al que le faltan secciones.
  const visibleGroups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => (item.roles ?? ADMIN_ONLY).includes(role)),
  })).filter((group) => group.items.length > 0)

  // Los encabezados de grupo solo tienen sentido si hay más de un grupo
  // que separar. Al revisor clínico le queda un único elemento, y
  // coronarlo con «Operación» sería etiquetar una lista de uno.
  const showGroupHeadings = visibleGroups.length > 1

  function getBadgeCount(item: NavItem): number {
    if (item.badge === 'reports') return pendingReports
    if (item.badge === 'safety') return activeSafetyEvents
    return 0
  }

  /**
   * Qué significa el número rojo. Decía «N pendientes» en los dos casos,
   * y no son lo mismo: en eventos cuenta lo que nadie ha revisado
   * todavía (sin importar cuándo ocurrió) y en reportes, los que siguen
   * abiertos. Se dice completo para que el número no haya que
   * interpretarlo, ni con el ratón ni con un lector de pantalla.
   */
  function getBadgeDescription(item: NavItem, count: number): string {
    if (contadoresSinComprobar) {
      return item.badge === 'safety'
        ? 'No se pudo comprobar cuántos eventos quedan sin revisar'
        : 'No se pudo comprobar cuántos reportes quedan sin atender'
    }
    if (item.badge === 'safety') {
      return count === 1 ? '1 evento sin revisar' : `${count} eventos sin revisar`
    }
    return count === 1 ? '1 reporte sin atender' : `${count} reportes sin atender`
  }

  function handleLogout() {
    logout()
    navigate('/login')
  }

  const initials = getInitials(user?.display_name, user?.email)
  const versionDelPanel = versionDeLaApp(import.meta.env.VITE_APP_VERSION as string | undefined)

  return (
    <aside
      className="shrink-0 flex flex-col h-full admin-sidebar"
      inert={isDrawer && !mobileNavOpen}
      style={{
        width: 220,
        background: 'var(--ink-900)',
        color: 'var(--ink-200)',
        fontFamily: 'var(--font-sans)',
      }}
    >
      {/* Top brand block */}
      <div
        style={{
          padding: '18px 16px 14px',
          borderBottom: '1px solid var(--ink-800)',
        }}
      >
        <p
          style={{
            color: 'var(--ink-400)',
            fontSize: 10,
            fontWeight: 700,
            textTransform: 'uppercase',
            letterSpacing: '0.18em',
            margin: 0,
          }}
        >
          Panel administrativo
        </p>
        <p
          style={{
            color: 'var(--white)',
            fontSize: 15,
            fontWeight: 700,
            marginTop: 4,
            marginBottom: 0,
            letterSpacing: '-0.01em',
          }}
        >
          Mabel IA
        </p>

        {/* Indicación de rol para el revisor clínico. Sin esto, un
            psicólogo ve un «Panel administrativo» con un solo enlace y
            la lectura natural es que algo se rompió o que le faltan
            permisos por error. Nombrar la vista la convierte en lo que
            es: acotada a propósito. Al administrador no se le pone —
            para él el panel completo ya es la norma y la píldora sería
            ruido. */}
        {isClinicalReviewer && (
          <span
            className="inline-flex items-center"
            style={{
              gap: 5,
              marginTop: 8,
              padding: '3px 8px',
              borderRadius: 999,
              background: 'var(--ink-800)',
              border: '1px solid var(--ink-700)',
              color: 'var(--ink-200)',
              fontSize: 'var(--text-xs)',
              fontWeight: 600,
              lineHeight: 1.4,
            }}
          >
            <Stethoscope size={11} style={{ flexShrink: 0 }} aria-hidden />
            {ROLE_LABEL.clinical_reviewer}
          </span>
        )}
      </div>

      {/* Nav groups */}
      <Scrollable
        role="navigation"
        ariaLabel="Navegación administrativa"
        wrapperStyle={{ flex: 1 }}
        style={{ padding: '12px 10px' }}
      >
        {visibleGroups.map((group, gIdx) => (
          <div key={group.id} style={{ marginTop: gIdx === 0 ? 0 : 16 }}>
            {showGroupHeadings && (
              <p
                style={{
                  color: 'var(--ink-400)',
                  fontSize: 10,
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.16em',
                  padding: '6px 10px 8px',
                  margin: 0,
                }}
              >
                {group.label}
              </p>
            )}
            <ul className="flex flex-col" style={{ gap: 2 }}>
              {group.items.map((item) => {
                const Icon = item.icon
                const badgeCount = getBadgeCount(item)
                return (
                  <li key={item.to}>
                    <NavLink to={item.to} end={item.end} style={{ textDecoration: 'none' }}>
                      {({ isActive }) => (
                        <span
                          className="flex items-center"
                          style={{
                            position: 'relative',
                            gap: 10,
                            padding: '8px 10px',
                            borderRadius: 8,
                            fontSize: 'var(--text-base)',
                            fontWeight: isActive ? 600 : 500,
                            color: isActive ? 'var(--white)' : 'var(--ink-300)',
                            background: isActive ? 'var(--mabel-600)' : 'transparent',
                            borderLeft: isActive
                              ? '3px solid var(--mabel-300)'
                              : '3px solid transparent',
                            paddingLeft: isActive ? 7 : 10,
                            transition:
                              'background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out)',
                          }}
                          onMouseEnter={(e) => {
                            if (!isActive) {
                              e.currentTarget.style.background = 'var(--ink-800)'
                              e.currentTarget.style.color = 'var(--white)'
                            }
                          }}
                          onMouseLeave={(e) => {
                            if (!isActive) {
                              e.currentTarget.style.background = 'transparent'
                              e.currentTarget.style.color = 'var(--ink-300)'
                            }
                          }}
                        >
                          <Icon size={16} style={{ flexShrink: 0 }} />
                          {/* Las etiquetas en español no caben en una
                              línea de 220 px: «Eventos de seguridad» se
                              pasa justo cuando aparece la píldora de
                              pendientes, es decir cuando más importa
                              leerla. Antes se recortaba con puntos
                              suspensivos y solo se veía entera al pasar
                              el ratón — inservible en una tableta, y al
                              revisor clínico ese es su único enlace. Se
                              deja envolver a dos líneas: ocupa más alto,
                              pero nunca miente sobre su nombre. */}
                          <span className="flex-1" style={{ lineHeight: 1.25, minWidth: 0 }}>
                            {item.label}
                          </span>
                          {/* Con el último sondeo fallido, un «?» con su
                              frase en vez del número o del silencio: un menú
                              sin contador se lee como «nada pendiente», y no
                              se sabe (hallazgo 3 de la revisión). En gris: no
                              es una alarma, es una duda. */}
                          {item.badge && (badgeCount > 0 || contadoresSinComprobar) && (
                            // `role="img"`: un `aria-label` en un `<span>` sin
                            // rol es un nombre que los lectores de pantalla
                            // descartan (⑬-N2), y el contador decía «99+» sin
                            // más. Y el de reportes, sobre `--warn-700`: el
                            // blanco sobre `--warn-600` quedaba a 3,19:1 (⑬-N3).
                            <span
                              role="img"
                              aria-label={getBadgeDescription(item, badgeCount)}
                              title={getBadgeDescription(item, badgeCount)}
                              style={{
                                background: contadoresSinComprobar
                                  ? 'var(--ink-600)'
                                  : item.badge === 'safety'
                                    ? 'var(--danger-600)'
                                    : 'var(--warn-700)',
                                color: 'var(--white)',
                                fontSize: 10,
                                fontWeight: 700,
                                minWidth: 20,
                                height: 18,
                                padding: '0 6px',
                                borderRadius: 9999,
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                                // Era `tabSize: 'tabular-nums'`, que no es
                                // una propiedad válida y por tanto no
                                // hacía nada: los dígitos bailaban de
                                // ancho al cambiar el número.
                                fontVariantNumeric: 'tabular-nums',
                              }}
                            >
                              {contadoresSinComprobar ? '?' : badgeCount > 99 ? '99+' : badgeCount}
                            </span>
                          )}
                        </span>
                      )}
                    </NavLink>
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </Scrollable>

      {/* Profile pill */}
      <div
        style={{
          padding: 12,
          borderTop: '1px solid var(--ink-800)',
        }}
      >
        <div
          style={{
            background: 'var(--ink-800)',
            borderRadius: 12,
            padding: '10px 10px 8px',
          }}
        >
          <div className="flex items-center" style={{ gap: 9 }}>
            <span
              aria-hidden
              style={{
                width: 30,
                height: 30,
                borderRadius: '50%',
                background: 'var(--mabel-600)',
                color: 'var(--white)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 11,
                fontWeight: 700,
                flexShrink: 0,
              }}
            >
              {initials}
            </span>
            <div className="flex-1 min-w-0">
              <p
                className="truncate"
                style={{
                  fontSize: 'var(--text-xs)',
                  color: 'var(--ink-100)',
                  fontWeight: 600,
                  margin: 0,
                  lineHeight: 1.25,
                }}
                title={enmascararCorreo(user?.email ?? '')}
              >
                {enmascararCorreo(user?.email ?? '')}
              </p>
              <p
                style={{
                  fontSize: 10,
                  // `--ink-300` y no `--ink-400`: este pie tiene fondo
                  // `--ink-800`, y ahí el 400 se quedaba en 4,06:1.
                  color: 'var(--ink-300)',
                  margin: 0,
                  marginTop: 2,
                  textTransform: 'uppercase',
                  letterSpacing: '0.1em',
                  fontWeight: 600,
                }}
              >
                {/* El rol, entero. La versión iba aquí al lado, escrita a
                    mano («ADMIN · V1.0»), y al revisor no se la decía:
                    ahora va en su línea, debajo, para los dos roles. */}
                {ROLE_LABEL[role]}
              </p>
            </div>
          </div>
          {/* Lo que el personal hace con SU cuenta. «Cambiar contraseña» no
              existía en el panel hasta el 2026-10-13: estaba solo en los
              Ajustes del estudiante, adonde el personal no entra, así que
              un administrador o un revisor clínico no podían cambiarla sin
              pedir el enlace por correo o sin un despliegue. */}
          <div className="flex flex-col" style={{ marginTop: 8, gap: 2 }}>
            <AccountAction icon={Lock} label="Cambiar contraseña" onClick={onChangePassword} />
            <AccountAction icon={LogOut} label="Cerrar sesión" onClick={handleLogout} />
          </div>
          {/* La versión publicada y el commit (decisión 26): la misma que dice
              Configuración → Estado del sistema, para los dos roles. Sirve
              para saber, al reportar un fallo, qué está desplegado. */}
          <p
            style={{
              margin: '8px 0 0',
              padding: '6px 8px 0',
              borderTop: '1px solid var(--ink-700)',
              fontSize: 'var(--text-xs)',
              color: 'var(--ink-300)',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            Mabel IA {versionDelPanel}
          </p>
        </div>
      </div>
    </aside>
  )
}
