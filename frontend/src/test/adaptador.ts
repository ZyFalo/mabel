import { AxiosError, type AxiosAdapter } from 'axios'

/**
 * Un adaptador de axios que responde `status` sin red.
 *
 * Es lo que deja probar el cliente DE VERDAD, con su interceptor, en vez de
 * sustituirlo entero: la petición sale por axios y vuelve por donde volvería
 * la del servidor. Rechaza él mismo lo que no es 2xx, como los adaptadores de
 * serie: axios no valida el estado fuera de ellos, y un adaptador que
 * resolviera un 401 lo daría por bueno sin pasar por el interceptor de errores.
 */
export function responde(status: number, detail: unknown): AxiosAdapter {
  return async (config) => {
    const response = { data: { detail }, status, statusText: '', headers: {}, config }
    if (status >= 200 && status < 300) return response
    throw new AxiosError(
      `Request failed with status code ${status}`,
      AxiosError.ERR_BAD_REQUEST,
      config,
      null,
      response,
    )
  }
}

/**
 * Como `responde`, pero con el cuerpo crudo y su tipo, como llega del navegador.
 *
 * Para las peticiones que descodifican su propio cuerpo, como el saludo, que es
 * un stream de eventos: así pasan por su `transformResponse` de verdad.
 */
export function respondeCrudo(status: number, cuerpo: string, tipo: string): AxiosAdapter {
  return async (config) => {
    const response = {
      data: cuerpo,
      status,
      statusText: '',
      headers: { 'content-type': tipo },
      config,
    }
    if (status >= 200 && status < 300) return response
    throw new AxiosError(
      `Request failed with status code ${status}`,
      AxiosError.ERR_BAD_REQUEST,
      config,
      null,
      response,
    )
  }
}
