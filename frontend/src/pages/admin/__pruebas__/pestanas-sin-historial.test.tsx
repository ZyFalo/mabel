import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'

import Metrics from '../Metrics'
import apiClient from '../../../api/client'

/**
 * Cambiar de pestaña en Métricas no llena el historial (revisión de código de
 * la rama `repaso-del-panel`, hallazgo 8).
 *
 * Qué protege. Cada pestaña escribía la suya en la dirección (`?tab=`) con una
 * entrada nueva del historial. Con las flechas, recorrer las cuatro dejaba
 * cuatro entradas, y «Atrás» volvía pestaña por pestaña en vez de salir de
 * Métricas. La pestaña sigue en la dirección, para compartirla, pero la
 * sustituye.
 */

vi.mock('../../../api/client', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(() => Promise.resolve({ data: {} })),
  },
}))

const pedir = vi.mocked(apiClient.get)

/** «Atrás», como el del navegador, y dónde se está. */
function Navegacion() {
  const navegar = useNavigate()
  const { pathname, search } = useLocation()
  return (
    <>
      <button type="button" onClick={() => navegar(-1)}>
        Atrás
      </button>
      <output data-testid="ubicacion">{`${pathname}${search}`}</output>
    </>
  )
}

function montar() {
  render(
    <MemoryRouter initialEntries={['/admin', '/admin/metrics?tab=usage']} initialIndex={1}>
      <Routes>
        <Route path="/admin" element={<Navegacion />} />
        <Route
          path="/admin/metrics"
          element={
            <>
              <Metrics />
              <Navegacion />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  )
}

describe('Las pestañas de Métricas', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    pedir.mockImplementation((ruta: string) =>
      Promise.resolve({ data: ruta === '/admin/users/cohorts' ? [] : {} }),
    )
  })
  afterEach(() => cleanup())

  it('recorrerlas con las flechas no deja entradas en el historial: «Atrás» sale de Métricas', async () => {
    const u = userEvent.setup()
    montar()
    const uso = await screen.findByRole('tab', { name: 'Uso' })
    uso.focus()
    await u.keyboard('{ArrowRight}{ArrowRight}{ArrowRight}')
    expect(screen.getByRole('tab', { name: 'Seguridad' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('ubicacion')).toHaveTextContent('tab=safety')

    fireEvent.click(screen.getByRole('button', { name: 'Atrás' }))
    expect(screen.getByTestId('ubicacion')).toHaveTextContent(/^\/admin$/)
  })
})
