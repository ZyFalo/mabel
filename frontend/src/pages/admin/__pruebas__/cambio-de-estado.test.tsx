import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import SafetyEvents from '../SafetyEvents'
import Reports from '../Reports'
import apiClient from '../../../api/client'
import { useAuthStore } from '../../../stores/authStore'
import { useToastStore } from '../../../stores/toastStore'

/**
 * La cola de crisis y Reportes cambian el estado con un mismo formulario sin
 * mezclar vocabularios (MUE2-06, cambio `archivos-grandes`).
 *
 * Qué protege. `ActionsForm` estaba escrito dos veces, en `SafetyEvents.tsx` y en
 * `Reports.tsx`, y las dos copias ya habían divergido (los textos de cada
 * dominio, el estado cerrado, «Guardando...» frente a «Guardando…»). Al juntarlas
 * en `FormularioDeEstado`, cada pantalla conserva su vocabulario: la cola dice
 * «Sin revisar / Revisado / Resuelto» y Reportes, el suyo. Una pantalla que
 * recibiera el aviso de éxito o de conflicto de la otra no daría ningún error de
 * tipos. Estos casos se escribieron sobre las dos copias y pasan igual sobre el
 * formulario común.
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
const guardar = vi.mocked(apiClient.patch)
const HACE_UN_RATO = new Date(Date.now() - 60 * 60 * 1000).toISOString()

function evento(estado: 'active' | 'reviewed' | 'resolved') {
  return {
    id: 'e-1',
    event_type: 'risk_detected',
    session_id_truncated: 'aaaa1111',
    severity: 3,
    status: estado,
    created_at: HACE_UN_RATO,
    payload: null,
    notes_history: [],
    student: null,
  }
}

function reporte(estado: 'open' | 'triaged' | 'resolved' | 'dismissed') {
  return {
    id: 'r-1',
    message_id: 'm-1',
    reporter_id: 'u-1',
    reporter_id_truncated: 'u-1',
    reason: 'other',
    severity: 2,
    status: estado,
    created_at: HACE_UN_RATO,
    triaged_at: null,
    reporter_context: null,
    notes_history: [],
  }
}

function conRespuestas(eventos: unknown[], reportes: unknown[]) {
  pedir.mockImplementation((url: string) => {
    if (url === '/admin/safety-events')
      return Promise.resolve({
        data: { items: eventos, total: eventos.length, page: 1, page_size: 100 },
      })
    if (url === '/admin/reports')
      return Promise.resolve({
        data: { items: reportes, total: reportes.length, page: 1, page_size: 20 },
      })
    return Promise.resolve({ data: {} })
  })
}

function comoAdministrador() {
  useAuthStore.setState({
    token: 'token-de-prueba',
    isAuthenticated: true,
    user: { id: 'a-1', email: 'admin@academia.umb.edu.co', display_name: 'Admin', role: 'admin' },
  })
}

async function abrirLaFila() {
  fireEvent.click((await screen.findAllByRole('button', { name: 'Expandir fila' }))[0])
}

function avisos(): string[] {
  return useToastStore.getState().toasts.map((t) => t.message)
}

/** Un 409 o lo que sea, con la forma que lee `formatApiError`. */
function falloDelServidor(status: number) {
  return Object.assign(new Error('fallo'), { response: { status, data: {} } })
}

describe('Cambio de estado · la cola de crisis', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useToastStore.setState({ toasts: [] })
    comoAdministrador()
    conRespuestas([evento('active')], [])
  })
  afterEach(() => {
    cleanup()
    useAuthStore.setState({ token: null, isAuthenticated: false, user: null })
  })

  it('guarda el estado y la nota recortada, y avisa con el vocabulario de la cola', async () => {
    render(
      <MemoryRouter>
        <SafetyEvents />
      </MemoryRouter>,
    )
    await abrirLaFila()
    fireEvent.click(await screen.findByRole('button', { name: 'Marcar como revisado' }))
    fireEvent.change(screen.getByLabelText(/notas/i), {
      target: { value: '  llamé al estudiante  ' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))

    await waitFor(() => expect(guardar).toHaveBeenCalledTimes(1))
    expect(guardar).toHaveBeenCalledWith('/admin/safety-events/e-1', {
      status: 'reviewed',
      notes: 'llamé al estudiante',
    })
    await waitFor(() => expect(avisos()).toContain('Evento marcado como «Revisado».'))
  })

  it('una nota vacía no se envía', async () => {
    render(
      <MemoryRouter>
        <SafetyEvents />
      </MemoryRouter>,
    )
    await abrirLaFila()
    fireEvent.click(await screen.findByRole('button', { name: 'Marcar como revisado' }))
    fireEvent.change(screen.getByLabelText(/notas/i), { target: { value: '   ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))

    await waitFor(() => expect(guardar).toHaveBeenCalledTimes(1))
    expect(guardar).toHaveBeenCalledWith('/admin/safety-events/e-1', {
      status: 'reviewed',
      notes: undefined,
    })
  })

  it('un 409 usa el texto de conflicto de la cola y deja el formulario abierto', async () => {
    guardar.mockRejectedValueOnce(falloDelServidor(409))
    render(
      <MemoryRouter>
        <SafetyEvents />
      </MemoryRouter>,
    )
    await abrirLaFila()
    fireEvent.click(await screen.findByRole('button', { name: 'Marcar como revisado' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))

    await waitFor(() =>
      expect(avisos()).toContain(
        'Ese cambio ya no se puede hacer: es probable que otra persona haya actualizado el evento. Recarga la página para ver cómo está ahora.',
      ),
    )
    expect(screen.getByRole('button', { name: 'Confirmar' })).toBeEnabled()
  })

  it('mientras guarda, el botón dice «Guardando...» (tres puntos)', async () => {
    guardar.mockImplementation(() => new Promise(() => {}))
    render(
      <MemoryRouter>
        <SafetyEvents />
      </MemoryRouter>,
    )
    await abrirLaFila()
    fireEvent.click(await screen.findByRole('button', { name: 'Marcar como revisado' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))

    expect(await screen.findByRole('button', { name: 'Guardando...' })).toBeDisabled()
  })

  it('Cancelar cierra el cuadro de notas sin enviar nada', async () => {
    render(
      <MemoryRouter>
        <SafetyEvents />
      </MemoryRouter>,
    )
    await abrirLaFila()
    fireEvent.click(await screen.findByRole('button', { name: 'Marcar como revisado' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))

    expect(screen.queryByLabelText(/notas/i)).not.toBeInTheDocument()
    expect(guardar).not.toHaveBeenCalled()
  })

  it('un evento resuelto no ofrece acciones', async () => {
    conRespuestas([evento('resolved')], [])
    render(
      <MemoryRouter>
        <SafetyEvents />
      </MemoryRouter>,
    )
    await abrirLaFila()
    expect(
      await screen.findByText('Este evento ya está resuelto. No queda nada por hacer aquí.'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /marcar como/i })).not.toBeInTheDocument()
  })
})

describe('Cambio de estado · Reportes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useToastStore.setState({ toasts: [] })
    comoAdministrador()
    conRespuestas([], [reporte('open')])
  })
  afterEach(() => {
    cleanup()
    useAuthStore.setState({ token: null, isAuthenticated: false, user: null })
  })

  it('guarda el estado, omite la nota vacía y avisa con el vocabulario de Reportes', async () => {
    render(
      <MemoryRouter>
        <Reports />
      </MemoryRouter>,
    )
    await abrirLaFila()
    fireEvent.click(await screen.findByRole('button', { name: 'Empezar a revisar' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))

    await waitFor(() => expect(guardar).toHaveBeenCalledTimes(1))
    expect(guardar).toHaveBeenCalledWith('/admin/reports/r-1', {
      status: 'triaged',
      notes: undefined,
    })
    await waitFor(() => expect(avisos()).toContain('Reporte actualizado a "En revisión".'))
  })

  it('manda la nota recortada y pide la nota para el paso elegido', async () => {
    render(
      <MemoryRouter>
        <Reports />
      </MemoryRouter>,
    )
    await abrirLaFila()
    fireEvent.click(await screen.findByRole('button', { name: 'Descartar' }))
    expect(screen.getByLabelText('Notas para "Descartar" (opcional)')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText(/notas/i), { target: { value: ' repetido ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))

    await waitFor(() => expect(guardar).toHaveBeenCalledTimes(1))
    expect(guardar).toHaveBeenCalledWith('/admin/reports/r-1', {
      status: 'dismissed',
      notes: 'repetido',
    })
  })

  it('un 409 usa el texto de conflicto de Reportes y deja el formulario abierto', async () => {
    guardar.mockRejectedValueOnce(falloDelServidor(409))
    render(
      <MemoryRouter>
        <Reports />
      </MemoryRouter>,
    )
    await abrirLaFila()
    fireEvent.click(await screen.findByRole('button', { name: 'Empezar a revisar' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))

    await waitFor(() =>
      expect(avisos()).toContain(
        'Ese cambio de estado no es posible desde el estado actual. Vuelve a cargar la página: es probable que otra persona haya movido el reporte mientras tanto.',
      ),
    )
    expect(screen.getByRole('button', { name: 'Confirmar' })).toBeEnabled()
  })

  it('mientras guarda, el botón dice «Guardando…» (un solo carácter)', async () => {
    guardar.mockImplementation(() => new Promise(() => {}))
    render(
      <MemoryRouter>
        <Reports />
      </MemoryRouter>,
    )
    await abrirLaFila()
    fireEvent.click(await screen.findByRole('button', { name: 'Empezar a revisar' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))

    expect(await screen.findByRole('button', { name: 'Guardando…' })).toBeDisabled()
  })

  it('un reporte cerrado no ofrece acciones', async () => {
    conRespuestas([], [reporte('resolved')])
    render(
      <MemoryRouter>
        <Reports />
      </MemoryRouter>,
    )
    await abrirLaFila()
    expect(
      await screen.findByText('Este reporte ya está cerrado. No hay más acciones disponibles.'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reabrir' })).not.toBeInTheDocument()
  })
})
