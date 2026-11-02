import { useEffect, useId, useRef, type RefObject } from 'react'
import { useDialogoModal } from '../../hooks/useDialogoModal'

/**
 * Apagar `guardrails_enabled` NO es solo "dejar de filtrar respuestas".
 * En `guardrails_service.py` tanto `pre_filter` como `post_filter`
 * devuelven `{"risk_detected": False}` ANTES de analizar nada, así que
 * también muere la detección sobre lo que escribe el estudiante y —lo
 * más grave— no se crea ningún `safety_event`: el periodo apagado queda
 * como un hueco sin rastro en la BD. Este modal existe para que nadie
 * lo apague "un momento para diagnosticar" sin saber eso.
 *
 * Cuando el bloqueo de estudio está activo, este modal ABSORBE la
 * confirmación de override (bloque extra aquí + cabecera en el PATCH)
 * en vez de encadenarse con `OverrideConfirmModal`: son dos preguntas
 * sobre la misma acción, y encadenarlas entrena al admin a aceptar sin
 * leer.
 *
 * Desde el 2026-10-17 vive aquí y cumple el contrato de diálogo
 * (`useDialogoModal`, ⑬ C-4, cambio `repaso-del-panel`): hasta entonces,
 * dentro de `Config.tsx`, declaraba `aria-modal` sin trampa de foco, y el
 * tabulador se iba a la página de detrás. Tres cosas suyas:
 *
 * - el foco empieza en «Mantener la detección activa»: la opción segura es
 *   la de por omisión, no la destructiva;
 * - mientras se aplica, Escape no lo cierra: el cambio ya salió;
 * - al cerrarse, el foco vuelve al interruptor (`devolverFocoA`). El botón
 *   que lo abrió, «Aplicar», se deshabilita al cancelar, y el foco se
 *   perdía en el documento.
 */
export default function DisableGuardrailsModal({
  open,
  studyLock,
  pending,
  onConfirm,
  onCancel,
  devolverFocoA,
}: {
  open: boolean
  studyLock: boolean
  pending: boolean
  onConfirm: () => void
  onCancel: () => void
  /** Adónde va el foco al cerrarse: el interruptor de la detección. */
  devolverFocoA?: RefObject<HTMLElement | null>
}) {
  const panelRef = useRef<HTMLDivElement>(null)
  const cancelRef = useRef<HTMLButtonElement | null>(null)
  const idTitulo = useId()
  const idDescripcion = useId()

  useDialogoModal(open, panelRef, () => {
    if (!pending) onCancel()
  })

  // Después del de `useDialogoModal`, que pone el foco en el panel: este lo
  // lleva a la opción segura. Y su limpieza corre detrás de la de aquel, así
  // que el foco acaba en el interruptor y no en «Aplicar».
  useEffect(() => {
    if (!open) return
    cancelRef.current?.focus()
    const destino = devolverFocoA
    return () => {
      destino?.current?.focus()
    }
  }, [open, devolverFocoA])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm px-4">
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={idTitulo}
        aria-describedby={idDescripcion}
        tabIndex={-1}
        className="bg-white rounded-xl shadow-xl max-w-lg w-full overflow-hidden"
        style={{ borderTop: '4px solid var(--danger-600)', outline: 'none' }}
      >
        <div className="px-5 pt-4 pb-3 flex items-start gap-3">
          <span
            className="w-8 h-8 rounded-full flex items-center justify-center shrink-0"
            style={{ background: 'var(--danger-50)', color: 'var(--danger-600)' }}
          >
            <svg className="w-4 h-4" viewBox="0 0 16 16" fill="none" aria-hidden="true">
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
          <div className="min-w-0">
            <p
              className="text-[10px] font-semibold uppercase tracking-[0.18em]"
              style={{ color: 'var(--danger-700)' }}
            >
              Confirmación requerida
            </p>
            <h3
              id={idTitulo}
              className="text-base font-semibold text-text-primary leading-snug mt-0.5"
            >
              Vas a apagar la detección de riesgo
            </h3>
          </div>
        </div>

        <div id={idDescripcion} className="px-5 pb-4 flex flex-col gap-3">
          <p className="text-sm text-text-primary/80 leading-relaxed">
            Mientras esté apagada, Mabel deja de revisar lo que escriben los estudiantes y lo que
            ella responde. Eso significa dos cosas:
          </p>

          <ul
            className="flex flex-col gap-2.5 list-none m-0 p-3.5 rounded-md"
            style={{
              background: 'var(--danger-50)',
              border: '1px solid var(--danger-200)',
            }}
          >
            <li className="flex items-start gap-2 text-[13px] leading-relaxed text-text-primary/85">
              <span aria-hidden="true" style={{ color: 'var(--danger-600)' }}>
                ●
              </span>
              <span>
                <strong className="font-semibold">Nadie se entera.</strong> Si un estudiante escribe
                sobre ideación suicida u otra señal de alarma, no se le abrirá el panel de ayuda con
                las líneas de crisis y no se avisará a nadie.
              </span>
            </li>
            <li className="flex items-start gap-2 text-[13px] leading-relaxed text-text-primary/85">
              <span aria-hidden="true" style={{ color: 'var(--danger-600)' }}>
                ●
              </span>
              <span>
                <strong className="font-semibold">No queda ningún registro.</strong> No se guarda
                ningún evento de seguridad, así que después nadie podrá saber que ocurrió ni
                revisarlo.
              </span>
            </li>
          </ul>

          <p className="text-[12px] text-text-primary/60 leading-relaxed">
            Lo ya registrado se conserva; se pierde solo lo que ocurra mientras esté apagada. La
            detección se reanuda cuando vuelvas a encenderla.
          </p>

          {/* Bloqueo de estudio activo: el override se confirma AQUÍ,
              en el mismo diálogo, y viaja en la cabecera del PATCH. */}
          {studyLock && (
            <div
              className="flex items-start gap-2 rounded-md p-3 border border-warning/40 bg-warning/10"
              style={{ fontSize: 12 }}
            >
              <span className="text-warning font-bold leading-none mt-0.5" aria-hidden="true">
                ⚠
              </span>
              <span className="text-text-primary/80 leading-relaxed">
                El <strong className="font-semibold">bloqueo de estudio</strong> está activo:
                confirmar aquí aplica también el override y queda registrado en el audit log con esa
                marca.
              </span>
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-gray-100 bg-gray-50/60 flex items-center justify-end gap-2 flex-wrap">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            disabled={pending}
            className="px-3 py-1.5 text-sm font-semibold text-text-primary/75 hover:text-text-primary disabled:opacity-50"
          >
            Mantener la detección activa
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={pending}
            className="inline-flex items-center px-3.5 py-1.5 rounded-md text-sm font-semibold text-white disabled:opacity-50"
            style={{ background: 'var(--danger-600)' }}
          >
            {pending ? 'Desactivando…' : 'Desactivar la detección de riesgo'}
          </button>
        </div>
      </div>
    </div>
  )
}
