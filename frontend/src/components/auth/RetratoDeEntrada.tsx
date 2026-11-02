/**
 * Mabel en la entrada (P08b, pedida por el PO el 2026-10-17).
 *
 * Toda la aplicación tiene a Mabel a lápiz; la entrada, que es lo primero que
 * ve cada estudiante, solo tenía el escudo. Se queda el rojo UMB (el PO
 * descartó pasar la entrada a papel, la P08 original) y se suma Mabel en
 * escritorio: `LaminaDeMabel`, prendida con una cinta al panel rojo, encima del
 * lema. Desde el 2026-11-02 es una polaroid (petición del PO): marco blanco con
 * el borde de abajo más ancho, la foto en su ventana de papel fotográfico y el
 * nombre escrito en ese borde.
 *
 * Hubo también su cara en un círculo, en la franja del móvil y encima del
 * título; el PO la retiró de todas las pantallas el 2026-11-02 (decisión 79), y
 * en su sitio va el escudo (`EscudoDeBienvenida`).
 *
 * Es decorativa (`aria-hidden`): el nombre ya está en el texto. Usa las mismas
 * capas que `LayeredMabelAvatar` (`public/avatar/capasAvatar`), en reposo y sin
 * animación: un PNG sería una segunda Mabel que se desincroniza. Las capas se
 * piden con prioridad baja, para no competir con el formulario, y quedan en la
 * caché para cuando el estudiante llegue a Inicio. Dónde se pinta, y cuándo no
 * cabe, lo dice `index.css` (bloque «La entrada con Mabel»).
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
      <span className="entrada-lamina__foto">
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
      </span>
      <span className="entrada-lamina__pie font-display">Mabel</span>
    </div>
  )
}
