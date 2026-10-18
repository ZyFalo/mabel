import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { AxiosAdapter } from 'axios'
import apiClient, { setOnSessionExpired } from '../../api/client'
import { estadoDeError, formatApiError } from '../../utils/apiError'
import { respondeCrudo } from '../../test/adaptador'
import { SaludoSinRespuesta, leerSaludoDelFlujo, pedirSaludo } from '../chatStore'

/**
 * El saludo llega en un stream de eventos con latido (cambio `saludo-con-latido`).
 *
 * `POST /sessions/{id}/greeting` respondía un JSON que no mandaba nada hasta
 * tenerlo entero, y Cloudflare corta a los 125 s una respuesta sin tráfico: en
 * frío, el saludo no llegaba nunca (ARQ3-04). Ahora el servidor manda un latido
 * (`: keepalive`) cada 15 s y, al final, un solo evento con el saludo.
 *
 * El cliente lo lee entero con axios, como antes: los latidos los necesita el
 * proxy, no el estudiante. Lo que hay que fijar es que tome el saludo del
 * evento y no de un latido; que un stream sin el saludo sea un error, y no un
 * «no hay saludo»; y que los errores sigan llegando como JSON al interceptor y
 * a `formatApiError`, que es lo que dice cuánto esperar con un 429.
 */

const SALUDO = {
  id: null,
  role: 'assistant',
  content: 'Hola, qué bueno verte. ¿Cómo llegas hoy?',
  created_at: '2026-10-17T12:00:00Z',
  firma: 'v1.firma',
}

const evento = (datos: unknown) => `data: ${JSON.stringify(datos)}\n\n`
const LATIDOS = ': keepalive\n\n: keepalive\n\n'

describe('leer el saludo del stream', () => {
  it('lee el saludo del evento, con los latidos delante', () => {
    expect(leerSaludoDelFlujo(LATIDOS + evento({ greeting: SALUDO }))).toEqual(SALUDO)
  })

  it('sin saludo que dar, devuelve null', () => {
    expect(leerSaludoDelFlujo(evento({ greeting: null }))).toBeNull()
  })

  it('un stream que termina sin el saludo es un error', () => {
    // Lo que queda si la conexión se corta tras unos latidos. No es «no hay
    // saludo»: la pantalla tiene que terminar la espera y avisar.
    expect(() => leerSaludoDelFlujo(LATIDOS)).toThrow(SaludoSinRespuesta)
    expect(() => leerSaludoDelFlujo('')).toThrow(SaludoSinRespuesta)
  })

  it('un evento de error es un error', () => {
    expect(() =>
      leerSaludoDelFlujo(evento({ error: 'No pude enviar tu mensaje. Intenta de nuevo.' })),
    ).toThrow(SaludoSinRespuesta)
  })
})

describe('pedirSaludo, por axios de verdad', () => {
  const original = apiClient.defaults.adapter

  beforeEach(() => {
    localStorage.clear()
    localStorage.setItem('mabel_token', 'token')
    setOnSessionExpired(vi.fn())
  })
  afterEach(() => {
    apiClient.defaults.adapter = original
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('pide el saludo como stream, y con voice_mode en el modo voz', async () => {
    const pedidas: string[] = []
    const stream: AxiosAdapter = async (config) => {
      pedidas.push(`${config.url} ${config.responseType}`)
      return {
        data: LATIDOS + evento({ greeting: SALUDO }),
        status: 200,
        statusText: '',
        headers: { 'content-type': 'text/event-stream; charset=utf-8' },
        config,
      }
    }
    apiClient.defaults.adapter = stream

    expect(await pedirSaludo('s1')).toEqual(SALUDO)
    expect(await pedirSaludo('s1', { voiceMode: true })).toEqual(SALUDO)
    expect(pedidas).toEqual([
      '/sessions/s1/greeting text',
      '/sessions/s1/greeting?voice_mode=true text',
    ])
  })

  it('un 429 sigue diciendo cuánto esperar', async () => {
    const aviso = 'Llegaste al límite de mensajes por ahora. Espera 30 segundos.'
    apiClient.defaults.adapter = respondeCrudo(
      429,
      JSON.stringify({ detail: aviso }),
      'application/json',
    )

    const error = await pedirSaludo('s1').catch((e: unknown) => e)

    expect(estadoDeError(error)).toBe(429)
    expect(formatApiError(error, 'el aviso genérico')).toBe(aviso)
  })

  it('un 403 de consentimiento sigue mandando a re-aceptar', async () => {
    vi.useFakeTimers()
    const destino = { pathname: '/session/s1/chat', href: '/session/s1/chat' }
    vi.stubGlobal('location', destino)
    apiClient.defaults.adapter = respondeCrudo(
      403,
      JSON.stringify({
        detail: { message: 'Consentimiento requerido', consent_status: 'outdated' },
      }),
      'application/json',
    )

    await pedirSaludo('s1').catch(() => {})
    vi.advanceTimersByTime(0)

    expect(destino.href, 'el interceptor no vio el consentimiento del 403').toBe(
      '/consent-required',
    )
    // La redirección se rearma a los 5 s: se deja rearmada para la siguiente.
    vi.advanceTimersByTime(5000)
  })

  it('el 524 del proxy es un error con el aviso de siempre', async () => {
    apiClient.defaults.adapter = respondeCrudo(
      524,
      '<!doctype html><title>524: A timeout occurred</title>',
      'text/html',
    )

    const error = await pedirSaludo('s1').catch((e: unknown) => e)

    expect(estadoDeError(error)).toBe(524)
    expect(formatApiError(error, 'el aviso de siempre')).toBe('el aviso de siempre')
  })
})
