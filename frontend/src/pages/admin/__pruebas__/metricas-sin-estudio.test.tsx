import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'

import Metrics from '../Metrics'
import apiClient from '../../../api/client'

/**
 * Métricas sin la pestaña «Estudio» (decisión 63 del PO, 2026-10-18).
 *
 * Qué protege. La pestaña comparaba los cuestionarios del piloto (bienestar
 * antes y después, SUS y la rúbrica de empatía) que se subían en «Cargar datos
 * del estudio». Esos cuestionarios se pasan y se analizan ahora fuera de la
 * aplicación, y la pestaña se retiró con la página de carga. El servidor
 * retira sus rutas en otro cambio: mientras tanto, un enlace guardado con
 * `?tab=study` no tiene que volver a pedirlas.
 */

vi.mock('../../../api/client', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(() => Promise.resolve({ data: {} })),
  },
}))

const pedir = vi.mocked(apiClient.get)

function Ubicacion() {
  const { search } = useLocation()
  return <output data-testid="ubicacion">{search}</output>
}

function montar(entrada: string) {
  render(
    <MemoryRouter initialEntries={[entrada]}>
      <Routes>
        <Route
          path="/admin/metrics"
          element={
            <>
              <Metrics />
              <Ubicacion />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  )
}

describe('Métricas, sin la pestaña Estudio', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    pedir.mockImplementation((ruta: string) =>
      Promise.resolve({ data: ruta === '/admin/users/cohorts' ? [] : {} }),
    )
  })
  afterEach(() => cleanup())

  it('ofrece cuatro pestañas, y ninguna es «Estudio»', async () => {
    montar('/admin/metrics')
    const pestanas = await screen.findAllByRole('tab')
    expect(pestanas.map((p) => p.textContent)).toEqual([
      'Uso',
      'Bienestar',
      'Rendimiento',
      'Seguridad',
    ])
  })

  it('un enlace viejo a «Estudio» abre «Uso» y no pide lo del estudio', async () => {
    montar('/admin/metrics?tab=study&from=2026-09-01&to=2026-09-30')

    expect(await screen.findByRole('tab', { name: 'Uso' })).toHaveAttribute('aria-selected', 'true')
    expect(await screen.findByTestId('ubicacion')).toHaveTextContent('tab=usage')
    const rutas = pedir.mock.calls.map(([ruta]) => String(ruta))
    expect(rutas.some((r) => r.includes('/study'))).toBe(false)
    expect(rutas).toContain('/admin/metrics/usage')
  })
})
