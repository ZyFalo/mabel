import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import Dashboard from '../Dashboard'
import Metrics from '../Metrics'
import apiClient from '../../../api/client'
import { EVENT_TYPE_LABEL_COMPACT } from '../../../constants/eventTypes'

/**
 * El Resumen y las cuatro pestañas de Métricas, pintados con la forma exacta del contrato
 * (cambio `contratos-en-las-fronteras`, tarea 9.4).
 *
 * Qué protege. Antes de que los tipos salieran del contrato, el Resumen aceptaba además las
 * cifras anidadas en `kpis`, las series sin sufijo (`sessions_per_day`, `latency_per_day`) y
 * el tipo de cada evento como `type`, y las pestañas de Métricas llevaban cada una su copia
 * del tipo. El servidor no emite esas formas, y se retiraron. Esta prueba da a cada pantalla
 * lo que el servidor emite de verdad y fija lo que se pinta: si una pantalla vuelve a leer una
 * clave que el contrato no tiene, se queda vacía aquí y no solo en producción.
 */

vi.mock('../../../api/client', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(() => Promise.resolve({ data: {} })),
  },
}))

const pedir = vi.mocked(apiClient.get)

// Lo que emite `GET /admin/dashboard` (`ResumenDelPanel`).
const RESUMEN = {
  total_users: 70,
  users_new_this_week: 19,
  sessions_today: 69,
  safety_events_today: 17,
  safety_events_active: 247,
  reports_pending: 2,
  latency_avg_ms: 18000,
  rating_avg_30d: 3.5,
  rating_count_30d: 4,
  sessions_per_day_30d: [
    { date: '2026-10-16', count: 12 },
    { date: '2026-10-17', count: 20 },
  ],
  latency_per_day_30d: [
    { date: '2026-10-16', avg_ms: 15000 },
    { date: '2026-10-17', avg_ms: 21000 },
  ],
  safety_events_by_type_30d: [
    { event_type: 'risk_detected', count: 3 },
    { event_type: 'redirect_shown', count: 2 },
  ],
  guardrails_activations_14d: [{ date: '2026-10-17', count: 3 }],
  last_5_safety_events: [
    {
      id: 'e1',
      event_type: 'risk_detected',
      severity: 4,
      status: 'active',
      created_on: '2026-10-17',
    },
  ],
}

function responder(porRuta: Record<string, unknown>) {
  pedir.mockImplementation((ruta: string) =>
    Promise.resolve({
      data:
        ruta in porRuta
          ? porRuta[ruta]
          : ruta === '/admin/users/cohorts'
            ? []
            : ruta === '/llm/health'
              ? { status: 'warm', provider: 'mabel_gemma4' }
              : {},
    }),
  )
}

describe('El Resumen, con lo que el servidor emite', () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(() => cleanup())

  it('pinta las cifras, las series, el reparto por tipo y los últimos eventos', async () => {
    responder({ '/admin/dashboard': RESUMEN })
    render(
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>,
    )

    // Las dos cifras de trabajo y las de uso, planas como las manda el servidor.
    const eventos = await screen.findByRole('region', { name: 'Eventos sin revisar' })
    expect(await within(eventos).findByText('247')).toBeInTheDocument()
    expect(within(eventos).getByText('17 ocurrieron hoy')).toBeInTheDocument()
    expect(screen.getByText('70')).toBeInTheDocument()
    expect(screen.getByText('+19 esta semana')).toBeInTheDocument()
    expect(screen.getByText('69')).toBeInTheDocument()
    expect(screen.getByText('3,50 / 5')).toBeInTheDocument()
    expect(screen.getByText('4 calificaciones en 30 días')).toBeInTheDocument()

    // Las series `*_30d` y `*_14d` llegan: ninguna gráfica cae a su hueco vacío.
    expect(screen.queryByText('Todavía no hay conversaciones')).not.toBeInTheDocument()
    expect(screen.queryByText('Ninguna señal en 14 días')).not.toBeInTheDocument()
    expect(screen.queryByText('Ningún evento en 30 días')).not.toBeInTheDocument()

    // Los últimos eventos: el día, el tipo con su nombre y el estado en español.
    expect(screen.getByText('17/10/2026')).toBeInTheDocument()
    expect(screen.getAllByText(EVENT_TYPE_LABEL_COMPACT.risk_detected).length).toBeGreaterThan(0)
    expect(screen.getAllByText('Sin revisar').length).toBeGreaterThan(0)
  })

  it('con las series vacías, cada gráfica dice que no hay datos', async () => {
    responder({
      '/admin/dashboard': {
        ...RESUMEN,
        sessions_per_day_30d: [],
        latency_per_day_30d: [],
        safety_events_by_type_30d: [],
        guardrails_activations_14d: [],
        last_5_safety_events: [],
      },
    })
    render(
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>,
    )

    expect(await screen.findByText('Todavía no hay conversaciones')).toBeInTheDocument()
    expect(screen.getByText('Ninguna señal en 14 días')).toBeInTheDocument()
    expect(screen.getByText('Ningún evento en 30 días')).toBeInTheDocument()
  })
})

function montarMetricas(pestana: string) {
  render(
    <MemoryRouter initialEntries={[`/admin/metrics?tab=${pestana}`]}>
      <Metrics />
    </MemoryRouter>,
  )
}

describe('Las pestañas de Métricas, con lo que el servidor emite', () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(() => cleanup())

  it('Uso: las dos cifras y las dos gráficas', async () => {
    responder({
      '/admin/metrics/usage': {
        active_users_per_day: [
          { date: '2026-10-16', count: 4 },
          { date: '2026-10-17', count: 6 },
        ],
        sessions_per_user_distribution: [
          { bucket: '1-2', count: 5 },
          { bucket: '3-5', count: 3 },
        ],
        avg_messages_per_session: 12.5,
        avg_session_duration_minutes: 8.5,
      },
    })
    montarMetricas('usage')

    expect(await screen.findByText('12,5')).toBeInTheDocument()
    expect(screen.getByText('8,5 min')).toBeInTheDocument()
    expect(screen.getByText('Usuarios activos por día')).toBeInTheDocument()
    expect(screen.getByText('Cuánto vuelve cada persona')).toBeInTheDocument()
    expect(screen.queryByText('Nadie ha conversado con Mabel en estas fechas')).toBeNull()
  })

  it('Bienestar: la media, el recuento y la distribución de los corazones', async () => {
    responder({
      '/admin/metrics/wellbeing': {
        session_rating_summary: {
          mean: 4.25,
          count: 8,
          distribution: [
            { rating: 5, count: 5 },
            { rating: 4, count: 3 },
          ],
        },
      },
    })
    montarMetricas('wellbeing')

    expect(await screen.findByText('4,25')).toBeInTheDocument()
    // El plural, entero: con «calificación» + «es» salía «calificaciónes».
    expect(screen.getByText('8 calificaciones en el rango')).toBeInTheDocument()
  })

  it('Rendimiento: la proporción bajo 20 s con las series del servidor', async () => {
    responder({
      '/admin/metrics/technical': {
        latency_percentiles_per_day: [
          { date: '2026-10-16', p50: 1200, p95: 9000, p99: 15000 },
          { date: '2026-10-17', p50: 1400, p95: 12000, p99: 22000 },
        ],
        pct_turns_under_20s: 92.5,
        tokens_per_day: [{ date: '2026-10-17', prompt_tokens: 1000, completion_tokens: 400 }],
      },
    })
    montarMetricas('technical')

    expect(await screen.findByText('92,5 %')).toBeInTheDocument()
  })

  it('Seguridad: el porcentaje, el reparto por tipo y las expresiones que más saltaron', async () => {
    responder({
      '/admin/metrics/safety': {
        safety_events_per_day: [{ date: '2026-10-17', count: 5 }],
        guardrails_type_distribution: [
          { event_type: 'risk_detected', count: 3 },
          { event_type: 'redirect_shown', count: 2 },
        ],
        infraction_rate: 12.5,
        top_keywords: [{ keyword: 'no puedo más', count: 4, percentage: 40 }],
      },
    })
    montarMetricas('safety')

    expect(await screen.findByText('12,50 %')).toBeInTheDocument()
    // El reparto por tipo (la rosquilla no pinta su leyenda en jsdom) y la tabla de expresiones.
    expect(screen.getByText('Eventos por tipo')).toBeInTheDocument()
    expect(screen.getByText('no puedo más')).toBeInTheDocument()
    expect(screen.getByText('40,0 %')).toBeInTheDocument()
  })
})
