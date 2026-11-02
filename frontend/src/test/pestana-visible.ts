/**
 * Ayudas para simular que la pestaña se oculta y vuelve (PER2-05, cambio
 * `rendimiento`).
 *
 * jsdom no tiene pestañas: `document.visibilityState` vale siempre lo mismo.
 * Esta ayuda lo sustituye por un valor que la prueba gobierna, y avisa con el
 * mismo evento que el navegador (`visibilitychange`), que es lo que escucha
 * `useSondeoVisible`. Se importa por su efecto: define la propiedad en el
 * `document` de ESTE archivo de pruebas (cada uno tiene el suyo).
 */

let estado: DocumentVisibilityState = 'visible'

Object.defineProperty(document, 'visibilityState', {
  configurable: true,
  get: () => estado,
})

/** La pestaña pasa a segundo plano, con su aviso. */
export function ocultarLaPestana() {
  estado = 'hidden'
  document.dispatchEvent(new Event('visibilitychange'))
}

/** La pestaña vuelve a estar a la vista, con su aviso. */
export function mostrarLaPestana() {
  estado = 'visible'
  document.dispatchEvent(new Event('visibilitychange'))
}

/** La pantalla se abre ya oculta (un enlace abierto en una pestaña de fondo): sin aviso. */
export function abrirLaPestanaOculta() {
  estado = 'hidden'
}

/** Para el `afterEach`: la siguiente prueba empieza con la pestaña a la vista. */
export function restaurarLaPestana() {
  estado = 'visible'
}
