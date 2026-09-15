import { useId, type ReactNode } from 'react'
import './settings.css'

interface SettingsGroupProps {
  titulo?: string
  /** `peligro`: solo para lo irreversible. Hoy, eliminar la cuenta. */
  tono?: 'normal' | 'peligro'
  children: ReactNode
}

/**
 * Un grupo de filas con su título, dentro de un panel de Ajustes.
 *
 * Es el nivel que faltaba: los paneles pasaban del título a controles
 * sueltos. Se pinta como `<section>` nombrada por su `<h3>`, así un lector de
 * pantalla puede saltar de grupo en grupo.
 */
export default function SettingsGroup({ titulo, tono = 'normal', children }: SettingsGroupProps) {
  const id = useId()
  return (
    <section
      className={`ajustes-grupo${tono === 'peligro' ? ' ajustes-grupo--peligro' : ''}`}
      aria-labelledby={titulo ? id : undefined}
    >
      {titulo && (
        <h3 id={id} className="ajustes-grupo-titulo">
          {titulo}
        </h3>
      )}
      <div className="ajustes-grupo-tarjeta">{children}</div>
    </section>
  )
}
