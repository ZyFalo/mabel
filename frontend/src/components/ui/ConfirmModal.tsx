import { useId, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useDialogoModal } from '../../hooks/useDialogoModal'
import Scrollable from './Scrollable'

interface ConfirmModalProps {
  open: boolean
  title: string
  message: string
  confirmLabel?: string
  onConfirm: () => void
  onCancel: () => void
}

export default function ConfirmModal({
  open,
  title,
  message,
  confirmLabel = 'Confirmar',
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  const panelRef = useRef<HTMLDivElement | null>(null)
  const tituloId = useId()

  // Diálogo de verdad: foco dentro, Escape y devolución al cerrar. Hasta el
  // 2026-09-17 esta confirmación —la de finalizar la sesión, entre otras— no
  // se anunciaba como diálogo, no se cerraba con Escape y dejaba el foco en
  // el documento: con el teclado se recorría la página de detrás y el cajón
  // lateral llegaba a abrirse encima. El cómo vive en el hook, que lo
  // comparten los doce modales.
  useDialogoModal(open, panelRef, onCancel)

  if (!open) return null

  // Se pinta colgando de `document.body`, no de donde se use.
  //
  // El chat y el modo voz envuelven su contenido en `.mode-enter`, que tiene
  // una animación con `transform` y relleno `both`: el `transform` identidad
  // se queda aplicado, y un ancestro con `transform` pasa a ser el marco de
  // referencia de los `position: fixed` que cuelgan de él. Resultado medido en
  // producción el 2026-09-17: la capa de esta confirmación empezaba en x=268
  // —justo después de la barra lateral— en vez de cubrir la pantalla, así que
  // la lateral quedaba nítida y pulsable con el modal abierto: se podía darle
  // a «Nueva sesión» y la aplicación navegaba dejando atrás la confirmación.
  // En móvil, el cajón se abría por encima.
  //
  // Subir el `z-index` no arregla nada de esto: el problema es el marco de
  // referencia, no el orden de pintado.
  return createPortal(
    <div
      className="fade-in"
      style={{
        position: 'fixed',
        inset: 0,
        // Por encima del cajón lateral, que también vive en la capa 50: con
        // la misma, abrir el menú dibujaba el cajón sobre esta confirmación.
        zIndex: 60,
        background: 'rgba(26,17,16,0.32)',
        backdropFilter: 'blur(4px)',
        WebkitBackdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
      }}
    >
      <div style={{ position: 'absolute', inset: 0 }} onClick={() => onCancel()} aria-hidden />
      <div
        ref={panelRef}
        className="scale-in"
        role="dialog"
        aria-modal="true"
        aria-labelledby={tituloId}
        tabIndex={-1}
        style={{
          position: 'relative',
          background: '#fff',
          border: '1px solid var(--ink-200)',
          borderRadius: 18,
          boxShadow: 'var(--shadow-xl)',
          width: 'min(100%, 460px)',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <Scrollable style={{ padding: '24px 26px' }}>
          <h2
            id={tituloId}
            style={{
              fontSize: 20,
              fontWeight: 700,
              color: 'var(--ink-900)',
              margin: '0 0 8px',
              fontFamily: 'var(--font-sans)',
              letterSpacing: '-0.015em',
            }}
          >
            {title}
          </h2>
          <p
            style={{
              fontSize: 13.5,
              color: 'var(--ink-600)',
              margin: '0 0 18px',
              lineHeight: 1.6,
            }}
          >
            {message}
          </p>

          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
            <button
              onClick={() => onCancel()}
              style={{
                padding: '11px 18px',
                background: 'transparent',
                color: 'var(--ink-700)',
                border: '1px solid var(--ink-300)',
                borderRadius: 10,
                fontSize: 13.5,
                fontWeight: 600,
                cursor: 'pointer',
                fontFamily: 'var(--font-sans)',
              }}
              onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--ink-100)')}
              onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
            >
              Cancelar
            </button>
            <button
              onClick={() => onConfirm()}
              style={{
                padding: '11px 18px',
                background: 'var(--danger-600)',
                color: '#fff',
                border: 'none',
                borderRadius: 10,
                fontSize: 13.5,
                fontWeight: 600,
                cursor: 'pointer',
                fontFamily: 'var(--font-sans)',
                boxShadow: '0 4px 12px -3px rgba(220,38,38,0.35)',
              }}
            >
              {confirmLabel}
            </button>
          </div>
        </Scrollable>
      </div>
    </div>,
    document.body,
  )
}
