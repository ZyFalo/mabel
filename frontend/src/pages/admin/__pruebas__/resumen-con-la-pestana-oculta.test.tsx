import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

import AdminLayout from '../../../components/admin/AdminLayout'
import Dashboard from '../Dashboard'
import apiClient from '../../../api/client'
import { useAuthStore } from '../../../stores/authStore'
import { useAdminStore } from '../../../stores/adminStore'
import {
  abrirLaPestanaOculta,
  mostrarLaPestana,
  ocultarLaPestana,
  restaurarLaPestana,
} from '../../../test/pestana-visible'

/**
 * El Resumen y el contador del menú del panel solo consultan por su cuenta con
 * la pestaña visible (PER2-05, cambio `rendimiento`).
 *
 * Qué protege. Con el Resumen abierto salían tres llamadas por minuto a
 * `/admin/dashboard` (unas 16 consultas agregadas cada una), vieran o no la
 * pestaña: la del Resumen, cada 30 s, y la del contador del menú, que pide el
 * mismo endpoint para leer dos números, cada 60 s. Ahora las dos cuelgan de
 * `useSondeoVisible`: sin pestaña visible no sale nada, y al volver se refresca
 * en el acto.
 *
 * Lo que NO cambia, y también se vigila: la carga con la que cada pantalla se
 * abre (aunque se abra oculta), el refresco con la pestaña visible, y que el
 * sondeo no pregunta por el modelo (PER3-03: `/llm/health` despierta Modal).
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

const CINCO_MINUTOS = 5 * 60 * 1000

const llamadasA = (ruta: string) => pedir.mock.calls.filter(([r]) => r === ruta).length
const alResumen = () => llamadasA('/admin/dashboard')
const alModelo = () => llamadasA('/llm/health')

const avanzar = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

/** Solo el Resumen, como lo monta su ruta (sin el armazón del panel). */
async function abrirElResumen() {
  render(
    <MemoryRouter>
      <Dashboard />
    </MemoryRouter>,
  )
  await avanzar(0)
}

/** Solo el armazón: el menú pide sus contadores, la página no pide nada. */
async function abrirElMenu() {
  render(
    <MemoryRouter>
      <Routes>
        <Route element={<AdminLayout />}>
          <Route index element={<div>Página sin consultas</div>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
  await avanzar(0)
}

/** El panel como lo ve un administrador: el armazón con el Resumen dentro. */
async function abrirElPanel() {
  render(
    <MemoryRouter>
      <Routes>
        <Route element={<AdminLayout />}>
          <Route index element={<Dashboard />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
  await avanzar(0)
}

describe('El panel con la pestaña oculta', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    localStorage.setItem('mabel_token', 'token')
    useAuthStore.setState({
      token: 'token',
      isAuthenticated: true,
      user: { id: 'a-1', email: 'admin@soymabel.com', display_name: 'Admin', role: 'admin' },
    })
    useAdminStore.getState().reiniciarContadores()
    pedir.mockReset()
    pedir.mockImplementation((ruta: string) =>
      Promise.resolve({
        data: ruta === '/llm/health' ? { status: 'warm', provider: 'mabel_gemma4' } : RESUMEN,
      }),
    )
  })
  afterEach(() => {
    cleanup()
    restaurarLaPestana()
    vi.useRealTimers()
    localStorage.clear()
    useAuthStore.setState({ token: null, isAuthenticated: false, user: null })
  })

  describe('con la pestaña visible, como hoy', () => {
    it('el Resumen consulta al abrirse y cada 30 s', async () => {
      await abrirElResumen()
      expect(alResumen(), 'el Resumen no cargó al abrirse').toBe(1)

      await avanzar(CINCO_MINUTOS)

      // La de entrada y una cada 30 s durante 5 minutos.
      expect(alResumen()).toBe(1 + CINCO_MINUTOS / 30_000)
    })

    it('el contador del menú consulta al abrirse y cada 60 s', async () => {
      await abrirElMenu()
      expect(alResumen(), 'el menú no pidió sus contadores al abrirse').toBe(1)

      await avanzar(CINCO_MINUTOS)

      expect(alResumen()).toBe(1 + CINCO_MINUTOS / 60_000)
    })

    it('con el Resumen abierto dentro del panel, las dos cuentas se suman', async () => {
      await abrirElPanel()
      expect(alResumen()).toBe(2)

      await avanzar(CINCO_MINUTOS)

      expect(alResumen()).toBe(2 + CINCO_MINUTOS / 30_000 + CINCO_MINUTOS / 60_000)
    })
  })

  describe('con la pestaña oculta', () => {
    it('el Resumen no consulta con la pestaña oculta', async () => {
      await abrirElResumen()
      expect(alResumen()).toBe(1)

      act(() => ocultarLaPestana())
      await avanzar(CINCO_MINUTOS)

      expect(alResumen(), 'el Resumen siguió consultando con la pestaña oculta').toBe(1)
    })

    it('los contadores del menú no consultan con la pestaña oculta', async () => {
      await abrirElMenu()
      expect(alResumen()).toBe(1)

      act(() => ocultarLaPestana())
      await avanzar(CINCO_MINUTOS)

      expect(alResumen(), 'el menú siguió pidiendo sus contadores con la pestaña oculta').toBe(1)
    })

    it('con el Resumen abierto en el panel, no sale ninguna petición a /admin/dashboard', async () => {
      await abrirElPanel()
      const alAbrir = alResumen()

      act(() => ocultarLaPestana())
      await avanzar(CINCO_MINUTOS)

      expect(alResumen() - alAbrir, 'salieron peticiones con el panel oculto').toBe(0)
    })

    it('una revisora clínica con el panel oculto tampoco consulta su contador', async () => {
      // Su contador va por otra ruta (`/admin/safety-events/pending-count`); el
      // sondeo es el mismo.
      useAuthStore.setState({
        user: {
          id: 'r-1',
          email: 'rev@umb.edu.co',
          display_name: 'Rev',
          role: 'clinical_reviewer',
        },
      })
      pedir.mockImplementation(() => Promise.resolve({ data: { count: 2 } }))
      await abrirElMenu()
      const alAbrir = llamadasA('/admin/safety-events/pending-count')
      expect(alAbrir).toBe(1)

      act(() => ocultarLaPestana())
      await avanzar(CINCO_MINUTOS)

      expect(llamadasA('/admin/safety-events/pending-count')).toBe(alAbrir)
    })
  })

  describe('al volver a la pestaña', () => {
    it('el Resumen y el contador refrescan en el acto y siguen con su intervalo', async () => {
      await abrirElPanel()
      act(() => ocultarLaPestana())
      await avanzar(CINCO_MINUTOS)
      const antes = alResumen()

      act(() => mostrarLaPestana())
      await avanzar(0)
      expect(alResumen() - antes, 'al volver no refrescaron los dos en el acto').toBe(2)

      // Y reanudan: 30 s después, el Resumen; 60 s después, también el menú.
      await avanzar(30_000)
      expect(alResumen() - antes).toBe(3)
      await avanzar(30_000)
      expect(alResumen() - antes).toBe(3 + 1 + 1)
    })

    it('el Resumen refresca sus cifras pero no pregunta por el modelo', async () => {
      // `/llm/health` pregunta al servidor del modelo, y esa pregunta lo
      // despierta si dormía (PER3-03): se comprueba al entrar y al pulsar
      // «Actualizar», nunca por sondeo ni al volver a la pestaña.
      await abrirElResumen()
      expect(alModelo(), 'no comprobó el modelo al entrar').toBe(1)

      act(() => ocultarLaPestana())
      await avanzar(CINCO_MINUTOS)
      act(() => mostrarLaPestana())
      await avanzar(0)
      await avanzar(CINCO_MINUTOS)

      expect(alResumen(), 'al volver no refrescó las cifras').toBeGreaterThan(2)
      expect(alModelo(), 'el sondeo del Resumen preguntó por el modelo').toBe(1)
    })

    it('tras más de un minuto oculta, el menú deja de dar por buena la medida vieja', async () => {
      await abrirElPanel()
      expect(useAdminStore.getState().estadoDeLosContadores).toBe('medidos')

      // La vuelta se queda colgada: una red que despierta tras suspender el equipo.
      act(() => ocultarLaPestana())
      await avanzar(CINCO_MINUTOS)
      pedir.mockImplementation(() => new Promise(() => {}))
      act(() => mostrarLaPestana())
      await avanzar(0)

      expect(
        useAdminStore.getState().estadoDeLosContadores,
        'la cola seguiría diciendo «Nada sin revisar» con una medida de hace cinco minutos',
      ).toBe('sin-medir')
    })

    it('tras una vuelta rápida conserva lo medido', async () => {
      await abrirElPanel()

      act(() => ocultarLaPestana())
      await avanzar(5_000)
      act(() => mostrarLaPestana())
      await avanzar(0)

      expect(useAdminStore.getState().estadoDeLosContadores).toBe('medidos')
    })

    it('una carga del Resumen atrasada no pisa las cifras de la más reciente', async () => {
      await abrirElResumen()
      const reciente = { ...RESUMEN, safety_events_active: 7 }
      let responderLaVieja: (valor: unknown) => void = () => {}
      pedir.mockImplementationOnce(
        () =>
          new Promise((resolver) => {
            responderLaVieja = resolver
          }) as never,
      )
      await avanzar(30_000)

      pedir.mockImplementation((ruta: string) =>
        Promise.resolve({
          data: ruta === '/llm/health' ? { status: 'warm', provider: 'mabel_gemma4' } : reciente,
        }),
      )
      await avanzar(30_000)
      const conLaReciente = document.body.textContent

      await act(async () => {
        responderLaVieja({ data: { ...RESUMEN, safety_events_active: 91 } })
        await vi.advanceTimersByTimeAsync(0)
      })

      expect(document.body.textContent, 'la carga vieja pisó las cifras nuevas').toBe(conLaReciente)
    })

    it('el panel entero, ocultándose y volviendo, no pregunta por el modelo', async () => {
      await abrirElPanel()

      act(() => ocultarLaPestana())
      await avanzar(CINCO_MINUTOS)
      act(() => mostrarLaPestana())
      await avanzar(CINCO_MINUTOS)

      expect(alModelo()).toBe(1)
    })
  })

  describe('una pantalla que se abre ya oculta', () => {
    it('el Resumen carga igual al abrirse, y no vuelve a consultar hasta que se ve', async () => {
      abrirLaPestanaOculta()
      await abrirElResumen()
      expect(alResumen(), 'la carga inicial no depende de la visibilidad').toBe(1)

      await avanzar(CINCO_MINUTOS)
      expect(alResumen()).toBe(1)

      act(() => mostrarLaPestana())
      await avanzar(0)
      expect(alResumen()).toBe(2)
    })

    it('el menú pide sus contadores igual al abrirse', async () => {
      abrirLaPestanaOculta()
      await abrirElMenu()

      expect(alResumen()).toBe(1)
      await avanzar(CINCO_MINUTOS)
      expect(alResumen()).toBe(1)
    })
  })
})
