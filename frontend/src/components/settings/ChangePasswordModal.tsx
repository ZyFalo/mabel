import { useEffect, useId, useRef, useState } from 'react'
import { Lock, Mail, X } from 'lucide-react'
import apiClient from '../../api/client'
import { formatApiError } from '../../utils/apiError'
import { useAuthStore } from '../../stores/authStore'
import { useToastStore } from '../../stores/toastStore'
import Input from './primitives/Input'
import PrimaryButton from './primitives/PrimaryButton'
import { useDialogoModal } from '../../hooks/useDialogoModal'
import Scrollable from '../ui/Scrollable'
import PasswordRules from '../auth/PasswordRules'
import { passwordMeetsRules } from '../../utils/passwordRules'

interface ChangePasswordModalProps {
  open: boolean
  onClose: () => void
}

/**
 * Tres vistas en el mismo diálogo. `enlace` y `enviado` existen desde el
 * 2026-09-23 (pedido del PO): quien no recuerda su contraseña actual la
 * recuperaba cerrando sesión e yendo a «¿Olvidaste tu contraseña?» del
 * inicio de sesión. Ahora pide el enlace desde aquí, sin salir: se usa el
 * mismo envío que esa pantalla, con el correo de la sesión.
 */
type Vista = 'formulario' | 'enlace' | 'enviado'

const estiloTitulo = {
  fontSize: 20,
  fontWeight: 700,
  color: 'var(--ink-900)',
  margin: '0 0 4px',
  fontFamily: 'var(--font-sans)',
  letterSpacing: '-0.015em',
} as const

const estiloEntradilla = {
  fontSize: 13,
  color: 'var(--ink-500)',
  margin: '0 0 18px',
  lineHeight: 1.55,
} as const

const estiloBotones = {
  display: 'flex',
  gap: 10,
  marginTop: 20,
  justifyContent: 'flex-end',
} as const

const estiloSecundario = {
  padding: '10px 18px',
  background: 'transparent',
  color: 'var(--ink-700)',
  border: '1px solid var(--ink-300)',
  borderRadius: 10,
  fontSize: 13.5,
  fontWeight: 600,
  cursor: 'pointer',
  fontFamily: 'var(--font-sans)',
} as const

const estiloApagado = { opacity: 0.5, cursor: 'not-allowed' } as const

/**
 * Lo que espera, como mucho, cada una de las dos peticiones del diálogo.
 * Mientras hay una en curso el diálogo no se cierra, y el cliente no pone
 * plazo por su cuenta: sin este, una red que se quedara a medias lo dejaría
 * abierto hasta recargar la página. El servidor responde en menos de un
 * segundo.
 */
const PLAZO_DE_LA_PETICION_MS = 30_000

/**
 * Lo montan los Ajustes del estudiante y, desde el 2026-10-13, el panel de
 * administración (`AdminLayout`), para las cuentas de personal.
 *
 * El diálogo solo existe mientras está abierto, y con él lo que se haya
 * escrito. Hasta ese día el componente seguía montado al cerrarse —el panel
 * lo tiene montado toda la sesión— y conservaba las contraseñas tecleadas y
 * canceladas: quien lo reabriera las encontraba en sus campos, a un clic del
 * ojo que las enseña. Solo se devolvían al principio la vista y su error.
 */
export default function ChangePasswordModal({ open, onClose }: ChangePasswordModalProps) {
  return open ? <ChangePasswordDialog onClose={onClose} /> : null
}

function ChangePasswordDialog({ onClose }: Pick<ChangePasswordModalProps, 'onClose'>) {
  // Diálogo de verdad: el foco entra, no se escapa con el tabulador y
  // vuelve a su sitio al cerrar. Declaraba una capa modal sin nada de
  // esto, así que con el teclado se recorría la página de detrás.
  const panelRef = useRef<HTMLDivElement | null>(null)
  const tituloId = useId()

  const addToast = useToastStore((s) => s.addToast)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const email = useAuthStore((s) => s.user?.email ?? '')
  const setToken = useAuthStore((s) => s.setToken)
  const [vista, setVista] = useState<Vista>('formulario')
  const [enviando, setEnviando] = useState(false)
  const [errorEnlace, setErrorEnlace] = useState('')

  // Con una petición en curso —guardar, o enviar el enlace— el diálogo no se
  // cierra, ni con Escape ni con el fondo, y «Cancelar», «Volver» y la × se
  // apagan. Deja de existir al cerrarse: la petición se quedaría sin sitio
  // donde decir que falló, y si terminara bien cerraría el diálogo que se
  // hubiera vuelto a abrir entretanto. No se queda atrapado: las dos
  // peticiones llevan plazo (`PLAZO_DE_LA_PETICION_MS`).
  const busy = saving || enviando
  function handleClose() {
    if (busy) return
    onClose()
  }
  useDialogoModal(true, panelRef, handleClose)
  const tituloRef = useRef<HTMLHeadingElement | null>(null)
  // Al volver al formulario, el foco regresa al enlace que abrió la vista.
  const enlaceRef = useRef<HTMLButtonElement | null>(null)
  const volviendoRef = useRef(false)

  // Al cambiar de vista, el foco va al título nuevo: quien usa un lector de
  // pantalla oye dónde está, y el botón que pulsó ya no existe.
  useEffect(() => {
    if (vista !== 'formulario') {
      tituloRef.current?.focus()
    } else if (volviendoRef.current) {
      volviendoRef.current = false
      enlaceRef.current?.focus()
    }
  }, [vista])

  async function enviarEnlace() {
    setErrorEnlace('')
    setEnviando(true)
    try {
      await apiClient.post('/auth/forgot-password', { email }, { timeout: PLAZO_DE_LA_PETICION_MS })
      setVista('enviado')
    } catch (err: unknown) {
      // El envío responde igual exista el correo o no, así que aquí solo
      // llegan un 429 —ya se pidieron varios enlaces— o un fallo de red.
      // El 429 trae en `detail` cuánto esperar.
      setErrorEnlace(formatApiError(err, 'No pudimos enviar el enlace. Inténtalo de nuevo.'))
    } finally {
      setEnviando(false)
    }
  }

  const passwordsMatch = newPassword === confirmPassword
  // Quinta regla, exclusiva de esta pantalla: `AccountService` rechaza
  // con 400 SAME_PASSWORD si la nueva coincide con la actual. No vive en
  // `validate_password_strength`, así que no va en el componente
  // compartido — se pasa por `extra`. Mientras el campo «actual» esté
  // vacío la damos por cumplida: todavía no hay nada con qué comparar y
  // marcarla en pendiente sería un reproche sin motivo.
  const differsFromCurrent = newPassword.length > 0 && newPassword !== currentPassword
  const isValid =
    currentPassword.length > 0 &&
    passwordMeetsRules(newPassword) &&
    differsFromCurrent &&
    passwordsMatch &&
    confirmPassword.length > 0

  async function handleSubmit() {
    setError('')
    setSaving(true)
    try {
      const res = await apiClient.put<{ access_token?: unknown }>(
        '/auth/change-password',
        { current_password: currentPassword, new_password: newPassword },
        { timeout: PLAZO_DE_LA_PETICION_MS },
      )
      // Cambiarla cierra todas las sesiones de la cuenta, también la de este
      // token (SEG-07, 2026-10-17). El servidor manda uno nuevo para este
      // dispositivo, que vence cuando vencía el anterior; sin guardarlo, la
      // petición siguiente sería un 401 y la persona saldría de la aplicación
      // justo después de cambiarla. Sin token en la respuesta —un servidor
      // anterior—, se queda el que había.
      const nuevo = res.data?.access_token
      if (typeof nuevo === 'string' && nuevo) setToken(nuevo)
      addToast({ type: 'success', message: 'Contraseña actualizada' })
      onClose()
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response?.status
      if (status === 403) {
        // WRONG_PASSWORD. Un 403 y no un 401 desde el 2026-10-13: el 401 de
        // una ruta con sesión lo toma el interceptor de `api/client.ts` por
        // sesión caducada, y a quien solo se había equivocado al escribirla le
        // borraba el token y le abría «Sesión expirada» encima de este aviso.
        setError(
          'La contraseña actual no es correcta. Vuelve a escribirla o pulsa «¿No la recuerdas?».',
        )
      } else if (status === 400) {
        // Único 400 del endpoint: SAME_PASSWORD. Texto propio porque el
        // `detail` del backend viaja sin tildes.
        setError('Tu nueva contraseña debe ser distinta de la actual.')
      } else {
        // El resto —incluido el 422, cuyo `detail` es un ARRAY de objetos
        // que al renderizarse rompe el render de React— por el formateador.
        setError(formatApiError(err, 'No pudimos cambiar tu contraseña. Inténtalo de nuevo.'))
      }
    } finally {
      setSaving(false)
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
      <div style={{ position: 'absolute', inset: 0 }} onClick={handleClose} aria-hidden />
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
          width: 'min(100%, 480px)',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <button
          onClick={handleClose}
          disabled={busy}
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
            ...(busy ? estiloApagado : null),
          }}
          onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--ink-100)')}
          onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
        >
          <X size={16} />
        </button>
        <Scrollable style={{ padding: '24px 26px' }}>
          {vista === 'formulario' && (
            <>
              <h2 id={tituloId} style={estiloTitulo}>
                Cambiar contraseña
              </h2>
              <p style={estiloEntradilla}>Asegúrate de elegir una contraseña fuerte.</p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'baseline',
                      justifyContent: 'space-between',
                      gap: 12,
                      marginBottom: 6,
                    }}
                  >
                    <label
                      htmlFor="clave-actual"
                      style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-700)' }}
                    >
                      Contraseña actual
                    </label>
                    {email && (
                      <button
                        ref={enlaceRef}
                        type="button"
                        onClick={() => setVista('enlace')}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          padding: '4px 2px',
                          minHeight: 24,
                          fontSize: 13,
                          fontWeight: 600,
                          color: 'var(--mabel-600)',
                          cursor: 'pointer',
                          fontFamily: 'var(--font-sans)',
                        }}
                      >
                        ¿No la recuerdas?
                      </button>
                    )}
                  </div>
                  <Input
                    value={currentPassword}
                    onChange={(v) => {
                      setCurrentPassword(v)
                      setError('')
                    }}
                    type="password"
                    prefix={<Lock size={16} />}
                    id="clave-actual"
                  />
                </div>
                <div>
                  <label
                    htmlFor="clave-nueva"
                    style={{
                      display: 'block',
                      fontSize: 13,
                      fontWeight: 600,
                      color: 'var(--ink-700)',
                      marginBottom: 6,
                    }}
                  >
                    Nueva contraseña
                  </label>
                  <Input
                    value={newPassword}
                    onChange={(v) => {
                      setNewPassword(v)
                      // Igual que en el campo «actual»: corregir retira el
                      // aviso del intento anterior, para que el rojo no
                      // conviva con los requisitos ya en verde.
                      setError('')
                    }}
                    type="password"
                    prefix={<Lock size={16} />}
                    id="clave-nueva"
                  />
                  {/* Las cuatro reglas del backend más la propia de esta
                    pantalla, todas visibles desde que se abre el modal. */}
                  <PasswordRules
                    password={newPassword}
                    extra={[{ label: 'Distinta de tu contraseña actual', ok: differsFromCurrent }]}
                  />
                </div>
                <div>
                  <label
                    htmlFor="clave-confirmar"
                    style={{
                      display: 'block',
                      fontSize: 13,
                      fontWeight: 600,
                      color: 'var(--ink-700)',
                      marginBottom: 6,
                    }}
                  >
                    Confirmar nueva contraseña
                  </label>
                  <Input
                    value={confirmPassword}
                    onChange={setConfirmPassword}
                    type="password"
                    prefix={<Lock size={16} />}
                    error={
                      confirmPassword.length > 0 && !passwordsMatch
                        ? 'Las contraseñas no coinciden'
                        : undefined
                    }
                    id="clave-confirmar"
                  />
                </div>
              </div>

              {error && (
                <p style={{ fontSize: 13, marginTop: 12, color: 'var(--danger-600)' }}>{error}</p>
              )}

              <div style={estiloBotones}>
                <button
                  onClick={handleClose}
                  disabled={busy}
                  style={{ ...estiloSecundario, ...(busy ? estiloApagado : null) }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--ink-100)')}
                  onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                >
                  Cancelar
                </button>
                <PrimaryButton onClick={handleSubmit} disabled={!isValid || saving}>
                  {saving ? 'Cambiando...' : 'Cambiar contraseña'}
                </PrimaryButton>
              </div>
            </>
          )}

          {vista === 'enlace' && (
            <>
              <h2 id={tituloId} ref={tituloRef} tabIndex={-1} style={estiloTitulo}>
                Crear una contraseña nueva
              </h2>
              <p style={estiloEntradilla}>
                Te enviaremos un enlace a{' '}
                <strong style={{ color: 'var(--ink-900)' }}>{email}</strong> para que crees una
                contraseña nueva sin necesidad de la actual. Al crearla se cerrarán todas tus
                sesiones, también esta, y entrarás con la contraseña nueva.
              </p>

              {errorEnlace && (
                <p role="alert" style={{ fontSize: 13, marginTop: 4, color: 'var(--danger-600)' }}>
                  {errorEnlace}
                </p>
              )}

              <div style={estiloBotones}>
                <button
                  type="button"
                  onClick={() => {
                    setErrorEnlace('')
                    volviendoRef.current = true
                    setVista('formulario')
                  }}
                  disabled={busy}
                  style={{ ...estiloSecundario, ...(busy ? estiloApagado : null) }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--ink-100)')}
                  onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                >
                  Volver
                </button>
                <PrimaryButton onClick={enviarEnlace} disabled={enviando}>
                  {enviando ? 'Enviando...' : 'Enviar enlace'}
                </PrimaryButton>
              </div>
            </>
          )}

          {vista === 'enviado' && (
            <>
              <h2 id={tituloId} ref={tituloRef} tabIndex={-1} style={estiloTitulo}>
                <Mail
                  size={18}
                  aria-hidden
                  style={{ marginRight: 8, verticalAlign: '-2px', color: 'var(--success-600)' }}
                />
                Revisa tu correo
              </h2>
              {/* El mismo aviso que «¿Olvidaste tu contraseña?»: medido el
                  2026-09-19, el correo tarda unos minutos en aparecer en
                  Microsoft 365, y sin avisarlo se vuelve a pedir. */}
              <p style={estiloEntradilla}>
                Te enviamos el enlace a <strong style={{ color: 'var(--ink-900)' }}>{email}</strong>
                . Puede tardar unos minutos; si no lo ves, revisa la carpeta de spam. Tu sesión
                sigue abierta.
              </p>
              <div style={estiloBotones}>
                <PrimaryButton onClick={onClose}>Entendido</PrimaryButton>
              </div>
            </>
          )}
        </Scrollable>
      </div>
    </div>
  )
}
