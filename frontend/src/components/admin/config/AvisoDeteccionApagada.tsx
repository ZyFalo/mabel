import { fechaYHora } from '../../../utils/formatoDeFechas'

// Vive en `utils/formatoDeFechas` desde el 2026-10-17 (⑬): era una copia.
const formatDateTime = fechaYHora

/**
 * El aviso que encabeza «Detección de riesgo» mientras el servidor la tiene apagada.
 * Lo pinta la sección fuera del bloque que el bloqueo del estudio atenúa, para que su
 * botón de reactivar siga pulsable.
 */
export default function AvisoDeteccionApagada({
  apagadaDesde,
  activando,
  onReactivar,
}: {
  /** `system_config.guardrails_enabled.updated_at`: con el filtro apagado, «apagada desde». */
  apagadaDesde: string | null
  activando: boolean
  onReactivar: () => void
}) {
  return (
    <div
      role="alert"
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: 12,
        padding: '14px 16px',
        borderRadius: 'var(--r-lg)',
        background: 'var(--danger-50)',
        border: '1px solid var(--danger-200)',
        borderLeft: '4px solid var(--danger-600)',
      }}
    >
      <span aria-hidden="true" style={{ color: 'var(--danger-600)', flexShrink: 0, marginTop: 2 }}>
        <svg className="w-5 h-5" viewBox="0 0 16 16" fill="none">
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
      <div className="min-w-0 flex-1">
        <p
          className="text-[10px] font-semibold uppercase tracking-[0.18em]"
          style={{ color: 'var(--danger-700)' }}
        >
          Detección de riesgo apagada
        </p>
        <p className="text-[13px] leading-relaxed text-text-primary/85 mt-1">
          Mabel no está revisando los mensajes. No se detectan señales de alarma, no se abre el
          panel de ayuda con las líneas de crisis y{' '}
          <strong className="font-semibold">no queda ningún registro</strong> de lo que ocurra
          mientras siga así.
        </p>
        {apagadaDesde && (
          <p className="text-xs text-ink-500 mt-1 tabular-nums leading-normal">
            Apagada desde: {formatDateTime(apagadaDesde)}
          </p>
        )}
        {/* Acción de recuperación, no destructiva: mismo patrón
                  que "Reintentar" en el bloque de error LLM. El rojo
                  sólido queda reservado para el botón que apaga. */}
        <button
          type="button"
          onClick={() => onReactivar()}
          disabled={activando}
          className="inline-flex items-center px-3.5 py-1.5 rounded-md text-xs font-semibold border border-danger/40 text-danger-700 bg-white hover:bg-danger/10 mt-3 disabled:opacity-60 transition-colors"
        >
          {activando ? 'Activando…' : 'Volver a activar la detección'}
        </button>
      </div>
    </div>
  )
}
