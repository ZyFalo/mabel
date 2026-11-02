import { useEffect, useRef, useState } from 'react'
import { Info, ShieldCheck, ShieldOff, X } from 'lucide-react'
import apiClient from '../../api/client'
import { useToastStore } from '../../stores/toastStore'
import { useDialogoModal } from '../../hooks/useDialogoModal'
// Tipo, no valor: `import type` se borra al compilar, así que este módulo
// no arrastra en tiempo de ejecución al panel que lo renderiza. No lo
// conviertas en un import normal — ahí sí habría ciclo.
import type { RawUserDetail } from './UserDetailDrawer'
import { formatApiError } from '../../utils/apiError'

/**
 * ChangeRoleModal — concede o retira `clinical_reviewer`.
 *
 * Hermano de `DisableUserModal`: misma estructura, mismo mínimo de motivo
 * y el mismo tratamiento de errores por código de estado, porque las dos
 * son acciones administrativas sobre una persona que quedan escritas en la
 * bitácora. Que se comporten igual es deliberado.
 *
 * Lo que reparte este modal es el único privilegio del sistema que deja
 * ver la identidad detrás de un evento de riesgo, así que el cuerpo dice
 * en voz alta qué gana o qué pierde la persona — no basta con el nombre
 * del rol.
 */

interface ChangeRoleModalProps {
  open: boolean
  userId: string
  /** Nombre o email enmascarado — para nombrar a la persona en el cuerpo. */
  userLabel: string
  /** Rol actual: decide si el modal concede o retira. */
  currentRole: string
  onClose: () => void
  /** Recibe la ficha ya actualizada que devuelve el endpoint. */
  onChanged: (detail: RawUserDetail) => void
}

const MIN_REASON_LENGTH = 10
const MAX_REASON_LENGTH = 500

export default function ChangeRoleModal({
  open,
  userId,
  userLabel,
  currentRole,
  onClose,
  onChanged,
}: ChangeRoleModalProps) {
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

  // Foco dentro, Escape y devolución al cerrar, antes del return condicional.
  // La guarda de `submitting` va en línea y no llamando a `handleClose`, que
  // se declara más abajo: `react-hooks` rechaza el acceso anticipado aunque la
  // declaración esté izada.
  useDialogoModal(open, panelRef, () => {
    if (submitting) return
    onClose()
  })

  if (!open) return null

  // Una cuenta que ya revisa vuelve a ser estudiante; cualquier otra recibe
  // el rol. El backend rechaza el caso sin cambio (409 ROLE_UNCHANGED).
  const granting = currentRole !== 'clinical_reviewer'
  const targetRole = granting ? 'clinical_reviewer' : 'student'

  const trimmed = reason.trim()
  const canSubmit = trimmed.length >= MIN_REASON_LENGTH && !submitting

  const accent = granting
    ? {
        band: 'var(--warn-50)',
        border: 'var(--warn-200)',
        text: 'var(--warn-700)',
        iconBg: 'var(--warn-200)',
        cta: 'var(--mabel-600)',
        ctaHover: 'var(--mabel-700)',
        ctaRing: 'var(--shadow-brand)',
      }
    : {
        band: 'var(--danger-50)',
        border: 'var(--danger-200)',
        text: 'var(--danger-700)',
        iconBg: 'var(--danger-200)',
        cta: 'var(--danger-600)',
        ctaHover: 'var(--danger-700)',
        ctaRing: 'var(--ring-danger)',
      }

  const Icon = granting ? ShieldCheck : ShieldOff

  async function handleSubmit() {
    if (!canSubmit) return
    setSubmitting(true)
    setError(null)
    try {
      // El endpoint responde con la ficha completa ya actualizada: se la
      // pasamos al panel para que se repinte sin pedirla otra vez.
      const res = await apiClient.patch<RawUserDetail>(
        `/admin/users/${encodeURIComponent(userId)}/role`,
        { role: targetRole, reason: trimmed },
      )
      addToast({
        type: 'success',
        message: granting
          ? 'Rol de revisión clínica concedido.'
          : 'Rol de revisión clínica retirado.',
      })
      onChanged(res.data)
      onClose()
    } catch (err: unknown) {
      // El mensaje sigue dependiendo del código de estado —cada uno explica
      // algo distinto y eso se conserva—, pero el texto del servidor pasa por
      // `formatApiError`: el `detail` de un 422 es un array de objetos y
      // meterlo en el `<div role="alert">` de abajo hace que React lance.
      // Como no hay ErrorBoundary, lo que se cae no es el modal, es la
      // aplicación entera.
      const status = (err as { response?: { status?: number } })?.response?.status
      if (status === 404) {
        setError(formatApiError(err, 'La cuenta ya no existe. Actualiza el listado.'))
      } else if (status === 403) {
        // Cubre los dos límites del backend: nadie cambia su propio rol y
        // las cuentas administrativas no se tocan desde el panel.
        setError(formatApiError(err, 'No es posible cambiar el rol de esta cuenta.'))
      } else if (status === 409) {
        setError(formatApiError(err, 'La cuenta está deshabilitada o ya tiene ese rol.'))
      } else {
        setError(formatApiError(err, 'No se pudo cambiar el rol. Inténtalo de nuevo.'))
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
        aria-labelledby="change-role-title"
        className="relative scale-in"
        style={{
          background: 'var(--white)',
          borderRadius: 'var(--r-xl)',
          boxShadow: 'var(--shadow-xl)',
          width: '100%',
          maxWidth: 520,
          overflow: 'hidden',
        }}
      >
        {/* Header band */}
        <div
          style={{
            background: accent.band,
            borderBottom: `1px solid ${accent.border}`,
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
                background: accent.iconBg,
                color: accent.text,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Icon size={18} strokeWidth={2.2} />
            </span>
            <div>
              <p
                style={{
                  fontSize: 10,
                  fontWeight: 700,
                  color: accent.text,
                  textTransform: 'uppercase',
                  letterSpacing: '0.16em',
                  margin: 0,
                  // Sin `opacity`: con el ámbar 700 sobre el fondo 50, el 85 %
                  // bajaba el antetítulo a 3,75:1.
                }}
              >
                Acción administrativa
              </p>
              <h2
                id="change-role-title"
                style={{
                  fontSize: 18,
                  fontWeight: 700,
                  color: accent.text,
                  margin: 0,
                  marginTop: 4,
                  letterSpacing: '-0.01em',
                }}
              >
                {granting ? 'Conceder revisión clínica' : 'Retirar revisión clínica'}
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
              color: accent.text,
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
              ;(e.currentTarget as HTMLElement).style.background = 'rgba(26, 17, 16, 0.08)'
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
            {granting ? 'Vas a dar a ' : 'Vas a quitar a '}
            <strong style={{ color: 'var(--ink-900)' }}>{userLabel}</strong>
            {' el rol de revisión clínica. A partir de ese momento:'}
          </p>

          {/*
            Las consecuencias, dichas enteras. El nombre del rol no explica
            nada por sí solo: lo que se reparte es el permiso de ver a quién
            corresponde una alerta de riesgo.
          */}
          <ul
            style={{
              margin: 0,
              paddingLeft: 18,
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              fontSize: 'var(--text-base)',
              color: 'var(--ink-700)',
              lineHeight: 1.5,
            }}
          >
            {granting ? (
              <>
                <li>
                  Podrá ver el <strong>nombre y el correo completos</strong> de cualquier estudiante
                  que active una alerta de riesgo. Es el único rol que puede: para el resto del
                  panel, incluida la administración, esas cuentas siguen enmascaradas.
                </li>
                <li>Entrará al módulo de eventos de seguridad y podrá atenderlos.</li>
                <li>
                  Cada identidad que consulte queda registrada en la bitácora, con su nombre y la
                  fecha.
                </li>
              </>
            ) : (
              <>
                <li>
                  Deja de ver identidades <strong>de inmediato</strong>: los eventos de riesgo
                  vuelven a mostrarle el correo enmascarado.
                </li>
                <li>Pierde el acceso al módulo de eventos de seguridad.</li>
                <li>
                  Su trabajo ya registrado se conserva: lo que atendió y lo que consultó sigue en la
                  bitácora.
                </li>
                <li>La cuenta vuelve a ser una cuenta de estudiante.</li>
              </>
            )}
          </ul>

          {/*
            El endpoint cambia el rol de una cuenta que ya existe, no crea
            cuentas. Quien todavía no tiene cuenta no se queda fuera: el alta
            de revisión clínica, en Usuarios, la crea (decisión 36 del PO,
            2026-10-17, cambio `alcances-del-admin`), con cualquier dominio de
            correo. Este aviso remite a ella.
          */}
          {granting && (
            <div
              style={{
                border: '1px solid var(--ink-200)',
                background: 'var(--ink-50)',
                borderRadius: 'var(--r-md)',
                padding: '11px 13px',
                display: 'flex',
                gap: 10,
                alignItems: 'flex-start',
              }}
            >
              <Info
                size={15}
                strokeWidth={2.2}
                aria-hidden
                style={{ color: 'var(--ink-500)', flexShrink: 0, marginTop: 2 }}
              />
              <p
                style={{
                  margin: 0,
                  fontSize: 'var(--text-sm)',
                  color: 'var(--ink-600)',
                  lineHeight: 1.5,
                }}
              >
                Esto solo se le puede dar a una cuenta que ya existe. Si la persona de Bienestar
                todavía no tiene cuenta en Mabel IA, cierra esto y usa{' '}
                <strong>«Dar de alta a revisión clínica»</strong>, arriba en Usuarios: no hace falta
                que se registre.
              </p>
            </div>
          )}

          <div>
            <label
              htmlFor="change-role-reason"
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
              {granting ? 'Razón para conceder el rol' : 'Razón para retirar el rol'}
              <span style={{ color: 'var(--danger-600)', marginLeft: 4 }}>*</span>
            </label>
            <textarea
              id="change-role-reason"
              value={reason}
              onChange={(e) => {
                setReason(e.target.value.slice(0, MAX_REASON_LENGTH))
                if (error) setError(null)
              }}
              placeholder={
                granting
                  ? 'Ej.: Psicóloga de Bienestar Universitario asignada al piloto (oficio BU-2026-114).'
                  : 'Ej.: Termina su vinculación con Bienestar Universitario el 2026-09-30.'
              }
              rows={3}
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
            <p
              style={{
                fontSize: 11,
                margin: '6px 0 0',
                color: 'var(--ink-500)',
                lineHeight: 1.45,
              }}
            >
              Queda en la bitácora junto al rol anterior. Escríbela para quien la lea dentro de seis
              meses, no para ti hoy.
            </p>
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
              background: accent.cta,
              borderRadius: 9999,
              border: `1px solid ${accent.cta}`,
              cursor: canSubmit ? 'pointer' : 'not-allowed',
              opacity: canSubmit ? 1 : 0.5,
              transition:
                'background var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out)',
            }}
            onMouseEnter={(e) => {
              if (!canSubmit) return
              ;(e.currentTarget as HTMLElement).style.background = accent.ctaHover
              ;(e.currentTarget as HTMLElement).style.borderColor = accent.ctaHover
              ;(e.currentTarget as HTMLElement).style.boxShadow = accent.ctaRing
            }}
            onMouseLeave={(e) => {
              ;(e.currentTarget as HTMLElement).style.background = accent.cta
              ;(e.currentTarget as HTMLElement).style.borderColor = accent.cta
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
            <span>
              {submitting
                ? granting
                  ? 'Concediendo…'
                  : 'Retirando…'
                : granting
                  ? 'Conceder rol'
                  : 'Retirar rol'}
            </span>
          </button>
        </div>
      </div>

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  )
}
