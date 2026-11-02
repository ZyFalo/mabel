import { FormEvent, useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Mail, Lock, ArrowRight, ArrowLeft } from 'lucide-react'
import apiClient from '../api/client'
import { formatApiError } from '../utils/apiError'
import { useAuthStore } from '../stores/authStore'
import { useIsPWA } from '../hooks/useIsPWA'
import { homeForRole } from '../constants/roles'
import AuthShell from '../components/auth/AuthShell'
import { RetratoDeBienvenida } from '../components/auth/RetratoDeEntrada'
import Input from '../components/settings/primitives/Input'
import { useCorreoInstitucional } from '../hooks/useCorreoInstitucional'

export default function Login() {
  const navigate = useNavigate()
  const { ejemplo } = useCorreoInstitucional()
  const location = useLocation()
  const login = useAuthStore((s) => s.login)
  const isPWA = useIsPWA()
  const [form, setForm] = useState({ email: '', password: '', remember_me: false })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [successToast, setSuccessToast] = useState('')

  useEffect(() => {
    const state = location.state as { toast?: string; email?: string } | null
    if (!state?.toast && !state?.email) return

    if (state.toast) setSuccessToast(state.toast)
    // El correo recién registrado viaja por el mismo canal que el aviso
    // de éxito. Sin prerrellenarlo, el autorrelleno del navegador metía
    // aquí OTRA cuenta guardada y el primer intento fallaba: rojo de
    // «credenciales inválidas» bajo el verde de «cuenta creada», sin
    // pista de que el correo era el problema.
    const prefill = state.email
    if (prefill) setForm((f) => ({ ...f, email: prefill }))

    // Avoid `window.history.replaceState({}, '')` — that wipes React
    // Router's internal `{key, usr}` history entry. Use navigate(...)
    // with replace+null state instead.
    navigate(location.pathname + location.search, {
      replace: true,
      state: null,
    })
  }, [location, navigate])

  async function handleSubmit(ev: FormEvent) {
    ev.preventDefault()
    setError('')
    // El verde de «cuenta creada» se retira al intentar entrar: ya hizo
    // su trabajo. Si el intento falla, la pantalla dice UNA cosa —lo que
    // pasó ahora— y no dos que se contradicen.
    setSuccessToast('')
    setLoading(true)

    try {
      // F4 (2026-05-25): si la app corre instalada como PWA, forzamos
      // remember_me=true para que el JWT dure 7 días en lugar de 24h.
      // Razón: al cerrar la PWA el localStorage NO se borra, pero el
      // token sí expira por el `exp` del JWT — el usuario percibe eso
      // como "se desloguea al cerrar". El techo práctico en iOS es de
      // 7 días por ITP, por lo que extender más allá no aporta sin
      // refresh tokens (decisión PO: no introducir refresh tokens en
      // esta iteración).
      const payload = isPWA ? { ...form, remember_me: true } : form
      const res = await apiClient.post('/auth/login', payload)
      login(res.data.access_token, res.data.user)
      // El aterrizaje sale del MISMO mapa que usa RoleGuard para
      // redirigir (`ROLE_HOME`). Con el ternario anterior —admin a
      // /admin, todo lo demás a /home— el revisor clínico caía en la
      // zona de estudiante y el guardia lo rebotaba acto seguido: un
      // parpadeo justo después de teclear la contraseña. Dos listas de
      // roles en dos archivos acaban divergiendo; una sola, no.
      navigate(homeForRole(res.data.user.role), { replace: true })
    } catch (err: unknown) {
      const response = (err as { response?: { status?: number; data?: { detail?: unknown } } })
        ?.response
      const detail = response?.data?.detail
      if (
        response?.status === 403 &&
        typeof detail === 'string' &&
        detail.startsWith('Cuenta deshabilitada')
      ) {
        setError(detail)
      } else if (response?.status === 401) {
        // Mensaje propio, no el `detail` del backend: «Credenciales
        // inválidas» no dice qué hacer. El enlace de recuperar contraseña
        // está a la vista, justo encima.
        setError('Correo o contraseña incorrectos. Revísalos e inténtalo de nuevo.')
      } else {
        // Resto de formas —incluido el 422, cuyo `detail` es un ARRAY de
        // objetos que al meterse en un nodo de texto rompe el render de
        // React— por el formateador.
        setError(
          formatApiError(err, 'No pudimos iniciar sesión. Inténtalo de nuevo en un momento.'),
        )
      }
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthShell
      compactHero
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
            Bienvenido
            <br />
            de vuelta.
          </p>
          <p style={{ fontSize: 15, opacity: 0.85, margin: 0, maxWidth: 380, lineHeight: 1.55 }}>
            Inicia sesión para continuar tu camino de bienestar con Mabel IA.
          </p>
        </div>
      }
    >
      <div>
        <Link to="/" className="auth-back-link">
          <ArrowLeft size={14} strokeWidth={2.25} />
          Volver al inicio
        </Link>
        {/* Mabel encima del título, en escritorio (petición del PO,
            2026-10-18): aquí cabe sin bajar «Iniciar sesión» de la pantalla. */}
        <RetratoDeBienvenida />
        <div className="entrada-encabezado">
          <h1
            id="titulo-login"
            style={{
              fontSize: 26,
              fontWeight: 700,
              margin: '0 0 6px',
              letterSpacing: '-0.015em',
              color: 'var(--ink-900)',
              fontFamily: 'var(--font-sans)',
            }}
          >
            Iniciar sesión
          </h1>
          <p style={{ fontSize: 13.5, color: 'var(--ink-500)', margin: '0 0 24px' }}>
            Ingresa tus credenciales para continuar.
          </p>
        </div>

        {successToast && (
          <div
            style={{
              marginBottom: 16,
              padding: '10px 12px',
              fontSize: 13,
              borderRadius: 10,
              background: 'var(--success-50)',
              color: 'var(--success-700)',
              border: '1px solid var(--success-200)',
            }}
          >
            {successToast}
          </div>
        )}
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

        {/* Un <form> solo cuenta como landmark cuando tiene nombre; sin él
            es un contenedor mudo que no aparece en la lista de regiones. Se
            lo da el encabezado que ya estaba encima, sin texto nuevo que
            pueda quedar desincronizado. */}
        <form
          onSubmit={handleSubmit}
          aria-labelledby="titulo-login"
          style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
        >
          <div>
            <label
              htmlFor="entrar-correo"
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
              value={form.email}
              onChange={(v) => setForm({ ...form, email: v })}
              type="email"
              placeholder={ejemplo('tu.nombre')}
              prefix={<Mail size={16} />}
              id="entrar-correo"
              // Sin esta pista, el gestor del navegador rellena CUALQUIER
              // cuenta que tenga guardada de este sitio. En el QA, una
              // estudiante recién registrada llegó aquí y se encontró el
              // correo de otra cuenta: pulsó sin mirar y leyó «credenciales
              // inválidas» bajo el «cuenta creada» en verde. El prerrelleno
              // por estado ya lo evita; esto se lo dice también al navegador,
              // que es quien compite por rellenar el campo.
              autoComplete="username"
            />
          </div>
          <div>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 6,
              }}
            >
              <label
                htmlFor="entrar-contrasena"
                style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-700)' }}
              >
                Contraseña
              </label>
              <Link
                to="/forgot-password"
                style={{
                  fontSize: 12,
                  color: 'var(--mabel-600)',
                  fontWeight: 600,
                  textDecoration: 'none',
                }}
              >
                ¿Olvidaste tu contraseña?
              </Link>
            </div>
            <Input
              value={form.password}
              onChange={(v) => setForm({ ...form, password: v })}
              type="password"
              placeholder="Tu contraseña"
              prefix={<Lock size={16} />}
              id="entrar-contrasena"
              autoComplete="current-password"
            />
          </div>

          {/* En modo PWA forzamos remember_me=true implícitamente, por
              eso ocultamos el control para no exponer una opción que
              no tiene efecto (decisión PO 2026-05-25). */}
          {!isPWA && (
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 13,
                color: 'var(--ink-700)',
                cursor: 'pointer',
                marginTop: 2,
              }}
            >
              <input
                type="checkbox"
                checked={form.remember_me}
                onChange={(e) => setForm({ ...form, remember_me: e.target.checked })}
                style={{ accentColor: 'var(--mabel-600)', width: 16, height: 16 }}
              />
              Recordarme
            </label>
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
              background: loading ? 'var(--mabel-700)' : 'var(--mabel-600)',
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
              marginTop: 8,
            }}
            onMouseEnter={(e) => {
              if (!loading) e.currentTarget.style.background = 'var(--mabel-700)'
            }}
            onMouseLeave={(e) => {
              if (!loading) e.currentTarget.style.background = 'var(--mabel-600)'
            }}
          >
            {loading ? 'Ingresando...' : 'Iniciar sesión'}
            {!loading && <ArrowRight size={15} strokeWidth={2.25} />}
          </button>
        </form>

        <div
          style={{
            textAlign: 'center',
            marginTop: 22,
            fontSize: 13,
            color: 'var(--ink-600)',
          }}
        >
          ¿No tienes cuenta?{' '}
          <Link
            to="/register"
            style={{ color: 'var(--mabel-600)', fontWeight: 600, textDecoration: 'none' }}
          >
            Crear cuenta nueva
          </Link>
        </div>
      </div>
    </AuthShell>
  )
}
