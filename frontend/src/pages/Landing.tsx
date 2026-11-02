import { Link } from 'react-router-dom'
import { Heart, ArrowRight } from 'lucide-react'
import AuthShell from '../components/auth/AuthShell'
import { RetratoDeBienvenida } from '../components/auth/RetratoDeEntrada'
import { INSTITUCION, en } from '../constants/institucion'
import { useCorreoInstitucional } from '../hooks/useCorreoInstitucional'

export default function Landing() {
  const { etiqueta } = useCorreoInstitucional()
  return (
    <AuthShell
      compactHero
      side={
        <div>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              padding: '6px 12px',
              background: 'rgba(255,255,255,0.12)',
              borderRadius: 999,
              fontSize: 12,
              fontWeight: 600,
              marginBottom: 24,
              backdropFilter: 'blur(6px)',
            }}
          >
            <Heart size={13} />
            {`Bienestar emocional ${INSTITUCION.nombreCorto}`}
          </div>
          {/* Lema de marca, no el título de la página: por debajo de 768 px
            esta columna no se pinta (`hidden md:flex`), así que un `<h1>`
            aquí dejaba la pantalla sin encabezado de primer nivel justo en
            el móvil, que es donde se usa. El título de la página es el del
            formulario. Medido el 2026-09-17. */}
          <p
            style={{
              fontSize: 36,
              fontWeight: 700,
              lineHeight: 1.15,
              margin: '0 0 14px',
              letterSpacing: '-0.02em',
              fontFamily: 'var(--font-sans)',
            }}
          >
            Un espacio seguro para hablar de ti.
          </p>
          <p
            style={{
              fontSize: 15,
              lineHeight: 1.6,
              opacity: 0.85,
              margin: 0,
              maxWidth: 380,
            }}
          >
            Mabel es tu asistente de bienestar {en(INSTITUCION.nombreLargo)}. Confidencial,
            empática, disponible siempre que la necesites.
          </p>
        </div>
      }
    >
      <div>
        {/* Mabel encima del saludo, en escritorio, y el saludo centrado con
            ella (petición del PO, 2026-10-18). En el móvil ya asoma por la
            franja. */}
        <RetratoDeBienvenida />
        <div className="entrada-encabezado">
          <h1
            style={{
              fontSize: 28,
              fontWeight: 700,
              margin: '0 0 6px',
              letterSpacing: '-0.015em',
              color: 'var(--ink-900)',
              fontFamily: 'var(--font-sans)',
            }}
          >
            Hola, bienvenido/a
          </h1>
          <p
            style={{
              fontSize: 14,
              color: 'var(--ink-500)',
              margin: '0 0 28px',
              lineHeight: 1.55,
            }}
          >
            Tu acompañamiento psicoeducativo empieza aquí. Elige cómo continuar.
          </p>
        </div>

        {/* Las dos únicas salidas de esta pantalla van juntas y llevan a otra
            página: eso es navegación, no una pila de enlaces sueltos. Con
            nombre, porque un landmark sin nombre no ayuda a nadie a elegir
            entre varios. */}
        <nav
          aria-label="Entrar o crear cuenta"
          style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
        >
          <Link
            to="/login"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              width: '100%',
              padding: '13px',
              background: 'var(--mabel-600)',
              color: '#fff',
              borderRadius: 11,
              fontSize: 14.5,
              fontWeight: 600,
              fontFamily: 'var(--font-sans)',
              boxShadow: 'var(--shadow-brand)',
              textDecoration: 'none',
              transition: 'background var(--dur-fast) var(--ease-out)',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--mabel-700)')}
            onMouseLeave={(e) => (e.currentTarget.style.background = 'var(--mabel-600)')}
          >
            Iniciar sesión
            <ArrowRight size={15} strokeWidth={2.25} />
          </Link>
          <Link
            to="/register"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              width: '100%',
              padding: '13px',
              background: 'transparent',
              color: 'var(--mabel-600)',
              border: '1px solid var(--mabel-600)',
              borderRadius: 11,
              fontSize: 14.5,
              fontWeight: 600,
              fontFamily: 'var(--font-sans)',
              textDecoration: 'none',
              transition: 'background var(--dur-fast) var(--ease-out)',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--mabel-50)')}
            onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
          >
            Registrarme
          </Link>
        </nav>

        {/* Bloque con encabezado propio → <section> nombrada por él. El
            rótulo «Cómo funciona» era un <p> en mayúsculas: se veía como
            encabezado y no lo era, así que quien navega por encabezados no
            lo encontraba. `margin: 0` va delante de `marginBottom` para
            anular el margen superior que el navegador da a un <h3> sin
            tocar el inferior de 12 px que ya tenía.

            Es `<h2>` y no `<h3>` desde el 2026-09-17: el título de la
            columna derecha pasó a ser el `<h1>` de la página —antes vivía en
            la columna de marca, que no se pinta por debajo de 768 px— y con
            un `<h3>` aquí se saltaba un nivel. */}
        <section
          aria-labelledby="landing-como-funciona"
          style={{
            marginTop: 28,
            paddingTop: 22,
            borderTop: '1px solid var(--ink-100)',
          }}
        >
          <h2
            id="landing-como-funciona"
            style={{
              margin: 0,
              fontSize: 11,
              textTransform: 'uppercase',
              letterSpacing: '0.08em',
              color: 'var(--ink-500)',
              marginBottom: 12,
              fontWeight: 600,
            }}
          >
            Cómo funciona
          </h2>
          <ol
            style={{
              listStyle: 'none',
              padding: 0,
              margin: 0,
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            {[
              {
                title: 'Regístrate',
                // El dominio EXACTO, no «institucional» a secas: en el QA del
                // 2026-09-14 esa frase llevó a probar otro dominio real de la
                // universidad —el del administrador— y a ser rechazada sin
                // entender por qué. Los dominios los da el servidor
                // (`useCorreoInstitucional`), que son los que acepta de verdad.
                desc: `Crea tu cuenta con tu correo ${etiqueta}.`,
              },
              {
                title: 'Acepta el consentimiento',
                desc: 'Revisa y acepta el consentimiento informado.',
              },
              {
                title: 'Conversa con Mabel',
                desc: 'Inicia una conversación de apoyo psicoeducativo.',
              },
            ].map((step, i) => (
              <li key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                <span
                  style={{
                    flexShrink: 0,
                    width: 24,
                    height: 24,
                    borderRadius: 999,
                    background: 'var(--mabel-50)',
                    color: 'var(--mabel-700)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: 12,
                    fontWeight: 700,
                  }}
                >
                  {i + 1}
                </span>
                <div>
                  <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--ink-900)' }}>
                    {step.title}
                  </div>
                  <div style={{ fontSize: 12.5, color: 'var(--ink-500)', lineHeight: 1.55 }}>
                    {step.desc}
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <p
          style={{
            marginTop: 24,
            fontSize: 11,
            color: 'var(--ink-500)',
            textAlign: 'center',
          }}
        >
          {INSTITUCION.pieDeLaPortada}
        </p>
      </div>
    </AuthShell>
  )
}
