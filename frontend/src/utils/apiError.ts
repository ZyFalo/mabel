/**
 * formatApiError — coerce an Axios-style error into a human-readable
 * toast message.
 *
 * The motivating bug: FastAPI returns 422 (Pydantic validation) with
 * `detail` as a LIST of `{type, loc, msg, input, ...}` objects, not a
 * string. The default frontend pattern `error.response?.data?.detail
 * ?? fallback` then passes the array to a `<p>{message}</p>` render
 * which React turns into `[object Object]` (or crashes with "Objects
 * are not valid as a React child" depending on the toast component).
 *
 * Shapes this helper handles:
 *   - HTTP 4xx with string detail   → return the string.
 *   - HTTP 422 with array of errors → join `msg` fields with "; ".
 *   - HTTP 5xx without detail       → fallback.
 *   - Network error                 → fallback.
 *   - Anything weird                → fallback.
 *
 * Use this everywhere you currently do `error.response?.data?.detail`
 * before piping to a toast, alert, or any React text node.
 */
/**
 * Pydantic antepone «Value error, » a todo `ValueError` lanzado en un
 * validador, y FastAPI lo devuelve así en el `msg` de cada error 422. El
 * estudiante leía «Value error, La contraseña debe tener al menos 8
 * caracteres». Se quita aquí y no en el servidor: este es el único sitio por
 * donde esos mensajes llegan a una pantalla, y quitarlo allí exigiría un
 * manejador propio para los 422 de todas las rutas.
 *
 * Solo el prefijo exacto y solo al principio: el mismo texto en medio de una
 * frase no se toca.
 */
const PREFIJO_DEL_VALIDADOR = 'Value error, '

function sinPrefijoDelValidador(msg: string): string {
  return msg.startsWith(PREFIJO_DEL_VALIDADOR) ? msg.slice(PREFIJO_DEL_VALIDADOR.length) : msg
}

export function formatApiError(err: unknown, fallback: string): string {
  const detail = (err as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail

  if (detail == null) return fallback

  if (typeof detail === 'string') return detail

  if (Array.isArray(detail)) {
    const parts = detail
      .map((entry) => {
        if (typeof entry === 'string') return entry
        if (entry && typeof entry === 'object') {
          // FastAPI 422 entry: prefer `msg`, fall back to JSON.
          const msg = (entry as { msg?: unknown }).msg
          if (typeof msg === 'string' && msg.length > 0) return sinPrefijoDelValidador(msg)
          try {
            return JSON.stringify(entry)
          } catch {
            return ''
          }
        }
        return ''
      })
      .filter((s) => s.length > 0)
    return parts.length > 0 ? parts.join('; ') : fallback
  }

  // Unknown shape (object with no `msg`, etc.). Fall back rather than
  // serializing because the user-facing message should not leak random
  // internal field names.
  return fallback
}

/**
 * El código HTTP de un error de axios, o `undefined` si no hubo respuesta.
 *
 * Hay unas quince copias de `(err as { response?: { status?: number } })
 * ?.response?.status` repartidas por las páginas. El código nuevo usa esto;
 * las copias viejas se irán cambiando cuando se toquen.
 */
export function estadoDeError(err: unknown): number | undefined {
  return (err as { response?: { status?: number } })?.response?.status
}

/**
 * Si la petición no llegó al servidor porque no hay red: sin conexión, el
 * nombre que no resuelve, la conexión rechazada (axios lo marca `ERR_NETWORK`,
 * y no hay respuesta). No cuenta un plazo agotado (`ECONNABORTED`), que pudo
 * deberse a lo que hacía el servidor con la petición.
 */
export function esFalloDeRed(err: unknown): boolean {
  const e = err as { response?: unknown; code?: unknown } | null | undefined
  return !!e && e.response === undefined && e.code === 'ERR_NETWORK'
}

/**
 * Si el servidor no dio una respuesta que decida: la petición no llegó (sin
 * red), se agotó su tope, el servidor falló (un 5xx, por ejemplo en un
 * despliegue) o el 4xx no viene de la API, sino de lo que hay delante (el reto
 * de Cloudflare, un 408 o un 429 de un proxy, que no traen el `detail` en JSON
 * de FastAPI). Un 4xx de la API sí es una respuesta: una cuenta deshabilitada,
 * una sesión que ya no vale (2026-12-07).
 */
export function sinRespuestaDelServidor(err: unknown): boolean {
  const e = err as
    | { response?: { status?: unknown; data?: unknown }; code?: unknown }
    | null
    | undefined
  if (!e) return false
  if (e.response === undefined) {
    return e.code === 'ERR_NETWORK' || e.code === 'ECONNABORTED' || e.code === 'ETIMEDOUT'
  }
  const { status, data } = e.response
  if (typeof status !== 'number') return false
  if (status >= 500) return true
  const deLaApi = typeof data === 'object' && data !== null && 'detail' in data
  return status >= 400 && !deLaApi
}
