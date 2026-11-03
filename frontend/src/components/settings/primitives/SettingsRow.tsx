import type { ReactNode } from 'react'
import './settings.css'

interface SettingsRowProps {
  etiqueta: ReactNode
  /** Una frase. Sin repetir la etiqueta ni usar jerga. */
  ayuda?: ReactNode
  /** A la derecha: un `Interruptor`, un botón de fila, un enlace. */
  control?: ReactNode
  /** Debajo del texto, a todo el ancho: un campo con su botón. */
  debajo?: ReactNode
  /** Depende de la fila anterior: sangría y línea a la izquierda. */
  anidada?: boolean
}

/** Una fila de Ajustes: texto a la izquierda, control a la derecha. */
export default function SettingsRow({
  etiqueta,
  ayuda,
  control,
  debajo,
  anidada = false,
}: SettingsRowProps) {
  return (
    <div className={`ajustes-fila${anidada ? ' ajustes-fila--anidada' : ''}`}>
      <div className="ajustes-fila-cabeza">
        <div className="ajustes-fila-texto">
          <div className="ajustes-fila-etiqueta">{etiqueta}</div>
          {ayuda && <div className="ajustes-fila-ayuda">{ayuda}</div>}
        </div>
        {control && <div className="ajustes-fila-control">{control}</div>}
      </div>
      {debajo && <div className="ajustes-fila-debajo">{debajo}</div>}
    </div>
  )
}
