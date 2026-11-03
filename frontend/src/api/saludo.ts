/**
 * El saludo de Mabel (`POST /sessions/{id}/greeting`): un stream de eventos que se lee entero.
 *
 * Vive en `api/` porque es el contrato de esa ruta (cambio `saludo-con-latido`): qué es un
 * latido, qué un evento de saludo, cuándo es un error. `chatStore` no lo conoce más que por
 * `pedirSaludo`.
 */
import type { AxiosResponseHeaders } from 'axios'
import { GREETING_REQUEST_TIMEOUT_SECONDS } from '../constants/llmWait'
import { estadoDeError, formatApiError } from '../utils/apiError'
import apiClient from './client'

/**
 * El saludo no llegó: su stream terminó sin el evento del saludo, o con uno de
 * error. Las pantallas lo tratan como cualquier fallo del saludo: terminan la
 * espera y avisan (cambio `saludo-con-latido`).
 */
export class SaludoSinRespuesta extends Error {
  /**
   * El aviso que mandó el servidor con el fallo (`{"error": "…"}`), o `null`:
   * entonces cada pantalla da el suyo. Desde la tercera revisión de código
   * (2026-10-18), el servidor lo manda cuando el motor activo no está
   * configurado, porque ahí «escríbele un mensaje» sería falso: el mensaje
   * fallaría igual.
   */
  readonly aviso: string | null

  constructor(aviso: string | null = null) {
    super('El saludo no llegó: su stream terminó sin el saludo.')
    this.name = 'SaludoSinRespuesta'
    this.aviso = aviso
  }
}

/**
 * Lo que dice una pantalla cuando el saludo falla: con un 429 (R-4), cuánto
 * esperar; si el servidor mandó su aviso con el fallo, ese; si no, `porDefecto`,
 * el de la pantalla («Mabel no pudo iniciar el saludo…»).
 */
export function avisoDelSaludoFallido(error: unknown, porDefecto: string): string {
  if (estadoDeError(error) === 429) return formatApiError(error, porDefecto)
  if (error instanceof SaludoSinRespuesta && error.aviso) return error.aviso
  return porDefecto
}

/**
 * El saludo del cuerpo de `POST /sessions/{id}/greeting`.
 *
 * Desde el cambio `saludo-con-latido`, la respuesta es un stream de eventos: un
 * latido (`: keepalive`) cada 15 s mientras el modelo no responde, para que el
 * proxy no corte la espera de un arranque en frío, y un solo evento `data:` con
 * `{"greeting": …}`. Devuelve `greeting`: el saludo, o `null` si no hay saludo
 * que dar. Sin ese evento, o con uno de error, lanza `SaludoSinRespuesta`; si el
 * proveedor falló, el evento es `{"error": …}`, y su aviso viaja en el error.
 */
export function leerSaludoDelFlujo(cuerpo: unknown): unknown {
  let evento: unknown = null
  if (typeof cuerpo === 'string') {
    for (const linea of cuerpo.split('\n')) {
      if (!linea.startsWith('data: ')) continue
      try {
        evento = JSON.parse(linea.slice(6))
      } catch {
        // Una línea que no es JSON no es el evento del saludo.
      }
    }
  }
  if (typeof evento !== 'object' || evento === null || !('greeting' in evento)) {
    const aviso = (evento as { error?: unknown } | null)?.error
    throw new SaludoSinRespuesta(typeof aviso === 'string' && aviso.trim() ? aviso : null)
  }
  return (evento as { greeting: unknown }).greeting
}

/**
 * El cuerpo de la respuesta del saludo, antes de que lo vea nadie.
 *
 * El 200 es un stream de eventos y se queda como texto (`leerSaludoDelFlujo`).
 * Cualquier otra respuesta —el 404, el 403 o el 429— llega en JSON y se
 * descodifica: así el interceptor ve el `consent_status` de un 403 y
 * `formatApiError` lee el `detail` de un 429, como en el resto de la aplicación.
 */
function cuerpoDelSaludo(datos: unknown, cabeceras?: AxiosResponseHeaders): unknown {
  if (typeof datos !== 'string') return datos
  const tipo = String(cabeceras?.get('content-type') ?? '')
  if (!tipo.includes('json')) return datos
  try {
    return JSON.parse(datos)
  } catch {
    return datos
  }
}

/**
 * Pide el saludo de una conversación y devuelve `greeting`: el saludo, o `null`.
 *
 * Con axios, como el resto de la aplicación, y no con `fetch` como los
 * mensajes: no hace falta leer a trozos un solo evento, y así los errores pasan
 * por el interceptor (el 401 y el 403 de consentimiento). El cuerpo llega
 * entero al terminar el stream; los latidos ya hicieron su trabajo por el
 * camino, que es mantener viva la conexión.
 *
 * Con tope propio (`GREETING_REQUEST_TIMEOUT_SECONDS`): colgada, dejaba el cuadro
 * deshabilitado sin salida. Al vencer rechaza como cualquier fallo del saludo, y
 * la pantalla termina la espera y avisa.
 */
export async function pedirSaludo(
  sessionId: string,
  opts?: { voiceMode?: boolean },
): Promise<unknown> {
  const res = await apiClient.post(
    `/sessions/${sessionId}/greeting${opts?.voiceMode ? '?voice_mode=true' : ''}`,
    undefined,
    {
      responseType: 'text',
      transformResponse: [cuerpoDelSaludo],
      timeout: GREETING_REQUEST_TIMEOUT_SECONDS * 1000,
    },
  )
  return leerSaludoDelFlujo(res.data)
}
