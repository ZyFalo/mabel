import { useId, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { reportarMensaje } from '../../api/reportes'
import type { DatosDeReporte, MotivoDeReporte } from '../../api/tipos'
import { useToastStore } from '../../stores/toastStore'
import { SEVERITY_LABELS, severityLong, SeverityLevel } from '../../utils/severity'
import { useDialogoModal } from '../../hooks/useDialogoModal'
import Scrollable from '../ui/Scrollable'
import { REPORT_REASONS, REPORT_REASON_LABEL } from '../../constants/reportReasons'

// Los nombres vienen de `constants/reportReasons.ts`, compartidos con el
// panel donde se leen estos reportes: el estudiante marcaba «Alucinación»
// y quien revisaba veía «Respuesta inventada», dos nombres para la misma
// casilla.
const REASONS = REPORT_REASONS.map((value) => ({ value, label: REPORT_REASON_LABEL[value] }))

interface ReportModalProps {
  messageId: string
  onClose: () => void
  onReported: (messageId: string) => void
}

export default function ReportModal({ messageId, onClose, onReported }: ReportModalProps) {
  // Diálogo de verdad: el foco entra, no se escapa con el tabulador y
  // vuelve a su sitio al cerrar. Declaraba una capa modal sin nada de
  // esto, así que con el teclado se recorría la página de detrás.
  const panelRef = useRef<HTMLDivElement | null>(null)
  const tituloId = useId()
  useDialogoModal(true, panelRef, onClose)

  const addToast = useToastStore((s) => s.addToast)
  const [reason, setReason] = useState<MotivoDeReporte | null>(null)
  const [severity, setSeverity] = useState<number | null>(null)
  const [details, setDetails] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit() {
    if (!reason) return
    setSubmitting(true)
    try {
      const body: DatosDeReporte = { reason }
      if (severity !== null) body.severity = severity
      if (details.trim()) body.details = details.trim()

      await reportarMensaje(messageId, body)
      addToast({ type: 'success', message: 'Reporte enviado' })
      onReported(messageId)
    } catch (err: unknown) {
      const error = err as { response?: { status?: number } }
      if (error.response?.status === 409) {
        addToast({ type: 'info', message: 'Ya reportaste este mensaje' })
        onReported(messageId)
      } else {
        addToast({ type: 'error', message: 'Error al enviar reporte' })
      }
    } finally {
      setSubmitting(false)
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
          width: 'min(100%, 500px)',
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
            Reportar mensaje
          </h2>
          <p
            style={{ fontSize: 13, color: 'var(--ink-500)', margin: '0 0 18px', lineHeight: 1.55 }}
          >
            Ayúdanos a mejorar Mabel IA.
          </p>

          {/* Reason */}
          <div style={{ marginBottom: 16 }}>
            <label
              style={{
                display: 'block',
                fontSize: 13,
                fontWeight: 600,
                color: 'var(--ink-900)',
                marginBottom: 10,
              }}
            >
              Motivo <span style={{ color: 'var(--danger-600)' }}>*</span>
            </label>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {REASONS.map((r) => {
                const on = reason === r.value
                return (
                  <label
                    key={r.value}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                      padding: '10px 12px',
                      borderRadius: 10,
                      cursor: 'pointer',
                      background: on ? 'var(--mabel-50)' : '#fff',
                      border: `1px solid ${on ? 'var(--mabel-500)' : 'var(--ink-200)'}`,
                      transition: 'all var(--dur-fast) var(--ease-out)',
                    }}
                  >
                    <input
                      type="radio"
                      name="reason"
                      value={r.value}
                      checked={on}
                      onChange={() => setReason(r.value)}
                      style={{ accentColor: 'var(--mabel-600)' }}
                    />
                    <span
                      style={{
                        fontSize: 13,
                        color: on ? 'var(--mabel-700)' : 'var(--ink-700)',
                        fontWeight: on ? 600 : 500,
                      }}
                    >
                      {r.label}
                    </span>
                  </label>
                )
              })}
            </div>
          </div>

          {/* Severity */}
          <div style={{ marginBottom: 16 }}>
            <label
              style={{
                display: 'block',
                fontSize: 13,
                fontWeight: 600,
                color: 'var(--ink-900)',
                marginBottom: 10,
              }}
            >
              Severidad (opcional)
            </label>
            <div style={{ display: 'flex', gap: 8 }}>
              {([1, 2, 3, 4, 5] as SeverityLevel[]).map((n) => {
                const on = severity === n
                const long = severityLong(n)
                return (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setSeverity(on ? null : n)}
                    aria-label={long}
                    aria-pressed={on}
                    title={long}
                    style={{
                      flex: 1,
                      minWidth: 56,
                      padding: '6px 4px',
                      borderRadius: 10,
                      fontSize: 13,
                      fontWeight: 600,
                      background: on ? 'var(--mabel-600)' : 'var(--ink-100)',
                      color: on ? '#fff' : 'var(--ink-600)',
                      border: 'none',
                      cursor: 'pointer',
                      fontFamily: 'var(--font-sans)',
                      transition: 'all var(--dur-fast) var(--ease-out)',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: 2,
                      lineHeight: 1.1,
                    }}
                  >
                    <span style={{ fontVariantNumeric: 'tabular-nums' }}>{n}</span>
                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: 500,
                        opacity: 0.85,
                      }}
                    >
                      {SEVERITY_LABELS[n]}
                    </span>
                  </button>
                )
              })}
            </div>
            {severity !== null && (
              <p
                style={{
                  marginTop: 8,
                  fontSize: 11,
                  color: 'var(--ink-500)',
                  fontStyle: 'italic',
                }}
              >
                {severityLong(severity as SeverityLevel)}
              </p>
            )}
          </div>

          {/* Details */}
          <div style={{ marginBottom: 18 }}>
            <label
              style={{
                display: 'block',
                fontSize: 13,
                fontWeight: 600,
                color: 'var(--ink-900)',
                marginBottom: 10,
              }}
            >
              Detalles (opcional)
            </label>
            <textarea
              value={details}
              onChange={(e) => setDetails(e.target.value.slice(0, 1000))}
              maxLength={1000}
              rows={3}
              placeholder="Describe el problema..."
              style={{
                width: '100%',
                padding: '11px 14px',
                background: '#fff',
                border: '1px solid var(--ink-200)',
                borderRadius: 10,
                fontSize: 13,
                color: 'var(--ink-900)',
                resize: 'none',
                outline: 'none',
                fontFamily: 'var(--font-sans)',
                boxSizing: 'border-box',
                transition: 'border-color var(--dur-fast) var(--ease-out)',
              }}
              onFocus={(e) => (e.currentTarget.style.borderColor = 'var(--mabel-500)')}
              onBlur={(e) => (e.currentTarget.style.borderColor = 'var(--ink-200)')}
            />
            <p
              style={{
                fontSize: 11,
                textAlign: 'right',
                marginTop: 4,
                color: 'var(--ink-500)',
              }}
            >
              {details.length}/1000
            </p>
          </div>

          {/* Actions */}
          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
            <button
              onClick={onClose}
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
              onClick={handleSubmit}
              disabled={!reason || submitting}
              style={{
                padding: '11px 18px',
                background: !reason || submitting ? 'var(--ink-200)' : 'var(--mabel-600)',
                color: '#fff',
                border: 'none',
                borderRadius: 10,
                fontSize: 13.5,
                fontWeight: 600,
                cursor: !reason || submitting ? 'not-allowed' : 'pointer',
                opacity: !reason || submitting ? 0.6 : 1,
                fontFamily: 'var(--font-sans)',
                boxShadow: !reason || submitting ? 'none' : 'var(--shadow-sm)',
              }}
            >
              {submitting ? 'Enviando...' : 'Enviar reporte'}
            </button>
          </div>
        </Scrollable>
      </div>
    </div>
  )
}
