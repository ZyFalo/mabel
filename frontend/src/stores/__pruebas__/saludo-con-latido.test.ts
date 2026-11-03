import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { AxiosAdapter } from 'axios'
import apiClient, { setOnSessionExpired } from '../../api/client'
import { estadoDeError, formatApiError } from '../../utils/apiError'
import { respondeCrudo } from '../../test/adaptador'
import {
  SaludoSinRespuesta,
  avisoDelSaludoFallido,
  leerSaludoDelFlujo,
  pedirSaludo,
} from '../../api/saludo'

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

/**
 * El proveedor falla al saludar (tercera revisión de código, 2026-10-18).
 *
 * El servidor respondía `{"greeting": null}`, que es «ya se dio»: la espera
 * terminaba sin saludo y sin aviso. Ahora manda `{"error": …}`, con el aviso que
 * debe leer el estudiante o `null` si vale el de su pantalla. Hoy solo trae aviso
 * cuando el motor activo no está configurado: ahí «escríbele un mensaje» sería
 * falso, porque el mensaje fallaría igual.
 */
describe('el saludo que falla en el proveedor', () => {
  const CONFIGURACION =
    'Configuración del modelo no válida. Avisa al administrador. Si necesitas ayuda ahora mismo, pulsa el botón SOS.'
  const DE_LA_PANTALLA = 'Mabel no pudo iniciar el saludo. Escríbele un mensaje para comenzar.'

  const fallo = (cuerpo: string) => {
    try {
      leerSaludoDelFlujo(cuerpo)
    } catch (e) {
      return e
    }
    throw new Error('leerSaludoDelFlujo no lanzó')
  }

  it('el fallo trae el aviso del servidor', () => {
    const error = fallo(LATIDOS + evento({ error: CONFIGURACION }))

    expect(error).toBeInstanceOf(SaludoSinRespuesta)
    expect((error as SaludoSinRespuesta).aviso).toBe(CONFIGURACION)
  })

  it('sin aviso del servidor, o sin evento, no trae ninguno', () => {
    expect((fallo(evento({ error: null })) as SaludoSinRespuesta).aviso).toBeNull()
    expect((fallo(evento({ error: '   ' })) as SaludoSinRespuesta).aviso).toBeNull()
    expect((fallo(LATIDOS) as SaludoSinRespuesta).aviso).toBeNull()
  })

  it('la pantalla enseña el aviso del servidor, y si no hay, el suyo', () => {
    expect(avisoDelSaludoFallido(new SaludoSinRespuesta(CONFIGURACION), DE_LA_PANTALLA)).toBe(
      CONFIGURACION,
    )
    expect(avisoDelSaludoFallido(new SaludoSinRespuesta(), DE_LA_PANTALLA)).toBe(DE_LA_PANTALLA)
    expect(avisoDelSaludoFallido(new Error('Network Error'), DE_LA_PANTALLA)).toBe(DE_LA_PANTALLA)
  })

  it('con un 429, la pantalla dice cuánto esperar', () => {
    const limite = { response: { status: 429, data: { detail: 'Espera 30 segundos.' } } }

    expect(avisoDelSaludoFallido(limite, DE_LA_PANTALLA)).toBe('Espera 30 segundos.')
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
