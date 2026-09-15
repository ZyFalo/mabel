import type { ReactNode } from 'react'
import './settings.css'

interface SecondaryButtonProps {
  children: ReactNode
  onClick?: () => void
  icon?: ReactNode
  disabled?: boolean
  /** `peligro` solo en la zona de peligro. */
  tono?: 'normal' | 'peligro'
}

/**
 * SecondaryButton — outline variant in info-600.
 *
 * - White bg, info-600 border + text, radius 10
 * - Padding 9px 16px, font-size 13 weight 600
 */
export default function SecondaryButton({
  children,
  onClick,
  icon,
  disabled,
  tono = 'normal',
}: SecondaryButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`ajustes-boton${tono === 'peligro' ? ' ajustes-boton--peligro' : ''}`}
    >
      {icon}
      {children}
    </button>
  )
}
