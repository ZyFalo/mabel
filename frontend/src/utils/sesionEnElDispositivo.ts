/**
 * Lo que el navegador guarda de una sesión, y cuándo se borra.
 *
 * Un dispositivo se comparte —el equipo de la sala de cómputo, el celular de
 * un familiar— y lo que se queda en él pasa de una persona a la siguiente. De
 * una sesión quedan dos cosas con contenido de la persona, y este módulo es
 * el único que las toca:
 *
 * 1. **El historial en la caché del service worker.** `vite.config.js` guarda
 *    `GET /api/v1/sessions*` con `NetworkFirst`: si la red no responde en
 *    cinco segundos, Workbox sirve lo que tiene, y la caché casa por URL, que
 *    es la misma para todas las cuentas. En un navegador compartido, con la
 *    red lenta, quien entra después podría ver los títulos y los mensajes de
 *    quien salió. Se borra al entrar, al salir, al recibir un 401, al borrar
 *    la cuenta y al suprimir el historial (`openspec/changes/sesion-y-
 *    cabeceras`, D7).
 *
 * 2. **El borrador del chat.** Cuando la sesión caduca mientras la persona
 *    escribe, el texto se guarda para devolvérselo al volver a entrar. Tiene
 *    que sobrevivir a la salida —el aviso de sesión caducada pasa por
 *    `logout()` antes de volver a entrar—, así que no se borra al salir. Se
 *    guarda con el id de su cuenta, `login()` lo borra si es de otra y el chat
 *    solo se lo devuelve a su dueña.
 *
 * Los metadatos de caducidad de Workbox (una base IndexedDB con URL y fecha,
 * sin contenido) no se tocan: borrar esa base descaducaría las demás cachés.
 *
 * Nada de aquí lanza: es limpieza, y una limpieza que rompe la entrada o la
 * salida dejaría a la persona dentro de una sesión que quiso cerrar.
 */

/**
 * Las cachés de Workbox que guardan respuestas de `/api/`. Cada `cacheName` de
 * una regla de `runtimeCaching` que case una ruta de la API tiene que estar
 * aquí; `stores/__pruebas__/sesion-en-el-dispositivo.test.ts` lee
 * `vite.config.js` y falla si no es así.
 */
export const CACHES_DE_LA_API: readonly string[] = ['mabel-sessions-history']

/**
 * Borra las cachés de la API del service worker. Nunca rechaza, y no hace nada
 * donde no hay `caches` (jsdom, HTTP sin contexto seguro, navegadores sin
 * service worker). Devuelve la promesa para que quien deba esperar el borrado
 * (la supresión del historial) pueda hacerlo; quien no, la ignora.
 */
export async function purgarCachesDeLaApi(): Promise<void> {
  try {
    if (typeof caches === 'undefined') return
    await Promise.allSettled(CACHES_DE_LA_API.map((nombre) => caches.delete(nombre)))
  } catch {
    /* Limpieza: si el navegador no deja, no hay nada más que hacer. */
  }
}

// ---------------------------------------------------------------------------
// La cuenta que tiene la sesión
// ---------------------------------------------------------------------------

const CLAVE_USUARIO = 'mabel_user'
const CLAVE_BORRADOR = 'mabel_draft'

/**
 * La cuenta cuya sesión se está tratando, recordada en memoria.
 *
 * Un 401 borra `mabel_user` del almacenamiento, y otro 401 que llega a la vez
 * —el envío del chat y otra petición caducan juntos— ya no lo encontraría y
 * dejaría el borrador sin dueña. Lo recuerda el primero que lo lee; `login()`
 * lo renueva y `logout()` lo suelta.
 */
let cuentaRecordada: string | null = null

/** El id de la cuenta con sesión en este dispositivo, o `null` si no hay. */
export function cuentaConSesion(): string | null {
  try {
    const crudo = localStorage.getItem(CLAVE_USUARIO)
    if (crudo) {
      const id: unknown = (JSON.parse(crudo) as { id?: unknown } | null)?.id
      if (typeof id === 'string' && id.length > 0) {
        cuentaRecordada = id
        return id
      }
    }
  } catch {
    /* Almacenamiento ilegible o bloqueado: se usa lo recordado. */
  }
  return cuentaRecordada
}

/** La sesión terminó: la cuenta recordada ya no es de nadie. */
export function soltarLaCuenta(): void {
  cuentaRecordada = null
}

// ---------------------------------------------------------------------------
// El borrador del chat
// ---------------------------------------------------------------------------

interface Borrador {
  cuenta: string
  texto: string
}

function leerBorradorCrudo(): Borrador | null {
  try {
    const crudo = localStorage.getItem(CLAVE_BORRADOR)
    if (!crudo) return null
    const valor: unknown = JSON.parse(crudo)
    if (
      typeof valor === 'object' &&
      valor !== null &&
      typeof (valor as Borrador).cuenta === 'string' &&
      typeof (valor as Borrador).texto === 'string'
    ) {
      return valor as Borrador
    }
  } catch {
    /* Un texto suelto de una versión anterior no es JSON: no tiene dueña. */
  }
  return null
}

/** Guarda lo que la cuenta estaba escribiendo cuando caducó su sesión. */
export function guardarBorrador(texto: string, cuenta: string): void {
  try {
    const borrador: Borrador = { cuenta, texto }
    localStorage.setItem(CLAVE_BORRADOR, JSON.stringify(borrador))
  } catch {
    /* Sin almacenamiento no hay borrador; la sesión caducada se atiende igual. */
  }
}

/** El borrador de esta cuenta, sin retirarlo. `null` si no hay o es de otra. */
export function leerBorrador(cuenta: string): string | null {
  const borrador = leerBorradorCrudo()
  return borrador && borrador.cuenta === cuenta && borrador.texto ? borrador.texto : null
}

/**
 * El borrador de esta cuenta, y lo retira. Uno de otra cuenta se deja donde
 * está: no es de quien pregunta, y su dueña puede volver a por él.
 */
export function recuperarBorrador(cuenta: string): string | null {
  const texto = leerBorrador(cuenta)
  if (texto !== null) borrarBorrador()
  return texto
}

/** Borra el borrador sea de quien sea. */
export function borrarBorrador(): void {
  try {
    localStorage.removeItem(CLAVE_BORRADOR)
  } catch {
    /* Ver arriba. */
  }
}

/**
 * Borra el borrador salvo que sea de esta cuenta. También el de una versión
 * anterior, guardado como texto suelto: no tiene dueña, y no se le puede dar
 * a nadie.
 */
export function borrarBorradorAjeno(cuenta: string): void {
  const borrador = leerBorradorCrudo()
  if (borrador === null || borrador.cuenta !== cuenta) borrarBorrador()
}
