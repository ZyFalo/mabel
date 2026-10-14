import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import SafetyEvents from '../SafetyEvents'
import Dashboard from '../Dashboard'
import Metrics from '../Metrics'
import apiClient from '../../../api/client'
import { useAuthStore, type UserRole } from '../../../stores/authStore'

/**
 * Lo que el panel pinta ahora que el administrador no recibe la conversación
 * de ningún evento (cambio `eventos-sueltos`, decisiones 32 y 33 del PO,
 * 2026-10-13).
 *
 * Qué protege. La conversación de un evento se vacía cuando el estudiante la
 * borra, y eso, comparado con la bitácora, decía de quién era. El servidor ya
 * no se la manda al administrador (`backend/tests/test_eventos_sueltos.py`).
 * El panel tiene que pintarlo como lo que es:
 *
 * - para el administrador, la cola es una lista: la vista por conversaciones
 *   solo le daría una tarjeta por evento, todas «Sin conversación asociada»;
 * - el widget del Resumen enseña eventos sueltos, no conversaciones;
 * - la pestaña Seguridad avisa de que cuenta todos los eventos, porque ya no
 *   filtra por la investigación y sus cifras no son las de la tesis.
 *
 * Revisión clínica conserva su vista por conversaciones.
 */

vi.mock('../../../api/client', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(() => Promise.resolve({ data: {} })),
    patch: vi.fn(() => Promise.resolve({ data: {} })),
    delete: vi.fn(() => Promise.resolve({ data: {} })),
  },
}))

const pedir = vi.mocked(apiClient.get)

function como(role: UserRole) {
  useAuthStore.setState({
    token: 'token-de-prueba',
    isAuthenticated: true,
    user: { id: 'p-1', email: 'personal@academia.umb.edu.co', display_name: 'Personal', role },
  })
}

function evento(id: string, cambios: Record<string, unknown> = {}) {
  return {
    id,
    event_type: 'risk_detected',
    session_id_truncated: null,
    severity: 4,
    status: 'active',
    created_at: null,
    created_on: '2026-10-13',
    payload: { severity: 4, filter: 'pre' },
    notes_history: [],
    student: null,
    ...cambios,
  }
}

const RESUMEN = {
  total_users: 0,
  users_new_this_week: 0,
  sessions_today: 0,
  safety_events_today: 0,
  safety_events_active: 0,
  reports_pending: 0,
  latency_avg_ms: null,
  sus_avg: null,
  rating_avg_30d: null,
  rating_count_30d: 0,
  sessions_per_day_30d: [],
  mood_distribution_30d: {},
  latency_per_day_30d: [],
  safety_events_by_type_30d: [],
  guardrails_activations_14d: [],
}

function responder(eventos: unknown[]) {
  pedir.mockImplementation((ruta: string) =>
    Promise.resolve({
      data:
        ruta === '/admin/safety-events'
          ? { items: eventos, total: eventos.length, page: 1, page_size: 100 }
          : ruta === '/admin/dashboard'
            ? { ...RESUMEN, last_5_safety_events: eventos }
            : ruta === '/admin/metrics/safety'
              ? {
                  safety_events_per_day: [{ date: '2026-10-13', count: 1 }],
                  guardrails_type_distribution: [{ event_type: 'risk_detected', count: 1 }],
                  infraction_rate: 5,
                  top_keywords: [],
                }
              : ruta === '/admin/users/cohorts'
                ? []
                : {},
    }),
  )
}

function montar(pantalla: React.ReactNode, entrada = '/') {
  render(<MemoryRouter initialEntries={[entrada]}>{pantalla}</MemoryRouter>)
}

describe('La cola, sin conversaciones para el administrador', () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(() => {
    cleanup()
    useAuthStore.setState({ token: null, isAuthenticated: false, user: null })
  })

  it('el administrador ve la lista, sin conmutador de vista', async () => {
    como('admin')
    responder([evento('e-1'), evento('e-2', { event_type: 'redirect_shown', severity: null })])
    montar(<SafetyEvents />)

    expect(await screen.findAllByRole('button', { name: 'Expandir fila' })).toHaveLength(2)
    expect(
      screen.queryByRole('tablist', { name: 'Vista' }),
      'el administrador tiene una vista por conversaciones que no recibe',
    ).not.toBeInTheDocument()
    expect(screen.queryByText(/Sin conversación asociada/)).not.toBeInTheDocument()
    // Ni una columna de conversación que siempre diría «—».
    expect(screen.queryByRole('columnheader', { name: /Sesión/ })).not.toBeInTheDocument()
  })

  it('revisión clínica conserva la vista por conversaciones', async () => {
    como('clinical_reviewer')
    responder([evento('e-1', { session_id_truncated: 'aaaa1111' })])
    montar(<SafetyEvents />)

    const vista = await screen.findByRole('tablist', { name: 'Vista' })
    expect(within(vista).getByRole('tab', { name: 'Por sesión' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    expect(await screen.findByRole('button', { name: /Sesión aaaa1111/ })).toBeInTheDocument()
  })
})

describe('El Resumen, con eventos sueltos', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
  })
  afterEach(() => cleanup())

  it('el widget pinta una fila por evento, sin columna de conversación', async () => {
    responder([
      evento('e-1'),
      evento('e-2', { event_type: 'redirect_shown', severity: null }),
      evento('e-3', { event_type: 'user_report', severity: null, status: 'reviewed' }),
    ])
    montar(<Dashboard />)

    const titulo = await screen.findByText('Últimos eventos de seguridad')
    const widget = titulo.closest('section') as HTMLElement
    const cabeceras = within(widget)
      .getAllByRole('columnheader')
      .map((c) => c.textContent)
    expect(cabeceras).toEqual(['Fecha', 'Tipo', 'Severidad', 'Estado'])
    // Una fila por evento: tres eventos, tres filas en el cuerpo de la tabla.
    expect(within(widget).getAllByRole('row')).toHaveLength(1 + 3)
    expect(within(widget).queryByText(/Sin conversación/)).not.toBeInTheDocument()
  })
})

describe('Métricas · Seguridad, operativa', () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(() => cleanup())

  it('avisa de que cuenta todos los eventos y de dónde salen las cifras de la tesis', async () => {
    responder([])
    montar(<Metrics />, '/admin/metrics?tab=safety')

    // Con los datos ya pintados: mientras carga, el aviso también está, y una
    // prueba que lo buscara entonces no vería si falta al terminar.
    await screen.findByText('Respuestas con señal de riesgo')
    const aviso = screen.getByRole('note', { name: 'Qué cuenta esta pestaña' })
    expect(aviso).toHaveTextContent('Cuenta todos los eventos.')
    expect(aviso).toHaveTextContent(/cifras de seguridad de la tesis se calculan aparte/)
  })
})
