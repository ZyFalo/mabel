import { SEVERITY_LABELS } from '../../../utils/severity'
import SaveButton from './SaveButton'

/** El umbral de severidad a partir del cual se abre el panel SOS. */
export default function UmbralDeSeveridad({
  threshold,
  studyLock,
  lockedClass,
  onCambiar,
  onGuardar,
  guardando,
  sucio,
}: {
  threshold: number
  studyLock: boolean
  lockedClass: string
  onCambiar: (valor: number) => void
  onGuardar: () => void
  guardando: boolean
  sucio: boolean
}) {
  return (
    <div
      className={['border-b border-gray-100 pb-5', lockedClass].join(' ')}
      aria-disabled={studyLock}
    >
      <div className="flex items-baseline justify-between mb-3">
        <div>
          <p className="text-sm font-semibold text-text-primary">
            Umbral de severidad para activar SOS
          </p>
          <p className="text-[12px] text-text-primary/60 mt-0.5">
            Eventos con severidad mayor o igual a este valor disparan derivación SOS automática.
          </p>
        </div>
        <span className="text-3xl font-semibold tabular-nums text-primary leading-none">
          {threshold}
        </span>
      </div>
      <input
        type="range"
        min={1}
        max={5}
        step={1}
        value={threshold}
        onChange={(e) => onCambiar(Number(e.target.value))}
        disabled={studyLock}
        className={['w-full accent-primary', studyLock ? 'cursor-not-allowed' : ''].join(' ')}
        aria-label="Umbral de severidad"
      />
      <div className="flex items-center justify-between text-[11px] text-ink-500 mt-1 tabular-nums">
        <span>1 — {SEVERITY_LABELS[1].toLowerCase()}</span>
        <span>2 — {SEVERITY_LABELS[2].toLowerCase()}</span>
        <span>3 — {SEVERITY_LABELS[3].toLowerCase()}</span>
        <span>4 — {SEVERITY_LABELS[4].toLowerCase()}</span>
        <span>5 — {SEVERITY_LABELS[5].toLowerCase()}</span>
      </div>
      <div className="flex items-center justify-end mt-4">
        <SaveButton
          onClick={onGuardar}
          loading={guardando}
          disabled={!sucio}
          label="Aplicar umbral"
        />
      </div>
    </div>
  )
}
