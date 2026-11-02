import {
  mostrarLaPestana,
  ocultarLaPestana,
  restaurarLaPestana,
} from '../../../test/pestana-visible'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import Dashboard from '../Dashboard'
import apiClient from '../../../api/client'

/**
 * El Resumen del panel no mantiene encendido el modelo (PER3-03).
 *
 * Qué protege. La ruta `/llm/health` pregunta al servidor del modelo, y esa
 * pregunta lo despierta si dormía. El Resumen la sondeaba cada 30 s con la
 * pestaña visible, así que con el panel abierto Modal no se apagaba nunca:
 * unos 5,7 US$ por jornada (auditoría del 2026-09-27), contra la decisión de
 * no pagar por tener el modelo encendido.
 *
 * Ahora comprueba al entrar y al pulsar «Actualizar». Se usa el gancho de
 * verdad (`useLlmPrewarm`), no un doble: lo que se cuenta son las peticiones
 * que saldrían hacia el servidor.
 */

vi.mock('../../../api/client', () => ({
  default: { get: vi.fn() },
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
  rating_avg_30d: null,
  rating_count_30d: 0,
  sessions_per_day_30d: [],
  latency_per_day_30d: [],
  safety_events_by_type_30d: [],
  guardrails_activations_14d: [],
  last_5_safety_events: [],
}

function comprobacionesDeSalud(): number {
  return pedir.mock.calls.filter(([ruta]) => ruta === '/llm/health').length
}

describe('El Resumen no mantiene encendido el modelo', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    localStorage.setItem('mabel_token', 'token')
    pedir.mockReset()
    pedir.mockImplementation((ruta: string) =>
      Promise.resolve({
        data: ruta === '/llm/health' ? { status: 'warm', provider: 'mabel_gemma4' } : RESUMEN,
      }),
    )
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    localStorage.clear()
  })

  async function abrir() {
    render(
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>,
    )
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })
  }

  it('comprueba el modelo una vez al entrar y no vuelve a preguntar solo', async () => {
    await abrir()
    expect(comprobacionesDeSalud(), 'no comprobó el modelo al entrar').toBe(1)

    // Diez minutos con la pestaña visible: el doble del reposo de Modal.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10 * 60 * 1000)
    })

    expect(comprobacionesDeSalud(), 'el Resumen volvió a sondear el modelo').toBe(1)
    // La contraprueba: los temporizadores sí corrieron, porque las cifras sí se refrescan.
    expect(pedir.mock.calls.filter(([ruta]) => ruta === '/admin/dashboard').length).toBeGreaterThan(
      1,
    )
  })

  it('si el modelo estaba despertando, vuelve a preguntar hasta que responde, y ahí se detiene', async () => {
    // La comprobación de entrada es la que lo arranca si dormía: sin
    // seguimiento, el indicador se quedaba en «despertando» para siempre.
    const estados = ['cold', 'cold', 'warm']
    pedir.mockImplementation((ruta: string) =>
      Promise.resolve({
        data:
          ruta === '/llm/health'
            ? { status: estados.shift() ?? 'warm', provider: 'mabel_gemma4' }
            : RESUMEN,
      }),
    )
    await abrir()
    expect(comprobacionesDeSalud()).toBe(1)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000)
    })
    expect(comprobacionesDeSalud(), 'no volvió a preguntar mientras despertaba').toBe(2)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000)
    })
    expect(comprobacionesDeSalud()).toBe(3)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10 * 60 * 1000)
    })
    expect(comprobacionesDeSalud(), 'siguió preguntando con el modelo ya despierto').toBe(3)
  })

  it('si no llega a despertar, deja de preguntar a los cuatro minutos', async () => {
    pedir.mockImplementation((ruta: string) =>
      Promise.resolve({
        data: ruta === '/llm/health' ? { status: 'cold', provider: 'mabel_gemma4' } : RESUMEN,
      }),
    )
    await abrir()

    // Veinte minutos, de medio en medio: dentro de un solo `act` React no
    // llega a programar el seguimiento siguiente, y la prueba vería uno.
    for (let paso = 0; paso < 40; paso += 1) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000)
      })
    }

    // La de entrada y ocho de seguimiento: un seguimiento sin tope sería el
    // sondeo que se quitó, con otro nombre.
    expect(comprobacionesDeSalud(), 'el seguimiento no tiene tope').toBe(9)
  })

  it('con la pestaña oculta no pregunta por el modelo ni gasta intentos', async () => {
    pedir.mockImplementation((ruta: string) =>
      Promise.resolve({
        data: ruta === '/llm/health' ? { status: 'cold', provider: 'mabel_gemma4' } : RESUMEN,
      }),
    )
    await abrir()
    const alEntrar = comprobacionesDeSalud()

    ocultarLaPestana()
    for (let paso = 0; paso < 20; paso += 1) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000)
      })
    }
    expect(comprobacionesDeSalud(), 'preguntó con la pestaña oculta').toBe(alEntrar)

    mostrarLaPestana()
    for (let paso = 0; paso < 4; paso += 1) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000)
      })
    }
    expect(
      comprobacionesDeSalud(),
      'los intentos se gastaron con la pestaña oculta',
    ).toBeGreaterThan(alEntrar)
    restaurarLaPestana()
  })

  it('«Reintentar», cuando las cifras no cargaron, también comprueba el modelo', async () => {
    pedir.mockImplementation((ruta: string) =>
      ruta === '/llm/health'
        ? Promise.resolve({ data: { status: 'warm', provider: 'mabel_gemma4' } })
        : Promise.reject({ response: { status: 500, data: {} } }),
    )
    await abrir()

    // El aviso común dice qué reintenta (⑬, cambio `repaso-del-panel`).
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar cargar el resumen' }))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })

    expect(comprobacionesDeSalud()).toBe(2)
  })

  it('«Actualizar» vuelve a comprobarlo', async () => {
    await abrir()

    fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })

    expect(comprobacionesDeSalud(), '«Actualizar» no refresca el estado del modelo').toBe(2)
  })
})
