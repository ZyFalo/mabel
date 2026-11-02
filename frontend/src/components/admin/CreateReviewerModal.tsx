import { useEffect, useRef, useState } from 'react'
import { UserPlus, X } from 'lucide-react'
import apiClient from '../../api/client'
import { useToastStore } from '../../stores/toastStore'
import { useDialogoModal } from '../../hooks/useDialogoModal'
import { estadoDeError, formatApiError } from '../../utils/apiError'

/**
 * CreateReviewerModal — da de alta una cuenta de revisión clínica.
 *
 * Hermano de `ChangeRoleModal` y `ChangeEmailModal`: misma estructura, mismo
 * mínimo y máximo de motivo y el mismo tratamiento de errores por código de
 * estado, porque es otra acción administrativa sobre una persona que queda
 * escrita en la bitácora.
 *
 * Existe porque `ChangeRoleModal` solo da el rol a una cuenta que ya existe,
 * y el registro solo admite el dominio institucional (D-24). La persona de
 * Bienestar que todavía no tiene cuenta se quedaba fuera. Aquí se le crea la
 * cuenta, con cualquier dominio de correo, sin abrir el registro a nadie más
 * (decisión 36 del PO, cambio `alcances-del-admin`, D5).
 *
 * Lo que el servidor hace, y que este diálogo dice en voz alta:
 *  - la cuenta nace con el rol `clinical_reviewer` y con una contraseña que
 *    nadie conoce;
 *  - a la persona le llega un correo con un enlace de 72 horas para elegirla.
 *    Si el correo no sale (`invitation_sent: false`) la cuenta ya existe y el
 *    diálogo lo dice con un aviso, no con un éxito: la persona puede usar
 *    «¿Olvidaste tu contraseña?», que funciona con la cuenta ya creada.
 *
 * El rol reparte el único privilegio del sistema que deja ver la identidad
 * detrás de un evento de riesgo, así que el cuerpo repite lo que gana la
 * persona, con la misma redacción que `ChangeRoleModal` al conceder el rol.
 */

interface CreateReviewerModalProps {
  open: boolean
  onClose: () => void
  /** Recibe el id de la cuenta recién creada, para abrir su ficha. */
  onCreated: (id: string) => void
}

/** Lo que responde `POST /admin/users/clinical-reviewers` (201). */
interface RespuestaDelAlta {
  id: string
  invitation_sent: boolean
}

const MIN_REASON_LENGTH = 10
const MAX_REASON_LENGTH = 500
const MIN_NAME_LENGTH = 2
const MAX_NAME_LENGTH = 100
// Tope del correo en el servidor (RFC 5321). Solo evita pegar un texto enorme.
const MAX_EMAIL_LENGTH = 254

export default function CreateReviewerModal({
  open,
  onClose,
  onCreated,
}: CreateReviewerModalProps) {
  const [email, setEmail] = useState('')
  const [nombre, setNombre] = useState('')
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const addToast = useToastStore((s) => s.addToast)
  const panelRef = useRef<HTMLDivElement | null>(null)

  // Cada vez que se abre, el diálogo empieza vacío: lo escrito para una
  // persona no puede quedar a medias para la siguiente.
  useEffect(() => {
    if (open) {
      setEmail('')
      setNombre('')
      setReason('')
      setError(null)
      setSubmitting(false)
    }
  }, [open])

  const sinCorreo = !email.trim().includes('@')
  const nombreCorto = nombre.trim().length < MIN_NAME_LENGTH
  const motivoCorto = reason.trim().length < MIN_REASON_LENGTH
  const puedeEnviar = !submitting && !sinCorreo && !nombreCorto && !motivoCorto

  async function handleSubmit() {
    if (!puedeEnviar) return
    setSubmitting(true)
    setError(null)
    try {
      const res = await apiClient.post<RespuestaDelAlta>('/admin/users/clinical-reviewers', {
        email: email.trim(),
        display_name: nombre.trim(),
        reason: reason.trim(),
      })
      // La cuenta ya existe en los dos casos. Lo que cambia es si la persona
      // tiene en su buzón el enlace para elegir contraseña.
      if (res.data.invitation_sent) {
        addToast({
          type: 'success',
          message: 'Cuenta creada. Le enviamos un correo para elegir su contraseña.',
        })
      } else {
        addToast({
          type: 'warning',
          message:
            'Cuenta creada, pero el correo no salió. Pídele que use «¿Olvidaste tu contraseña?» al iniciar sesión.',
        })
      }
      onCreated(res.data.id)
      onClose()
    } catch (err: unknown) {
      // El mensaje depende del código de estado —cada uno explica algo
      // distinto—, pero el texto del servidor pasa por `formatApiError`: el
      // `detail` de un 422 es un array de objetos y meterlo en el
      // `<p role="alert">` de abajo haría que React lanzara.
      const status = estadoDeError(err)
      if (status === 409) {
        setError(formatApiError(err, 'Ese correo ya tiene cuenta.'))
      } else if (status === 403) {
        setError('No tienes permiso para dar de alta cuentas.')
      } else if (status === 422) {
        setError(formatApiError(err, 'Revisa el correo, el nombre y el motivo.'))
      } else {
        setError('No se pudo crear la cuenta. Inténtalo de nuevo.')
      }
    } finally {
      setSubmitting(false)
    }
  }

  // La guarda de `submitting` vale para todo lo que cierra: Escape, el fondo,
  // la X y «Cancelar». Cerrar con la petición en vuelo dejaría una cuenta
  // creada sin que quien la pidió llegue a ver el resultado ni su ficha.
  function handleClose() {
    if (submitting) return
    onClose()
  }

  // Foco dentro, Escape y devolución al cerrar, antes del return condicional.
  useDialogoModal(open, panelRef, handleClose)

  if (!open) return null

  return (
    <div
      role="presentation"
      onClick={handleClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 60,
        background: 'rgba(26,17,16,0.38)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="alta-revision-titulo"
        onClick={(e) => e.stopPropagation()}
        style={{
          background: 'var(--white)',
          borderRadius: 16,
          border: '1px solid var(--ink-200)',
          width: '100%',
          maxWidth: 480,
          maxHeight: 'calc(100dvh - 32px)',
          overflowY: 'auto',
          padding: 24,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, marginBottom: 14 }}>
          <UserPlus
            size={18}
            aria-hidden="true"
            style={{ marginTop: 2, color: 'var(--mabel-600)', flexShrink: 0 }}
          />
          <div style={{ flex: 1 }}>
            <h2
              id="alta-revision-titulo"
              style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--ink-900)' }}
            >
              Dar de alta a revisión clínica
            </h2>
            <p
              style={{
                margin: '6px 0 0',
                fontSize: 'var(--text-sm)',
                color: 'var(--ink-500)',
                lineHeight: 1.5,
              }}
            >
              Crea la cuenta de la persona de Bienestar que atenderá los eventos de seguridad. Es
              para quien todavía no tiene cuenta en Mabel IA; si ya la tiene, dale el rol desde su
              ficha.
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={submitting}
            aria-label="Cerrar"
            style={{
              background: 'none',
              border: 'none',
              cursor: submitting ? 'not-allowed' : 'pointer',
              color: 'var(--ink-500)',
              opacity: submitting ? 0.4 : 1,
            }}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        {/*
          Lo que gana la persona, con las mismas palabras que `ChangeRoleModal`
          al conceder el rol: el nombre del rol no explica nada por sí solo, lo
          que se reparte es el permiso de ver a quién corresponde una alerta.
        */}
        <p
          style={{
            margin: '0 0 6px',
            fontSize: 'var(--text-sm)',
            color: 'var(--ink-600)',
            lineHeight: 1.5,
          }}
        >
          Con este rol:
        </p>
        <ul
          style={{
            margin: '0 0 16px',
            paddingLeft: 18,
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            fontSize: 'var(--text-sm)',
            color: 'var(--ink-700)',
            lineHeight: 1.5,
          }}
        >
          <li>
            Podrá ver el <strong>nombre y el correo completos</strong> de cualquier estudiante que
            active una alerta de riesgo. Es el único rol que puede: para el resto del panel,
            incluida la administración, esas cuentas siguen enmascaradas.
          </li>
          <li>Entrará al módulo de eventos de seguridad y podrá atenderlos.</li>
          <li>
            Cada identidad que consulte queda registrada en la bitácora, con su nombre y la fecha.
          </li>
        </ul>

        <label
          htmlFor="alta-revision-correo"
          style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 600, marginBottom: 5 }}
        >
          Correo
        </label>
        <input
          id="alta-revision-correo"
          type="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value)
            if (error) setError(null)
          }}
          maxLength={MAX_EMAIL_LENGTH}
          autoComplete="off"
          disabled={submitting}
          placeholder="correo@universidad.edu.co"
          style={{
            width: '100%',
            padding: '9px 11px',
            fontSize: 'var(--text-base)',
            borderRadius: 9,
            border: '1px solid var(--ink-200)',
            marginBottom: 14,
          }}
        />

        <label
          htmlFor="alta-revision-nombre"
          style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 600, marginBottom: 5 }}
        >
          Nombre
        </label>
        <input
          id="alta-revision-nombre"
          type="text"
          value={nombre}
          onChange={(e) => {
            setNombre(e.target.value)
            if (error) setError(null)
          }}
          maxLength={MAX_NAME_LENGTH}
          autoComplete="off"
          disabled={submitting}
          placeholder="Nombre y apellido"
          style={{
            width: '100%',
            padding: '9px 11px',
            fontSize: 'var(--text-base)',
            borderRadius: 9,
            border: '1px solid var(--ink-200)',
            marginBottom: 14,
          }}
        />

        <label
          htmlFor="alta-revision-motivo"
          style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 600, marginBottom: 5 }}
        >
          Motivo
        </label>
        <textarea
          id="alta-revision-motivo"
          value={reason}
          onChange={(e) => {
            setReason(e.target.value.slice(0, MAX_REASON_LENGTH))
            if (error) setError(null)
          }}
          rows={3}
          disabled={submitting}
          placeholder="Por qué se le da acceso. Queda en la bitácora."
          style={{
            width: '100%',
            padding: '9px 11px',
            fontSize: 'var(--text-base)',
            borderRadius: 9,
            border: '1px solid var(--ink-200)',
            resize: 'vertical',
            fontFamily: 'inherit',
          }}
        />
        <p style={{ margin: '5px 0 14px', fontSize: 'var(--text-xs)', color: 'var(--ink-500)' }}>
          {motivoCorto
            ? `Mínimo ${MIN_REASON_LENGTH} caracteres.`
            : `${reason.trim().length} / ${MAX_REASON_LENGTH}`}
        </p>

        <p
          style={{
            margin: '0 0 14px',
            fontSize: 'var(--text-xs)',
            color: 'var(--ink-500)',
            lineHeight: 1.5,
          }}
        >
          Le llegará un correo con un enlace para elegir su contraseña. El enlace dura 72 horas; si
          caduca, puede pedir otro con «¿Olvidaste tu contraseña?» al iniciar sesión.
        </p>

        {error && (
          <p
            role="alert"
            style={{
              margin: '0 0 12px',
              fontSize: 'var(--text-sm)',
              color: 'var(--danger-700)',
              background: 'var(--danger-50)',
              border: '1px solid var(--danger-200)',
              borderRadius: 9,
              padding: '9px 11px',
            }}
          >
            {error}
          </p>
        )}

        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button
            type="button"
            onClick={handleClose}
            disabled={submitting}
            style={{
              padding: '8px 14px',
              borderRadius: 8,
              border: '1px solid var(--ink-200)',
              background: 'transparent',
              color: 'var(--ink-600)',
              fontSize: 'var(--text-sm)',
              fontWeight: 600,
              cursor: submitting ? 'not-allowed' : 'pointer',
              opacity: submitting ? 0.5 : 1,
            }}
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={!puedeEnviar}
            style={{
              padding: '8px 14px',
              borderRadius: 8,
              border: '1px solid var(--mabel-600)',
              background: 'var(--mabel-600)',
              color: '#fff',
              fontSize: 'var(--text-sm)',
              fontWeight: 600,
              cursor: puedeEnviar ? 'pointer' : 'not-allowed',
              opacity: puedeEnviar ? 1 : 0.5,
            }}
          >
            {submitting ? 'Dando de alta…' : 'Dar de alta'}
          </button>
        </div>
      </div>
    </div>
  )
}
