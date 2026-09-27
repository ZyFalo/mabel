/**
 * Qué enseña la fila «Versión de la app» de Configuración → Estado del sistema.
 *
 * Decisión 7.4 del PO (2026-09-26, cambio `limpieza-previa`): el hash corto
 * del commit con el que se construyó lo que está sirviendo producción. El
 * `Dockerfile` se lo pasa al build de Vite como `VITE_APP_VERSION`, tomado de
 * `RAILWAY_GIT_COMMIT_SHA`, que Railway solo da en los despliegues que dispara
 * GitHub. En local y en el CI no hay hash, y la fila lo dice en vez de inventar
 * un número: hasta el 2026-09-27 enseñaba siempre «0.1.0».
 */

export const VERSION_SIN_HASH = 'compilación local'

export function versionDeLaApp(valor: string | undefined): string {
  const limpio = (valor ?? '').trim()
  if (!limpio) return VERSION_SIN_HASH
  return /^[0-9a-f]{7,40}$/i.test(limpio) ? limpio.slice(0, 7).toLowerCase() : limpio
}
