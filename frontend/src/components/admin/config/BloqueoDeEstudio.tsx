import SaveButton from './SaveButton'

/** El interruptor «Bloqueo de configuración para estudio» y su aviso, dentro de «Detección de riesgo». */
export default function BloqueoDeEstudio({
  studyLock,
  onAlternar,
  onGuardar,
  guardando,
  sucio,
}: {
  studyLock: boolean
  onAlternar: () => void
  onGuardar: () => void
  guardando: boolean
  sucio: boolean
}) {
  return (
    <div className="border border-warning/30 bg-warning/5 rounded-md p-4">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="w-5 h-5 rounded-full bg-warning/15 text-warning flex items-center justify-center shrink-0">
              <svg className="w-3 h-3" viewBox="0 0 12 12" fill="none">
                <rect
                  x="2.5"
                  y="5"
                  width="7"
                  height="5"
                  rx="1"
                  stroke="currentColor"
                  strokeWidth="1.2"
                />
                <path
                  d="M4 5V3.5a2 2 0 0 1 4 0V5"
                  stroke="currentColor"
                  strokeWidth="1.2"
                  strokeLinecap="round"
                />
              </svg>
            </span>
            <p className="text-sm font-semibold text-text-primary">
              Bloqueo de configuración para estudio
            </p>
          </div>
          <p className="text-[12px] text-text-primary/65 mt-1 max-w-[520px]">
            Al activar este bloqueo, los cambios en palabras clave, umbral de severidad y activación
            de guardrails requieren un override explícito durante la fase de estudio
            cuasiexperimental.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onAlternar()}
            role="switch"
            aria-checked={studyLock}
            // Sin esto, un lector de pantalla anuncia «interruptor,
            // activado» y nada más: el título que hay al lado no está
            // asociado al control, así que no se sabe QUÉ se activa.
            aria-label="Bloqueo de configuración para estudio"
            className={[
              'relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-warning/30',
              studyLock ? 'bg-warning' : 'bg-gray-300',
            ].join(' ')}
          >
            <span
              className={[
                'inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform',
                studyLock ? 'translate-x-5' : 'translate-x-0.5',
              ].join(' ')}
            />
          </button>
          <SaveButton onClick={onGuardar} loading={guardando} disabled={!sucio} label="Aplicar" />
        </div>
      </div>

      {studyLock && (
        <div className="mt-3 pt-3 border-t border-warning/20 flex items-start gap-2">
          <span className="text-warning shrink-0 mt-0.5" aria-hidden="true">
            <svg className="w-4 h-4" viewBox="0 0 16 16" fill="none">
              <path
                d="M8 1l7 13H1L8 1z"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
              <path
                d="M8 6v3.5M8 11.5h.01"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
          </span>
          <p className="text-[12px] text-warn-700 leading-relaxed">
            <strong className="font-semibold">Bloqueo activo:</strong> los cambios a guardrails
            requieren override explícito y quedan registrados en el audit log.
          </p>
        </div>
      )}
    </div>
  )
}
