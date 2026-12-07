import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import Onboarding from '../Onboarding'
import { leerPreferencias, guardarPreferencias } from '../../api/preferencias'
import { usePreferencesStore } from '../../stores/preferencesStore'

/**
 * La configuración inicial, sin una respuesta que diga si ya hay preferencias
 * (2026-12-07).
 *
 * La pantalla carga las preferencias por su cuenta. Ante un error del servidor
 * (un despliegue) enseñaba el formulario, y guardarlo sobrescribía las que la
 * persona ya tenía. Ahora espera, con un aviso a la vista, y vuelve a
 * preguntar; solo un 404 enseña el formulario. La carga no se corta: a los 20 s
 * sin respuesta espera igual, y si contesta después manda lo que conteste. Y
 * releyendo sin red, como ya hay historial y por tanto preferencias, manda a
 * Inicio.
 */

vi.mock('../../api/preferencias', () => ({
  leerPreferencias: vi.fn(),
  guardarPreferencias: vi.fn(),
}))

const leer = vi.mocked(leerPreferencias)
const ESPERANDO = 'Aún no pudimos cargar tus preferencias. Lo seguimos intentando.'

beforeEach(() => {
  vi.clearAllMocks()
  usePreferencesStore.getState().clear()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function montar() {
  render(
    <MemoryRouter initialEntries={['/onboarding']}>
      <Routes>
        <Route path="/onboarding" element={<Onboarding />} />
        <Route path="/home" element={<p>Pantalla de inicio</p>} />
      </Routes>
    </MemoryRouter>,
  )
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0))
  })
}

describe('La configuración inicial sin respuesta que decida', () => {
  it('ante un error del servidor espera, sin el formulario, y vuelve a preguntar', async () => {
    leer.mockRejectedValueOnce({ response: { status: 502 } })
    await montar()
    expect(screen.getByRole('status')).toHaveTextContent(ESPERANDO)
    expect(screen.queryByText(/Personaliza tu/)).not.toBeInTheDocument()
    leer.mockResolvedValueOnce({ user_id: 'u1', save_history: true } as never)
    await act(async () => {
      window.dispatchEvent(new Event('online'))
      await new Promise((r) => setTimeout(r, 0))
    })
    expect(screen.getByText('Pantalla de inicio')).toBeInTheDocument()
    expect(guardarPreferencias).not.toHaveBeenCalled()
  })

  it('con un 404 enseña el formulario, como siempre', async () => {
    leer.mockRejectedValueOnce({
      response: { status: 404, data: { detail: 'Preferencias no encontradas' } },
    })
    await montar()
    expect(screen.getAllByText(/Personaliza tu/).length).toBeGreaterThan(0)
  })

  it('la carga no se corta: a los 20 s sin respuesta espera, sin el formulario, y luego manda lo que conteste', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      let rechazar: (motivo: unknown) => void = () => {}
      leer.mockReturnValueOnce(
        new Promise<never>((_, r) => {
          rechazar = r
        }),
      )
      await montar()
      expect(leer).toHaveBeenCalledWith(undefined)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(20_000)
      })
      expect(screen.getByRole('status')).toHaveTextContent(ESPERANDO)
      expect(screen.queryByText(/Personaliza tu/)).not.toBeInTheDocument()
      await act(async () => {
        rechazar({ response: { status: 404, data: { detail: 'Preferencias no encontradas' } } })
        await Promise.resolve()
      })
      expect(screen.getAllByText(/Personaliza tu/).length).toBeGreaterThan(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('releyendo sin red (con historial guardado), a Inicio', async () => {
    vi.stubGlobal('caches', {
      match: vi.fn(
        async (url: string) =>
          new Response(
            JSON.stringify(
              url.endsWith('/messages')
                ? [{ id: 'm1', role: 'assistant', content: 'Hola' }]
                : [{ id: 's1', topic_hint: 'Dormir mejor' }],
            ),
            { status: 200, headers: { date: new Date().toUTCString() } },
          ),
      ),
    })
    leer.mockRejectedValueOnce({ code: 'ERR_NETWORK', message: 'Network Error' })
    await montar()
    expect(screen.getByText('Pantalla de inicio')).toBeInTheDocument()
  })
})
