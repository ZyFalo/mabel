import openapi from '../generado/openapi.json?raw'

/**
 * Si una llamada del cliente existe en el contrato que publica el servidor.
 *
 * Las funciones de `src/api/` escriben a mano la ruta que piden, y una errata (un `s` de más,
 * un `/hide` por `/hidden`) solo se vería al usar la pantalla. El contrato
 * (`generado/openapi.json`) enumera las rutas y los métodos que el servidor atiende; esto
 * comprueba que la que sale de cada función es una de ellas, con `{session_id}` y demás
 * parámetros leídos como un segmento cualquiera.
 */
interface Contrato {
  paths: Record<string, Record<string, unknown>>
}

const RUTAS: { metodo: string; patron: RegExp }[] = Object.entries(
  (JSON.parse(openapi) as Contrato).paths,
).flatMap(([ruta, metodos]) =>
  Object.keys(metodos).map((metodo) => ({
    metodo,
    // `/api/v1/sessions/{session_id}/hide` → ^/sessions/[^/]+/hide$
    patron: new RegExp(
      '^' +
        ruta
          .replace(/^\/api\/v1/, '')
          .replace(/[.*+?^$()|[\]\\]/g, '\\$&')
          .replace(/\{[^}]+\}/g, '[^/]+') +
        '$',
    ),
  })),
)

/** `ruta` es la que se le pasa al `apiClient` (sin `/api/v1` ni la consulta). */
export function rutaEstaEnElContrato(metodo: string, ruta: string): boolean {
  const sinConsulta = ruta.split('?')[0]
  return RUTAS.some((r) => r.metodo === metodo && r.patron.test(sinConsulta))
}
