/**
 * Carga diferida de un trozo del panel que se recupera sola tras un despliegue.
 *
 * El panel llega en trozos aparte (`React.lazy`, E-3a), con el hash de cada
 * build en el nombre y fuera del precache. Tras un despliegue, una pestaña
 * abierta desde antes sigue pidiendo los trozos viejos: el servidor ya no los
 * tiene (404), la importación falla y `React.lazy` recuerda el fallo, así que
 * la página no abría hasta recargar a mano (validación de
 * `flujo-del-estudiante`, C8). Antes, con el panel en el trozo de entrada, esa
 * pestaña seguía navegando.
 *
 * Qué hace si falla la importación de un trozo:
 *
 * 1. Solo si es un fallo de CARGA (el navegador no pudo traer el trozo). Un
 *    error al ejecutar su código va directo a la barrera de errores: recargar
 *    no lo arreglaría.
 * 2. Pide al service worker la versión nueva y espera a que tome el control,
 *    como mucho `ESPERA_DEL_SW_MS`, y entonces recarga. Sin esto la recarga la
 *    atendía el service worker viejo con el `index.html` de su precache, el
 *    trozo viejo volvía a dar 404 y se acababa en la barrera (segunda
 *    validación, C1). Sin service worker, recarga directamente.
 * 3. Una vez por trozo y por minuto. La guarda vive en `sessionStorage` (de
 *    esta pestaña) con el nombre del trozo: si ESE trozo vuelve a fallar justo
 *    después de recargar —sin red, o el servidor caído—, el error llega a la
 *    barrera, que ofrece recargar a mano. Solo la borra ese mismo trozo al
 *    cargar bien. Cuando la borraba cualquiera, el marco del panel
 *    (`AdminLayout`, que siempre carga antes que su página) la borraba en cada
 *    recarga y una página que seguía fallando recargaba en bucle (segunda
 *    validación, P1). Sin almacenamiento no hay guarda, y entonces tampoco se
 *    recarga sola.
 */

const CLAVE = 'mabel_recarga_por_trozo'
const VENTANA_MS = 60_000
/** Lo que se espera a que el service worker nuevo tome el control antes de recargar. */
export const ESPERA_DEL_SW_MS = 4_000

/**
 * Los mensajes con que los navegadores cuentan que no pudieron traer un trozo:
 * Chrome y Edge («Failed to fetch dynamically imported module»), Firefox
 * («error loading dynamically imported module»), Safari («Importing a module
 * script failed») y el precargador de Vite («Unable to preload CSS…»).
 */
const FALLO_DE_CARGA =
  /dynamically imported module|Importing a module script failed|Unable to preload|Loading (CSS )?chunk/i

export function esFalloDeCarga(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  return error.name === 'ChunkLoadError' || FALLO_DE_CARGA.test(error.message)
}

export function conRecargaSiFaltaElTrozo<T>(
  nombre: string,
  importar: () => Promise<T>,
): () => Promise<T> {
  return () =>
    importar().then(
      (modulo) => {
        olvidarLaRecarga(nombre)
        return modulo
      },
      (error: unknown) => {
        if (!esFalloDeCarga(error) || !apuntarLaRecarga(nombre)) throw error
        void recargarConElBuildNuevo()
        // La página se está recargando: que el `Suspense` siga esperando.
        return new Promise<T>(() => undefined)
      },
    )
}

/** Las guardas vivas, por trozo. Lanza si no hay almacenamiento. */
function leerGuardas(): Record<string, number> {
  const crudo = sessionStorage.getItem(CLAVE)
  if (!crudo) return {}
  try {
    const guardas: unknown = JSON.parse(crudo)
    return guardas && typeof guardas === 'object' ? (guardas as Record<string, number>) : {}
  } catch {
    return {}
  }
}

function apuntarLaRecarga(nombre: string): boolean {
  try {
    const guardas = leerGuardas()
    const anterior = guardas[nombre]
    if (anterior && Date.now() - anterior < VENTANA_MS) return false
    guardas[nombre] = Date.now()
    sessionStorage.setItem(CLAVE, JSON.stringify(guardas))
    return true
  } catch {
    return false
  }
}

function olvidarLaRecarga(nombre: string) {
  try {
    const guardas = leerGuardas()
    if (!(nombre in guardas)) return
    delete guardas[nombre]
    if (Object.keys(guardas).length === 0) sessionStorage.removeItem(CLAVE)
    else sessionStorage.setItem(CLAVE, JSON.stringify(guardas))
  } catch {
    // Sin almacenamiento no había guarda que borrar.
  }
}

async function recargarConElBuildNuevo(): Promise<void> {
  const sw = typeof navigator === 'undefined' ? undefined : navigator.serviceWorker
  if (sw) {
    try {
      const registro = await sw.getRegistration()
      if (registro) {
        // Se escucha antes de pedir la actualización: con `skipWaiting` y
        // `clientsClaim` (Workbox), el nuevo puede tomar el control antes de
        // que `update()` responda.
        const tomaElControl = new Promise<void>((resolver) => {
          sw.addEventListener('controllerchange', () => resolver(), { once: true })
        })
        await registro.update()
        await Promise.race([
          tomaElControl,
          new Promise<void>((resolver) => setTimeout(resolver, ESPERA_DEL_SW_MS)),
        ])
      }
    } catch {
      // Sin poder hablar con el service worker, se recarga igual.
    }
  }
  window.location.reload()
}
