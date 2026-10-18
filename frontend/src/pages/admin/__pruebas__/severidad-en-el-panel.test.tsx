import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import SafetyEvents from '../SafetyEvents'
import Dashboard from '../Dashboard'
import Reports from '../Reports'
import apiClient from '../../../api/client'
import { useAuthStore } from '../../../stores/authStore'

/**
 * La severidad se dice igual en todo el panel (⑬, cambio `repaso-del-panel`).
 *
 * Qué protege. Había tres formas de pintarla: la de la cola, una copia en
 * Reportes (`SeverityBadge`, sin rol, que con un reporte sin severidad pintaba
 * «null») y otra en el Resumen. Ahora las tres usan
 * `DistintivoDeSeveridad`, con `role="img"` y la palabra del nivel en su
 * nombre: con un lector de pantalla, la cola decía «4» a secas.
 */

vi.mock('../../../api/client', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(() => Promise.resolve({ data: {} })),
    patch: vi.fn(() => Promise.resolve({ data: {} })),
  },
}))

const pedir = vi.mocked(apiClient.get)

function reporte(id: string, severity: number | null) {
  return {
    id,
    message_id: `m-${id}`,
    reporter_id: 'u-1234567890',
    reporter_id_truncated: 'u-123456',
    reason: 'harmful',
    severity,
    status: 'open',
    created_at: '2026-10-13T15:00:00Z',
    triaged_at: null,
    reporter_context: null,
    notes_history: [],
  }
}

const EVENTO = {
  id: 'e-1',
  event_type: 'risk_detected',
  session_id_truncated: null,
  severity: 4,
  status: 'active',
  created_at: null,
  created_on: '2026-10-13',
  payload: { severity: 4, filter: 'pre' },
  notes_history: [],
  student: null,
}

function responder() {
  pedir.mockImplementation((ruta: string) =>
    Promise.resolve({
      data:
        ruta === '/admin/safety-events'
          ? { items: [EVENTO], total: 1, page: 1, page_size: 20 }
          : ruta === '/admin/reports'
            ? {
                items: [reporte('r-1', 4), reporte('r-2', null)],
                total: 2,
                page: 1,
                page_size: 20,
              }
            : ruta === '/admin/dashboard'
              ? {
                  total_users: 0,
                  users_new_this_week: 0,
                  sessions_today: 0,
                  safety_events_today: 0,
                  safety_events_active: 1,
                  reports_pending: 0,
                  latency_avg_ms: null,
                  sus_avg: null,
                  sessions_per_day_30d: [],
                  latency_per_day_30d: [],
                  safety_events_by_type_30d: [],
                  guardrails_activations_14d: [],
                  last_5_safety_events: [
                    {
                      id: 'e-1',
                      created_on: '2026-10-13',
                      event_type: 'risk_detected',
                      severity: 4,
                      status: 'active',
                    },
                  ],
                }
              : {},
    }),
  )
}

function montar(pantalla: React.ReactNode) {
  render(<MemoryRouter>{pantalla}</MemoryRouter>)
}

describe('La severidad, igual en todo el panel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useAuthStore.setState({
      token: 't',
      isAuthenticated: true,
      user: { id: 'a-1', email: 'admin@academia.umb.edu.co', display_name: 'Admin', role: 'admin' },
    })
    responder()
  })
  afterEach(() => {
    cleanup()
    useAuthStore.setState({ token: null, isAuthenticated: false, user: null })
  })

  it('la cola nombra el nivel con su palabra', async () => {
    montar(<SafetyEvents />)
    const tabla = await screen.findByRole('table')
    expect(await within(tabla).findByRole('img', { name: /^4 — Alta\./ })).toHaveTextContent('4')
  })

  it('Reportes, igual; y un reporte sin severidad dice por qué, en vez de «null»', async () => {
    montar(<Reports />)
    const tabla = await screen.findByRole('table')
    expect(await within(tabla).findByRole('img', { name: /^4 — Alta\./ })).toHaveTextContent('4')
    const sinNivel = within(tabla).getByRole('img', {
      name: 'Sin severidad: el estudiante no la indicó',
    })
    expect(sinNivel).toHaveTextContent('—')
    expect(tabla).not.toHaveTextContent(/null/)
  })

  it('Reportes enlaza la ficha de quien reportó diciendo adónde lleva', async () => {
    montar(<Reports />)
    const enlaces = await screen.findAllByRole('link', {
      name: 'Ver ficha del estudiante u-123456',
    })
    expect(enlaces[0]).toHaveAttribute('href', '/admin/users?user=u-1234567890')
    expect(enlaces[0]).toHaveTextContent('Ver ficha')
  })

  it('el Resumen, igual, y con la palabra a la vista', async () => {
    montar(<Dashboard />)
    const titulo = await screen.findByText('Últimos eventos de seguridad')
    const widget = titulo.closest('section') as HTMLElement
    const distintivo = await within(widget).findByRole('img', { name: /^4 — Alta\./ })
    expect(distintivo).toHaveTextContent('4 · Alta')
  })
})
