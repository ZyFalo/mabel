import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import SafetyEvents from '../SafetyEvents'
import Dashboard from '../Dashboard'
import apiClient from '../../../api/client'
import { useAuthStore } from '../../../stores/authStore'

/**
 * Lo que el panel pinta de un evento para quien no recibe sus llaves.
 *
 * Qué protege. Desde el 2026-10-13 el servidor le entrega al administrador
 * una vista distinta de cada evento de seguridad (cambio `eventos-sin-llaves`):
 * el día y no la hora, las notas de revisión clínica sin su texto, y los
 * eventos que nacen de un reporte, sin conversación. Con lo que recibía antes
 * unía un evento con el estudiante que hizo un reporte.
 *
 * Tres cosas se rompían en silencio si el panel seguía leyendo como antes:
 *
 * - todos los eventos sin conversación caían en un solo grupo, «(sin sesión)»:
 *   los reportes de todos los estudiantes en una tarjeta, como si fueran de la
 *   misma persona;
 * - una nota oculta se pintaba como «Se cambió el estado sin dejar nota», que
 *   es falso;
 * - y `new Date('2026-10-13')` es la medianoche de UTC: en Bogotá, el día 12.
 *
 * Lo que entrega el servidor lo vigila `backend/tests/test_eventos_sin_llaves.py`.
 *
 * Desde `eventos-sueltos` (2026-10-13) el administrador no recibe la
 * conversación de ningún evento y su cola es una lista: la vista por
 * conversaciones, con sus tarjetas, es de revisión clínica. Las pruebas de
 * tarjetas se hacen con ese rol. Ver `eventos-sueltos.test.tsx`.
 */

/** Revisión clínica es la única que tiene la vista por conversaciones. */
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

vi.mock('../../../api/client', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(() => Promise.resolve({ data: {} })),
    patch: vi.fn(() => Promise.resolve({ data: {} })),
  },
}))

const pedir = vi.mocked(apiClient.get)

/** Un evento tal como le llega al administrador. */
function paraElAdministrador(id: string, cambios: Record<string, unknown> = {}) {
  return {
    id,
    event_type: 'risk_detected',
    session_id_truncated: 'aaaa1111',
    severity: 4,
    status: 'reviewed',
    created_at: null,
    created_on: '2026-10-13',
    payload: { severity: 4, filter: 'pre' },
    notes_history: [],
    student: null,
    ...cambios,
  }
}

const NOTA_OCULTA = {
  at: '2026-10-14T15:00:00Z',
  status: 'reviewed',
  note: null,
  note_hidden: true,
  by_role: 'clinical_reviewer',
}

function responder(eventos: unknown[], cifras: Record<string, unknown> = {}) {
  pedir.mockImplementation((ruta: string) =>
    Promise.resolve({
      data:
        ruta === '/admin/safety-events'
          ? { items: eventos, total: eventos.length, page: 1, page_size: 100 }
          : ruta === '/admin/dashboard'
            ? { ...RESUMEN, ...cifras, last_5_safety_events: eventos }
            : {},
    }),
  )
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

const HORA = /\d{1,2}:\d{2}/

function montar(pantalla: React.ReactNode) {
  render(<MemoryRouter>{pantalla}</MemoryRouter>)
}

async function abrirLaLista() {
  fireEvent.click(await screen.findByRole('tab', { name: 'Lista de eventos' }))
}

describe('La cola, para quien no recibe las llaves de un evento', () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(() => {
    cleanup()
    useAuthStore.setState({ token: null, isAuthenticated: false, user: null })
  })

  it('dos eventos sin conversación son dos tarjetas, no una', async () => {
    // Para revisión clínica, un panel de ayuda que se abrió desde el Inicio no
    // tiene conversación. Dos así no pueden caer en la misma tarjeta.
    comoRevisor()
    responder([
      paraElAdministrador('e-1', { event_type: 'redirect_shown', session_id_truncated: null }),
      paraElAdministrador('e-2', { event_type: 'redirect_shown', session_id_truncated: null }),
    ])
    montar(<SafetyEvents />)

    const tarjetas = await screen.findAllByRole('button', { name: /Sin conversación asociada/ })

    expect(tarjetas, 'los eventos de dos personas caen en la misma tarjeta').toHaveLength(2)
    expect(screen.queryByText(/sin sesión/i)).not.toBeInTheDocument()
  })

  it('los que sí tienen conversación se siguen agrupando por ella', async () => {
    // La contraprueba: separar todos los eventos también pasaría la de arriba.
    comoRevisor()
    responder([paraElAdministrador('e-1'), paraElAdministrador('e-2')])
    montar(<SafetyEvents />)

    const tarjetas = await screen.findAllByRole('button', { name: /Sesión aaaa1111/ })

    expect(tarjetas).toHaveLength(1)
    expect(tarjetas[0]).toHaveTextContent('2 eventos')
  })

  it('pinta el día que mandó el servidor, y ninguna hora', async () => {
    responder([paraElAdministrador('e-1', { session_id_truncated: null })])
    montar(<SafetyEvents />)

    const fila = (await screen.findByRole('button', { name: 'Expandir fila' })).closest(
      'tr',
    ) as HTMLElement

    // El 13 y no el 12: `new Date('2026-10-13')` es la medianoche de UTC.
    expect(fila).toHaveTextContent('13/10/2026')
    expect(fila.textContent, 'la fila pinta una hora que el servidor no mandó').not.toMatch(HORA)
  })

  it('en la lista, la columna se llama «Fecha» y la ficha dice el día', async () => {
    responder([paraElAdministrador('e-1', { session_id_truncated: null })])
    montar(<SafetyEvents />)

    expect(await screen.findByRole('columnheader', { name: /^Fecha$/ })).toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: /hora/i })).not.toBeInTheDocument()

    fireEvent.click(await screen.findByRole('button', { name: 'Expandir fila' }))
    const registrado = (await screen.findByText('Registrado')).parentElement as HTMLElement
    expect(registrado).toHaveTextContent('13/10/2026')
    expect(registrado.textContent).not.toMatch(HORA)
  })

  it('una nota que no es para quien mira se dice como tal', async () => {
    responder([
      paraElAdministrador('e-1', { session_id_truncated: null, notes_history: [NOTA_OCULTA] }),
    ])
    montar(<SafetyEvents />)
    fireEvent.click(await screen.findByRole('button', { name: 'Expandir fila' }))

    expect(await screen.findByText(/Hay una nota de revisión clínica/)).toBeInTheDocument()
    // Decir que no hubo nota sería falso: la hay.
    expect(screen.queryByText(/sin dejar nota/i)).not.toBeInTheDocument()
  })

  it('a revisión clínica le siguen llegando la hora y el texto de la nota', async () => {
    comoRevisor()
    responder([
      paraElAdministrador('e-1', {
        created_at: '2026-10-14T04:59:58Z',
        notes_history: [{ ...NOTA_OCULTA, note: 'Queda citada el jueves.', note_hidden: false }],
        student: {
          status: 'available',
          user_id: 'u-1',
          display_name: 'Ana Pérez',
          email: 'ana.perez@academia.umb.edu.co',
          cohort: null,
        },
      }),
    ])
    montar(<SafetyEvents />)
    await abrirLaLista()

    expect(await screen.findByRole('columnheader', { name: 'Fecha / hora' })).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: 'Expandir fila' }))
    expect(await screen.findByText('Queda citada el jueves.')).toBeInTheDocument()
    expect(screen.queryByText(/Hay una nota de revisión clínica/)).not.toBeInTheDocument()
  })
})

describe('El Resumen, con los eventos sin hora', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
  })
  afterEach(() => cleanup())

  async function widget(): Promise<HTMLElement> {
    const titulo = await screen.findByText(/Últimos eventos de seguridad/i)
    return (titulo.closest('section') ?? document.body) as HTMLElement
  }

  it('pinta el día de cada evento, sin hora', async () => {
    responder([paraElAdministrador('e-1', { session_id_truncated: null })])
    montar(<Dashboard />)

    const fila = (await within(await widget()).findByText('Señal de riesgo')).closest(
      'tr',
    ) as HTMLElement

    expect(fila).toHaveTextContent('13/10/2026')
    expect(fila.textContent, 'el Resumen pinta una hora que el servidor no mandó').not.toMatch(HORA)
  })

  it('la tarjeta dice cuántos ocurrieron hoy, no en las últimas 24 horas', async () => {
    // Una ventana de 24 horas se vacía evento a evento, justo un día después
    // de cada uno: al vaciarse decía a qué hora había sido. El servidor manda
    // los de hoy, que se vacían todos a la vez a medianoche.
    responder([], { safety_events_today: 3, safety_events_active: 7 })
    montar(<Dashboard />)

    expect(await screen.findByText('3 ocurrieron hoy')).toBeInTheDocument()
    expect(screen.queryByText(/últimas 24/i)).not.toBeInTheDocument()
  })
})
