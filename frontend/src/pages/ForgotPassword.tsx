import { FormEvent, useState } from 'react'
import { Link } from 'react-router-dom'
import { Mail, ArrowLeft, ArrowRight, Check } from 'lucide-react'
import { pedirEnlaceDeRecuperacion } from '../api/cuenta'
import { esFalloDeRed, estadoDeError, formatApiError } from '../utils/apiError'
import AuthShell from '../components/auth/AuthShell'
import EscudoDeBienvenida from '../components/auth/EscudoDeBienvenida'
import Input from '../components/settings/primitives/Input'
import { useCorreoInstitucional } from '../hooks/useCorreoInstitucional'

export default function ForgotPassword() {
  const { ejemplo } = useCorreoInstitucional()
  const [email, setEmail] = useState('')
  const [loading, setLoading] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')

  async function handleSubmit(ev: FormEvent) {
    ev.preventDefault()
    setLoading(true)
    setError('')
    try {
      await pedirEnlaceDeRecuperacion(email)
      setSent(true)
    } catch (err) {
      // El 429 (R-4) sí se enseña: el límite cuenta igual exista el correo
      // o no, así que no revela nada, y decir «te lo enviamos» sería falso.
      if (estadoDeError(err) === 429) {
        setError(formatApiError(err, 'Espera un poco antes de pedir otro enlace.'))
      } else if (esFalloDeRed(err) && navigator.onLine === false) {
        // Sin conexión la petición no salió: tampoco revela nada de la cuenta,
        // y decir «te lo enviamos» sería falso (2026-12-07). Solo si el aparato
        // sabe que no tiene red: una conexión que se corta después de que el
        // servidor envió el correo también da un fallo de red, y ahí el enlace
        // sí salió. Un plazo agotado tampoco entra: pudo deberse a lo que el
        // servidor hacía con la cuenta.
        setError('No pudimos enviar la solicitud. Revisa tu conexión e inténtalo de nuevo.')
      } else {
        // Mismo path success que el OK por anti-enumeracion (D-03): el
        // usuario nunca debe poder distinguir "email existe" de "email no
        // existe" desde el resultado de este endpoint.
        setSent(true)
      }
    } finally {
      setLoading(false)
    }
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
            Recupera tu
            <br />
            acceso.
          </p>
          <p style={{ fontSize: 15, opacity: 0.85, margin: 0, maxWidth: 380, lineHeight: 1.55 }}>
            Te enviaremos un enlace seguro a tu correo institucional para restablecer tu contraseña.
          </p>
        </div>
      }
    >
      <div>
        <Link to="/login" className="auth-back-link">
          <ArrowLeft size={14} strokeWidth={2.25} />
          Volver al inicio de sesión
        </Link>
        {/* El escudo encima del título, en escritorio (decisión 79), como en
            «Iniciar sesión». */}
        <EscudoDeBienvenida />
        <div className="entrada-encabezado">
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
            Recuperar contraseña
          </h1>
          <p style={{ fontSize: 13.5, color: 'var(--ink-500)', margin: '0 0 18px' }}>
            Ingresa tu correo institucional y te enviaremos instrucciones.
          </p>
        </div>

        {/* Aquí vivía un aviso de que el envío por correo «aún no está
            disponible en esta versión» y que había que escribirle al
            administrador. Era cierto: el token se creaba y no se lo
            entregaba nadie. Dejó de serlo el 2026-09-19, cuando se cableó
            el envío (`EmailService` → Resend), y un aviso que contradice
            al sistema es peor que no tener aviso: manda a la gente a pedir
            ayuda por un canal que ya no hace falta. */}

        {sent ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div
              style={{
                display: 'flex',
                gap: 10,
                padding: '14px 16px',
                fontSize: 13,
                borderRadius: 12,
                background: 'var(--success-50)',
                color: 'var(--success-700)',
                border: '1px solid var(--success-200)',
                alignItems: 'flex-start',
              }}
            >
              <Check size={16} style={{ marginTop: 2, flexShrink: 0 }} />
              {/* «Puede tardar unos minutos» no es una excusa preventiva: medido
                  el 2026-09-19 con un envío real, Resend entregó en menos de un
                  minuto y el correo apareció en la bandeja 3 minutos después. Ese
                  hueco ocurre dentro del proveedor del destinatario —Microsoft 365
                  en el caso de la UMB— escaneando el mensaje, y no lo podemos
                  acelerar. Sin este aviso, quien no lo ve en 30 segundos da por
                  fallado el envío y vuelve a pedirlo. */}
              <span>
                Si el correo está registrado, recibirás un enlace en breve. Puede tardar unos
                minutos; si no lo ves, revisa la carpeta de spam.
              </span>
            </div>
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
          >
            <div>
              <label
                htmlFor="recuperar-correo"
                style={{
                  display: 'block',
                  fontSize: 13,
                  fontWeight: 600,
                  color: 'var(--ink-700)',
                  marginBottom: 6,
                }}
              >
                Correo institucional
              </label>
              <Input
                value={email}
                onChange={setEmail}
                type="email"
                placeholder={ejemplo('tu.nombre')}
                prefix={<Mail size={16} />}
                id="recuperar-correo"
              />
            </div>
            {error && (
              <p role="alert" style={{ fontSize: 13, margin: 0, color: 'var(--danger-600)' }}>
                {error}
              </p>
            )}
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
              {loading ? 'Enviando...' : 'Enviar enlace'}
              {!loading && <ArrowRight size={15} strokeWidth={2.25} />}
            </button>
          </form>
        )}
      </div>
    </AuthShell>
  )
}
