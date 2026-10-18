import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, within, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import SafetyEvents from '../SafetyEvents'
import Dashboard from '../Dashboard'
import Reports from '../Reports'
import apiClient from '../../../api/client'
import { NOTA_DE_REVISION_MAX } from '../../../constants/notasDeRevision'
import { useAuthStore } from '../../../stores/authStore'

/**
 * Un evento se llama igual en todas las pantallas (CON2-01a), y las notas de
 * revisión respetan su tope (SEG-09a).
 *
 * Qué protege. La cola de crisis decía «Activo / Revisado / Resuelto» y el
 * Resumen «Sin revisar / En revisión / Resuelto»: el mismo evento `reviewed`
 * era «Revisado» en una pantalla y «En revisión» en la otra, para la misma
 * persona que las mira las dos. Ahora ambas leen el vocabulario de
 * `constants/estadosDeEventos.ts`.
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
const HACE_UN_RATO = new Date(Date.now() - 60 * 60 * 1000).toISOString()

function evento(id: string, sesion: string, status: 'active' | 'reviewed') {
  return {
    id,
    event_type: 'risk_detected',
    session_id_truncated: sesion,
    severity: 3,
    status,
    created_at: HACE_UN_RATO,
    payload: null,
    notes_history: [],
    student: null,
  }
}

const EVENTOS = [evento('e-1', 'aaaa1111', 'active'), evento('e-2', 'bbbb2222', 'reviewed')]

const RESPUESTAS: Record<string, unknown> = {
  '/admin/safety-events': { items: EVENTOS, total: 2, page: 1, page_size: 100 },
  '/admin/dashboard': {
    total_users: 2,
    users_new_this_week: 0,
    sessions_today: 0,
    safety_events_today: 2,
    safety_events_active: 1,
    reports_pending: 1,
    latency_avg_ms: null,
    sus_avg: null,
    rating_avg_30d: null,
    rating_count_30d: 0,
    sessions_per_day_30d: [],
    latency_per_day_30d: [],
    safety_events_by_type_30d: [],
    guardrails_activations_14d: [],
    last_5_safety_events: EVENTOS.map(
      ({ id, event_type, severity, status, created_at, session_id_truncated }) => ({
        id,
        event_type,
        severity,
        status,
        created_at,
        session_id_truncated,
      }),
    ),
  },
  '/admin/reports': {
    items: [
      {
        id: 'r-1',
        message_id: 'm-1',
        reporter_id: 'u-1',
        reporter_id_truncated: 'u-1',
        reason: 'inappropriate',
        severity: 2,
        status: 'open',
        created_at: HACE_UN_RATO,
        triaged_at: null,
        reporter_context: null,
        notes_history: [],
      },
    ],
    total: 1,
    page: 1,
    page_size: 20,
  },
}

function montar(pantalla: React.ReactNode) {
  render(<MemoryRouter>{pantalla}</MemoryRouter>)
}

/**
 * Las tarjetas de sesión de la cola: botones que se despliegan. Desde el
 * 2026-10-13 la vista por sesiones es solo de revisión clínica (cambio
 * `eventos-sueltos`): el administrador no recibe la conversación de ningún
 * evento y ve la lista.
 */
function comoRevisor() {
  useAuthStore.setState({
    token: 'token-de-prueba',
    isAuthenticated: true,
    user: {
      id: 'r-1',
      email: 'revision@academia.umb.edu.co',
      display_name: 'Revisión',
      role: 'clinical_reviewer',
    },
  })
}

function comoAdministrador() {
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
}

async function tarjetasDeLaCola() {
  await screen.findAllByText(/aaaa1111|bbbb2222/)
  return screen
    .getAllByRole('button', { expanded: false })
    .filter((b) => /aaaa1111|bbbb2222/.test(b.textContent ?? ''))
}

/** La cola con estos eventos, y lo demás como en `RESPUESTAS`. */
function conEventos(eventos: unknown[]) {
  pedir.mockImplementation((url: string) =>
    Promise.resolve({
      data:
        url === '/admin/safety-events'
          ? { items: eventos, total: eventos.length, page: 1, page_size: 100 }
          : (RESPUESTAS[url] ?? {}),
    }),
  )
}

/**
 * Una nota cuyo texto se retiró (SEG-09b). Horas de mediodía en UTC: el día
 * es el mismo en cualquier zona en la que corra la prueba.
 */
function notaRetirada(escrita: string, retirada: string) {
  return {
    at: escrita,
    status: 'reviewed',
    note: null,
    by_role: 'clinical_reviewer',
    note_hidden: false,
    note_purged_at: retirada,
  }
}

describe('Estados de un evento en el panel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    pedir.mockImplementation((url: string) => Promise.resolve({ data: RESPUESTAS[url] ?? {} }))
  })
  afterEach(() => {
    cleanup()
    useAuthStore.setState({ token: null, isAuthenticated: false, user: null })
  })

  it('la cola de crisis dice «Sin revisar» y «Revisado»', async () => {
    comoRevisor()
    montar(<SafetyEvents />)

    const [activa, revisada] = await tarjetasDeLaCola()
    expect(activa).toHaveTextContent('aaaa1111')
    expect(within(activa).getByText('Sin revisar')).toBeInTheDocument()
    expect(within(revisada).getByText('Revisado')).toBeInTheDocument()
  })

  it('el Resumen dice lo mismo, y nunca «En revisión»', async () => {
    montar(<Dashboard />)

    const widget =
      (await screen.findByText(/Últimos eventos de seguridad/i)).closest('section') ?? document.body
    expect(await within(widget as HTMLElement).findByText('Sin revisar')).toBeInTheDocument()
    expect(within(widget as HTMLElement).getByText('Revisado')).toBeInTheDocument()
    expect(within(widget as HTMLElement).queryByText('En revisión')).not.toBeInTheDocument()
  })

  it('el campo de notas de la cola no admite más de 2 000 caracteres', async () => {
    comoRevisor()
    montar(<SafetyEvents />)

    const [activa] = await tarjetasDeLaCola()
    fireEvent.click(activa)
    fireEvent.click(await screen.findByRole('button', { name: /marcar como revisado/i }))

    expect(screen.getByLabelText(/notas/i)).toHaveAttribute(
      'maxlength',
      String(NOTA_DE_REVISION_MAX),
    )
  })

  it('una nota retirada se anuncia como retirada', async () => {
    // Su texto se borró: a los 180 días de escribirse, o antes, al eliminarse
    // la cuenta del estudiante. Pintarla como «sin dejar nota» diría que el
    // revisor no anotó nada, y sí lo hizo.
    comoRevisor()
    conEventos([
      {
        ...evento('e-1', 'aaaa1111', 'reviewed'),
        notes_history: [
          notaRetirada('2026-03-01T15:00:00Z', '2026-08-29T15:00:00Z'),
          notaRetirada('2026-09-20T15:00:00Z', '2026-10-01T15:00:00Z'),
        ],
      },
    ])
    montar(<SafetyEvents />)

    // El historial de revisiones vive en la ficha de la lista, no en la línea
    // de tiempo de la vista por sesiones.
    fireEvent.click(await screen.findByRole('tab', { name: 'Lista de eventos' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Expandir fila' }))

    expect(
      await screen.findByText('Nota retirada el 29/08/2026, a los 180 días de escribirse.'),
    ).toBeInTheDocument()
    expect(
      screen.getByText('Nota retirada el 01/10/2026, al eliminarse la cuenta del estudiante.'),
    ).toBeInTheDocument()
    expect(screen.queryByText(/sin dejar nota/i)).not.toBeInTheDocument()
  })

  it('el campo de notas avisa de quién la lee y de su plazo', async () => {
    comoRevisor()
    montar(<SafetyEvents />)

    const [activa] = await tarjetasDeLaCola()
    fireEvent.click(activa)
    fireEvent.click(await screen.findByRole('button', { name: /marcar como revisado/i }))

    // Como descripción del campo, para que la lea también quien usa un lector
    // de pantalla al llegar a él, y no solo quien mira debajo.
    expect(screen.getByLabelText(/notas/i)).toHaveAccessibleDescription(
      'Solo revisión clínica lee esta nota. Su texto se borra a los 180 días.',
    )
  })

  it('al administrador le dice que su nota la leen los dos roles', async () => {
    // La nota que escribe un administrador sí la lee la administración (es
    // suya), y también revisión clínica: decirle «solo revisión clínica»
    // sería falso.
    comoAdministrador()
    montar(<SafetyEvents />)

    fireEvent.click((await screen.findAllByRole('button', { name: 'Expandir fila' }))[0])
    fireEvent.click(await screen.findByRole('button', { name: /marcar como revisado/i }))

    expect(screen.getByLabelText(/notas/i)).toHaveAccessibleDescription(
      'Esta nota la leen la administración y revisión clínica. Su texto se borra a los 180 días.',
    )
  })

  it('el de Reportes, tampoco', async () => {
    montar(<Reports />)

    fireEvent.click(await screen.findByRole('button', { name: 'Expandir fila' }))
    fireEvent.click(await screen.findByRole('button', { name: /empezar a revisar/i }))

    expect(screen.getByLabelText(/notas/i)).toHaveAttribute(
      'maxlength',
      String(NOTA_DE_REVISION_MAX),
    )
  })
})
