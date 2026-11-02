import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import Reports from '../Reports'
import Metrics from '../Metrics'
import apiClient from '../../../api/client'
import { useAuthStore } from '../../../stores/authStore'

/**
 * «Hoy», para el panel, es el día de Bogotá (revisión de código de la rama
 * `repaso-del-panel`, hallazgo 4).
 *
 * Qué protege. Los filtros del servidor cortan el día en Bogotá, y dos cifras
 * del panel lo cortaban en la zona del navegador: «Revisados hoy», en
 * Reportes, y el rango que Métricas propone por defecto (los últimos 30 días).
 * Con el navegador en UTC, a las 22:00 de Bogotá ya era mañana.
 */

vi.mock('../../../api/client', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(() => Promise.resolve({ data: {} })),
    patch: vi.fn(() => Promise.resolve({ data: null })),
  },
}))

const pedir = vi.mocked(apiClient.get)

// Las 03:00 UTC del 13 son las 22:00 del 12 en Bogotá.
const AHORA = new Date('2026-10-13T03:00:00Z')

describe('«Hoy» es el día de Bogotá', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('TZ', 'UTC')
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(AHORA)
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
    vi.useRealTimers()
    vi.unstubAllEnvs()
    useAuthStore.setState({ token: null, isAuthenticated: false, user: null })
  })

  it('Reportes: un reporte revisado a las 15:00 de hoy en Bogotá cuenta como revisado hoy', async () => {
    // La premisa: en UTC ya es el 13, y la revisión fue el 12.
    expect(new Date().getUTCDate()).toBe(13)
    const reporte = {
      id: 'r-1',
      message_id: 'm-1',
      reporter_id: 'u-1',
      reporter_id_truncated: 'a1b2c3d4',
      reason: 'other',
      severity: null,
      status: 'triaged',
      created_at: '2026-10-12T14:00:00Z',
      triaged_at: '2026-10-12T20:00:00Z',
      reporter_context: null,
      notes_history: [],
    }
    pedir.mockImplementation((ruta: string) =>
      Promise.resolve({
        data:
          ruta === '/admin/reports' ? { items: [reporte], total: 1, page: 1, page_size: 100 } : {},
      }),
    )
    render(
      <MemoryRouter>
        <Reports />
      </MemoryRouter>,
    )
    const cifras = await screen.findByRole('list', { name: 'Cifras de los reportes' })
    const revisados = within(cifras).getByText('Revisados hoy').closest('li') as HTMLElement
    await vi.waitFor(() => expect(revisados).toHaveTextContent(/Revisados hoy\D*1/))
  })

  it('Métricas: el rango por defecto acaba en el día de Bogotá', async () => {
    pedir.mockImplementation((ruta: string) =>
      Promise.resolve({ data: ruta === '/admin/users/cohorts' ? [] : {} }),
    )
    render(
      <MemoryRouter initialEntries={['/admin/metrics']}>
        <Metrics />
      </MemoryRouter>,
    )
    expect(await screen.findByText(/12\/09\/2026 – 12\/10\/2026/)).toBeInTheDocument()
  })
})
