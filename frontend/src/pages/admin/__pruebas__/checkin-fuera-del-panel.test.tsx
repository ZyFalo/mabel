import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import Dashboard from '../Dashboard'
import Metrics from '../Metrics'
import apiClient from '../../../api/client'

/**
 * El panel no muestra el check-in (cambio `alcances-del-admin`, decisión 35 del
 * PO, 2026-10-17).
 *
 * Qué protege. Lo que el estudiante responde antes de conversar —ánimo,
 * energía, agobio, compañía, sueño y preocupaciones— se podía unir con su
 * nombre: con un grupo de una sola persona, con el CSV de Bienestar junto al de
 * Uso, o con la media de un día en que solo respondió una. El servidor ya no lo
 * manda (`backend/tests/test_checkin_fuera_del_panel.py`). El panel tiene que
 * pintarlo como lo que es:
 *
 * - Bienestar se queda con la Satisfacción y dice por qué, también mientras
 *   carga;
 * - Bienestar no ofrece CSV, que era una fila por check-in;
 * - el Resumen no tiene «Cómo se sienten», y sus tres gráficas siguen.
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
  latency_per_day_30d: [],
  safety_events_by_type_30d: [],
  guardrails_activations_14d: [],
  last_5_safety_events: [],
}

const SATISFACCION = {
  session_rating_summary: {
    mean: 4.5,
    count: 2,
    distribution: [
      { rating: 4, count: 1 },
      { rating: 5, count: 1 },
    ],
  },
}

// Lo que pintaba Bienestar antes: si vuelve cualquiera, vuelve el check-in.
const DEL_CHECKIN = [
  'Cómo se sienten',
  'Ánimo por día',
  'Energía por día',
  'Agobio por día',
  'Compañía por día',
  'Resumen del ánimo',
  'Calidad de sueño',
  'Horas de sueño por día',
  'Preocupaciones por semana',
]

function responder() {
  pedir.mockImplementation((ruta: string) =>
    Promise.resolve({
      data:
        ruta === '/admin/metrics/wellbeing'
          ? SATISFACCION
          : ruta === '/admin/dashboard'
            ? RESUMEN
            : ruta === '/admin/users/cohorts'
              ? []
              : {},
    }),
  )
}

function montar(pantalla: React.ReactNode, entrada = '/') {
  render(<MemoryRouter initialEntries={[entrada]}>{pantalla}</MemoryRouter>)
}

describe('Métricas · Bienestar, sin check-in', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    responder()
  })
  afterEach(() => cleanup())

  it('enseña la Satisfacción y ninguna gráfica del check-in', async () => {
    montar(<Metrics />, '/admin/metrics?tab=wellbeing')

    // Con los datos ya pintados: mientras carga tampoco hay gráficas, y una
    // prueba que mirara entonces no vería si vuelven al terminar.
    expect(await screen.findByText('Calificación promedio')).toBeInTheDocument()
    // Con coma decimal desde el 2026-10-17 (`formatoDeNumeros`), como el Resumen.
    expect(screen.getByText('4,50')).toBeInTheDocument()
    for (const titulo of DEL_CHECKIN) {
      expect(screen.queryByText(titulo), `volvió «${titulo}»`).not.toBeInTheDocument()
    }
  })

  it('dice por qué, con los datos pintados', async () => {
    montar(<Metrics />, '/admin/metrics?tab=wellbeing')

    await screen.findByText('Calificación promedio')
    const aviso = screen.getByRole('note', { name: 'Qué muestra esta pestaña' })
    expect(aviso).toHaveTextContent('El check-in no se muestra en el panel.')
    expect(aviso).toHaveTextContent(/una sola vez, al cerrar el estudio, para la tesis/)
  })

  it('lo dice también mientras carga', () => {
    pedir.mockImplementation(() => new Promise(() => {}))
    montar(<Metrics />, '/admin/metrics?tab=wellbeing')

    expect(screen.getByRole('note', { name: 'Qué muestra esta pestaña' })).toBeInTheDocument()
  })

  it('no ofrece CSV; las pestañas que lo tienen, sí', async () => {
    montar(<Metrics />, '/admin/metrics?tab=wellbeing')
    await screen.findByText('Calificación promedio')
    expect(screen.queryByRole('button', { name: /Exportar CSV/ })).not.toBeInTheDocument()

    cleanup()
    montar(<Metrics />, '/admin/metrics?tab=usage')
    expect(await screen.findByRole('button', { name: /Exportar CSV/ })).toBeInTheDocument()
  })
})

describe('El Resumen, sin «Cómo se sienten»', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    responder()
  })
  afterEach(() => cleanup())

  it('quedan tres gráficas, y ninguna del check-in', async () => {
    montar(<Dashboard />)

    expect(await screen.findByText('Sesiones por día')).toBeInTheDocument()
    expect(screen.getByText('Tiempo de respuesta por día')).toBeInTheDocument()
    expect(screen.getByText('Señales de riesgo detectadas')).toBeInTheDocument()
    expect(screen.queryByText('Cómo se sienten')).not.toBeInTheDocument()
    expect(screen.queryByText(/check-in/i)).not.toBeInTheDocument()
  })
})
