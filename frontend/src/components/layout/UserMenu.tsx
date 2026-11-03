import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Database, LogOut, Settings as SettingsIcon, Shield, User, Volume2 } from 'lucide-react'
import { useAuthStore } from '../../stores/authStore'
import ConfirmModal from '../ui/ConfirmModal'
import type { TabId } from '../../types/studentOutlet'

interface UserMenuProps {
  open: boolean
  onClose: () => void
  /** Anchor used for outside-click detection; if the click is inside this ref OR the menu, it does not close. */
  anchorRef: React.RefObject<HTMLElement | null>
  /**
   * Opens the Settings modal at the layout level. Wired by StudentLayout
   * via prop drilling because UserMenu is rendered inside the sidebar,
   * which is a sibling of the Outlet — so `useOutletContext` doesn't see
   * the layout-level context here.
   */
  onOpenSettings?: (tab?: TabId) => void
}

type MenuEntry =
  | {
      kind: 'item'
      id: string
      label: string
      icon: typeof SettingsIcon
      /** When set, click opens the Settings modal (optional tab deeplink). */
      settingsTab?: TabId | null
      disabled?: boolean
    }
  | { kind: 'divider'; id: string }

/**
 * Los atajos son espejo de las secciones de Ajustes.
 *
 * Antes no lo eran, y se notaba: «Configuración» no declaraba pestaña, así
 * que caía en la primera —privacidad— y abría exactamente lo mismo que la
 * entrada «Privacidad» de dos líneas más abajo. «Perfil» llevaba a una
 * sección que se llama «Cuenta». Y de las cuatro secciones que existen,
 * el menú solo ofrecía dos: faltaban «Voz» y «Mis datos (ARCO)».
 *
 * `Ajustes` se queda arriba, separado, como entrada genérica —es la que
 * responde al atajo de teclado— y debajo van las cuatro secciones con sus
 * nombres reales. Si alguien añade o renombra una sección en
 * `Settings.tsx`, esta lista hay que actualizarla: son dos sitios que
 * describen lo mismo.
 *
 * Se retiró «Ayuda y soporte», que llevaba deshabilitado desde que se
 * escribió. Una opción en gris que nunca se activa promete algo que no
 * existe, y en una aplicación de salud mental «Ayuda y soporte» es justo
 * lo que alguien pulsaría en un mal momento. El acceso a crisis vive en
 * la píldora SOS, que sí lleva a algún sitio.
 */
const ENTRIES: MenuEntry[] = [
  {
    kind: 'item',
    id: 'settings',
    label: 'Ajustes',
    icon: SettingsIcon,
    settingsTab: null, // null = abre por la sección inicial
  },
  { kind: 'divider', id: 'sep-secciones' },
  {
    kind: 'item',
    id: 'privacy',
    label: 'Privacidad',
    icon: Shield,
    settingsTab: 'privacy',
  },
  {
    kind: 'item',
    id: 'voice',
    label: 'Voz',
    icon: Volume2,
    settingsTab: 'voice',
  },
  {
    kind: 'item',
    id: 'account',
    label: 'Cuenta',
    icon: User,
    settingsTab: 'account',
  },
  {
    kind: 'item',
    id: 'arco',
    label: 'Mis datos',
    icon: Database,
    settingsTab: 'arco',
  },
  { kind: 'divider', id: 'sep' },
]

/**
 * Popover menu anchored above the sidebar profile button. Shows the 4 main
 * Mabel settings shortcuts (Configuracion, Perfil, Privacidad, Ayuda) plus
 * "Cerrar sesión" (mabel-700, red-tinted).
 *
 * Closes on: outside click, Escape, or item selection.
 */
export default function UserMenu({ open, onClose, anchorRef, onOpenSettings }: UserMenuProps) {
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  const logout = useAuthStore((s) => s.logout)
  const [confirmarSalida, setConfirmarSalida] = useState(false)
  const menuRef = useRef<HTMLDivElement | null>(null)

  // Esc closes
  useEffect(() => {
    if (!open) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  // Outside click closes
  useEffect(() => {
    if (!open) return
    function onClick(e: MouseEvent) {
      const target = e.target as Node
      if (menuRef.current?.contains(target)) return
      if (anchorRef.current?.contains(target)) return
      onClose()
    }
    // Use timeout so the same click that opened the menu does not immediately close it.
    const id = window.setTimeout(() => document.addEventListener('mousedown', onClick), 0)
    return () => {
      window.clearTimeout(id)
      document.removeEventListener('mousedown', onClick)
    }
  }, [open, onClose, anchorRef])

  // `!open` ya no corta el render: la pregunta de cierre de sesión debe
  // seguir en pie aunque el menú se haya cerrado detrás. Si se cortara
  // aquí, pulsar «Cerrar sesión» cerraría el menú y con él el diálogo,
  // y no habría nada que confirmar.
  if (!open && !confirmarSalida) return null

  function handleSelectSettings(tab: TabId | null | undefined) {
    onClose()
    onOpenSettings?.(tab ?? undefined)
  }

  /**
   * Cerrar sesión pregunta antes.
   *
   * No es una acción destructiva —no se pierde nada— pero está a un clic
   * de «Mis datos (ARCO)» en el mismo menú, y salir por error de una
   * conversación en curso obliga a volver a entrar. Con el historial
   * desactivado, además, esa conversación solo vive en memoria: cerrar
   * sesión la borra de verdad, y eso le pasa a la mitad de los usuarios.
   */
  function handleLogout() {
    setConfirmarSalida(true)
  }

  function confirmarCierreDeSesion() {
    setConfirmarSalida(false)
    onClose()
    logout()
    navigate('/login')
  }

  return (
    <>
      {open && (
        <div
          ref={menuRef}
          role="menu"
          aria-label="Menú de usuario"
          className="absolute left-3 scale-in z-40"
          style={{
            bottom: 'calc(100% - 4px)',
            // Ancho propio, no el del contenedor.
            //
            // Antes era `left-3 right-3`, o sea que el menú se estiraba a lo
            // que midiera la barra lateral menos 24 px. Expandida (268) daba
            // 244 y se veía bien; COLAPSADA (60) daba 36, y el menú aparecía
            // como una columna de iniciales sueltas —«C», «P», «P»— con el
            // texto partido. Un menú emergente se dimensiona por su contenido
            // y desborda a su anclaje; para eso el `<aside>` ya evita
            // `overflow: hidden`, como avisa su propio comentario.
            //
            // `max-content` con mínimo de 244 mantiene el ancho de siempre
            // cuando la barra está abierta, y el tope evita que «Mis datos
            // (ARCO)» lo estire más de la cuenta en pantallas estrechas.
            width: 'max-content',
            minWidth: 244,
            maxWidth: 'min(320px, calc(100vw - 24px))',
            background: '#fff',
            borderRadius: 12,
            border: '1px solid var(--ink-200)',
            boxShadow: 'var(--shadow-lg)',
            padding: 6,
            fontFamily: 'var(--font-sans)',
            overflow: 'hidden',
          }}
        >
          {/* Header card */}
          <div
            style={{
              padding: '8px 12px 10px',
              borderBottom: '1px solid var(--ink-100)',
              marginBottom: 4,
            }}
          >
            <div
              style={{
                fontSize: 12.5,
                fontWeight: 600,
                color: 'var(--ink-900)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {user?.display_name || 'Usuario'}
            </div>
            <div
              style={{
                fontSize: 11,
                color: 'var(--ink-500)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {user?.email}
            </div>
          </div>

          {ENTRIES.map((entry) => {
            if (entry.kind === 'divider') {
              return (
                <div
                  key={entry.id}
                  style={{
                    height: 1,
                    background: 'var(--ink-100)',
                    margin: '4px 8px',
                  }}
                />
              )
            }
            const Icon = entry.icon
            return (
              <button
                key={entry.id}
                type="button"
                role="menuitem"
                onClick={() => !entry.disabled && handleSelectSettings(entry.settingsTab)}
                disabled={entry.disabled}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '8px 12px',
                  borderRadius: 8,
                  background: 'transparent',
                  border: 'none',
                  cursor: entry.disabled ? 'not-allowed' : 'pointer',
                  fontSize: 13,
                  color: entry.disabled ? 'var(--ink-400)' : 'var(--ink-800)',
                  fontFamily: 'var(--font-sans)',
                  textAlign: 'left',
                  fontWeight: 500,
                  transition: 'background var(--dur-fast) var(--ease-out)',
                }}
                onMouseEnter={(e) => {
                  if (!entry.disabled) e.currentTarget.style.background = 'var(--ink-100)'
                }}
                onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
              >
                <Icon size={16} style={{ color: 'var(--ink-500)' }} />
                <span style={{ flex: 1 }}>{entry.label}</span>
              </button>
            )
          })}

          {/* Logout — red */}
          <button
            type="button"
            role="menuitem"
            onClick={handleLogout}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '8px 12px',
              borderRadius: 8,
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              fontSize: 13,
              color: 'var(--mabel-700)',
              fontFamily: 'var(--font-sans)',
              textAlign: 'left',
              fontWeight: 500,
              transition: 'background var(--dur-fast) var(--ease-out)',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--mabel-50)')}
            onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
          >
            <LogOut size={16} />
            <span>Cerrar sesión</span>
          </button>
        </div>
      )}

      <ConfirmModal
        open={confirmarSalida}
        title="¿Cerrar sesión?"
        message="Tendrás que volver a entrar con tu correo y tu contraseña."
        confirmLabel="Cerrar sesión"
        onConfirm={confirmarCierreDeSesion}
        onCancel={() => setConfirmarSalida(false)}
      />
    </>
  )
}
