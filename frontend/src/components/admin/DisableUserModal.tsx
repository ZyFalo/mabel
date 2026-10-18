import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, X } from 'lucide-react'
import apiClient from '../../api/client'
import { useToastStore } from '../../stores/toastStore'
import { useDialogoModal } from '../../hooks/useDialogoModal'
import { formatApiError } from '../../utils/apiError'

interface DisableUserModalProps {
  open: boolean
  userId: string
  onClose: () => void
  onDisabled: () => void
}

const MIN_REASON_LENGTH = 10
const MAX_REASON_LENGTH = 500

export default function DisableUserModal({
  open,
  userId,
  onClose,
  onDisabled,
}: DisableUserModalProps) {
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const addToast = useToastStore((s) => s.addToast)
  const panelRef = useRef<HTMLDivElement | null>(null)

  // Reset state every time the modal opens for a new user
  useEffect(() => {
    if (open) {
      setReason('')
      setError(null)
      setSubmitting(false)
    }
  }, [open, userId])

  // Foco dentro, Escape y devolución al cerrar.
  //
  // El hook va ANTES del `return` condicional de abajo, porque las reglas de
  // hooks no admiten llamadas después de un `return`. Y la guarda de
  // `submitting` se escribe aquí en lugar de llamar a `handleClose`, que está
  // declarada más abajo: aunque la declaración esté izada, `react-hooks`
  // rechaza el acceso anticipado, y con razón — lo que se capturaría no se
  // actualizaría al cambiar. Los cinco modales del panel lo hacen así.
  useDialogoModal(open, panelRef, () => {
    if (submitting) return
    onClose()
  })

  if (!open) return null

  const trimmed = reason.trim()
  const canSubmit = trimmed.length >= MIN_REASON_LENGTH && !submitting

  async function handleSubmit() {
    if (!canSubmit) return
    setSubmitting(true)
    setError(null)
    try {
      await apiClient.patch(`/admin/users/${userId}/disable`, { reason: trimmed })
      addToast({
        type: 'success',
        message: 'Cuenta deshabilitada correctamente.',
      })
      onDisabled()
      onClose()
    } catch (err: unknown) {
      // El mensaje por defecto sigue dependiendo del código de estado —cada
      // uno explica una cosa distinta—, pero el texto que manda el servidor
      // pasa por `formatApiError`: ante un 422 el `detail` es un array de
      // objetos, y meterlo en el `<div role="alert">` de abajo hace que React
      // lance. Sin ErrorBoundary no se cae el modal: se cae la aplicación.
      const status = (err as { response?: { status?: number } })?.response?.status
      if (status === 403) {
        setError(
          formatApiError(
            err,
            'Esta cuenta está protegida y no se puede deshabilitar desde el panel: es una cuenta del personal de la universidad.',
          ),
        )
      } else if (status === 409) {
        setError(formatApiError(err, 'La cuenta ya estaba deshabilitada.'))
      } else {
        setError(formatApiError(err, 'No se pudo deshabilitar la cuenta. Inténtalo de nuevo.'))
      }
      setSubmitting(false)
    }
  }

  function handleClose() {
    if (submitting) return
    onClose()
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center"
      style={{ padding: 16, fontFamily: 'var(--font-sans)' }}
    >
      {/* Backdrop */}
      <div
        className="absolute inset-0 fade-in"
        style={{
          background: 'rgba(26, 17, 16, 0.45)',
          backdropFilter: 'blur(2px)',
        }}
        onClick={handleClose}
        aria-hidden="true"
      />

      {/* Modal card */}
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="disable-user-title"
        className="relative scale-in"
        style={{
          background: 'var(--white)',
          borderRadius: 'var(--r-xl)',
          boxShadow: 'var(--shadow-xl)',
          width: '100%',
          maxWidth: 480,
          overflow: 'hidden',
        }}
      >
        {/* Header band */}
        <div
          style={{
            background: 'var(--danger-50)',
            borderBottom: '1px solid var(--danger-200)',
            padding: '18px 22px 16px',
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div className="flex items-start" style={{ gap: 12 }}>
            <span
              aria-hidden
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                background: 'var(--danger-200)',
                color: 'var(--danger-700)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <AlertTriangle size={18} strokeWidth={2.2} />
            </span>
            <div>
              <p
                style={{
                  fontSize: 10,
                  fontWeight: 700,
                  color: 'var(--danger-700)',
                  textTransform: 'uppercase',
                  letterSpacing: '0.16em',
                  margin: 0,
                }}
              >
                Acción administrativa
              </p>
              <h2
                id="disable-user-title"
                style={{
                  fontSize: 18,
                  fontWeight: 700,
                  color: 'var(--danger-700)',
                  margin: 0,
                  marginTop: 4,
                  letterSpacing: '-0.01em',
                }}
              >
                Deshabilitar cuenta
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={submitting}
            aria-label="Cerrar"
            style={{
              width: 28,
              height: 28,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 8,
              color: 'var(--danger-700)',
              background: 'transparent',
              border: 'none',
              cursor: submitting ? 'not-allowed' : 'pointer',
              opacity: submitting ? 0.4 : 0.8,
              flexShrink: 0,
              transition:
                'background var(--dur-fast) var(--ease-out), opacity var(--dur-fast) var(--ease-out)',
            }}
            onMouseEnter={(e) => {
              if (submitting) return
              ;(e.currentTarget as HTMLElement).style.background = 'rgba(220, 38, 38, 0.12)'
              ;(e.currentTarget as HTMLElement).style.opacity = '1'
            }}
            onMouseLeave={(e) => {
              ;(e.currentTarget as HTMLElement).style.background = 'transparent'
              ;(e.currentTarget as HTMLElement).style.opacity = submitting ? '0.4' : '0.8'
            }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div style={{ padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <p
            style={{
              fontSize: 'var(--text-base)',
              color: 'var(--ink-600)',
              margin: 0,
              lineHeight: 1.55,
            }}
          >
            La persona dejará de poder entrar a Mabel IA hasta que alguien de administración vuelva
            a activarle la cuenta. No se borra nada y la acción se puede deshacer. Queda anotada en
            la bitácora de auditoría junto con la razón que escribas, así que escríbela pensando en
            quien la lea dentro de seis meses.
          </p>

          <div>
            <label
              htmlFor="disable-reason"
              style={{
                display: 'block',
                fontSize: 10,
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.14em',
                color: 'var(--ink-600)',
                marginBottom: 6,
              }}
            >
              Razón de la deshabilitación
              <span style={{ color: 'var(--danger-600)', marginLeft: 4 }}>*</span>
            </label>
            <textarea
              id="disable-reason"
              value={reason}
              onChange={(e) => {
                setReason(e.target.value.slice(0, MAX_REASON_LENGTH))
                if (error) setError(null)
              }}
              placeholder="Ej.: Incumplimiento de los términos de uso del servicio (uso inapropiado del chat reportado el 2026-05-18)."
              rows={4}
              disabled={submitting}
              style={{
                width: '100%',
                border: '1px solid var(--ink-200)',
                borderRadius: 'var(--r-md)',
                padding: '10px 12px',
                fontSize: 'var(--text-base)',
                color: 'var(--ink-900)',
                background: submitting ? 'var(--ink-50)' : 'var(--white)',
                resize: 'none',
                fontFamily: 'var(--font-sans)',
                outline: 'none',
                transition:
                  'border-color var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out)',
              }}
              onFocus={(e) => {
                e.currentTarget.style.borderColor = 'var(--mabel-600)'
                e.currentTarget.style.boxShadow = 'var(--ring-mabel)'
              }}
              onBlur={(e) => {
                e.currentTarget.style.borderColor = 'var(--ink-200)'
                e.currentTarget.style.boxShadow = 'none'
              }}
            />
            <div className="flex items-center justify-between" style={{ marginTop: 6 }}>
              <p
                style={{
                  fontSize: 11,
                  margin: 0,
                  color:
                    trimmed.length === 0
                      ? 'var(--ink-500)'
                      : trimmed.length < MIN_REASON_LENGTH
                        ? 'var(--warn-700)'
                        : 'var(--success-700)',
                }}
              >
                {trimmed.length === 0
                  ? `Mínimo ${MIN_REASON_LENGTH} caracteres`
                  : trimmed.length < MIN_REASON_LENGTH
                    ? `Faltan ${MIN_REASON_LENGTH - trimmed.length} caracteres`
                    : 'Razón válida'}
              </p>
              <p
                style={{
                  fontSize: 11,
                  margin: 0,
                  color: 'var(--ink-500)',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {reason.length}/{MAX_REASON_LENGTH}
              </p>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              style={{
                border: '1px solid var(--danger-200)',
                background: 'var(--danger-50)',
                color: 'var(--danger-700)',
                borderRadius: 'var(--r-md)',
                padding: '10px 12px',
                fontSize: 13,
              }}
            >
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '14px 22px',
            background: 'var(--ink-50)',
            borderTop: '1px solid var(--ink-100)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            gap: 8,
          }}
        >
          <button
            type="button"
            onClick={handleClose}
            disabled={submitting}
            style={{
              padding: '8px 16px',
              fontSize: 13,
              fontWeight: 600,
              color: 'var(--ink-600)',
              background: 'transparent',
              borderRadius: 9999,
              border: 'none',
              cursor: submitting ? 'not-allowed' : 'pointer',
              opacity: submitting ? 0.5 : 1,
              transition:
                'background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out)',
            }}
            onMouseEnter={(e) => {
              if (submitting) return
              ;(e.currentTarget as HTMLElement).style.background = 'var(--ink-100)'
              ;(e.currentTarget as HTMLElement).style.color = 'var(--ink-900)'
            }}
            onMouseLeave={(e) => {
              ;(e.currentTarget as HTMLElement).style.background = 'transparent'
              ;(e.currentTarget as HTMLElement).style.color = 'var(--ink-600)'
            }}
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={!canSubmit}
            className="inline-flex items-center"
            style={{
              gap: 8,
              padding: '8px 18px',
              fontSize: 13,
              fontWeight: 600,
              color: 'var(--white)',
              background: 'var(--danger-600)',
              borderRadius: 9999,
              border: '1px solid var(--danger-600)',
              cursor: canSubmit ? 'pointer' : 'not-allowed',
              opacity: canSubmit ? 1 : 0.5,
              transition:
                'background var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out)',
            }}
            onMouseEnter={(e) => {
              if (!canSubmit) return
              ;(e.currentTarget as HTMLElement).style.background = 'var(--danger-700)'
              ;(e.currentTarget as HTMLElement).style.borderColor = 'var(--danger-700)'
              ;(e.currentTarget as HTMLElement).style.boxShadow = 'var(--ring-danger)'
            }}
            onMouseLeave={(e) => {
              ;(e.currentTarget as HTMLElement).style.background = 'var(--danger-600)'
              ;(e.currentTarget as HTMLElement).style.borderColor = 'var(--danger-600)'
              ;(e.currentTarget as HTMLElement).style.boxShadow = 'none'
            }}
          >
            {submitting && (
              <span
                aria-hidden
                style={{
                  width: 12,
                  height: 12,
                  borderRadius: '50%',
                  border: '2px solid rgba(255,255,255,0.4)',
                  borderTopColor: 'var(--white)',
                  animation: 'spin 0.7s linear infinite',
                }}
              />
            )}
            <span>{submitting ? 'Deshabilitando…' : 'Deshabilitar cuenta'}</span>
          </button>
        </div>
      </div>

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  )
}
