import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Scrollable from './Scrollable'

interface ConfirmModalProps {
  open: boolean
  title: string
  message: string
  confirmLabel?: string
  variant?: 'simple' | 'verification'
  verificationText?: string
  onConfirm: () => void
  onCancel: () => void
}

export default function ConfirmModal({
  open,
  title,
  message,
  confirmLabel = 'Confirmar',
  variant = 'simple',
  verificationText = 'ELIMINAR',
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  const [input, setInput] = useState('')
  const panelRef = useRef<HTMLDivElement | null>(null)
  const tituloId = useId()
  // `onCancel` suele llegar como función nueva en cada render. Si el efecto
  // dependiera de ella, se volvería a montar sin parar y robaría el foco.
  const cancelarRef = useRef(onCancel)
  useEffect(() => {
    cancelarRef.current = onCancel
  }, [onCancel])

  // Un diálogo de verdad, no una capa que lo parece.
  //
  // Hasta el 2026-09-17 esta confirmación —la de finalizar la sesión, entre
  // otras— no se anunciaba como diálogo, no se cerraba con Escape y dejaba el
  // foco en el documento: con el teclado se recorría la página de detrás y el
  // cajón lateral llegaba a abrirse encima. Medido en producción el
  // 2026-09-15, junto al panel SOS, que sí se cierra con Escape desde
  // `f81ccb1`; la diferencia entre los dos se notaba.
  useEffect(() => {
    if (!open) return
    const focoPrevio = document.activeElement as HTMLElement | null
    panelRef.current?.focus()

    const alPulsar = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        cancelarRef.current()
        return
      }
      if (e.key !== 'Tab' || !panelRef.current) return
      const focosables = panelRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
      )
      if (focosables.length === 0) return
      const primero = focosables[0]
      const ultimo = focosables[focosables.length - 1]
      const dentro = panelRef.current.contains(document.activeElement)
      if (!e.shiftKey && (!dentro || document.activeElement === ultimo)) {
        e.preventDefault()
        primero.focus()
      } else if (e.shiftKey && (!dentro || document.activeElement === primero)) {
        e.preventDefault()
        ultimo.focus()
      }
    }

    document.addEventListener('keydown', alPulsar)
    return () => {
      document.removeEventListener('keydown', alPulsar)
      focoPrevio?.focus?.()
    }
  }, [open])

  if (!open) return null

  const canConfirm = variant === 'simple' || input === verificationText

  function handleConfirm() {
    if (!canConfirm) return
    setInput('')
    onConfirm()
  }

  function handleCancel() {
    setInput('')
    onCancel()
  }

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
      <div style={{ position: 'absolute', inset: 0 }} onClick={handleCancel} aria-hidden />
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

          {variant === 'verification' && (
            <div style={{ marginBottom: 18 }}>
              <label
                style={{
                  fontSize: 13,
                  color: 'var(--ink-600)',
                  display: 'block',
                  marginBottom: 6,
                }}
              >
                Escribe <strong style={{ color: 'var(--ink-900)' }}>{verificationText}</strong> para
                confirmar
              </label>
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={verificationText}
                style={{
                  width: '100%',
                  padding: '11px 14px',
                  background: '#fff',
                  border: '1px solid var(--ink-200)',
                  borderRadius: 10,
                  fontSize: 14,
                  color: 'var(--ink-900)',
                  outline: 'none',
                  fontFamily: 'var(--font-sans)',
                  boxSizing: 'border-box',
                }}
                onFocus={(e) => (e.currentTarget.style.borderColor = 'var(--mabel-600)')}
                onBlur={(e) => (e.currentTarget.style.borderColor = 'var(--ink-200)')}
              />
            </div>
          )}

          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
            <button
              onClick={handleCancel}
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
              onClick={handleConfirm}
              disabled={!canConfirm}
              style={{
                padding: '11px 18px',
                background: 'var(--danger-600)',
                color: '#fff',
                border: 'none',
                borderRadius: 10,
                fontSize: 13.5,
                fontWeight: 600,
                cursor: !canConfirm ? 'not-allowed' : 'pointer',
                opacity: !canConfirm ? 0.5 : 1,
                fontFamily: 'var(--font-sans)',
                boxShadow: !canConfirm ? 'none' : '0 4px 12px -3px rgba(220,38,38,0.35)',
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
