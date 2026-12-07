import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, cleanup } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

import ConsentGuard from '../ConsentGuard'
import OnboardingGuard from '../OnboardingGuard'
import { leerSituacionDelConsentimiento } from '../../api/consentimiento'
import { leerPreferencias } from '../../api/preferencias'
import { REINTENTO_SIN_RED_MS } from '../../hooks/useReintentoSinRed'
import { usePreferencesStore } from '../../stores/preferencesStore'

/**
 * Los guardianes del estudiante sin red (2026-12-07).
 *
 * Al abrir la aplicación instalada sin conexión, el guardián del
 * consentimiento no podía preguntar y lo tomaba como «sin consentimiento»: el
 * estudiante caía en «necesitas aceptar el consentimiento» mientras el aviso de
 * abajo le decía que podía revisar su historial. Tras él, el de la
 * configuración inicial hacía lo mismo con «Personaliza tu experiencia».
 *
 * Ahora, solo si la petición no llegó (fallo de red) y el navegador guarda
 * historial de la cuenta (la lista y los mensajes de alguna conversación, de
 * menos de siete días), dejan entrar a releerlo y vuelven a preguntar cuando hay
 * red.
 * Al volver a preguntar solo decide una respuesta del servidor: otro fallo de
 * red, o un error del servidor durante un despliegue, no echan a nadie. Todo lo
 * demás decide como antes. Y cuando el servidor dice que el consentimiento no
 * está vigente, se borran las cachés de la API.
 */

vi.mock('../../api/consentimiento', () => ({ leerSituacionDelConsentimiento: vi.fn() }))
vi.mock('../../api/preferencias', () => ({
  leerPreferencias: vi.fn(),
  guardarPreferencias: vi.fn(),
}))

const consentimiento = vi.mocked(leerSituacionDelConsentimiento)
const preferencias = vi.mocked(leerPreferencias)

const SIN_RED = { code: 'ERR_NETWORK', message: 'Network Error' }
const CAIDO = { code: 'ERR_BAD_RESPONSE', response: { status: 502 } }

/**
 * El navegador, con o sin historial guardado (la lista y los mensajes de una
 * conversación); devuelve el almacén para ver qué se leyó y qué se borró.
 */
function conHistorialGuardado(guardado: boolean) {
  const almacen = {
    match: vi.fn(async (url: string) => {
      if (!guardado) return undefined
      const cuerpo = url.endsWith('/messages')
        ? [{ id: 'm1', role: 'assistant', content: 'Hola' }]
        : [{ id: 's1', topic_hint: 'Dormir mejor' }]
      return new Response(JSON.stringify(cuerpo), {
        status: 200,
        headers: { date: new Date().toUTCString() },
      })
    }),
    delete: vi.fn(async () => true),
  }
  vi.stubGlobal('caches', almacen)
  return almacen
}

async function esperar() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0))
  })
}

async function montar(guardian: 'consentimiento' | 'configuracion') {
  render(
    <MemoryRouter initialEntries={['/home']}>
      <Routes>
        <Route element={guardian === 'consentimiento' ? <ConsentGuard /> : <OnboardingGuard />}>
          <Route path="/home" element={<p>Pantalla de inicio</p>} />
        </Route>
        <Route path="/consent-required" element={<p>Hace falta el consentimiento</p>} />
        <Route path="/onboarding" element={<p>Configuración inicial</p>} />
      </Routes>
    </MemoryRouter>,
  )
  await esperar()
}

async function vuelveLaRed() {
  await act(async () => {
    window.dispatchEvent(new Event('online'))
    await new Promise((r) => setTimeout(r, 0))
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  usePreferencesStore.setState({
    preferences: null,
    loading: true,
    hasPreferences: false,
    offlineReread: false,
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('el guardián del consentimiento sin red', () => {
  it('con red y consentimiento vigente, deja entrar (como siempre)', async () => {
    consentimiento.mockResolvedValue({ status: 'ok' } as never)
    await montar('consentimiento')
    expect(screen.getByText('Pantalla de inicio')).toBeInTheDocument()
  })

  it('sin red y con historial guardado, deja entrar a releerlo', async () => {
    conHistorialGuardado(true)
    consentimiento.mockRejectedValue(SIN_RED)
    await montar('consentimiento')
    expect(screen.getByText('Pantalla de inicio')).toBeInTheDocument()
    expect(screen.queryByText('Hace falta el consentimiento')).not.toBeInTheDocument()
  })

  it('sin red y sin historial guardado, manda al consentimiento (como antes)', async () => {
    conHistorialGuardado(false)
    consentimiento.mockRejectedValue(SIN_RED)
    await montar('consentimiento')
    expect(screen.getByText('Hace falta el consentimiento')).toBeInTheDocument()
  })

  it('un error del servidor en la primera pregunta sigue mandando al consentimiento', async () => {
    conHistorialGuardado(true)
    consentimiento.mockRejectedValue(CAIDO)
    await montar('consentimiento')
    expect(screen.getByText('Hace falta el consentimiento')).toBeInTheDocument()
  })

  it('al volver la red pregunta otra vez, y sin consentimiento manda a darlo', async () => {
    conHistorialGuardado(true)
    consentimiento.mockRejectedValueOnce(SIN_RED)
    await montar('consentimiento')
    consentimiento.mockResolvedValueOnce({ status: 'revoked' } as never)
    await vuelveLaRed()
    expect(consentimiento).toHaveBeenCalledTimes(2)
    expect(screen.getByText('Hace falta el consentimiento')).toBeInTheDocument()
  })

  it('al volver a preguntar, un error del servidor no echa a nadie', async () => {
    conHistorialGuardado(true)
    consentimiento.mockRejectedValueOnce(SIN_RED)
    await montar('consentimiento')
    consentimiento.mockRejectedValueOnce(CAIDO)
    await vuelveLaRed()
    expect(screen.getByText('Pantalla de inicio')).toBeInTheDocument()
  })

  it('si el primer reintento falla, vuelve a intentar con red cada 20 s', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    conHistorialGuardado(true)
    consentimiento.mockRejectedValueOnce(SIN_RED)
    await montar('consentimiento')
    consentimiento.mockRejectedValueOnce(SIN_RED)
    await vuelveLaRed()
    consentimiento.mockResolvedValueOnce({ status: 'new_version_required' } as never)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(REINTENTO_SIN_RED_MS)
    })
    expect(consentimiento).toHaveBeenCalledTimes(3)
    expect(screen.getByText('Hace falta el consentimiento')).toBeInTheDocument()
  })

  it('la primera pregunta va sin tope, como antes; al volver a preguntar lleva uno', async () => {
    conHistorialGuardado(true)
    consentimiento.mockRejectedValueOnce(SIN_RED)
    await montar('consentimiento')
    consentimiento.mockResolvedValueOnce({ status: 'ok' } as never)
    await vuelveLaRed()
    expect(consentimiento.mock.calls[0][0]).toBeUndefined()
    expect(consentimiento.mock.calls[1][0]).toBe(20_000)
  })

  it('un reintento que agota su tope no echa a nadie', async () => {
    conHistorialGuardado(true)
    consentimiento.mockRejectedValueOnce(SIN_RED)
    await montar('consentimiento')
    consentimiento.mockRejectedValueOnce({ code: 'ECONNABORTED', message: 'timeout of 20000ms' })
    await vuelveLaRed()
    expect(screen.getByText('Pantalla de inicio')).toBeInTheDocument()
  })

  it('cuando el servidor dice que no está vigente, borra las cachés de la API', async () => {
    const almacen = conHistorialGuardado(true)
    consentimiento.mockResolvedValue({ status: 'revoked' } as never)
    await montar('consentimiento')
    expect(almacen.delete).toHaveBeenCalledWith('mabel-sessions-history')
  })

  it('con consentimiento vigente no borra nada ni vuelve a preguntar', async () => {
    const almacen = conHistorialGuardado(true)
    consentimiento.mockResolvedValue({ status: 'ok' } as never)
    await montar('consentimiento')
    await vuelveLaRed()
    expect(almacen.delete).not.toHaveBeenCalled()
    expect(consentimiento).toHaveBeenCalledTimes(1)
  })
})

describe('el guardián de la configuración inicial sin red', () => {
  it('con las preferencias guardadas, deja entrar (como siempre)', async () => {
    preferencias.mockResolvedValue({ user_id: 'u1' } as never)
    await montar('configuracion')
    expect(screen.getByText('Pantalla de inicio')).toBeInTheDocument()
  })

  it('sin preferencias (404), manda a la configuración inicial (como siempre)', async () => {
    preferencias.mockRejectedValue({ response: { status: 404 } })
    await montar('configuracion')
    expect(screen.getByText('Configuración inicial')).toBeInTheDocument()
  })

  it('sin red y con historial guardado, deja entrar a releerlo', async () => {
    conHistorialGuardado(true)
    preferencias.mockRejectedValue(SIN_RED)
    await montar('configuracion')
    expect(screen.getByText('Pantalla de inicio')).toBeInTheDocument()
  })

  it('sin red y sin historial guardado, manda a la configuración inicial (como antes)', async () => {
    conHistorialGuardado(false)
    preferencias.mockRejectedValue(SIN_RED)
    await montar('configuracion')
    expect(screen.getByText('Configuración inicial')).toBeInTheDocument()
  })

  it('al volver la red las vuelve a leer, y si faltan manda a la configuración', async () => {
    conHistorialGuardado(true)
    preferencias.mockRejectedValueOnce(SIN_RED)
    await montar('configuracion')
    preferencias.mockRejectedValueOnce({ response: { status: 404 } })
    await vuelveLaRed()
    expect(preferencias).toHaveBeenCalledTimes(2)
    expect(screen.getByText('Configuración inicial')).toBeInTheDocument()
  })

  it('ya dentro sin red, otro fallo de red no la saca aunque la lista haya caducado', async () => {
    const almacen = conHistorialGuardado(true)
    preferencias.mockRejectedValueOnce(SIN_RED)
    await montar('configuracion')
    // Mientras tanto la lista guardada pasó los siete días (o Workbox la retiró).
    almacen.match.mockResolvedValue(undefined)
    preferencias.mockRejectedValueOnce(SIN_RED)
    await vuelveLaRed()
    expect(preferencias).toHaveBeenCalledTimes(2)
    expect(screen.getByText('Pantalla de inicio')).toBeInTheDocument()
  })

  it('las lee sin tope, como antes; al volver a leerlas lleva uno', async () => {
    conHistorialGuardado(true)
    preferencias.mockRejectedValueOnce(SIN_RED)
    await montar('configuracion')
    preferencias.mockResolvedValueOnce({ user_id: 'u1' } as never)
    await vuelveLaRed()
    expect(preferencias.mock.calls[0][0]).toBeUndefined()
    expect(preferencias.mock.calls[1][0]).toBe(20_000)
  })

  it('al volver a leerlas, un tope agotado no manda a la configuración', async () => {
    conHistorialGuardado(true)
    preferencias.mockRejectedValueOnce(SIN_RED)
    await montar('configuracion')
    preferencias.mockRejectedValueOnce({ code: 'ECONNABORTED', message: 'timeout of 20000ms' })
    await vuelveLaRed()
    expect(screen.getByText('Pantalla de inicio')).toBeInTheDocument()
  })

  it('al volver a leerlas, un error del servidor no manda a la configuración', async () => {
    conHistorialGuardado(true)
    preferencias.mockRejectedValueOnce(SIN_RED)
    await montar('configuracion')
    preferencias.mockRejectedValueOnce(CAIDO)
    await vuelveLaRed()
    expect(screen.getByText('Pantalla de inicio')).toBeInTheDocument()
  })
})
