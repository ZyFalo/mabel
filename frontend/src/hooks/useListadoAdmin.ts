/**
 * La máquina de «listado paginado con filtros» del panel, una sola vez.
 *
 * Estaba escrita CUATRO veces —Users.tsx:250, Reports.tsx:506,
 * AuditLogs.tsx:489, SafetyEvents.tsx:1391— con las mismas seis piezas:
 * `data`, `loading`, `errorMsg`, `page`, `pageSize` y un `fetch` con
 * `formatApiError` en el `catch`. El coste de tenerlo cuatro veces no es
 * teórico: el *debounce* del campo de texto libre solo llegó a AuditLogs, así
 * que en las otras tres cada pulsación sigue disparando una consulta.
 *
 * Tres cosas de este hook no son gusto, son requisitos que impusieron los
 * cuatro consumidores al leerlos:
 *
 * 1. **`construirParametros` lo controla quien llama.** El hook lo mete en
 *    las dependencias del efecto y nada más. AuditLogs documenta por qué
 *    (`:524-528`): al depender del objeto `filters` entero, cada pulsación le
 *    cambiaba la identidad y volvía a disparar la petición pese al retraso
 *    —se retrasaba el valor, no el disparo—. Medido: nueve teclas, diez
 *    consultas. Quien llama envuelve su `construirParametros` en un
 *    `useCallback` con las dependencias campo a campo.
 *
 * 2. **El tamaño de página puede no ser el seleccionado.** SafetyEvents pide
 *    100 en la vista por sesión para no partir la cronología de una sesión
 *    entre dos páginas, y respeta la elección del usuario en la otra vista.
 *    Por eso el tamaño no vive aquí dentro: se calcula fuera y entra por
 *    `construirParametros`.
 *
 * 3. **`error` y «vacío» son estados DISTINTOS.** Las cuatro páginas hacen
 *    `rows={data?.items ?? []}` y, tras un fallo, la tabla pinta su mensaje
 *    de vacío bajo el banner rojo: se lee «Todavía no hay ninguna cuenta
 *    registrada» cuando lo cierto es que no se pudo preguntar. Quien consuma
 *    esto debe mirar `error` ANTES que `datos`.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { leerListado } from '../api/admin/listados'
import { formatApiError } from '../utils/apiError'

export interface ListadoAdmin<T> {
  /** Lo que devolvió el servidor. `null` mientras no hay respuesta buena. */
  datos: T | null
  cargando: boolean
  /** Mensaje ya legible. Si no es `null`, NO mires `datos`: no se pudo preguntar. */
  error: string | null
  /**
   * Vuelve a pedir con los mismos parámetros. Para después de una acción.
   *
   * `silencioso` pide sin encender el indicador de carga. Es lo que hace
   * falta junto a `fusionar`: sin ello, la recarga pone `cargando` en cierto
   * en el mismo lote de React, la tabla sustituye TODAS las filas por
   * «Cargando…» y la fusión optimista nunca llega a verse —que era justo lo
   * que venía a resolver—.
   */
  recargar: (opciones?: { silencioso?: boolean }) => Promise<void>
  /**
   * Cambia lo que hay en pantalla sin esperar al servidor.
   *
   * Para la fusión optimista de una fila tras un `PATCH` que ya devolvió la
   * versión nueva: Reportes y Eventos de seguridad lo hacen, y sin esto la
   * fila recién revisada se queda con el valor viejo hasta que termina la
   * recarga —un parpadeo corto, pero justo sobre la fila que la persona
   * acaba de tocar, que es donde está mirando—.
   *
   * Se usa JUNTO a `recargar`, nunca en su lugar: esto pinta lo que el
   * servidor ya confirmó para esa fila, y la recarga trae el resto (totales,
   * orden, filas que hayan cambiado por otro lado).
   */
  fusionar: (cambio: (anterior: T) => T) => void
}

interface Opciones {
  /** Ruta relativa, sin `/api/v1`. Ej.: `/admin/users`. */
  ruta: string
  /**
   * Los parámetros de la consulta. DEBE venir envuelto en `useCallback` con
   * dependencias campo a campo — ver el punto 1 de la cabecera.
   */
  construirParametros: () => Record<string, string | number>
  /** Qué decir si falla. En español y sin jerga: lo lee personal no técnico. */
  mensajeDeError: string
  /** Con `false` no pide nada. Para listados que dependen de otra carga. */
  activo?: boolean
}

export function useListadoAdmin<T>({
  ruta,
  construirParametros,
  mensajeDeError,
  activo = true,
}: Opciones): ListadoAdmin<T> {
  const [datos, setDatos] = useState<T | null>(null)
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Qué petición es la buena.
  //
  // Sin esto, dos consultas en vuelo se pisan según el orden en que
  // respondan: escribir en el buscador y cambiar un desplegable acto seguido
  // deja dos peticiones vivas, y si la PRIMERA llega la última, su respuesta
  // sobrescribe a la fresca — la tabla enseña filas que no corresponden a los
  // filtros que se ven, sin ningún error. Peor aún cuando la que llega tarde
  // es un fallo: borraría una lista que se había cargado bien.
  //
  // El patrón ya estaba en el panel (`Metrics.tsx`, con su `let cancelled`);
  // este hook es el único sitio donde ponerlo arregla las cuatro páginas.
  const generacionRef = useRef(0)
  const montadoRef = useRef(true)
  useEffect(() => {
    montadoRef.current = true
    return () => {
      montadoRef.current = false
    }
  }, [])

  const recargar = useCallback(
    async (opciones?: { silencioso?: boolean }) => {
      if (!activo) return
      // `recargar` se pasa tal cual a `onReintentar`, así que puede llegar un
      // evento de click como primer argumento. Se comprueba el valor exacto.
      const silencioso = opciones?.silencioso === true
      const miGeneracion = ++generacionRef.current

      if (!silencioso) setCargando(true)
      setError(null)
      try {
        const listado = await leerListado<T>(ruta, construirParametros())
        if (miGeneracion !== generacionRef.current || !montadoRef.current) return
        setDatos(listado)
      } catch (err: unknown) {
        if (miGeneracion !== generacionRef.current || !montadoRef.current) return
        // `formatApiError` y no el `detail` en crudo. Las cuatro páginas
        // documentan el mismo incidente: el `detail` de un 422 de FastAPI es
        // un array de objetos, y meterlo en un nodo de texto hace que React
        // lance; como no hay ErrorBoundary, lo que se cae no es el aviso, es
        // la aplicación entera, barra lateral incluida.
        setError(formatApiError(err, mensajeDeError))
        setDatos(null)
      } finally {
        if (!silencioso && miGeneracion === generacionRef.current && montadoRef.current) {
          setCargando(false)
        }
      }
    },
    [ruta, construirParametros, mensajeDeError, activo],
  )

  useEffect(() => {
    recargar()
  }, [recargar])

  // Solo toca lo que ya hay. Con `datos` en `null` —primera carga, o un
  // error— no hay nada que fusionar y la llamada se ignora en silencio: quien
  // la hace viene de un `PATCH` que acaba de salir bien, así que la recarga
  // que lanzó en la misma línea traerá el estado bueno de todos modos.
  const fusionar = useCallback((cambio: (anterior: T) => T) => {
    setDatos((anterior) => (anterior === null ? anterior : cambio(anterior)))
  }, [])

  return { datos, cargando, error, recargar, fusionar }
}

/**
 * Un valor que llega tarde a propósito.
 *
 * Para los campos de texto libre de los filtros. Hoy solo lo tiene el campo
 * «Actor» de la bitácora (`AuditLogs.tsx:497`); el buscador de Usuarios y el
 * de tipo de evento de Eventos de seguridad siguen pidiendo por pulsación.
 *
 * Ojo a cómo se usa: lo que hay que meter en las dependencias de
 * `construirParametros` es el valor RETRASADO, no el inmediato. Poner el
 * inmediato deja el retraso decorativo — es el fallo que AuditLogs midió.
 */
export function useValorRetrasado<T>(valor: T, milisegundos = 350): T {
  const [retrasado, setRetrasado] = useState(valor)

  useEffect(() => {
    const t = window.setTimeout(() => setRetrasado(valor), milisegundos)
    return () => window.clearTimeout(t)
  }, [valor, milisegundos])

  return retrasado
}

export default useListadoAdmin
