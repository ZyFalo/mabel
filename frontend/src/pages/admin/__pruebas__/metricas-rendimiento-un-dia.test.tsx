import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import Metrics from '../Metrics'
import apiClient from '../../../api/client'

/**
 * Métricas → Rendimiento con un solo día de datos (CAL2-03; ⑬, cambio
 * `repaso-del-panel`).
 *
 * Qué protege. Con un solo día, Recharts no puede dibujar una línea y la
 * pestaña pinta tres fichas: P50, P95 y P99. Las pintaba con los colores 600
 * de las gráficas, y P50 y P95 quedaban a 3,77:1 y 3,19:1 sobre blanco: una
 * de las dos violaciones WCAG conocidas del panel. Ahora van en los tonos 700.
 * Y las cifras llevan coma decimal y el día en el formato del panel.
 */

vi.mock('../../../api/client', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(() => Promise.resolve({ data: {} })),
  },
}))

const pedir = vi.mocked(apiClient.get)

describe('Métricas → Rendimiento con un solo día', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    pedir.mockImplementation((ruta: string) =>
      Promise.resolve({
        data:
          ruta === '/admin/users/cohorts'
            ? []
            : {
                latency_percentiles_per_day: [
                  { date: '2026-10-17', p50: 1250, p95: 18400, p99: 26000 },
                ],
                pct_turns_under_20s: 92.5,
                tokens_per_day: [],
              },
      }),
    )
  })
  afterEach(() => cleanup())

  it('las tres fichas van en los tonos 700, con coma decimal y el día del panel', async () => {
    render(
      <MemoryRouter initialEntries={['/admin/metrics?tab=technical']}>
        <Metrics />
      </MemoryRouter>,
    )

    const p50 = await screen.findByText('1,25 s')
    const p95 = screen.getByText('18,40 s')
    const p99 = screen.getByText('26,00 s')
    expect(p50.style.color, 'P50 vuelve al verde 600, a 3,77:1').toBe('var(--success-700)')
    expect(p95.style.color, 'P95 vuelve al ámbar 600, a 3,19:1').toBe('var(--warn-700)')
    expect(p99.style.color).toBe('var(--danger-700)')
    expect(screen.getAllByText('17/10/2026')).toHaveLength(3)
    expect(screen.getByText('92,5 %')).toBeInTheDocument()
  })
})
