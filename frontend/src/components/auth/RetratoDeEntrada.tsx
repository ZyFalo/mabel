import MabelPortrait from '../voice/MabelPortrait'

/**
 * Mabel en la entrada (P08b, pedida por el PO el 2026-10-17).
 *
 * Toda la aplicación tiene a Mabel a lápiz; la entrada, que es lo primero que
 * ve cada estudiante, solo tenía el escudo. Se queda el rojo UMB (el PO
 * descartó pasar la entrada a papel, la P08 original) y se suma Mabel:
 *
 * - `LaminaDeMabel`, en escritorio: una hoja del cuaderno con Mabel de cuerpo
 *   entero y su nombre al pie, prendida con una cinta al panel rojo, encima
 *   del lema;
 * - `CirculoDeMabel`, en el móvil: su cara en un círculo que asoma por el
 *   borde de la franja roja, centrado;
 * - `RetratoDeBienvenida`, en escritorio: la misma cara, centrada encima del
 *   título en la portada, «Iniciar sesión» y «Recuperar contraseña».
 *
 * Las dos son decorativas (`aria-hidden`): el nombre ya está en el texto, y un
 * lector de pantalla no tiene nada que anunciar. Usan las mismas capas que
 * `LayeredMabelAvatar` y `MabelPortrait` (`public/avatar/capasAvatar`), en
 * reposo y sin animación: un PNG sería una segunda Mabel que se desincroniza.
 * Las capas se piden con prioridad baja, para no competir con el formulario,
 * y quedan en la caché para cuando el estudiante llegue a Inicio, que las
 * vuelve a usar. Dónde se pintan, y cuándo no caben, lo dice `index.css`
 * (bloque «La entrada con Mabel»).
 */

const BASE = '/avatar/capasAvatar'

// Mabel en reposo, con la sonrisa suave. Mismo orden de apilado que
// `LayeredMabelAvatar`.
const CUERPO = [
  'Bata/bata',
  'Cara/cara',
  'Ojos/ojoIzqSinIris',
  'Ojos/ojoDerSinIris',
  'Ojos/irisIzq',
  'Ojos/irisDer',
  'Cejas/cejaIzq',
  'Cejas/cejaDer',
  'Pelo/pelo',
  'Nariz/nariz',
  'Boca/SonrisaBase',
] as const

export function LaminaDeMabel() {
  return (
    <div className="entrada-lamina" aria-hidden="true">
      <span className="entrada-lamina__cinta" />
      <span className="entrada-lamina__figura">
        {CUERPO.map((capa) => (
          <img
            key={capa}
            src={`${BASE}/${capa}.svg`}
            alt=""
            draggable={false}
            decoding="async"
            fetchPriority="low"
            // En el móvil la lámina no se pinta, y sin `lazy` el navegador
            // descargaría igual sus once capas.
            loading="lazy"
          />
        ))}
      </span>
      <span className="entrada-lamina__pie font-display">Mabel</span>
    </div>
  )
}

export function CirculoDeMabel() {
  return (
    <span className="entrada-circulo" aria-hidden="true">
      <MabelPortrait size={80} />
    </span>
  )
}

/**
 * Su cara, centrada encima del título de la columna blanca, en escritorio y en
 * el portátil (2026-10-18, petición del PO). La usan la portada, «Iniciar
 * sesión» y «Recuperar contraseña», las pantallas donde cabe sin empujar la
 * acción principal fuera de la pantalla a 1366 × 768. Decorativa, como las
 * otras dos: el nombre ya está en el texto.
 */
export function RetratoDeBienvenida() {
  return (
    <span className="entrada-bienvenida" aria-hidden="true">
      <MabelPortrait size={88} />
    </span>
  )
}
