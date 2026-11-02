import './MabelPortrait.css'

/**
 * MabelPortrait — la cara de Mabel en 32 px (o el tamaño que se pida).
 *
 * Una sola identidad visual en toda la app: el mismo personaje por capas
 * SVG que `LayeredMabelAvatar` pinta en grande, recortado a la cabeza y
 * en un círculo. Reutiliza exactamente los mismos archivos de
 * `/avatar/capasAvatar`, así que el navegador los sirve de caché cuando
 * el panel lateral ya los descargó (y viceversa).
 *
 * `speaking` enciende el halo rojo que respira — el único gesto animado
 * del hilo de conversación.
 *
 * Decorativo: el nombre «Mabel» ya va en texto donde hace falta, por eso
 * `aria-hidden`.
 */
const BASE = '/avatar/capasAvatar'

// Solo la cabeza: sin bata. Mismo orden de apilado que LayeredMabelAvatar.
const HEAD_LAYERS = [
  'Cara/cara',
  'Ojos/ojoIzq',
  'Ojos/ojoDer',
  'Cejas/cejaIzq',
  'Cejas/cejaDer',
  'Pelo/pelo',
  'Nariz/nariz',
  'Boca/boca',
] as const

interface Props {
  size?: number
  speaking?: boolean
  className?: string
}

export default function MabelPortrait({ size = 32, speaking = false, className = '' }: Props) {
  return (
    <span
      className={`mabel-portrait${speaking ? ' mabel-portrait--speaking' : ''}${className ? ` ${className}` : ''}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <span className="mabel-portrait__stage">
        {HEAD_LAYERS.map((layer) => (
          // `lazy`: en la entrada el círculo solo se pinta en el móvil, y en
          // escritorio el navegador descargaría igual sus capas.
          <img key={layer} src={`${BASE}/${layer}.svg`} alt="" draggable={false} loading="lazy" />
        ))}
      </span>
    </span>
  )
}
