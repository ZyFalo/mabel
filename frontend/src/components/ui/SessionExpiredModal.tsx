import { useId, useRef } from 'react'
import { Clock, ArrowRight } from 'lucide-react'
import { useDialogoModal } from '../../hooks/useDialogoModal'
import Scrollable from './Scrollable'

interface SessionExpiredModalProps {
  open: boolean
  onLogin: () => void
}

export default function SessionExpiredModal({ open, onLogin }: SessionExpiredModalProps) {
  // Diálogo de verdad: el foco entra, no se escapa con el tabulador y
  // vuelve a su sitio al cerrar. Declaraba una capa modal sin nada de
  // esto, así que con el teclado se recorría la página de detrás.
  //
  // Escape NO cierra: de este diálogo solo se sale volviendo a entrar.
  // Cerrarlo dejaría al estudiante en una pantalla que ya no responde.
  const panelRef = useRef<HTMLDivElement | null>(null)
  const tituloId = useId()
  useDialogoModal(open, panelRef, () => {})

  if (!open) return null

  return (
    <div
      className="fade-in"
      style={{
        position: 'fixed',
        inset: 0,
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
      <div
        ref={panelRef}
        className="scale-in dialogo-sin-anillo"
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
          width: 'min(100%, 440px)',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          textAlign: 'center',
        }}
      >
        <Scrollable style={{ padding: '28px 26px' }}>
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 14 }}>
            <div
              style={{
                width: 56,
                height: 56,
                borderRadius: '50%',
                background: 'var(--warn-50)',
                color: 'var(--warn-600)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Clock size={26} />
            </div>
          </div>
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
            Sesión expirada
          </h2>
          <p
            style={{
              fontSize: 13.5,
              color: 'var(--ink-500)',
              margin: '0 0 22px',
              lineHeight: 1.6,
            }}
          >
            Tu sesión ha expirado. Por favor, inicia sesión nuevamente.
          </p>
          <button
            onClick={onLogin}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              width: '100%',
              padding: '13px',
              background: 'var(--mabel-600)',
              color: '#fff',
              border: 'none',
              borderRadius: 11,
              fontSize: 14,
              fontWeight: 600,
              cursor: 'pointer',
              fontFamily: 'var(--font-sans)',
              boxShadow: 'var(--shadow-brand)',
              transition: 'background var(--dur-fast) var(--ease-out)',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--mabel-700)')}
            onMouseLeave={(e) => (e.currentTarget.style.background = 'var(--mabel-600)')}
          >
            {/* «Iniciar sesión» y no «Ir al login»: el anglicismo era la única
                palabra en inglés de la pantalla (DEF-19, 2026-10-17). */}
            Iniciar sesión
            <ArrowRight size={15} strokeWidth={2.25} />
          </button>
        </Scrollable>
      </div>
    </div>
  )
}
