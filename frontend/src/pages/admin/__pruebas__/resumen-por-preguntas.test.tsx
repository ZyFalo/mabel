import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import Dashboard from '../Dashboard'
import apiClient from '../../../api/client'

/**
 * El Resumen, ordenado por preguntas (cambio `repaso-del-panel`, P11).
 *
 * Qué protege. Hasta el 2026-10-17 los eventos sin revisar y los reportes sin
 * atender —el trabajo del día— eran dos tarjetas más entre siete, del mismo
 * tamaño que «Usuarios registrados» y en la tercera y la cuarta posición. Aquí
 * se fija el orden: lo que pide atención va primero y lleva su camino a la
 * vista. Las cifras son las mismas: no se pide nada nuevo al servidor.
 */

vi.mock('../../../api/client', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(() => Promise.resolve({ data: {} })),
  },
}))

const pedir = vi.mocked(apiClient.get)

const RESUMEN = {
  total_users: 70,
  users_new_this_week: 19,
  sessions_today: 69,
  safety_events_today: 17,
  safety_events_active: 247,
  reports_pending: 2,
  latency_avg_ms: 18000,
  // El servidor lo sigue mandando hasta que retire lo del estudio (decisión
  // 63): el Resumen no tiene que pintarlo.
  sus_avg: 72,
  rating_avg_30d: 3,
  rating_count_30d: 2,
  sessions_per_day_30d: [],
  latency_per_day_30d: [],
  safety_events_by_type_30d: [],
  guardrails_activations_14d: [],
  last_5_safety_events: [],
}

function responder(cambios: Record<string, unknown> = {}) {
  pedir.mockImplementation((ruta: string) =>
    Promise.resolve({
      data:
        ruta === '/admin/dashboard'
          ? { ...RESUMEN, ...cambios }
          : ruta === '/llm/health'
            ? { status: 'warm', provider: 'mabel_gemma4' }
            : {},
    }),
  )
}

function montar() {
  render(
    <MemoryRouter>
      <Dashboard />
    </MemoryRouter>,
  )
}

/** ¿`a` va antes que `b` en el documento? */
function antes(a: Element, b: Element): boolean {
  return !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
}

describe('El Resumen, por preguntas', () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(() => cleanup())

  it('lo que pide atención va primero, antes que cualquier otra cifra', async () => {
    responder()
    montar()

    const secciones = await screen.findAllByRole('heading', { level: 2 })
    expect(secciones.map((h) => h.textContent)).toEqual([
      'Lo que pide atención',
      'Cómo responde Mabel',
      'Cómo se usa',
      'Señales de riesgo',
    ])
    const eventos = await screen.findByRole('region', { name: 'Eventos sin revisar' })
    const reportes = screen.getByRole('region', { name: 'Reportes sin atender' })
    const usuarios = screen.getByText('Usuarios registrados')
    expect(antes(eventos, usuarios), 'las cifras de uso van antes que las de atención').toBe(true)
    expect(antes(reportes, usuarios)).toBe(true)
  })

  it('cada cifra de atención lleva su camino a la vista', async () => {
    responder()
    montar()

    const eventos = await screen.findByRole('region', { name: 'Eventos sin revisar' })
    expect(await within(eventos).findByText('247')).toBeInTheDocument()
    expect(within(eventos).getByText('17 ocurrieron hoy')).toBeInTheDocument()
    expect(within(eventos).getByRole('link', { name: /Abrir la cola de eventos/ })).toHaveAttribute(
      'href',
      '/admin/safety-events',
    )
    const reportes = screen.getByRole('region', { name: 'Reportes sin atender' })
    expect(within(reportes).getByRole('link', { name: /Abrir los reportes/ })).toHaveAttribute(
      'href',
      '/admin/reports',
    )
  })

  it('con todo atendido lo dice, en vez de un cero mudo', async () => {
    responder({ safety_events_active: 0, reports_pending: 0 })
    montar()

    const eventos = await screen.findByRole('region', { name: 'Eventos sin revisar' })
    expect(await within(eventos).findByText('Nada pendiente')).toBeInTheDocument()
  })

  it('una cifra que el servidor no mandó no se pinta como cero', async () => {
    // Un guion sin explicación se lee como «no hay nada», y puede haber
    // trabajo pendiente que no se ve.
    responder({ safety_events_active: null })
    montar()

    const eventos = await screen.findByRole('region', { name: 'Eventos sin revisar' })
    expect(await within(eventos).findByText('El servidor no envió esta cifra')).toBeInTheDocument()
    expect(within(eventos).queryByText('0')).not.toBeInTheDocument()
  })

  it('el tiempo de respuesta lleva su punto verde cuando cumple', async () => {
    responder()
    montar()

    // 18 s, por debajo del objetivo de 20: punto verde junto a la cifra.
    const cifra = await screen.findByText('18,0 s')
    expect(cifra.parentElement?.innerHTML).toContain('var(--success-600)')
  })

  it('no enseña el SUS ni nada de los cuestionarios del estudio, aunque llegue', async () => {
    // Decisión 63 (2026-10-18): los cuestionarios del estudio se pasan y se
    // analizan fuera de la aplicación, y la carga de sus datos se retiró.
    responder()
    montar()
    await screen.findByText('18,0 s')
    expect(screen.queryByText(/Usabilidad|SUS/)).not.toBeInTheDocument()
    expect(screen.queryByText('72.0')).not.toBeInTheDocument()
    expect(
      screen.queryByText(/Cargar datos del estudio|encuestas del piloto/),
    ).not.toBeInTheDocument()
    expect(screen.getByText('Satisfacción')).toBeInTheDocument()
  })

  it('la insignia de los nuevos de la semana no comparte línea con la etiqueta', async () => {
    // DEF-09: en el móvil la insignia tapaba «USUARIOS REGISTRADOS». La
    // cabecera de la tarjeta se parte en líneas en vez de pisarse.
    responder()
    montar()
    const insignia = await screen.findByText('+19 esta semana')
    expect(insignia.parentElement?.className).toContain('flex-wrap')
  })
})
