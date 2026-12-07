import { describe, it, expect, vi, afterEach } from 'vitest'
import { esFalloDeRed, sinRespuestaDelServidor } from '../apiError'
import { hayHistorialGuardado } from '../sesionEnElDispositivo'

/**
 * Las dos piezas con que la aplicación decide qué hacer sin red (2026-12-07).
 *
 * `esFalloDeRed` separa «la petición no llegó» de «el servidor respondió» y de
 * «se agotó el plazo»: solo lo primero no dice nada de la cuenta ni del
 * servidor. `hayHistorialGuardado` mira, sin escribir nada, si el navegador
 * guarda historial de la cuenta: la lista de conversaciones y los mensajes de
 * alguna, de menos de siete días (pasado ese plazo Workbox ya no los sirve). Son
 * los mensajes los que dicen que hay algo que releer: con el historial apagado
 * el servidor no guarda ninguno, y un título no lo prueba, porque el estudiante
 * puede poner nombre a una conversación sin historial. El servidor solo entrega
 * esas respuestas con un consentimiento vigente, y la caché se vacía al entrar,
 * al salir, ante un 401, cuando el consentimiento deja de estar vigente y con el
 * historial apagado.
 */

describe('esFalloDeRed', () => {
  it('sin respuesta y marcado ERR_NETWORK, es un fallo de red', () => {
    expect(esFalloDeRed({ code: 'ERR_NETWORK', message: 'Network Error' })).toBe(true)
  })

  it('con respuesta del servidor, no lo es, sea cual sea el código', () => {
    expect(esFalloDeRed({ code: 'ERR_BAD_RESPONSE', response: { status: 500 } })).toBe(false)
    expect(esFalloDeRed({ code: 'ERR_NETWORK', response: { status: 502 } })).toBe(false)
  })

  it('un plazo agotado no lo es: pudo tardar por lo que hacía el servidor', () => {
    expect(esFalloDeRed({ code: 'ECONNABORTED', message: 'timeout of 1000ms exceeded' })).toBe(
      false,
    )
  })

  it('cualquier otra cosa tampoco', () => {
    expect(esFalloDeRed(undefined)).toBe(false)
    expect(esFalloDeRed(null)).toBe(false)
    expect(esFalloDeRed(new Error('otra cosa'))).toBe(false)
  })
})

describe('sinRespuestaDelServidor', () => {
  it('sin red, con el tope agotado o con un 5xx, el servidor no dio una respuesta que decida', () => {
    expect(sinRespuestaDelServidor({ code: 'ERR_NETWORK', message: 'Network Error' })).toBe(true)
    expect(sinRespuestaDelServidor({ code: 'ECONNABORTED', message: 'timeout of 20000ms' })).toBe(
      true,
    )
    expect(sinRespuestaDelServidor({ code: 'ETIMEDOUT' })).toBe(true)
    expect(sinRespuestaDelServidor({ response: { status: 502 } })).toBe(true)
    expect(sinRespuestaDelServidor({ response: { status: 500 } })).toBe(true)
  })

  it('un 4xx de la API (con su `detail`) sí es una respuesta: una cuenta deshabilitada, una sesión que ya no vale', () => {
    const deLaApi = (status: number) => ({ response: { status, data: { detail: 'x' } } })
    expect(sinRespuestaDelServidor(deLaApi(403))).toBe(false)
    expect(sinRespuestaDelServidor(deLaApi(401))).toBe(false)
    expect(sinRespuestaDelServidor(deLaApi(404))).toBe(false)
  })

  it('un 4xx que no viene de la API (el reto de Cloudflare, un proxy) cuenta como sin respuesta', () => {
    expect(sinRespuestaDelServidor({ response: { status: 403, data: '<html>reto</html>' } })).toBe(
      true,
    )
    expect(sinRespuestaDelServidor({ response: { status: 429, data: '' } })).toBe(true)
    expect(sinRespuestaDelServidor({ response: { status: 408 } })).toBe(true)
  })

  it('cualquier otra cosa tampoco cuenta como sin respuesta', () => {
    expect(sinRespuestaDelServidor(undefined)).toBe(false)
    expect(sinRespuestaDelServidor(new Error('otra cosa'))).toBe(false)
    expect(sinRespuestaDelServidor({ code: 'ERR_CANCELED' })).toBe(false)
  })
})

const DIA_MS = 24 * 60 * 60 * 1000

/** Una respuesta como la que habría guardado Workbox: su cuerpo y su fecha. */
function guardada(cuerpo: unknown, haceDias = 1): Response {
  return new Response(JSON.stringify(cuerpo), {
    status: 200,
    headers: { date: new Date(Date.now() - haceDias * DIA_MS).toUTCString() },
  })
}

const LISTA = [
  { id: 's1', topic_hint: 'Dormir mejor' },
  { id: 's2', topic_hint: null },
]
const MENSAJES = [{ id: 'm1', role: 'assistant', content: 'Hola, ¿cómo dormiste?' }]

describe('hayHistorialGuardado', () => {
  afterEach(() => vi.unstubAllGlobals())

  /**
   * Un `CacheStorage` mínimo: `match` responde por ruta de la API (`/sessions`,
   * `/sessions/s2/messages`…), y `open`, para ver que no se usa.
   */
  function ponerCaches(porRuta: Record<string, () => Response>) {
    const almacen = {
      match: vi.fn(async (url: string) => {
        const ruta = new URL(url).pathname.replace(/^.*\/api\/v1/, '')
        return porRuta[ruta]?.()
      }),
      open: vi.fn(),
    }
    vi.stubGlobal('caches', almacen)
    return almacen
  }

  it('con la lista y los mensajes guardados de alguna conversación, sí', async () => {
    const almacen = ponerCaches({
      '/sessions': () => guardada(LISTA),
      '/sessions/s2/messages': () => guardada(MENSAJES),
    })
    expect(await hayHistorialGuardado()).toBe(true)
    const [url, opciones] = almacen.match.mock.calls[0] as unknown as [string, CacheQueryOptions]
    expect(new URL(url).pathname).toMatch(/\/sessions$/)
    expect(opciones).toEqual(
      expect.objectContaining({ cacheName: 'mabel-sessions-history', ignoreVary: true }),
    )
  })

  it('una conversación con título pero sin mensajes no cuenta: el nombre lo pudo poner el estudiante con el historial apagado', async () => {
    ponerCaches({
      '/sessions': () => guardada(LISTA),
      '/sessions/s1/messages': () => guardada([]),
    })
    expect(await hayHistorialGuardado()).toBe(false)
    ponerCaches({ '/sessions': () => guardada(LISTA) })
    expect(await hayHistorialGuardado()).toBe(false)
  })

  it('los mensajes de una conversación que no está en la lista no cuentan', async () => {
    ponerCaches({
      '/sessions': () => guardada(LISTA),
      '/sessions/otra/messages': () => guardada(MENSAJES),
    })
    expect(await hayHistorialGuardado()).toBe(false)
  })

  it('una lista o unos mensajes de más de siete días no cuentan: Workbox ya no los serviría', async () => {
    ponerCaches({
      '/sessions': () => guardada(LISTA),
      '/sessions/s1/messages': () => guardada(MENSAJES, 8),
    })
    expect(await hayHistorialGuardado()).toBe(false)
    ponerCaches({
      '/sessions': () => guardada(LISTA, 8),
      '/sessions/s1/messages': () => guardada(MENSAJES),
    })
    expect(await hayHistorialGuardado()).toBe(false)
  })

  it('una respuesta sin fecha no cuenta: no se puede saber si caducó', async () => {
    ponerCaches({
      '/sessions': () => guardada(LISTA),
      '/sessions/s1/messages': () => new Response(JSON.stringify(MENSAJES)),
    })
    expect(await hayHistorialGuardado()).toBe(false)
  })

  it('sin la lista, o con respuestas que no son buenas, no', async () => {
    ponerCaches({ '/sessions/s1/messages': () => guardada(MENSAJES) })
    expect(await hayHistorialGuardado()).toBe(false)
    const prohibido = () =>
      new Response('', { status: 403, headers: { date: new Date().toUTCString() } })
    ponerCaches({ '/sessions': prohibido, '/sessions/s1/messages': () => guardada(MENSAJES) })
    expect(await hayHistorialGuardado()).toBe(false)
    ponerCaches({ '/sessions': () => guardada(LISTA), '/sessions/s1/messages': prohibido })
    expect(await hayHistorialGuardado()).toBe(false)
  })

  it('una entrada que no se puede leer no corta la búsqueda: las demás se siguen mirando', async () => {
    ponerCaches({
      '/sessions': () => guardada(LISTA),
      '/sessions/s1/messages': () =>
        new Response('{cortado', { status: 200, headers: { date: new Date().toUTCString() } }),
      '/sessions/s2/messages': () => guardada(MENSAJES),
    })
    expect(await hayHistorialGuardado()).toBe(true)
  })

  it('no abre la caché: abrir una que no existe la crearía vacía', async () => {
    const almacen = ponerCaches({
      '/sessions': () => guardada(LISTA),
      '/sessions/s1/messages': () => guardada(MENSAJES),
    })
    await hayHistorialGuardado()
    expect(almacen.open).not.toHaveBeenCalled()
  })

  it('donde no hay cachés (jsdom, HTTP sin contexto seguro), no, y sin lanzar', async () => {
    vi.stubGlobal('caches', undefined)
    expect(await hayHistorialGuardado()).toBe(false)
  })

  it('si el navegador no deja leer, o la lista no es JSON, no, y sin lanzar', async () => {
    vi.stubGlobal('caches', {
      match: vi.fn(async () => {
        throw new Error('SecurityError')
      }),
    })
    expect(await hayHistorialGuardado()).toBe(false)
    ponerCaches({
      '/sessions': () =>
        new Response('no es json', { status: 200, headers: { date: new Date().toUTCString() } }),
    })
    expect(await hayHistorialGuardado()).toBe(false)
  })
})
