import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import SafetyEvents from '../SafetyEvents'
import apiClient from '../../../api/client'
import { useAuthStore, type UserRole } from '../../../stores/authStore'
import { useAdminStore } from '../../../stores/adminStore'

/**
 * La cola de eventos, para quien la abre en el teléfono (P09, decisión 48 del
 * PO; cambio `repaso-del-panel`).
 *
 * Qué protege. La persona de Bienestar abre la cola cada día en su teléfono y
 * viene a saber cuántos eventos quedan, abrir el más urgente y marcarlo. Hasta
 * el 2026-10-17:
 *
 * - la página no decía cuántos quedaban: solo la píldora del menú, que en el
 *   móvil está escondida y se corta en «99+»;
 * - los filtros y la escala de severidad ocupaban la primera pantalla entera
 *   antes del primer evento;
 * - la vista por conversaciones pedía 100 eventos y no tenía páginas: con 249,
 *   149 no se alcanzaban desde ella.
 */

vi.mock('../../../api/client', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(() => Promise.resolve({ data: {} })),
    patch: vi.fn(() => Promise.resolve({ data: null })),
  },
}))

const pedir = vi.mocked(apiClient.get)
const cambiar = vi.mocked(apiClient.patch)

function como(role: UserRole) {
  useAuthStore.setState({
    token: 'token-de-prueba',
    isAuthenticated: true,
    user: { id: 'p-1', email: 'personal@academia.umb.edu.co', display_name: 'Personal', role },
  })
}

function evento(id: string, sesion: string, cambios: Record<string, unknown> = {}) {
  return {
    id,
    event_type: 'risk_detected',
    session_id_truncated: sesion,
    severity: 4,
    status: 'active',
    created_at: '2026-10-17T02:37:00Z',
    created_on: '2026-10-16',
    payload: { severity: 4, filter: 'pre' },
    notes_history: [],
    student: {
      status: 'available',
      user_id: 'u-1',
      display_name: 'Andrea Estudiante',
      email: 'andrea@academia.umb.edu.co',
      cohort: null,
    },
    ...cambios,
  }
}

function responder(items: unknown[], total = items.length) {
  pedir.mockImplementation((ruta: string, opciones?: { params?: Record<string, unknown> }) =>
    Promise.resolve({
      data:
        ruta === '/admin/safety-events'
          ? {
              items,
              total,
              page: Number(opciones?.params?.page ?? 1),
              page_size: Number(opciones?.params?.page_size ?? 20),
            }
          : {},
    }),
  )
}

function montar() {
  render(
    <MemoryRouter>
      <SafetyEvents />
    </MemoryRouter>,
  )
}

/** Una pantalla de teléfono: `useMediaQuery('(max-width: 767px)')` dice que sí. */
function enUnTelefono() {
  window.matchMedia = vi.fn().mockImplementation((consulta: string) => ({
    matches: consulta.includes('max-width: 767px'),
    media: consulta,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }))
}

const matchMediaOriginal = window.matchMedia

describe('La cola de eventos, en el teléfono', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useAdminStore.setState({ activeSafetyEvents: 0, estadoDeLosContadores: 'sin-medir' })
  })
  afterEach(() => {
    cleanup()
    window.matchMedia = matchMediaOriginal
    useAuthStore.setState({ token: null, isAuthenticated: false, user: null })
    useAdminStore.setState({ activeSafetyEvents: 0, estadoDeLosContadores: 'sin-medir' })
  })

  it('arriba dice cuántos quedan sin revisar, con el número del menú, antes que los filtros', async () => {
    como('clinical_reviewer')
    useAdminStore.setState({ activeSafetyEvents: 247, estadoDeLosContadores: 'medidos' })
    responder([evento('e-1', 'aaaa1111')])
    montar()

    const contador = (await screen.findByText('sin revisar')).closest('p') as HTMLElement
    expect(contador, 'la cola no dice cuántos quedan').toHaveTextContent('247 sin revisar')
    expect(screen.getByText('Lo pendiente y lo más grave, primero.')).toBeInTheDocument()
    const filtros = screen.getByRole('region', { name: 'Filtros' })
    expect(
      contador.compareDocumentPosition(filtros) & Node.DOCUMENT_POSITION_FOLLOWING,
      'el contador va después de los filtros',
    ).toBeTruthy()
  })

  it('mientras el número no ha llegado, no dice un cero', async () => {
    como('clinical_reviewer')
    responder([evento('e-1', 'aaaa1111')])
    montar()

    await screen.findByText('Lo pendiente y lo más grave, primero.')
    expect(screen.queryByText('Nada sin revisar')).not.toBeInTheDocument()
    expect(screen.queryByText('sin revisar')).not.toBeInTheDocument()
  })

  it('con cero, lo dice en palabras', async () => {
    como('admin')
    useAdminStore.setState({ activeSafetyEvents: 0, estadoDeLosContadores: 'medidos' })
    responder([])
    montar()

    expect(await screen.findByText('Nada sin revisar')).toBeInTheDocument()
  })

  it('si el último sondeo falló, dice que no se pudo comprobar, y nunca «Nada sin revisar»', async () => {
    // Revisión de código, hallazgo 3: con un cero ya medido y un sondeo
    // fallido después, la cola seguía diciendo «Nada sin revisar» en verde.
    como('admin')
    useAdminStore.setState({ activeSafetyEvents: 0, estadoDeLosContadores: 'fallo' })
    responder([])
    montar()

    expect(
      await screen.findByText('No se pudo comprobar cuántos quedan sin revisar'),
    ).toBeInTheDocument()
    expect(screen.queryByText('Nada sin revisar')).not.toBeInTheDocument()
  })

  it('los filtros y la escala empiezan plegados, y el primer evento queda a la vista', async () => {
    enUnTelefono()
    como('clinical_reviewer')
    responder([evento('e-1', 'aaaa1111')])
    montar()

    const plegar = await screen.findByRole('button', { name: /Filtros/ })
    expect(plegar).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('Escala de severidad')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Tipo de evento')).not.toBeInTheDocument()
    expect(await screen.findByRole('button', { name: /Sesión aaaa1111/ })).toBeInTheDocument()

    fireEvent.click(plegar)
    expect(screen.getByText('Escala de severidad')).toBeInTheDocument()
    expect(screen.getByLabelText('Tipo de evento')).toBeInTheDocument()
  })

  it('la vista por conversaciones tiene páginas: los 249 eventos se alcanzan', async () => {
    como('clinical_reviewer')
    responder([evento('e-1', 'aaaa1111')], 249)
    montar()

    expect(await screen.findByText(/Mostrando/)).toHaveTextContent(
      'Mostrando 1 – 100 de 249 eventos',
    )
    expect(screen.getByText(/Página/)).toHaveTextContent('Página 1 de 3')
    // El tamaño no se elige: agrupar necesita las 100.
    expect(screen.queryByText('Filas por página')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Página siguiente' }))
    await waitFor(() => {
      const llamadas = pedir.mock.calls.filter(([ruta]) => ruta === '/admin/safety-events')
      expect(llamadas[llamadas.length - 1]?.[1]).toEqual({ params: { page: 2, page_size: 100 } })
    })
  })

  it('la cabecera de una conversación no parte la fecha del último evento', async () => {
    como('clinical_reviewer')
    responder([evento('e-1', 'aaaa1111')])
    montar()

    const cabecera = await screen.findByRole('button', { name: /Sesión aaaa1111/ })
    const fecha = within(cabecera).getByText(/2026/)
    expect(fecha.style.whiteSpace).toBe('nowrap')
    expect(cabecera).toHaveTextContent('Andrea Estudiante')
    expect(cabecera).toHaveTextContent('1 evento · 1 sin revisar')
  })

  it('al marcar un evento, el contador se vuelve a pedir en el momento', async () => {
    como('clinical_reviewer')
    responder([evento('e-1', 'aaaa1111')])
    montar()

    fireEvent.click(await screen.findByRole('button', { name: /Sesión aaaa1111/ }))
    fireEvent.click(await screen.findByRole('button', { name: /marcar como revisado/i }))
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
    })

    await waitFor(() => expect(cambiar).toHaveBeenCalled())
    await waitFor(() =>
      expect(
        pedir.mock.calls.some(([ruta]) => ruta === '/admin/safety-events/pending-count'),
        'el contador siguió con el número de antes hasta el siguiente sondeo',
      ).toBe(true),
    )
  })
})
