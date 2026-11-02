/**
 * La versión de la app, como la enseña el panel: «1.0.0 · d0beb8f».
 *
 * Dos partes (decisión 26 del PO, cambio `repaso-del-panel`):
 *
 * - **la versión publicada**, de `package.json`, que Vite pone al compilar
 *   (`__APP_VERSION__`). La del backend es `APP_VERSION`, y
 *   `backend/tests/test_version_de_la_app.py` exige que sean iguales;
 * - **el hash corto del commit** con el que se construyó lo que sirve
 *   producción (decisión 7.4, 2026-09-26). El `Dockerfile` se lo pasa al build
 *   como `VITE_APP_VERSION`, tomado de `RAILWAY_GIT_COMMIT_SHA`, que Railway
 *   solo da en los despliegues que dispara GitHub. En local y en el CI no hay
 *   hash, y se dice en vez de inventarlo: hasta el 2026-09-27 la fila de
 *   Configuración enseñaba siempre «0.1.0», un número que parecía una versión.
 *
 * Se enseña en Configuración → Estado del sistema y en el pie del menú del
 * panel, para los dos roles.
 */

export const VERSION_SIN_HASH = 'compilación local'

/** El hash corto del commit, o «compilación local» si el build no lo recibió. */
export function hashDeLaCompilacion(valor: string | undefined): string {
  const limpio = (valor ?? '').trim()
  if (!limpio) return VERSION_SIN_HASH
  return /^[0-9a-f]{7,40}$/i.test(limpio) ? limpio.slice(0, 7).toLowerCase() : limpio
}

/** «1.0.0 · d0beb8f», o «1.0.0 · compilación local». */
export function versionDeLaApp(
  valor: string | undefined,
  version: string = __APP_VERSION__,
): string {
  return `${version} · ${hashDeLaCompilacion(valor)}`
}
