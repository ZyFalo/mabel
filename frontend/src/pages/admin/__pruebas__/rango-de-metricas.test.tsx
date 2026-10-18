import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import Metrics from '../Metrics'
import apiClient from '../../../api/client'

/**
 * Métricas elige sus fechas con el rango común (⑬, cambio `repaso-del-panel`).
 *
 * Qué protege. Métricas tenía sus dos campos de fecha propios, con los
 * identificadores fijos `metrics-from`/`metrics-to` y sin aviso de rango
 * invertido: un «desde» posterior al «hasta» devolvía cero resultados, que la
 * pantalla contaba como «no hay datos». Ahora usa `RangoDeFechas`, ligado al
 * borrador que aplica «Aplicar»; y en el móvil la barra se pliega diciendo qué
 * rango y qué grupo se están mirando, en vez de ocupar 300 px.
 */

vi.mock('../../../api/client', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(() => Promise.resolve({ data: {} })),
  },
}))

const pedir = vi.mocked(apiClient.get)

function responder() {
  pedir.mockImplementation((ruta: string) =>
    Promise.resolve({
      data:
        ruta === '/admin/users/cohorts'
          ? []
          : {
              active_users_per_day: [{ date: '2026-10-01', count: 2 }],
              sessions_per_user_distribution: [{ bucket: '1-2', count: 2 }],
              avg_messages_per_session: 6.5,
              avg_session_duration_minutes: 4.25,
            },
    }),
  )
}

function montar(entrada = '/admin/metrics?tab=usage&from=2026-09-01&to=2026-09-30') {
  render(
    <MemoryRouter initialEntries={[entrada]}>
      <Metrics />
    </MemoryRouter>,
  )
}

const matchMediaOriginal = window.matchMedia

describe('Métricas, con el rango de fechas común', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    responder()
  })
  afterEach(() => {
    cleanup()
    window.matchMedia = matchMediaOriginal
  })

  it('un rango invertido se marca y se explica', async () => {
    montar()
    const desde = await screen.findByLabelText('Desde')
    fireEvent.change(desde, { target: { value: '2026-10-05' } })

    expect(desde).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByRole('alert')).toHaveTextContent(
      'La fecha inicial es posterior a la final, así que no habrá resultados.',
    )
    // El navegador tampoco deja elegirlo: el «hasta» marca el máximo.
    expect(desde).toHaveAttribute('max', '2026-09-30')
  })

  it('el rango se aplica con «Aplicar», no al teclear', async () => {
    montar()
    const desde = await screen.findByLabelText('Desde')
    await waitFor(() =>
      expect(pedir).toHaveBeenCalledWith('/admin/metrics/usage', {
        params: { from: '2026-09-01', to: '2026-09-30' },
      }),
    )
    pedir.mockClear()

    fireEvent.change(desde, { target: { value: '2026-09-10' } })
    expect(pedir).not.toHaveBeenCalledWith('/admin/metrics/usage', expect.anything())

    fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }))
    await waitFor(() =>
      expect(pedir).toHaveBeenCalledWith('/admin/metrics/usage', {
        params: { from: '2026-09-10', to: '2026-09-30' },
      }),
    )
  })

  it('la barra dice qué rango y qué grupo se miran', async () => {
    montar('/admin/metrics?tab=usage&from=2026-09-01&to=2026-09-30&cohort=piloto')
    const barra = await screen.findByRole('region', { name: 'Fechas y grupo' })
    expect(barra).toHaveTextContent('01/09/2026 – 30/09/2026 · Grupo piloto')
  })

  it('en el móvil se pliega, con el rango a la vista', async () => {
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
    montar()

    const plegar = await screen.findByRole('button', { name: /Fechas y grupo/ })
    expect(plegar).toHaveAttribute('aria-expanded', 'false')
    expect(plegar).toHaveTextContent('01/09/2026 – 30/09/2026 · Todos los grupos')
    expect(screen.queryByLabelText('Desde')).not.toBeInTheDocument()
  })
})
