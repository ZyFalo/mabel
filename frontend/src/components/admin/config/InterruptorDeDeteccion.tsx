import type { RefObject } from 'react'
import SaveButton from './SaveButton'

/** El interruptor general de la detección de riesgo y el filtro de respuestas. */
export default function InterruptorDeDeteccion({
  enabled,
  studyLock,
  lockedClass,
  interruptorRef,
  onAlternar,
  onGuardar,
  guardando,
  sucio,
}: {
  enabled: boolean
  studyLock: boolean
  lockedClass: string
  /** Adónde vuelve el foco al cerrar el diálogo de apagado. */
  interruptorRef: RefObject<HTMLButtonElement | null>
  onAlternar: () => void
  onGuardar: () => void
  guardando: boolean
  sucio: boolean
}) {
  return (
    <div
      className={[
        'flex items-center justify-between gap-4 border-b border-gray-100 pb-5',
        lockedClass,
      ].join(' ')}
      aria-disabled={studyLock}
    >
      <div className="max-w-[560px]">
        <p className="text-sm font-semibold text-text-primary">
          Detección de riesgo y filtro de respuestas
        </p>
        <p className="text-[12px] text-text-primary/60 mt-0.5">
          Activo, Mabel analiza cada mensaje del estudiante y cada respuesta, abre el panel SOS al
          superar el umbral y registra un evento de seguridad. Al desactivarlo se apaga el análisis
          completo: no se detecta riesgo, no se abre el panel de ayuda y{' '}
          <span className="font-semibold" style={{ color: 'var(--danger-700)' }}>
            no queda registro de lo ocurrido
          </span>
          .
        </p>
      </div>
      <div className="flex items-center gap-3 shrink-0">
        <button
          ref={interruptorRef}
          type="button"
          onClick={onAlternar}
          role="switch"
          aria-checked={enabled}
          // Este apaga la detección de riesgo entera. Que se anuncie
          // como «interruptor» a secas es justo lo que no puede pasar.
          aria-label="Detección de riesgo y filtro de respuestas"
          disabled={studyLock}
          // Apagado NO es un estado neutro: el riel va en rojo de
          // peligro, no en el gris de "opción inactiva".
          className={[
            'relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-primary/30',
            enabled ? 'bg-success' : '',
            studyLock ? 'cursor-not-allowed' : '',
          ].join(' ')}
          style={enabled ? undefined : { background: 'var(--danger-600)' }}
        >
          <span
            className={[
              'inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform',
              enabled ? 'translate-x-5' : 'translate-x-0.5',
            ].join(' ')}
          />
        </button>
        <SaveButton onClick={onGuardar} loading={guardando} disabled={!sucio} label="Aplicar" />
      </div>
    </div>
  )
}
