import { useEffect, useRef, useState } from 'react'
import { Mail, X } from 'lucide-react'
import apiClient from '../../api/client'
import { useToastStore } from '../../stores/toastStore'
import { useDialogoModal } from '../../hooks/useDialogoModal'
// Tipo, no valor: `import type` se borra al compilar, así que este módulo
// no arrastra en tiempo de ejecución al panel que lo renderiza.
import type { RawUserDetail } from './UserDetailDrawer'
import { formatApiError } from '../../utils/apiError'
import { useCorreoInstitucional } from '../../hooks/useCorreoInstitucional'

/**
 * ChangeEmailModal — corrige el correo de una cuenta.
 *
 * Hermano de `ChangeRoleModal` y `DisableUserModal`: misma estructura,
 * mismo mínimo de motivo y el mismo tratamiento de errores por código de
 * estado, porque las tres son acciones administrativas sobre una persona
 * que quedan escritas en la bitácora.
 *
 * Existe para que esto deje de hacerse con SQL a mano. Hasta el 2026-09-19
 * cada corrección era una sentencia escrita para la ocasión: sin validar
 * el formato, sin comprobar si otra cuenta ya usaba ese correo, y sin más
 * rastro que el que se añadiera aparte.
 *
 * Dos avisos que el cuerpo da en voz alta, porque el administrador no
 * puede adivinarlos:
 *  - el correo es la forma de entrar al sistema, así que cambiarlo cambia
 *    con qué dirección inicia sesión esa persona;
 *  - se avisa a los DOS buzones (decisión del PO). El antiguo rebotará a
 *    menudo —el motivo habitual del cambio es que ya no funciona— y eso
 *    no impide nada: los envíos van por separado.
 *
 * Solo vale el dominio institucional: es la decisión 17b del PO (2026-10-13,
 * cambio `alcances-del-admin`). Hasta el 2026-10-17 un correo externo se
 * permitía con un aviso amarillo, y con él el administrador podía mover la
 * cuenta de un estudiante a un buzón suyo y entrar con «¿Olvidaste tu
 * contraseña?». El servidor lo exige igual (422) y el diálogo no deja enviar
 * otro.
 *
 * Los dominios que valen los da el servidor, no este archivo
 * (`useCorreoInstitucional`, cambio `institucion-en-un-sitio`): son
 * `INSTITUTIONAL_EMAIL_DOMAINS`, que puede tener más de uno y cambia por
 * despliegue. Con uno solo, el error dice lo de siempre; con varios, los nombra
 * todos.
 */

interface ChangeEmailModalProps {
  open: boolean
  userId: string
  /** Nombre o email enmascarado — para nombrar a la persona en el cuerpo. */
  userLabel: string
  /** Correo actual, ya enmascarado por el backend. */
  currentEmailMasked: string
  onClose: () => void
  /** Recibe la ficha ya actualizada que devuelve el endpoint. */
  onChanged: (detail: RawUserDetail) => void
}

const MIN_REASON_LENGTH = 10
const MAX_REASON_LENGTH = 500

export default function ChangeEmailModal({
  open,
  userId,
  userLabel,
  currentEmailMasked,
  onClose,
  onChanged,
}: ChangeEmailModalProps) {
  const [email, setEmail] = useState('')
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const addToast = useToastStore((s) => s.addToast)
  const panelRef = useRef<HTMLDivElement | null>(null)
  // Los dominios se piden al abrir el diálogo, no al montarlo cerrado.
  const correoInstitucional = useCorreoInstitucional(open)

  useEffect(() => {
    if (open) {
      setEmail('')
      setReason('')
      setError(null)
      setSubmitting(false)
    }
  }, [open, userId])

  // Solo vale el dominio institucional: decisión 17b del PO (2026-10-13,
  // cambio `alcances-del-admin`). El servidor lo exige igual (422); aquí se
  // comprueba en vivo, sobre lo que hay escrito, para que el error aparezca
  // antes de pulsar y no después de la respuesta del servidor. En minúsculas,
  // como lo normaliza el servidor. Mientras no haya arroba no se dice nada:
  // quien está escribiendo la parte de antes todavía no ha dado un correo.
  const correoLimpio = email.trim()
  const esInstitucional = correoInstitucional.esInstitucional(correoLimpio)
  const dominioNoInstitucional = correoLimpio.includes('@') && !esInstitucional

  const motivoCorto = reason.trim().length < MIN_REASON_LENGTH
  const puedeEnviar = !submitting && !motivoCorto && esInstitucional

  async function handleSubmit() {
    if (!puedeEnviar) return
    setSubmitting(true)
    setError(null)
    try {
      const res = await apiClient.patch<RawUserDetail>(`/admin/users/${userId}/email`, {
        email: email.trim(),
        reason: reason.trim(),
      })
      addToast({
        type: 'success',
        message: 'Correo actualizado. Se avisó a las dos direcciones.',
      })
      onChanged(res.data)
      onClose()
    } catch (err: unknown) {
      // `formatApiError`: el `detail` de un 422 es un array de objetos y
      // renderizarlo tal cual rompe la pantalla. El servidor ya devuelve
      // mensajes legibles para 403 y 409, así que se usan tal cual.
      const status = (err as { response?: { status?: number } })?.response?.status
      if (status === 404) {
        setError(formatApiError(err, 'La cuenta ya no existe. Actualiza el listado.'))
      } else if (status === 403) {
        setError(formatApiError(err, 'No se puede cambiar el correo de esta cuenta.'))
      } else if (status === 409) {
        setError(formatApiError(err, 'Ese correo no se puede usar.'))
      } else {
        setError(formatApiError(err, 'No se pudo cambiar el correo. Inténtalo de nuevo.'))
      }
    } finally {
      setSubmitting(false)
    }
  }

  // Foco dentro, Escape y devolución al cerrar. Este es el único de los cinco
  // que no tiene `handleClose` propio —cierra con `onClose` desde el fondo—,
  // así que la guarda de `submitting` se pone aquí, para que Escape no
  // abandone un cambio de correo a medio enviar como sí protegen los otros.
  useDialogoModal(open, panelRef, () => {
    if (submitting) return
    onClose()
  })

  if (!open) return null

  return (
    <div
      role="presentation"
      onClick={onClose}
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
        aria-labelledby="cambiar-correo-titulo"
        onClick={(e) => e.stopPropagation()}
        style={{
          background: 'var(--white)',
          borderRadius: 16,
          border: '1px solid var(--ink-200)',
          width: '100%',
          maxWidth: 460,
          padding: 24,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, marginBottom: 14 }}>
          <Mail size={18} style={{ marginTop: 2, color: 'var(--mabel-600)', flexShrink: 0 }} />
          <div style={{ flex: 1 }}>
            <h2
              id="cambiar-correo-titulo"
              style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--ink-900)' }}
            >
              Cambiar el correo de {userLabel}
            </h2>
            <p
              style={{
                margin: '6px 0 0',
                fontSize: 'var(--text-sm)',
                color: 'var(--ink-500)',
                lineHeight: 1.5,
              }}
            >
              Correo actual: <strong>{currentEmailMasked}</strong>. Es la dirección con la que
              inicia sesión, así que a partir del cambio entrará con la nueva. Su contraseña no
              cambia.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--ink-500)',
            }}
          >
            <X size={16} />
          </button>
        </div>

        <label
          htmlFor="cambiar-correo-nuevo"
          style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 600, marginBottom: 5 }}
        >
          Correo nuevo
        </label>
        <input
          id="cambiar-correo-nuevo"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder={correoInstitucional.ejemplo('nombre.apellido')}
          aria-invalid={dominioNoInstitucional ? true : undefined}
          aria-describedby={dominioNoInstitucional ? 'cambiar-correo-error-dominio' : undefined}
          style={{
            width: '100%',
            padding: '9px 11px',
            fontSize: 'var(--text-base)',
            borderRadius: 9,
            border: '1px solid var(--ink-200)',
            marginBottom: dominioNoInstitucional ? 6 : 14,
          }}
        />

        {/* Sin `role="alert"`: se dispararía en cada pulsación. El contenedor
            existe siempre para que el lector de pantalla lo tenga registrado
            antes de que aparezca el texto. */}
        <div id="cambiar-correo-error-dominio" aria-live="polite">
          {dominioNoInstitucional && (
            <p style={{ margin: '0 0 14px', fontSize: 12, color: 'var(--danger-700)' }}>
              Tiene que ser un correo {correoInstitucional.etiqueta}.
            </p>
          )}
        </div>

        <label
          htmlFor="cambiar-correo-motivo"
          style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 600, marginBottom: 5 }}
        >
          Motivo
        </label>
        <textarea
          id="cambiar-correo-motivo"
          value={reason}
          onChange={(e) => setReason(e.target.value.slice(0, MAX_REASON_LENGTH))}
          rows={3}
          placeholder="Por qué se corrige. Queda en la bitácora."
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
          Se enviará un aviso a las <strong>dos</strong> direcciones. Si el correo antiguo ya no
          existe, ese aviso rebotará y no pasa nada: el cambio queda hecho igual.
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
            onClick={onClose}
            style={{
              padding: '8px 14px',
              borderRadius: 8,
              border: '1px solid var(--ink-200)',
              background: 'transparent',
              color: 'var(--ink-600)',
              fontSize: 'var(--text-sm)',
              fontWeight: 600,
              cursor: 'pointer',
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
            {submitting ? 'Cambiando…' : 'Cambiar correo'}
          </button>
        </div>
      </div>
    </div>
  )
}
