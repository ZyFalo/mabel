import { useId, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { X } from 'lucide-react'
import { reducirAlcanceDelConsentimiento, revocarConsentimiento } from '../../api/consentimiento'
import { purgarCachesDeLaApi } from '../../utils/sesionEnElDispositivo'
import { useToastStore } from '../../stores/toastStore'
import { useDialogoModal } from '../../hooks/useDialogoModal'
import Scrollable from '../ui/Scrollable'
import { ALCANCE_DEL_ESTUDIANTE } from '../../constants/alcanceDelConsentimiento'

interface RevokeConsentModalProps {
  open: boolean
  onClose: () => void
  currentScope: string
  /**
   * El alcance cambió: quien lo tiene tiene que volver a pedirlo. Sin esto, este
   * diálogo seguía ofreciendo reducirlo, y el de apagar el historial anunciaba que
   * se conservaba lo que ya se iba a borrar.
   */
  onAlcanceReducido?: () => void
}

export default function RevokeConsentModal({
  open,
  onClose,
  currentScope,
  onAlcanceReducido,
}: RevokeConsentModalProps) {
  // Diálogo de verdad: el foco entra, no se escapa con el tabulador y
  // vuelve a su sitio al cerrar. Declaraba una capa modal sin nada de
  // esto, así que con el teclado se recorría la página de detrás.
  const panelRef = useRef<HTMLDivElement | null>(null)
  const tituloId = useId()
  useDialogoModal(open, panelRef, onClose)

  const navigate = useNavigate()
  const addToast = useToastStore((s) => s.addToast)
  const [loading, setLoading] = useState(false)

  if (!open) return null

  async function handleReduceScope() {
    setLoading(true)
    try {
      await reducirAlcanceDelConsentimiento()
      addToast({
        type: 'success',
        message: `Tu consentimiento quedó en «${ALCANCE_DEL_ESTUDIANTE.solo_uso}»`,
      })
      onAlcanceReducido?.()
      onClose()
    } catch {
      addToast({
        type: 'error',
        message: 'No pudimos reducir tu consentimiento. Inténtalo de nuevo.',
      })
    } finally {
      setLoading(false)
    }
  }

  async function handleRevoke() {
    setLoading(true)
    try {
      await revocarConsentimiento()
      // NO borramos el token: el JWT sigue siendo válido tras revocar
      // (la sesión sigue siendo del mismo usuario, solo cambia el
      // estado del consent). Borrar el token + navigate provocaba un
      // loop: ConsentRequired.tsx pegaba a /users/me/consent-status
      // sin Authorization → 401 → SessionExpiredModal → click "Ir al
      // login" → PublicRoute leía isAuthenticated:true del Zustand
      // (no se había limpiado) → redirect a /home → otro 401 → loop.
      // Bug fix 2026-05-25.
      // El backend (`require_consent`) responderá 403 con
      // detail.consent_status='revoked' en la próxima ruta protegida;
      // ConsentRequired carga su variante "revoked" sin problema.
      // Lo que guardan las cachés de la API solo se obtuvo con consentimiento:
      // sin borrarlas, la próxima vez sin red dejarían releerlo (2026-12-07).
      await purgarCachesDeLaApi()
      navigate('/consent-required')
    } catch {
      addToast({ type: 'error', message: 'Error al revocar consentimiento' })
      setLoading(false)
    }
  }

  return (
    <div
      className="fade-in"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 50,
        background: 'rgba(26,17,16,0.32)',
        backdropFilter: 'blur(4px)',
        WebkitBackdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
      }}
    >
      <div style={{ position: 'absolute', inset: 0 }} onClick={onClose} aria-hidden />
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
          width: 'min(100%, 480px)',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <button
          onClick={onClose}
          aria-label="Cerrar"
          style={{
            position: 'absolute',
            // Fuera del scroller: es cromo del diálogo, no contenido. Dentro
            // quedaba fijo sobre el texto que pasa por debajo al desplazar.
            zIndex: 1,
            top: 14,
            right: 14,
            width: 32,
            height: 32,
            borderRadius: 8,
            background: 'transparent',
            border: 'none',
            color: 'var(--ink-500)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
          onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--ink-100)')}
          onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
        >
          <X size={16} />
        </button>
        <Scrollable style={{ padding: '24px 26px' }}>
          <h2
            id={tituloId}
            style={{
              fontSize: 20,
              fontWeight: 700,
              color: 'var(--ink-900)',
              margin: '0 0 4px',
              fontFamily: 'var(--font-sans)',
              letterSpacing: '-0.015em',
            }}
          >
            Revocar consentimiento
          </h2>
          <p
            style={{ fontSize: 13, color: 'var(--ink-500)', margin: '0 0 18px', lineHeight: 1.55 }}
          >
            La revocación no implica eliminación de cuenta ni de datos.
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 18 }}>
            {currentScope === 'uso_mejora_anon' && (
              <button
                onClick={handleReduceScope}
                disabled={loading}
                style={{
                  width: '100%',
                  padding: 16,
                  textAlign: 'left',
                  background: '#fff',
                  border: '1px solid var(--ink-200)',
                  borderRadius: 12,
                  cursor: loading ? 'not-allowed' : 'pointer',
                  opacity: loading ? 0.5 : 1,
                  transition: 'all var(--dur-fast) var(--ease-out)',
                  fontFamily: 'var(--font-sans)',
                }}
                onMouseEnter={(e) => {
                  if (!loading) {
                    e.currentTarget.style.background = 'var(--mabel-50)'
                    e.currentTarget.style.borderColor = 'var(--mabel-300)'
                  }
                }}
                onMouseLeave={(e) => {
                  if (!loading) {
                    e.currentTarget.style.background = '#fff'
                    e.currentTarget.style.borderColor = 'var(--ink-200)'
                  }
                }}
              >
                <p style={{ fontSize: 14, fontWeight: 600, color: 'var(--ink-900)', margin: 0 }}>
                  Reducir a «{ALCANCE_DEL_ESTUDIANTE.solo_uso}»
                </p>
                <p
                  style={{
                    fontSize: 12.5,
                    color: 'var(--ink-500)',
                    margin: '4px 0 0',
                    lineHeight: 1.5,
                  }}
                >
                  Tus datos se usan únicamente para que Mabel converse contigo. No entran en el
                  estudio de la universidad ni en la tesis.
                </p>
              </button>
            )}

            <button
              onClick={handleRevoke}
              disabled={loading}
              style={{
                width: '100%',
                padding: 16,
                textAlign: 'left',
                background: 'var(--danger-50)',
                border: '1px solid var(--danger-200)',
                borderRadius: 12,
                cursor: loading ? 'not-allowed' : 'pointer',
                opacity: loading ? 0.5 : 1,
                transition: 'all var(--dur-fast) var(--ease-out)',
                fontFamily: 'var(--font-sans)',
              }}
              onMouseEnter={(e) => {
                if (!loading) e.currentTarget.style.borderColor = 'var(--danger-600)'
              }}
              onMouseLeave={(e) => {
                if (!loading) e.currentTarget.style.borderColor = 'var(--danger-200)'
              }}
            >
              <p style={{ fontSize: 14, fontWeight: 600, color: 'var(--danger-700)', margin: 0 }}>
                Revocar totalmente
              </p>
              <p
                style={{
                  fontSize: 12.5,
                  color: 'var(--ink-600)',
                  margin: '4px 0 0',
                  lineHeight: 1.5,
                }}
              >
                Perderás acceso temporal hasta re-aceptar el consentimiento. Tus datos no se
                eliminan.
              </p>
            </button>
          </div>

          <button
            onClick={onClose}
            style={{
              width: '100%',
              padding: '11px',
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
        </Scrollable>
      </div>
    </div>
  )
}
