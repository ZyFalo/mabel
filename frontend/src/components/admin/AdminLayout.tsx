import { useCallback, useEffect, useRef, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import AdminHeader from './AdminHeader'
import AdminSidebar from './AdminSidebar'
import ChangePasswordModal from '../settings/ChangePasswordModal'
import { useAdminStore } from '../../stores/adminStore'
import useSondeoVisible from '../../hooks/useSondeoVisible'
// Lo que el panel no puede escribir en línea (consultas de anchura y de
// contenedor). Aparte de `index.css`, que comparte el estudiante.
import './panel.css'

/** Cada cuánto se refrescan los contadores del menú (con la pestaña visible). */
const REFRESCO_DE_LOS_CONTADORES_MS = 60_000

export default function AdminLayout() {
  const fetchOnce = useAdminStore((s) => s.fetchOnce)
  const reiniciarContadores = useAdminStore((s) => s.reiniciarContadores)
  const mobileNavOpen = useAdminStore((s) => s.mobileNavOpen)
  const closeMobileNav = useAdminStore((s) => s.closeMobileNav)
  const location = useLocation()

  // Cerrar el cajón del móvil lo vuelve inerte (ver `AdminSidebar`), y lo
  // inerte no puede tener el foco: si estaba dentro —se pulsó Escape, un
  // enlace del menú o «Cambiar contraseña»—, el navegador lo soltaría en el
  // documento. Se lleva antes al botón que abre el menú, que es lo que queda a
  // la vista. El estado se lee del almacén y no del render para que cerrar no
  // dependa de cuándo se creó esta función.
  const menuButtonRef = useRef<HTMLButtonElement | null>(null)
  const closeDrawer = useCallback(() => {
    if (!useAdminStore.getState().mobileNavOpen) return
    if (document.activeElement?.closest('.admin-sidebar')) menuButtonRef.current?.focus()
    closeMobileNav()
  }, [closeMobileNav])

  // «Cambiar contraseña» se pide desde el pie del menú y se pinta aquí, fuera
  // de él (ver `AdminSidebar`). Es el mismo diálogo de los Ajustes del
  // estudiante: la ruta que llama, `PUT /auth/change-password`, admite a
  // cualquier cuenta con sesión.
  const [changePasswordOpen, setChangePasswordOpen] = useState(false)
  const openChangePassword = useCallback(() => {
    // En móvil el menú es un cajón por encima de todo (capa 60 frente a la 50
    // del diálogo): se cierra antes de abrirlo. El foco queda en el botón del
    // menú, y el diálogo lo apunta como origen para devolvérselo al cerrarse.
    closeDrawer()
    setChangePasswordOpen(true)
  }, [closeDrawer])

  // Los contadores del menú: la carga al entrar, esté o no la pestaña a la vista,
  // y después un refresco cada minuto SOLO con la pestaña visible; al volver a
  // ella refresca en el acto (PER2-05). Si estuvo oculta más de ese minuto, lo
  // medido ya es viejo: la cola no puede decir «Nada sin revisar» con una medida
  // de hace horas mientras llega la nueva, o si la nueva se cuelga.
  useEffect(() => {
    void fetchOnce()
  }, [fetchOnce])
  useSondeoVisible(fetchOnce, REFRESCO_DE_LOS_CONTADORES_MS, reiniciarContadores)

  // Cierra el drawer mobile cuando cambia de ruta — si el usuario tap
  // un link del sidebar, esperamos que se cierre solo.
  useEffect(() => {
    closeDrawer()
  }, [location.pathname, closeDrawer])

  // ESC cierra el drawer.
  useEffect(() => {
    if (!mobileNavOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeDrawer()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [mobileNavOpen, closeDrawer])

  return (
    <div
      className="h-screen flex admin-layout-root"
      style={{
        background: 'var(--ink-50)',
        fontFamily: 'var(--font-sans)',
        color: 'var(--ink-900)',
      }}
      data-admin-nav-open={mobileNavOpen ? 'true' : 'false'}
    >
      {/* Primera parada del tabulador: salta el menú y la cabecera. Ver
          `.saltar-al-contenido` en index.css. */}
      <a
        href="#contenido-principal"
        className="saltar-al-contenido"
        onClick={(e) => {
          // El foco se mueve a mano en vez de dejar navegar al ancla: un `#`
          // en la URL ensuciaría el historial y los parámetros de la página
          // (`/admin/users?user=…`).
          e.preventDefault()
          document.getElementById('contenido-principal')?.focus()
        }}
      >
        Saltar al contenido principal
      </a>
      <AdminSidebar onChangePassword={openChangePassword} />
      {/* Backdrop cuando el drawer mobile esta abierto. Solo aparece
          en <768px via CSS. Click cierra el drawer. */}
      {mobileNavOpen && <div className="admin-mobile-backdrop" onClick={closeDrawer} aria-hidden />}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        <AdminHeader menuButtonRef={menuButtonRef} />
        {/* `min-h-0` on this column AND on <main> is essential: in a flex
            column, an item with overflow-y-auto requires min-height:0 to
            actually clip its content. Without it the inner content expands
            its parent past h-screen, the document body becomes scrollable,
            and the sidebar appears to "slide up" past the viewport bottom
            when the user scrolls past the end of the main content. */}
        <main
          id="contenido-principal"
          // -1: recibe el foco del enlace de salto, pero no es una parada
          // del tabulador. Sin anillo: es un contenedor, no un control.
          tabIndex={-1}
          className="flex-1 min-h-0 overflow-y-auto"
          style={{ background: 'var(--ink-50)', outline: 'none' }}
        >
          <Outlet />
        </main>
      </div>
      <ChangePasswordModal open={changePasswordOpen} onClose={() => setChangePasswordOpen(false)} />
    </div>
  )
}
