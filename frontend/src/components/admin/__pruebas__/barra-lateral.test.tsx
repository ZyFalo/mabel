import { describe, it, expect, vi, afterEach } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import AdminSidebar from '../AdminSidebar'
import AdminHeader from '../AdminHeader'
import { useAdminStore } from '../../../stores/adminStore'
import { useAuthStore, type UserRole } from '../../../stores/authStore'
import { contraste, resolverColor } from '../../../test/contraste'

/**
 * La barra lateral y la cabecera del panel (cambio `repaso-del-panel`; ⑬-N2,
 * ⑬-N3, C-1 y decisión 26).
 *
 * Qué protege:
 * - los contadores llevaban `aria-label` sin rol, y los lectores de pantalla
 *   descartan ese nombre en un `<span>`: se oía «99+» sin más (⑬-N2);
 * - el de reportes era blanco sobre `--warn-600`, a 3,19:1 (⑬-N3);
 * - el correo del pie se enmascaraba con otra regla que el backend (C-1): el
 *   mismo correo salía de dos formas, y uno de una letra se reconstruía;
 * - el pie decía «ADMIN · V1.0», escrito a mano, y al revisor no le decía la
 *   versión (decisión 26);
 * - en el móvil la miga se cortaba por los dos lados (D2).
 */

function como(role: UserRole, email = 'admin.test@academia.umb.edu.co') {
  useAuthStore.setState({
    token: 'token-de-prueba',
    isAuthenticated: true,
    user: { id: 'p-1', email, display_name: 'Personal', role },
  })
}

function montarBarra(ruta = '/admin') {
  render(
    <MemoryRouter initialEntries={[ruta]}>
      <AdminSidebar onChangePassword={() => {}} />
    </MemoryRouter>,
  )
}

describe('La barra lateral del panel', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllEnvs()
    useAdminStore.setState({ activeSafetyEvents: 0, pendingReports: 0 })
    useAuthStore.setState({ token: null, isAuthenticated: false, user: null })
  })

  it('pinta su fondo en ink-900', () => {
    como('admin')
    montarBarra()
    expect(screen.getByRole('complementary').style.background).toBe('var(--ink-900)')
  })

  it('el contador se anuncia con su frase', () => {
    como('admin')
    useAdminStore.setState({ activeSafetyEvents: 3, pendingReports: 0 })
    montarBarra()
    const contador = screen.getByRole('img', { name: '3 eventos sin revisar' })
    expect(contador).toHaveTextContent('3')
  })

  it('si el último sondeo falló, el contador dice que no se pudo comprobar', () => {
    // Revisión de código, hallazgo 3: sin el contador, el menú callaba, y un
    // menú sin número se lee como «nada pendiente». Un «?» con su frase.
    como('admin')
    useAdminStore.setState({
      activeSafetyEvents: 0,
      pendingReports: 0,
      estadoDeLosContadores: 'fallo',
    })
    montarBarra()
    const eventos = screen.getByRole('img', {
      name: 'No se pudo comprobar cuántos eventos quedan sin revisar',
    })
    expect(eventos).toHaveTextContent('?')
    expect(
      contraste('#ffffff', resolverColor(eventos.style.background)),
      `blanco sobre ${eventos.style.background} no llega a 4,5:1`,
    ).toBeGreaterThanOrEqual(4.5)
    expect(
      screen.getByRole('img', { name: 'No se pudo comprobar cuántos reportes quedan sin atender' }),
    ).toHaveTextContent('?')
    useAdminStore.setState({ estadoDeLosContadores: 'sin-medir' })
  })

  it('el contador de reportes pasa 4,5:1', () => {
    como('admin')
    useAdminStore.setState({ activeSafetyEvents: 0, pendingReports: 2 })
    montarBarra()
    const contador = screen.getByRole('img', { name: '2 reportes sin atender' })
    const fondo = resolverColor(contador.style.background)
    expect(
      contraste('#ffffff', fondo),
      `blanco sobre ${contador.style.background} no llega a 4,5:1`,
    ).toBeGreaterThanOrEqual(4.5)
  })

  it('el pie enmascara el correo con la regla común', () => {
    // Una parte local de una letra: «a***@» lo reconstruiría.
    como('admin', 'a@academia.umb.edu.co')
    montarBarra()
    expect(screen.getByText('***@academia.umb.edu.co')).toBeInTheDocument()
    expect(document.body.innerHTML).not.toContain('a@academia.umb.edu.co"')
    cleanup()

    como('admin', 'admin.test@academia.umb.edu.co')
    montarBarra()
    expect(screen.getByText('a***@academia.umb.edu.co')).toBeInTheDocument()
    expect(document.body.innerHTML).not.toContain('admin.test')
  })

  it('el menú no ofrece «Cargar datos del estudio»', () => {
    // Decisión 63 (2026-10-18): la carga de los datos del estudio se retiró;
    // los cuestionarios se pasan y se analizan fuera de la aplicación.
    como('admin')
    montarBarra()
    expect(screen.getByRole('link', { name: /Métricas/ })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Cargar datos|estudio/i })).not.toBeInTheDocument()
  })

  it.each<UserRole>(['admin', 'clinical_reviewer'])(
    'el pie dice la versión a los dos roles (%s)',
    (rol) => {
      vi.stubEnv('VITE_APP_VERSION', 'd0beb8f')
      como(rol)
      montarBarra(rol === 'admin' ? '/admin' : '/admin/safety-events')
      expect(screen.getByText('Mabel IA 1.0.0 · d0beb8f')).toBeInTheDocument()
      // El rol, entero, sin la versión escrita a mano al lado.
      expect(screen.queryByText(/V1\.0/i)).not.toBeInTheDocument()
    },
  )
})

describe('La miga de pan', () => {
  afterEach(() => {
    cleanup()
    useAuthStore.setState({ token: null, isAuthenticated: false, user: null })
  })

  it('la raíz y su separador se pueden ocultar en el móvil, y el tramo actual partirse', () => {
    como('admin')
    render(
      <MemoryRouter initialEntries={['/admin/safety-events']}>
        <AdminHeader />
      </MemoryRouter>,
    )
    const miga = screen.getByRole('navigation', { name: 'Ubicación' })
    const raiz = miga.querySelector('.miga-del-panel__raiz')
    expect(raiz, 'la raíz no lleva la clase que la oculta bajo 640 px').toHaveTextContent(
      'Panel administrativo',
    )
    const actual = miga.querySelector('[aria-current="page"]')
    expect(actual).toHaveTextContent('Eventos de seguridad')
    expect(actual?.className).toContain('miga-del-panel__actual')
  })
})
