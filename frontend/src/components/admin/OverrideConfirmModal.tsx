import { useEffect, useId, useRef } from 'react'
import { useDialogoModal } from '../../hooks/useDialogoModal'

/**
 * La confirmación de override del bloqueo de estudio: guardar algo de la
 * detección de riesgo con el bloqueo puesto.
 *
 * Desde el 2026-10-17 vive aquí y cumple el contrato de diálogo
 * (`useDialogoModal`, ⑬ C-4, cambio `repaso-del-panel`): dentro de
 * `Config.tsx` declaraba `aria-modal` sin mover el foco ni atraparlo, y no se
 * cerraba con Escape. Como el de apagar la detección, empieza en la opción
 * segura («Cancelar») y no se cierra con Escape mientras se aplica.
 */
export default function OverrideConfirmModal({
  open,
  onConfirm,
  onCancel,
  pending,
}: {
  open: boolean
  onConfirm: () => void
  onCancel: () => void
  pending: boolean
}) {
  const panelRef = useRef<HTMLDivElement>(null)
  const cancelRef = useRef<HTMLButtonElement | null>(null)
  const idTitulo = useId()

  useDialogoModal(open, panelRef, () => {
    if (!pending) onCancel()
  })

  // Detrás del de `useDialogoModal`: el foco, a la opción segura.
  useEffect(() => {
    if (open) cancelRef.current?.focus()
  }, [open])

  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm px-4">
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={idTitulo}
        tabIndex={-1}
        className="bg-white rounded-xl shadow-xl max-w-md w-full overflow-hidden"
        style={{ outline: 'none' }}
      >
        <div className="px-5 pt-4 pb-3 border-b border-gray-100 flex items-center gap-3">
          <span className="w-8 h-8 rounded-full bg-warning/15 text-warning flex items-center justify-center shrink-0">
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
          <h3 id={idTitulo} className="text-base font-semibold text-text-primary leading-tight">
            Override del bloqueo de estudio
          </h3>
        </div>
        <div className="px-5 py-4">
          <p className="text-sm text-text-primary/80 leading-relaxed">
            El bloqueo de estudio está activo. ¿Confirmas override?
          </p>
          <p className="text-[12px] text-ink-500 mt-2 leading-relaxed">
            Todas las acciones quedan registradas en el audit log con la marca de override.
          </p>
        </div>
        <div className="px-5 py-3 border-t border-gray-100 bg-gray-50/60 flex items-center justify-end gap-2">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            disabled={pending}
            className="px-3 py-1.5 text-sm font-medium text-text-primary/70 hover:text-text-primary disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={pending}
            className="inline-flex items-center px-3.5 py-1.5 rounded-md text-sm font-semibold text-white disabled:opacity-50"
            // `--warn-700` y no el ámbar 500 de Tailwind: blanco sobre
            // `bg-warning` quedaba a 2,1:1.
            style={{ background: 'var(--warn-700)' }}
          >
            {pending ? 'Aplicando…' : 'Confirmar override'}
          </button>
        </div>
      </div>
    </div>
  )
}
