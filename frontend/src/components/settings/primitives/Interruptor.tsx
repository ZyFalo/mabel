import './settings.css'

interface InterruptorProps {
  checked: boolean
  onChange: (next: boolean) => void
  /** Nombre accesible: lo que se oye al llegar con teclado o lector. */
  etiqueta: string
  disabled?: boolean
}

/**
 * Solo el interruptor, sin fila alrededor.
 *
 * `Toggle` traía su propia fila —relleno y borde incluidos—, así que no se
 * podía colocar dentro de una fila común sin duplicar separadores. Este es
 * la pieza suelta; `Toggle` la usa por dentro y `SettingsRow` la recibe como
 * control. Foco visible con teclado, que el anterior no tenía.
 */
export default function Interruptor({
  checked,
  onChange,
  etiqueta,
  disabled = false,
}: InterruptorProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={etiqueta}
      disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}
      className="interruptor"
    >
      <span aria-hidden="true" className="interruptor-perilla" />
    </button>
  )
}
