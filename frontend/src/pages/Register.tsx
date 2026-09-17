import { FormEvent, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { User, Mail, Lock, ArrowRight, ArrowLeft } from 'lucide-react'
import apiClient from '../api/client'
import { formatApiError } from '../utils/apiError'
import AuthShell from '../components/auth/AuthShell'
import Input from '../components/settings/primitives/Input'
import PasswordRules from '../components/auth/PasswordRules'
import { passwordMeetsRules } from '../utils/passwordRules'
import {
  INSTITUTIONAL_EMAIL_DOMAIN,
  INSTITUTIONAL_EMAIL_PLACEHOLDER,
  INSTITUTIONAL_EMAIL_RE,
} from '../constants/auth'

export default function Register() {
  const navigate = useNavigate()
  const [form, setForm] = useState({ display_name: '', email: '', password: '', confirm: '' })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(false)
  const [toast, setToast] = useState('')
  // Solo tras un envío fallido pintamos de rojo los requisitos que
  // faltan. Antes, la lista es informativa: nadie merece cuatro avisos
  // rojos por haber abierto el formulario.
  const [triedSubmit, setTriedSubmit] = useState(false)

  /**
   * Escribir en un campo retira SU error. Sin esto, el aviso rojo del
   * último intento se queda puesto mientras la lista de requisitos ya va
   * marcando verde: dos señales opuestas sobre el mismo campo, que es
   * justo lo que veníamos a quitar de estas pantallas. Tocar la
   * contraseña retira además el de «no coinciden», porque ese error
   * habla de la pareja de campos, no de uno solo.
   */
  function update(field: keyof typeof form, value: string) {
    setForm((f) => ({ ...f, [field]: value }))
    setErrors((prev) => {
      const clears = field === 'password' ? ['password', 'confirm'] : [field]
      if (!clears.some((k) => prev[k])) return prev
      const next = { ...prev }
      clears.forEach((k) => delete next[k])
      return next
    })
  }

  function validate(): Record<string, string> {
    const e: Record<string, string> = {}
    if (form.display_name.trim().length < 2) e.display_name = 'Mínimo 2 caracteres'
    else if (form.display_name.trim().length > 100) e.display_name = 'Máximo 100 caracteres'
    if (!INSTITUTIONAL_EMAIL_RE.test(form.email))
      e.email = `Usa tu correo institucional @${INSTITUTIONAL_EMAIL_DOMAIN}`
    // Un solo mensaje que apunta a la lista, en vez de revelar las
    // reglas de una en una. La lista de abajo ya dice cuál falta.
    if (!passwordMeetsRules(form.password))
      e.password = 'Falta algún requisito — revisa la lista de abajo'
    if (form.password !== form.confirm) e.confirm = 'Las contraseñas no coinciden'
    return e
  }

  async function handleSubmit(ev: FormEvent) {
    ev.preventDefault()
    setTriedSubmit(true)
    const e = validate()
    setErrors(e)
    if (Object.keys(e).length > 0) return

    setLoading(true)
    try {
      // El backend normaliza a minúsculas (`validate_institutional_email`),
      // así que enviamos y arrastramos al login la MISMA forma que queda
      // guardada — si no, la pantalla siguiente mostraría un correo que
      // no es literalmente el de la cuenta.
      const email = form.email.trim().toLowerCase()
      await apiClient.post('/auth/register', {
        email,
        password: form.password,
        display_name: form.display_name.trim(),
      })
      // El correo viaja al login por el mismo canal que el aviso de
      // éxito (el `state` de react-router). Sin él, el autorrelleno del
      // navegador metía OTRA cuenta guardada, la estudiante pulsaba sin
      // mirar y acababa con «Credenciales inválidas» en rojo justo
      // debajo de «Cuenta creada» en verde: dos mensajes que se
      // contradicen en la misma pantalla.
      navigate('/login', {
        state: {
          toast: 'Cuenta creada. Inicia sesión con tu contraseña para continuar.',
          email,
        },
      })
    } catch (err: unknown) {
      // `detail` crudo no: en un 422 de Pydantic llega como ARRAY de
      // objetos, y meter eso en un nodo de texto rompe el render de
      // React. Aquí la estudiante perdería la pantalla justo al crear la
      // cuenta, sin saber si llegó a crearse.
      const status = (err as { response?: { status?: number } })?.response?.status
      setToast(
        formatApiError(
          err,
          status === 409
            ? 'Este correo ya está registrado. Inicia sesión o recupera tu contraseña.'
            : 'No pudimos crear tu cuenta. Inténtalo de nuevo en un momento.',
        ),
      )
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
            Empieza tu
            <br />
            camino con Mabel.
          </p>
          <p style={{ fontSize: 15, opacity: 0.85, margin: 0, maxWidth: 380, lineHeight: 1.55 }}>
            Regístrate y comienza tu experiencia con tu compañera de apoyo psicoeducativo disponible
            24/7.
          </p>
        </div>
      }
    >
      <div>
        <Link to="/" className="auth-back-link">
          <ArrowLeft size={14} strokeWidth={2.25} />
          Volver al inicio
        </Link>
        <h1
          id="titulo-registro"
          style={{
            fontSize: 26,
            fontWeight: 700,
            margin: '0 0 6px',
            letterSpacing: '-0.015em',
            color: 'var(--ink-900)',
            fontFamily: 'var(--font-sans)',
          }}
        >
          Crear cuenta
        </h1>
        <p style={{ fontSize: 13.5, color: 'var(--ink-500)', margin: '0 0 24px' }}>
          Únete a Mabel y empieza tu camino de bienestar.
        </p>

        {toast && (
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
            {toast}
          </div>
        )}

        {/* Un <form> solo cuenta como landmark cuando tiene nombre; sin él
            es un contenedor mudo que no aparece en la lista de regiones. Se
            lo da el encabezado que ya estaba encima, sin texto nuevo que
            pueda quedar desincronizado. */}
        <form
          onSubmit={handleSubmit}
          aria-labelledby="titulo-registro"
          style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
        >
          {/* Display name */}
          <div>
            <label
              htmlFor="alta-nombre"
              style={{
                display: 'block',
                fontSize: 13,
                fontWeight: 600,
                color: 'var(--ink-700)',
                marginBottom: 6,
              }}
            >
              Nombre completo
            </label>
            <Input
              value={form.display_name}
              onChange={(v) => update('display_name', v)}
              type="text"
              placeholder="Ej: María González"
              prefix={<User size={16} />}
              error={errors.display_name}
              id="alta-nombre"
              autoComplete="name"
            />
          </div>

          {/* Email */}
          <div>
            <label
              htmlFor="alta-correo"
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
              onChange={(v) => update('email', v)}
              type="email"
              placeholder={INSTITUTIONAL_EMAIL_PLACEHOLDER}
              prefix={<Mail size={16} />}
              error={errors.email}
              id="alta-correo"
              autoComplete="username"
            />
            {/* La UMB tiene más de un dominio real y solo este sirve para
                registrarse (D-24). Sin decirlo antes, se prueba con el
                dominio general, el backend rechaza y no se entiende por
                qué: el correo "es" institucional. */}
            <p
              style={{ fontSize: 12, color: 'var(--ink-500)', margin: '6px 0 0', lineHeight: 1.4 }}
            >
              Solo cuentas de estudiante <strong>@{INSTITUTIONAL_EMAIL_DOMAIN}</strong>. Otros
              dominios de la universidad no permiten registrarse aquí.
            </p>
          </div>

          {/* Password */}
          <div>
            <label
              htmlFor="alta-contrasena"
              style={{
                display: 'block',
                fontSize: 13,
                fontWeight: 600,
                color: 'var(--ink-700)',
                marginBottom: 6,
              }}
            >
              Contraseña
            </label>
            <Input
              value={form.password}
              onChange={(v) => update('password', v)}
              type="password"
              placeholder="Crea tu contraseña"
              prefix={<Lock size={16} />}
              error={errors.password}
              id="alta-contrasena"
              // `new-password` y no `current-password`: le dice al navegador
              // que NO rellene una contraseña guardada —en el QA el formulario
              // de registro apareció con las credenciales de otra cuenta— y que
              // ofrezca guardar esta cuando se cree.
              autoComplete="new-password"
            />
            {/* Siempre visible, también con el campo vacío: las cuatro
                reglas se conocen ANTES de escribir, no una por intento. */}
            <PasswordRules password={form.password} showErrors={triedSubmit} />
          </div>

          {/* Confirm */}
          <div>
            <label
              htmlFor="alta-confirmar"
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
              onChange={(v) => update('confirm', v)}
              type="password"
              placeholder="Repite tu contraseña"
              prefix={<Lock size={16} />}
              error={errors.confirm}
              id="alta-confirmar"
              autoComplete="new-password"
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
            {loading ? 'Registrando...' : 'Crear mi cuenta'}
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
          ¿Ya tienes cuenta?{' '}
          <Link
            to="/login"
            style={{ color: 'var(--mabel-600)', fontWeight: 600, textDecoration: 'none' }}
          >
            Iniciar sesión
          </Link>
        </div>
      </div>
    </AuthShell>
  )
}
