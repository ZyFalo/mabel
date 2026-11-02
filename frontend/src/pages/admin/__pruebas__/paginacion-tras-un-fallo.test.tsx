import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import SafetyEvents from '../SafetyEvents'
import Reports from '../Reports'
import apiClient from '../../../api/client'
import { useAuthStore } from '../../../stores/authStore'

/**
 * Tras un fallo, la lista no dice cuántos hay (revisión de código de la rama
 * `repaso-del-panel`, hallazgo 1).
 *
 * Qué protege. La cola de eventos (en lista) y Reportes pintaban la barra de
 * páginas sin condición: con el servidor caído, bajo el aviso rojo se leía
 * «Mostrando 0 – 0 de 0 eventos», que es afirmar que no hay ninguno. Usuarios
 * y la Bitácora ya la pintaban solo con datos y sin error.
 */

vi.mock('../../../api/client', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(() => Promise.resolve({ data: {} })),
    patch: vi.fn(() => Promise.resolve({ data: null })),
  },
}))

const pedir = vi.mocked(apiClient.get)

/** El servidor falla en la lista que se mide y contesta vacío a lo demás. */
function fallarEn(ruta: string) {
  pedir.mockImplementation((pedida: string) =>
    pedida === ruta
      ? Promise.reject(
          Object.assign(new Error('Request failed with status code 500'), {
            isAxiosError: true,
            response: { status: 500, data: { detail: 'caída simulada' } },
          }),
        )
      : Promise.resolve({ data: {} }),
  )
}

function montar(pagina: React.ReactNode) {
  render(<MemoryRouter>{pagina}</MemoryRouter>)
}

describe('Tras un fallo, la lista no dice cuántos hay', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useAuthStore.setState({
      token: 'token-de-prueba',
      isAuthenticated: true,
      user: {
        id: 'a-1',
        email: 'admin@academia.umb.edu.co',
        display_name: 'Administración',
        role: 'admin',
      },
    })
  })
  afterEach(() => {
    cleanup()
    useAuthStore.setState({ token: null, isAuthenticated: false, user: null })
  })

  it('la cola de eventos, en lista', async () => {
    fallarEn('/admin/safety-events')
    montar(<SafetyEvents />)
    // El aviso de error, con lo que dijo el servidor.
    expect(
      await screen.findByText(/caída simulada/, undefined, { timeout: 5000 }),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Mostrando/)).not.toBeInTheDocument()
  })

  it('Reportes', async () => {
    fallarEn('/admin/reports')
    montar(<Reports />)
    expect(
      await screen.findByText(/caída simulada/, undefined, { timeout: 5000 }),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Mostrando/)).not.toBeInTheDocument()
  })
})
