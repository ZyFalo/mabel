import { FormEvent, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { AlertTriangle, Lock, ArrowRight } from 'lucide-react'
import { comprobarEnlaceDeRecuperacion, restablecerContrasena } from '../api/cuenta'
import { formatApiError } from '../utils/apiError'
import AuthShell from '../components/auth/AuthShell'
import Input from '../components/settings/primitives/Input'
import PasswordRules from '../components/auth/PasswordRules'
import { passwordMeetsRules } from '../utils/passwordRules'
import Cargando from '../components/ui/Cargando'

export default function ResetPassword() {
  const { token } = useParams<{ token: string }>()
  const navigate = useNavigate()
  const [valid, setValid] = useState<boolean | null>(null)
  const [reason, setReason] = useState('')
  const [form, setForm] = useState({ password: '', confirm: '' })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  // Ver PasswordRules: en rojo solo después de un intento fallido.
  const [triedSubmit, setTriedSubmit] = useState(false)

  useEffect(() => {
    if (!token) return
    comprobarEnlaceDeRecuperacion(token)
      .then((enlace) => {
        setValid(enlace.valid)
        if (!enlace.valid) setReason(enlace.reason || 'invalid')
      })
      .catch(() => setValid(false))
  }, [token])

  async function handleSubmit(ev: FormEvent) {
    ev.preventDefault()
    // Sin token el formulario no se pinta (`valid` se queda en `null`): esto solo lo dice a TypeScript.
    if (!token) return
    setTriedSubmit(true)
    // Se comprueba aquí lo mismo que valida el backend. Antes solo se
    // miraba que coincidieran: una contraseña sin mayúscula viajaba al
    // servidor, volvía como 422 y el mensaje salía de `detail`, que en
    // un 422 es un ARRAY de objetos — justo la forma que rompe el render.
    if (!passwordMeetsRules(form.password)) {
      setError('Tu contraseña aún no cumple los requisitos marcados abajo.')
      return
    }
    if (form.password !== form.confirm) {
      setError('Las contraseñas no coinciden')
      return
    }
    setLoading(true)
    setError('')
    try {
      await restablecerContrasena(token, form.password)
      navigate('/login', {
        state: { toast: 'Contraseña actualizada. Inicia sesión con la nueva.' },
      })
    } catch (err: unknown) {
      setError(formatApiError(err, 'No pudimos cambiar tu contraseña. Inténtalo de nuevo.'))
    } finally {
      setLoading(false)
    }
  }

  if (valid === null) {
    return (
      <div
        style={{
          minHeight: '100vh',
          background: '#fff',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Cargando texto="Comprobando el enlace…" />
      </div>
    )
  }

  if (!valid) {
    return (
      <AuthShell
        side={
          <div>
            {/* Lema de marca, no el título de la página: por debajo de 768 px
            esta columna no se pinta (`hidden md:flex`), así que un `<h1>`
            aquí dejaba la pantalla sin encabezado de primer nivel justo en
            el móvil, que es donde se usa. El título de la página es el del
            formulario. Medido el 2026-09-17. */}
            <p
              style={{
                fontSize: 40,
                fontWeight: 700,
                margin: '0 0 14px',
                letterSpacing: '-0.02em',
                lineHeight: 1.1,
                fontFamily: 'var(--font-sans)',
              }}
            >
              Enlace no válido.
            </p>
            <p style={{ fontSize: 15, opacity: 0.85, margin: 0, maxWidth: 380, lineHeight: 1.55 }}>
              Solicita un nuevo enlace y te enviaremos las instrucciones a tu correo.
            </p>
          </div>
        }
      >
        <div style={{ textAlign: 'center' }}>
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 18 }}>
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
              <AlertTriangle size={26} />
            </div>
          </div>
          <h1
            style={{
              fontSize: 24,
              fontWeight: 700,
              margin: '0 0 10px',
              color: 'var(--ink-900)',
              fontFamily: 'var(--font-sans)',
              letterSpacing: '-0.015em',
            }}
          >
            Enlace no válido
          </h1>
          <p
            style={{
              fontSize: 14,
              color: 'var(--ink-500)',
              margin: '0 0 22px',
              lineHeight: 1.55,
            }}
          >
            {reason === 'expired'
              ? 'Este enlace ha expirado. Solicita uno nuevo.'
              : 'Este enlace no es válido o ya fue utilizado.'}
          </p>
          <Link
            to="/forgot-password"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              padding: '12px 22px',
              background: 'var(--mabel-600)',
              color: '#fff',
              borderRadius: 11,
              fontSize: 14,
              fontWeight: 600,
              textDecoration: 'none',
              boxShadow: 'var(--shadow-brand)',
            }}
          >
            Solicitar nuevo enlace
          </Link>
        </div>
      </AuthShell>
    )
  }

  return (
    <AuthShell
      side={
        <div>
          {/* Lema de marca, no el título de la página: por debajo de 768 px
            esta columna no se pinta (`hidden md:flex`), así que un `<h1>`
            aquí dejaba la pantalla sin encabezado de primer nivel justo en
            el móvil, que es donde se usa. El título de la página es el del
            formulario. Medido el 2026-09-17. */}
          <p
            style={{
              fontSize: 40,
              fontWeight: 700,
              margin: '0 0 14px',
              letterSpacing: '-0.02em',
              lineHeight: 1.1,
              fontFamily: 'var(--font-sans)',
            }}
          >
            Crea una nueva
            <br />
            contraseña.
          </p>
          <p style={{ fontSize: 15, opacity: 0.85, margin: 0, maxWidth: 380, lineHeight: 1.55 }}>
            Elige una contraseña fuerte para mantener tu cuenta segura.
          </p>
        </div>
      }
    >
      <div>
        <h1
          style={{
            fontSize: 26,
            fontWeight: 700,
            margin: '0 0 6px',
            letterSpacing: '-0.015em',
            color: 'var(--ink-900)',
            fontFamily: 'var(--font-sans)',
          }}
        >
          Nueva contraseña
        </h1>
        <p style={{ fontSize: 13.5, color: 'var(--ink-500)', margin: '0 0 24px' }}>
          Elige una contraseña fuerte para tu cuenta.
        </p>

        {error && (
          <div
            style={{
              marginBottom: 16,
              padding: '10px 12px',
              fontSize: 13,
              borderRadius: 10,
              background: 'var(--danger-50)',
              color: 'var(--danger-700)',
              border: '1px solid var(--danger-200)',
            }}
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <label
              htmlFor="nueva-contrasena"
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
              value={form.password}
              onChange={(v) => {
                setForm({ ...form, password: v })
                // El aviso del intento anterior se retira al corregir: si
                // no, el rojo convive con los requisitos ya en verde.
                setError('')
              }}
              type="password"
              placeholder="Crea tu nueva contraseña"
              prefix={<Lock size={16} />}
              id="nueva-contrasena"
            />
            {/* Las cuatro reglas, visibles desde el principio. */}
            <PasswordRules password={form.password} showErrors={triedSubmit} />
          </div>
          <div>
            <label
              htmlFor="nueva-confirmar"
              style={{
                display: 'block',
                fontSize: 13,
                fontWeight: 600,
                color: 'var(--ink-700)',
                marginBottom: 6,
              }}
            >
              Confirmar contraseña
            </label>
            <Input
              value={form.confirm}
              onChange={(v) => {
                setForm({ ...form, confirm: v })
                setError('')
              }}
              type="password"
              placeholder="Repite la nueva contraseña"
              prefix={<Lock size={16} />}
              id="nueva-confirmar"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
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
              fontSize: 14.5,
              fontWeight: 600,
              fontFamily: 'var(--font-sans)',
              boxShadow: 'var(--shadow-brand)',
              cursor: loading ? 'not-allowed' : 'pointer',
              opacity: loading ? 0.7 : 1,
              transition: 'background var(--dur-fast) var(--ease-out)',
              marginTop: 6,
            }}
            onMouseEnter={(e) => {
              if (!loading) e.currentTarget.style.background = 'var(--mabel-700)'
            }}
            onMouseLeave={(e) => {
              if (!loading) e.currentTarget.style.background = 'var(--mabel-600)'
            }}
          >
            {loading ? 'Cambiando...' : 'Cambiar contraseña'}
            {!loading && <ArrowRight size={15} strokeWidth={2.25} />}
          </button>
        </form>
      </div>
    </AuthShell>
  )
}
