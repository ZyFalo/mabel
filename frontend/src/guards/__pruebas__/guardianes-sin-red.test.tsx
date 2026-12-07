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
 * Los guardianes del estudiante, cuando no hay respuesta (2026-12-07).
 *
 * Al abrir la aplicación instalada sin conexión, el guardián del
 * consentimiento no podía preguntar y lo tomaba como «sin consentimiento»: el
 * estudiante caía en «necesitas aceptar el consentimiento» mientras el aviso de
 * abajo le decía que podía revisar su historial. Tras él, el de la
 * configuración inicial hacía lo mismo con «Personaliza tu experiencia». Un
 * error del servidor (un despliegue) hacía lo mismo, y completar la
 * configuración inicial sobrescribía las preferencias que ya tenía. Y en una
 * red que no contesta (un portal cautivo) la pregunta se quedaba colgada y la
 * pantalla, cargando para siempre.
 *
 * Ahora solo una respuesta del servidor decide. Sin ella (un fallo, o 20 s sin
 * contestar), con historial guardado (la lista y los mensajes de alguna
 * conversación, de menos de siete días) dejan entrar a releerlo; sin él,
 * esperan, y lo dicen al lector de pantalla. En los dos casos vuelven a
 * preguntar cuando hay red, y al volver a preguntar un fallo no cambia nada. La
 * primera pregunta no se corta: en una red lenta pero viva contesta después, y
 * manda lo que conteste. A la configuración inicial solo lleva un 404. Y
 * cuando el servidor dice que el consentimiento no está vigente, se borran las
 * cachés de la API.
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
const TOPE = { code: 'ECONNABORTED', message: 'timeout of 20000ms exceeded' }
const DESHABILITADA = { response: { status: 403, data: { detail: 'Cuenta deshabilitada' } } }
const SIN_SESION = { response: { status: 401, data: { detail: 'Token inválido' } } }
const RETO = { response: { status: 403, data: '<html>Just a moment…</html>' } }
const ESPERANDO_CONSENTIMIENTO =
  'Aún no pudimos comprobar tu consentimiento. Lo seguimos intentando.'
const ESPERANDO_PREFERENCIAS = 'Aún no pudimos cargar tus preferencias. Lo seguimos intentando.'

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
        <Route path="/" element={<p>Portada</p>} />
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
  // `clear` y no `setState`: reinicia también lo que el almacén recuerda por dentro.
  usePreferencesStore.getState().clear()
})

/** Una respuesta que llega cuando se la suelta. */
function pendiente<T>() {
  let soltar: (valor: T) => void = () => {}
  const promesa = new Promise<T>((r) => {
    soltar = r
  })
  return { promesa, soltar }
}
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('el guardián del consentimiento', () => {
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

  it('sin red y sin historial guardado, espera y lo dice: no pide un consentimiento que quizá ya dio', async () => {
    conHistorialGuardado(false)
    consentimiento.mockRejectedValueOnce(SIN_RED)
    await montar('consentimiento')
    expect(screen.getByText(ESPERANDO_CONSENTIMIENTO)).toBeInTheDocument()
    expect(screen.queryByText('Hace falta el consentimiento')).not.toBeInTheDocument()
    consentimiento.mockResolvedValueOnce({ status: 'ok' } as never)
    await vuelveLaRed()
    expect(screen.getByText('Pantalla de inicio')).toBeInTheDocument()
  })

  it('un error del servidor no pide el consentimiento: con historial, a releer; sin él, espera', async () => {
    conHistorialGuardado(true)
    consentimiento.mockRejectedValue(CAIDO)
    await montar('consentimiento')
    expect(screen.getByText('Pantalla de inicio')).toBeInTheDocument()
    cleanup()
    conHistorialGuardado(false)
    await montar('consentimiento')
    expect(screen.getByText(ESPERANDO_CONSENTIMIENTO)).toBeInTheDocument()
    expect(screen.queryByText('Hace falta el consentimiento')).not.toBeInTheDocument()
  })

  it('la primera pregunta no se corta; a los 20 s sin respuesta, con historial, deja entrar a releer, y luego manda lo que conteste', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    conHistorialGuardado(true)
    const respuesta = pendiente<never>()
    consentimiento.mockReturnValueOnce(respuesta.promesa)
    await montar('consentimiento')
    expect(screen.queryByText('Pantalla de inicio')).not.toBeInTheDocument()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000)
    })
    expect(screen.getByText('Pantalla de inicio')).toBeInTheDocument()
    expect(consentimiento.mock.calls[0][0]).toBeUndefined()
    await act(async () => {
      respuesta.soltar({ status: 'revoked' } as never)
      await Promise.resolve()
    })
    expect(screen.getByText('Hace falta el consentimiento')).toBeInTheDocument()
  })

  it('a los 20 s sin respuesta y sin historial, espera; si contesta después, entra', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    conHistorialGuardado(false)
    const respuesta = pendiente<never>()
    consentimiento.mockReturnValueOnce(respuesta.promesa)
    await montar('consentimiento')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000)
    })
    expect(screen.getByText(ESPERANDO_CONSENTIMIENTO)).toBeInTheDocument()
    await act(async () => {
      respuesta.soltar({ status: 'ok' } as never)
      await Promise.resolve()
    })
    expect(screen.getByText('Pantalla de inicio')).toBeInTheDocument()
  })

  it('un 403 (cuenta deshabilitada) o un 401 son respuestas: no deja releer, decide como antes', async () => {
    conHistorialGuardado(true)
    consentimiento.mockRejectedValueOnce(DESHABILITADA)
    await montar('consentimiento')
    expect(screen.getByText('Hace falta el consentimiento')).toBeInTheDocument()
    cleanup()
    consentimiento.mockRejectedValueOnce(SIN_SESION)
    await montar('consentimiento')
    expect(screen.queryByText('Pantalla de inicio')).not.toBeInTheDocument()
    expect(screen.queryByText(ESPERANDO_CONSENTIMIENTO)).not.toBeInTheDocument()
  })

  it('un 403 que no viene de la API (el reto de Cloudflare) cuenta como sin respuesta: con historial, a releer, y releyendo sigue', async () => {
    conHistorialGuardado(true)
    consentimiento.mockRejectedValueOnce(RETO)
    await montar('consentimiento')
    expect(screen.getByText('Pantalla de inicio')).toBeInTheDocument()
    consentimiento.mockRejectedValueOnce(RETO)
    await vuelveLaRed()
    expect(screen.getByText('Pantalla de inicio')).toBeInTheDocument()
  })

  it('la espera enseña las líneas de ayuda, que no necesitan el servidor', async () => {
    conHistorialGuardado(false)
    consentimiento.mockRejectedValueOnce(SIN_RED)
    await montar('consentimiento')
    expect(screen.getByRole('link', { name: /Línea 106/ })).toHaveAttribute('href', 'tel:106')
    expect(screen.getByRole('link', { name: /Línea 123/ })).toHaveAttribute('href', 'tel:123')
  })

  it('un 403 de la API borra las cachés: tampoco una cuenta deshabilitada relee sin red', async () => {
    const almacen = conHistorialGuardado(true)
    consentimiento.mockRejectedValueOnce(DESHABILITADA)
    await montar('consentimiento')
    expect(almacen.delete).toHaveBeenCalledWith('mabel-sessions-history')
  })

  it('la espera deja cerrar la sesión: puede durar lo que una caída', async () => {
    conHistorialGuardado(false)
    consentimiento.mockRejectedValueOnce(SIN_RED)
    await montar('consentimiento')
    await act(async () => {
      screen.getByRole('button', { name: 'Cerrar sesión' }).click()
      await Promise.resolve()
    })
    expect(screen.getByText('Portada')).toBeInTheDocument()
  })

  it('releyendo, si al volver a preguntar responde un 403, deja de releer', async () => {
    conHistorialGuardado(true)
    consentimiento.mockRejectedValueOnce(SIN_RED)
    await montar('consentimiento')
    expect(screen.getByText('Pantalla de inicio')).toBeInTheDocument()
    consentimiento.mockRejectedValueOnce(DESHABILITADA)
    await vuelveLaRed()
    expect(screen.getByText('Hace falta el consentimiento')).toBeInTheDocument()
  })

  it('una respuesta vieja de la primera pregunta no pisa la de una pregunta posterior', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    conHistorialGuardado(true)
    const primera = pendiente<never>()
    consentimiento.mockReturnValueOnce(primera.promesa)
    await montar('consentimiento')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000)
    })
    consentimiento.mockResolvedValueOnce({ status: 'ok' } as never)
    await vuelveLaRed()
    expect(screen.getByText('Pantalla de inicio')).toBeInTheDocument()
    await act(async () => {
      primera.soltar({ status: 'revoked' } as never)
      await Promise.resolve()
    })
    expect(screen.getByText('Pantalla de inicio')).toBeInTheDocument()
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

  it('al volver a preguntar, un error del servidor o un tope agotado no echan a nadie', async () => {
    conHistorialGuardado(true)
    consentimiento.mockRejectedValueOnce(SIN_RED)
    await montar('consentimiento')
    consentimiento.mockRejectedValueOnce(CAIDO)
    await vuelveLaRed()
    consentimiento.mockRejectedValueOnce(TOPE)
    await vuelveLaRed()
    expect(screen.getByText('Pantalla de inicio')).toBeInTheDocument()
  })

  it('la primera pregunta no lleva tope; las que se repiten, sí', async () => {
    conHistorialGuardado(true)
    consentimiento.mockRejectedValueOnce(SIN_RED)
    await montar('consentimiento')
    consentimiento.mockResolvedValueOnce({ status: 'ok' } as never)
    await vuelveLaRed()
    expect(consentimiento.mock.calls[0][0]).toBeUndefined()
    expect(consentimiento.mock.calls[1][0]).toBe(20_000)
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

describe('el guardián de la configuración inicial', () => {
  it('con las preferencias guardadas, deja entrar (como siempre)', async () => {
    preferencias.mockResolvedValue({ user_id: 'u1' } as never)
    await montar('configuracion')
    expect(screen.getByText('Pantalla de inicio')).toBeInTheDocument()
  })

  it('sin preferencias (404), manda a la configuración inicial (como siempre)', async () => {
    preferencias.mockRejectedValue({
      response: { status: 404, data: { detail: 'Preferencias no encontradas' } },
    })
    await montar('configuracion')
    expect(screen.getByText('Configuración inicial')).toBeInTheDocument()
  })

  it('sin red y con historial guardado, deja entrar a releerlo', async () => {
    conHistorialGuardado(true)
    preferencias.mockRejectedValue(SIN_RED)
    await montar('configuracion')
    expect(screen.getByText('Pantalla de inicio')).toBeInTheDocument()
  })

  it('sin red y sin historial guardado, espera y lo dice: solo un 404 manda a la configuración inicial', async () => {
    conHistorialGuardado(false)
    preferencias.mockRejectedValueOnce(SIN_RED)
    await montar('configuracion')
    expect(screen.getByText(ESPERANDO_PREFERENCIAS)).toBeInTheDocument()
    expect(screen.queryByText('Configuración inicial')).not.toBeInTheDocument()
    preferencias.mockRejectedValueOnce({
      response: { status: 404, data: { detail: 'Preferencias no encontradas' } },
    })
    await vuelveLaRed()
    expect(screen.getByText('Configuración inicial')).toBeInTheDocument()
  })

  it('un error del servidor no manda a la configuración inicial: con historial, a releer; sin él, espera y vuelve a preguntar', async () => {
    conHistorialGuardado(true)
    preferencias.mockRejectedValueOnce(CAIDO)
    await montar('configuracion')
    expect(screen.getByText('Pantalla de inicio')).toBeInTheDocument()
    cleanup()
    usePreferencesStore.getState().clear()
    conHistorialGuardado(false)
    preferencias.mockRejectedValueOnce(CAIDO)
    await montar('configuracion')
    expect(screen.getByText(ESPERANDO_PREFERENCIAS)).toBeInTheDocument()
    expect(screen.queryByText('Configuración inicial')).not.toBeInTheDocument()
    preferencias.mockResolvedValueOnce({ user_id: 'u1' } as never)
    await vuelveLaRed()
    expect(screen.getByText('Pantalla de inicio')).toBeInTheDocument()
  })

  it('la primera lectura no se corta; a los 20 s sin respuesta, con historial, deja entrar a releer, y luego manda lo que conteste', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    conHistorialGuardado(true)
    const respuesta = pendiente<never>()
    preferencias.mockReturnValueOnce(respuesta.promesa)
    await montar('configuracion')
    expect(screen.queryByText('Pantalla de inicio')).not.toBeInTheDocument()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000)
    })
    expect(screen.getByText('Pantalla de inicio')).toBeInTheDocument()
    expect(preferencias.mock.calls[0][0]).toBeUndefined()
    await act(async () => {
      respuesta.soltar({ user_id: 'u1', save_history: true } as never)
      await Promise.resolve()
    })
    expect(usePreferencesStore.getState().hasPreferences).toBe(true)
    expect(usePreferencesStore.getState().offlineReread).toBe(false)
  })

  it('a los 20 s sin respuesta y sin historial, espera; si después dice que no las hay, a la configuración', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    conHistorialGuardado(false)
    let rechazar: (motivo: unknown) => void = () => {}
    preferencias.mockReturnValueOnce(
      new Promise<never>((_, r) => {
        rechazar = r
      }),
    )
    await montar('configuracion')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000)
    })
    expect(screen.getByText(ESPERANDO_PREFERENCIAS)).toBeInTheDocument()
    await act(async () => {
      rechazar({ response: { status: 404, data: { detail: 'Preferencias no encontradas' } } })
      await Promise.resolve()
    })
    expect(screen.getByText('Configuración inicial')).toBeInTheDocument()
  })

  it('un 403 de la API lleva a la configuración inicial, como antes: ahí el servidor tampoco deja guardar', async () => {
    conHistorialGuardado(true)
    preferencias.mockRejectedValueOnce(DESHABILITADA)
    await montar('configuracion')
    expect(screen.queryByText('Pantalla de inicio')).not.toBeInTheDocument()
    expect(screen.queryByText(ESPERANDO_PREFERENCIAS)).not.toBeInTheDocument()
    expect(screen.getByText('Configuración inicial')).toBeInTheDocument()
  })

  it('un 403 que no viene de la API cuenta como sin respuesta: con historial, a releer', async () => {
    conHistorialGuardado(true)
    preferencias.mockRejectedValueOnce(RETO)
    await montar('configuracion')
    expect(screen.getByText('Pantalla de inicio')).toBeInTheDocument()
  })

  it('al volver la red las vuelve a leer, y si faltan manda a la configuración', async () => {
    conHistorialGuardado(true)
    preferencias.mockRejectedValueOnce(SIN_RED)
    await montar('configuracion')
    preferencias.mockRejectedValueOnce({
      response: { status: 404, data: { detail: 'Preferencias no encontradas' } },
    })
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

  it('al volver a leerlas, un error del servidor o un tope agotado no mandan a la configuración', async () => {
    conHistorialGuardado(true)
    preferencias.mockRejectedValueOnce(SIN_RED)
    await montar('configuracion')
    preferencias.mockRejectedValueOnce(CAIDO)
    await vuelveLaRed()
    preferencias.mockRejectedValueOnce(TOPE)
    await vuelveLaRed()
    expect(screen.getByText('Pantalla de inicio')).toBeInTheDocument()
  })

  it('la primera lectura no lleva tope; las que se repiten, sí', async () => {
    conHistorialGuardado(true)
    preferencias.mockRejectedValueOnce(SIN_RED)
    await montar('configuracion')
    preferencias.mockResolvedValueOnce({ user_id: 'u1' } as never)
    await vuelveLaRed()
    expect(preferencias.mock.calls[0][0]).toBeUndefined()
    expect(preferencias.mock.calls[1][0]).toBe(20_000)
  })
})
