import type { CSSProperties } from 'react'
import { INSTITUCION, textoAlternativoDelEscudo } from '../../constants/institucion'

interface EscudoDeLaInstitucionProps {
  /** Width and height in px. The PNG keeps aspect ratio via objectFit. */
  size?: number
  /**
   * Which of the institution's two shield images to draw
   * (`INSTITUCION.escudo` in `constants/institucion.ts`).
   *  - `color` (default): the full-colour shield. Designed for light-coloured
   *    parent backgrounds (white cards, ink-50 surfaces, the sidebar).
   *  - `blanco`: the white silhouette. Only needed where the parent
   *    background is the brand colour — AuthShell's gradient panel and its
   *    mobile header strip.
   */
  variant?: keyof typeof INSTITUCION.escudo
  /** Extra style overrides on the image. */
  style?: CSSProperties
  /** ARIA label; set to '' to mark decorative. Defaults to «Escudo <nombre largo>». */
  alt?: string
}

/**
 * The institution's shield. Rendered as a bare image with no circular
 * wrapper, no background, no border. Mabel's institutional identity comes
 * from the shield silhouette itself; we don't decorate it with a coloured
 * disc anymore.
 *
 * Which images, and what the university is called, come from
 * `INSTITUCION` (`constants/institucion.ts`): this component names no
 * university, so adapting the platform means replacing the two PNGs in
 * `public/brand/` (or pointing `escudo` at others), not editing this file.
 * Before 2026-11-02 it was `UmbAvatar` and wrote the paths and the name itself.
 *
 * Trade-off: at sizes below ~28px the wordmark under the silhouette
 * becomes illegible. Only the head profile remains recognisable. This is
 * accepted per the brand decision to use the shield as Mabel's avatar.
 */
export default function EscudoDeLaInstitucion({
  size = 40,
  variant = 'color',
  style,
  alt = textoAlternativoDelEscudo(),
}: EscudoDeLaInstitucionProps) {
  return (
    <img
      src={INSTITUCION.escudo[variant]}
      alt={alt}
      width={size}
      height={size}
      style={{
        objectFit: 'contain',
        display: 'block',
        flexShrink: 0,
        ...style,
      }}
    />
  )
}
