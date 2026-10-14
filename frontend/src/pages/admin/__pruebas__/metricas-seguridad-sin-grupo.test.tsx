import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import Metrics from '../Metrics'
import apiClient from '../../../api/client'

/**
 * La pestaña Seguridad de Métricas no se filtra por grupo (R2-1).
 *
 * Qué protege. El grupo es texto libre que el administrador asigna de uno en
 * uno: con un grupo de una persona, la pestaña Seguridad y su CSV decían qué
 * expresiones de riesgo disparó ese estudiante y qué días, la identidad que
 * D-29 reserva a la revisión clínica. El servidor ya rechaza el grupo en esas
 * dos salidas con un 400; el panel tiene que dejar de enviarlo, y decir por
 * qué, sin quitarle el grupo a las demás pestañas.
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
const GRUPO = 'grupo-a'

const RESPUESTAS: Record<string, unknown> = {
  '/admin/users/cohorts': [GRUPO],
  '/admin/metrics/safety': {
    safety_events_per_day: [],
    guardrails_type_distribution: [],
    infraction_rate: null,
    top_keywords: [],
  },
  '/admin/metrics/usage': {
    active_users_per_day: [],
    sessions_per_user_distribution: [],
    avg_messages_per_session: null,
    avg_session_duration_minutes: null,
  },
  '/admin/metrics/export.csv': 'date\n',
}

/** Los parámetros con que se pidió una ruta, en el orden de las llamadas. */
function peticionesA(ruta: string): Array<Record<string, unknown>> {
  return pedir.mock.calls
    .filter(([url]) => url === ruta)
    .map(([, config]) => (config as { params?: Record<string, unknown> })?.params ?? {})
}

let descargas: string[] = []

function montar(pestana: 'safety' | 'usage') {
  render(
    <MemoryRouter initialEntries={[`/admin/metrics?tab=${pestana}&cohort=${GRUPO}`]}>
      <Metrics />
    </MemoryRouter>,
  )
}

describe('Métricas · Seguridad con un grupo elegido', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    descargas = []
    pedir.mockImplementation((url: string) => Promise.resolve({ data: RESPUESTAS[url] ?? {} }))
    // jsdom no implementa las URL de blobs ni la descarga: se anota el nombre
    // del archivo que el panel habría guardado.
    window.URL.createObjectURL = vi.fn(() => 'blob:prueba')
    window.URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      descargas.push(this.download)
    })
  })
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('la pestaña Seguridad no envía el grupo', async () => {
    montar('safety')

    await waitFor(() => expect(peticionesA('/admin/metrics/safety')).not.toHaveLength(0))
    for (const params of peticionesA('/admin/metrics/safety')) {
      expect(params, 'la pestaña Seguridad pidió sus datos filtrados por grupo').not.toHaveProperty(
        'cohort',
      )
    }
  })

  it('avisa de que no se filtra por grupo, y por qué', async () => {
    montar('safety')

    const aviso = await screen.findByRole('note', { name: /no se filtra por grupo/i })
    expect(aviso).toHaveTextContent(GRUPO)
    expect(aviso).toHaveTextContent(/qué estudiante tuvo cada evento/i)
    expect(screen.getByText(/no aplica a Seguridad/i)).toBeInTheDocument()
  })

  it('el CSV de Seguridad sale sin grupo, también en el nombre del archivo', async () => {
    montar('safety')
    await waitFor(() => expect(peticionesA('/admin/metrics/safety')).not.toHaveLength(0))

    fireEvent.click(screen.getByRole('button', { name: /exportar csv/i }))

    await waitFor(() => expect(descargas).toHaveLength(1))
    const [params] = peticionesA('/admin/metrics/export.csv')
    expect(params).toMatchObject({ tab: 'safety' })
    expect(params, 'la exportación de Seguridad llevó el grupo').not.toHaveProperty('cohort')
    expect(descargas[0]).not.toContain(GRUPO)
    // Y dice en su nombre que es de operación: cuenta todos los eventos (`eventos-sueltos`).
    expect(descargas[0]).toMatch(/^metricas-seguridad-operativa-/)
  })

  it('las demás pestañas siguen filtrando y exportando por grupo', async () => {
    montar('usage')
    await waitFor(() => expect(peticionesA('/admin/metrics/usage')).not.toHaveLength(0))

    expect(peticionesA('/admin/metrics/usage')[0]).toMatchObject({ cohort: GRUPO })
    expect(screen.queryByRole('note', { name: /no se filtra por grupo/i })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /exportar csv/i }))
    await waitFor(() => expect(descargas).toHaveLength(1))
    expect(peticionesA('/admin/metrics/export.csv')[0]).toMatchObject({
      tab: 'usage',
      cohort: GRUPO,
    })
    expect(descargas[0]).toContain(GRUPO)
  })
})
