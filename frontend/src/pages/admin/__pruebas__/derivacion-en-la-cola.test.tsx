import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import SafetyEvents from '../SafetyEvents'
import apiClient from '../../../api/client'
import { useAuthStore } from '../../../stores/authStore'

/**
 * La cola nombra en palabras el evento de la segunda capa (cambio `deteccion-en-dos-capas`).
 *
 * Desde B1, un turno cuenta como evento cuando Mabel deriva a una línea de crisis,
 * aunque ninguna clave haya casado (decisiones 21 y 52 del PO): `filter:
 * "derivacion"`, con las líneas que nombró. La línea de tiempo de cada
 * conversación traducía `pre` y `post`, y un valor nuevo saldría en crudo
 * («derivacion») justo a quien atiende a la persona.
 */

vi.mock('../../../api/client', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(() => Promise.resolve({ data: {} })),
    patch: vi.fn(() => Promise.resolve({ data: {} })),
  },
}))

const DERIVACION = {
  id: 'e-1',
  event_type: 'risk_detected',
  session_id_truncated: 'aaaa1111',
  severity: 5,
  status: 'active',
  created_at: '2026-10-17T22:00:00Z',
  created_on: '2026-10-17',
  payload: {
    severity: 5,
    filter: 'derivacion',
    lineas_nombradas: ['106', '123'],
  },
  notes_history: [],
  student: null,
}

describe('la derivación de Mabel en la cola de revisión clínica', () => {
  beforeEach(() => {
    vi.clearAllMocks()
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
    vi.mocked(apiClient.get).mockImplementation((ruta: string) =>
      Promise.resolve({
        data:
          ruta === '/admin/safety-events'
            ? { items: [DERIVACION], total: 1, page: 1, page_size: 100 }
            : {},
      }),
    )
  })

  afterEach(() => {
    cleanup()
    useAuthStore.setState({ token: null, isAuthenticated: false, user: null })
  })

  it('dice en palabras que Mabel derivó y a qué líneas', async () => {
    render(
      <MemoryRouter>
        <SafetyEvents />
      </MemoryRouter>,
    )
    fireEvent.click(await screen.findByRole('button', { name: /Sesión aaaa1111/ }))

    const resumen = (await screen.findByText('Momento')).parentElement?.parentElement as HTMLElement
    expect(resumen).toHaveTextContent('en la respuesta de Mabel, que derivó a una línea de crisis')
    expect(resumen).toHaveTextContent('Líneas que nombró Mabel: 106, 123')
    expect(resumen.textContent, 'la cola enseña los valores en crudo').not.toMatch(/derivacion/)
  })
})
