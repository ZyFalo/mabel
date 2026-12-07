import { useEffect, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Sparkles } from 'lucide-react'
import Toggle from '../components/ui/Toggle'
import InfoHint from '../components/admin/InfoHint'
import { usePreferencesStore } from '../stores/preferencesStore'
import { READ_REQUEST_TIMEOUT_SECONDS } from '../constants/llmWait'
import { useReintentoSinRed } from '../hooks/useReintentoSinRed'
import { useToastStore } from '../stores/toastStore'
import AuthShell from '../components/auth/AuthShell'
import Cargando from '../components/ui/Cargando'
import EsperandoRespuesta from '../components/ui/EsperandoRespuesta'

// Small helper to render an option title with an inline info tooltip.
// Keeps the JSX of each step readable by collapsing the `<p>title</p> +
// <InfoHint />` pattern into one component.
function OptionLabel({ title, hint }: { title: string; hint: string }) {
  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      <p style={{ fontSize: 14, fontWeight: 600, color: 'var(--ink-900)', margin: 0 }}>{title}</p>
      <InfoHint text={hint} />
    </div>
  )
}

// Dos pasos. Hubo un tercero, «Accesibilidad» (alto contraste, tamaño de
// letra y subtítulos), y un selector de voz: los dos primeros nunca tuvieron
// efecto, el resaltado de palabras está siempre encendido y la voz es
// femenina por defecto, sin selector (decisiones 24, 25 y 49 del PO,
// 2026-10-17). El onboarding guarda solo lo que se ve.
const STEPS = ['Privacidad', 'Voz y experiencia']

interface FormState {
  save_history: boolean
  checkin_enabled: boolean
  // Voice & experience (paso 2 — todos guardados en accessibility JSONB
  // salvo preferred_chat_mode que es columna propia)
  voice_enabled: boolean // master: permite que Mabel hable via TTS
  voice_mode_enabled: boolean // muestra el botón "Hablar" y la ruta /voice
  tts_enabled: boolean // autoplay TTS en el chat de texto
  preferred_chat_mode: 'chat' | 'avatar'
}

const DEFAULT_STATE: FormState = {
  save_history: false,
  checkin_enabled: true,
  // Voz: master default TRUE (voz disponible para que la persona
  // decida). Sub-toggles: voice_mode_enabled default TRUE para mostrar
  // el botón "Hablar" (el modo voz 2D es una experiencia diferencial
  // del producto y ocultarlo por default es esconder la feature
  // principal). tts_enabled OPT-IN para no autoplay sin consentimiento
  // explicito (bug 2026-05-23).
  voice_enabled: true,
  voice_mode_enabled: true,
  tts_enabled: false,
  preferred_chat_mode: 'chat',
}

export default function Onboarding() {
  const navigate = useNavigate()
  const updatePreferences = usePreferencesStore((s) => s.updatePreferences)
  const {
    hasPreferences,
    loadPreferences,
    loading: prefsLoading,
    offlineReread,
    waitingForServer,
  } = usePreferencesStore()
  const addToast = useToastStore((s) => s.addToast)
  const [step, setStep] = useState(0)
  const [form, setForm] = useState<FormState>(DEFAULT_STATE)
  const [saving, setSaving] = useState(false)

  // Bounce users that already completed onboarding back to /home. The
  // route is reachable via direct URL / browser back-button even when
  // they have a preferences row, and `handleSave` would otherwise PUT
  // DEFAULT_STATE (with all the locked-disabled fields) and silently
  // overwrite whatever they had configured before. The redirect is a
  // belt-and-suspenders complement to OnboardingGuard, which only
  // covers the *other* student routes after this PR moved /onboarding
  // out of StudentLayout.
  useEffect(() => {
    loadPreferences()
  }, [loadPreferences])
  // Sin una respuesta que diga si ya las tiene (un error del servidor, o 20 s sin contestar),
  // espera y vuelve a preguntar: el formulario guardaría encima de lo que tuviera (2026-12-07).
  useReintentoSinRed(waitingForServer, () => loadPreferences(READ_REQUEST_TIMEOUT_SECONDS * 1000))

  if (waitingForServer) {
    return (
      <EsperandoRespuesta
        className="min-h-screen"
        texto="Aún no pudimos cargar tus preferencias. Lo seguimos intentando."
      />
    )
  }
  if (prefsLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Cargando texto="Cargando tus preferencias…" />
      </div>
    )
  }

  // Releyendo sin red ya tiene historial, y por tanto preferencias: a Inicio, donde se relee.
  if (hasPreferences || offlineReread) {
    return <Navigate to="/home" replace />
  }

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  // Guarda unas preferencias y entra. Con «Comenzar», el formulario entero; con «Omitir» en el
  // último paso, lo elegido en el primero y este paso sin elegir, con los valores por defecto que
  // enseña la pantalla (2026-12-07). Antes «Omitir» guardaba unas preferencias vacías y se perdía
  // también lo elegido en el primer paso (MU-11 de las correcciones al manual).
  async function saveChoices(values: FormState) {
    setSaving(true)
    try {
      // Se guarda lo que la persona eligió, también con la voz apagada.
      // Antes se escribía `false` en las tres dependientes, igual que hacía
      // Ajustes: quien apagaba la voz aquí y la encendía después no
      // recuperaba el modo voz, y se quedaba sin él sin saber por qué.
      // Que no se hable sin permiso lo garantiza quien lee la preferencia
      // (`Chat.tsx`, `Home.tsx`), que exigen el maestro. 2026-09-17.
      await updatePreferences({
        save_history: values.save_history,
        checkin_enabled: values.checkin_enabled,
        // Solo los tres interruptores de la voz: `contrast`, `font_size` y
        // `subtitles` se retiraron (decisiones 25 y 49) y el servidor ya no
        // los guarda.
        accessibility: {
          voice_enabled: values.voice_enabled,
          voice_mode_enabled: values.voice_mode_enabled,
          tts_enabled: values.tts_enabled,
        },
        preferred_chat_mode: values.preferred_chat_mode,
      })
      addToast({ type: 'success', message: 'Preferencias guardadas' })
      navigate('/home')
    } catch {
      addToast({ type: 'error', message: 'Error al guardar preferencias' })
    } finally {
      setSaving(false)
    }
  }

  const handleSave = () => saveChoices(form)

  // «Omitir» salta el paso actual sin elegir, como dice el Manual de Usuario: ese paso queda con los
  // valores por defecto. En el primero pasa al segundo; en el último termina, con lo del primero.
  async function handleSkip() {
    if (step < STEPS.length - 1) {
      const { save_history, checkin_enabled } = DEFAULT_STATE
      setForm((prev) => ({ ...prev, save_history, checkin_enabled }))
      setStep(step + 1)
      return
    }
    await saveChoices({
      ...DEFAULT_STATE,
      save_history: form.save_history,
      checkin_enabled: form.checkin_enabled,
    })
  }

  const progressPct = ((step + 1) / STEPS.length) * 100

  return (
    <AuthShell
      wide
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
            <Sparkles size={13} />
            Configuración inicial
          </div>
          {/* Lema de marca, no el título: bajo 768 px esta columna no se pinta
              y la pantalla se quedaba sin `<h1>` en el móvil (DEF-23,
              2026-10-17). El título es el del paso, en la tarjeta. */}
          <p
            style={{
              fontSize: 36,
              fontWeight: 700,
              margin: '0 0 14px',
              letterSpacing: '-0.02em',
              lineHeight: 1.15,
              fontFamily: 'var(--font-sans)',
            }}
          >
            Personaliza tu
            <br />
            experiencia.
          </p>
          <p style={{ fontSize: 15, opacity: 0.85, margin: 0, maxWidth: 380, lineHeight: 1.6 }}>
            Ajusta privacidad y voz a la medida. Podrás cambiar todo después desde Ajustes.
          </p>
        </div>
      }
    >
      <div>
        {/* Progress bar */}
        <div style={{ marginBottom: 24 }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 8,
            }}
          >
            <span
              style={{
                fontSize: 12,
                color: 'var(--ink-500)',
                fontWeight: 600,
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
              }}
            >
              Paso {step + 1} de {STEPS.length}
            </span>
            <span style={{ fontSize: 12, color: 'var(--mabel-600)', fontWeight: 600 }}>
              {STEPS[step]}
            </span>
          </div>
          <div
            style={{
              height: 4,
              borderRadius: 999,
              overflow: 'hidden',
              background: 'var(--ink-200)',
            }}
          >
            <div
              style={{
                width: `${progressPct}%`,
                height: '100%',
                background: 'var(--mabel-600)',
                transition: 'width var(--dur-base) var(--ease-out)',
              }}
            />
          </div>
        </div>

        {/* Step card */}
        <div
          key={step}
          className="fade-in"
          style={{
            background: '#fff',
            border: '1px solid var(--ink-200)',
            borderRadius: 18,
            padding: '28px 28px 22px',
            boxShadow: 'var(--shadow-sm)',
          }}
        >
          {/* Step 1: Privacidad */}
          {step === 0 && (
            <section aria-labelledby="paso-privacidad">
              <h1
                id="paso-privacidad"
                style={{
                  fontSize: 22,
                  fontWeight: 700,
                  margin: '0 0 6px',
                  color: 'var(--ink-900)',
                  fontFamily: 'var(--font-sans)',
                  letterSpacing: '-0.015em',
                }}
              >
                Privacidad
              </h1>
              <p
                style={{
                  fontSize: 13.5,
                  color: 'var(--ink-500)',
                  margin: '0 0 22px',
                  lineHeight: 1.55,
                }}
              >
                Configura cómo Mabel IA maneja tu información.
              </p>

              {/* Cada fila es una opción del mismo rango: una lista, no una
                  pila de divs. Las viñetas y el sangrado del navegador se
                  quitan con `listStyle`/`padding`/`margin`; la semántica se
                  queda, que es lo que hace que se anuncie cuántas opciones
                  hay y por cuál se va. Las líneas separadoras pasan a ser
                  <li> decorativos (`aria-hidden`) porque un <ul> solo admite
                  <li> como hijo directo; al estar ocultas no cuentan como
                  elementos de la lista. */}
              <ul
                style={{
                  listStyle: 'none',
                  padding: 0,
                  margin: 0,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 16,
                }}
              >
                <li
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    justifyContent: 'space-between',
                    gap: 16,
                  }}
                >
                  <div style={{ flex: 1 }}>
                    <OptionLabel
                      title="Guardar historial de conversaciones"
                      // Decía que los mensajes se guardaban cifrados (la
                      // aplicación no los cifra), que sin historial no se
                      // guardaba nada (la conversación, su check-in y sus
                      // valoraciones sí se guardan; los mensajes, no) y que lo
                      // necesitaban las valoraciones de empatía, retiradas el
                      // 2026-09-13. Lo lee el PO antes de desplegar (P06).
                      hint="Si está activado, tus mensajes se guardan y puedes volver a tus conversaciones más tarde. Si lo desactivas, no se guardan: Mabel recuerda la conversación mientras la tienes abierta y empieza de cero si recargas o sales."
                    />
                    <p
                      style={{
                        fontSize: 12.5,
                        color: 'var(--ink-500)',
                        margin: '4px 0 0',
                        lineHeight: 1.5,
                      }}
                    >
                      Puedes cambiarlo cuando quieras en Ajustes → Privacidad.
                    </p>
                  </div>
                  <Toggle
                    checked={form.save_history}
                    onChange={(v) => update('save_history', v)}
                    label="Guardar historial"
                  />
                </li>

                <li style={{ height: 1, background: 'var(--ink-100)' }} aria-hidden />

                <li
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    justifyContent: 'space-between',
                    gap: 16,
                  }}
                >
                  <div style={{ flex: 1 }}>
                    <OptionLabel
                      title="Check-in emocional al inicio"
                      hint="Antes de empezar a hablar, Mabel te hará siete preguntas breves, todas opcionales (cómo te sientes, tu energía, cómo dormiste…). Eso le permite ajustar su tono y prioridades durante la conversación. Si lo desactivas, entras directo al chat sin preguntas previas."
                    />
                    <p
                      style={{
                        fontSize: 12.5,
                        color: 'var(--ink-500)',
                        margin: '4px 0 0',
                        lineHeight: 1.5,
                      }}
                    >
                      Te preguntaremos cómo te sientes antes de iniciar la conversación.
                    </p>
                  </div>
                  <Toggle
                    checked={form.checkin_enabled}
                    onChange={(v) => update('checkin_enabled', v)}
                    label="Check-in"
                  />
                </li>
              </ul>
            </section>
          )}

          {/* Step 2: Voz y experiencia.
              3 interruptores con jerarquía: voice_enabled es el maestro; los
              otros 2 quedan visibles pero deshabilitados si voice_enabled=off
              porque carecen de sentido sin voz. */}
          {step === 1 && (
            <section aria-labelledby="paso-voz">
              <h1
                id="paso-voz"
                style={{
                  fontSize: 22,
                  fontWeight: 700,
                  margin: '0 0 6px',
                  color: 'var(--ink-900)',
                  fontFamily: 'var(--font-sans)',
                  letterSpacing: '-0.015em',
                }}
              >
                Voz y experiencia
              </h1>
              <p
                style={{
                  fontSize: 13.5,
                  color: 'var(--ink-500)',
                  margin: '0 0 22px',
                  lineHeight: 1.55,
                }}
              >
                Decide si quieres oír a Mabel y cómo prefieres interactuar.
              </p>

              {/* Cada fila es una opción del mismo rango: una lista, no una
                  pila de divs. Las viñetas y el sangrado del navegador se
                  quitan con `listStyle`/`padding`/`margin`; la semántica se
                  queda, que es lo que hace que se anuncie cuántas opciones
                  hay y por cuál se va. Las líneas separadoras pasan a ser
                  <li> decorativos (`aria-hidden`) porque un <ul> solo admite
                  <li> como hijo directo; al estar ocultas no cuentan como
                  elementos de la lista. */}
              <ul
                style={{
                  listStyle: 'none',
                  padding: 0,
                  margin: 0,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 16,
                }}
              >
                {/* Master: voice_enabled */}
                <li
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    justifyContent: 'space-between',
                    gap: 16,
                  }}
                >
                  <div style={{ flex: 1 }}>
                    <OptionLabel
                      title="Voz de Mabel"
                      hint="Mabel puede leerte sus respuestas en voz alta. Si la apagas, todo queda en texto y no podrás entrar al modo voz."
                    />
                    <p
                      style={{
                        fontSize: 12.5,
                        color: 'var(--ink-500)',
                        margin: '4px 0 0',
                        lineHeight: 1.5,
                      }}
                    >
                      Activa la voz de Mabel — base para los siguientes ajustes.
                    </p>
                  </div>
                  <Toggle
                    checked={form.voice_enabled}
                    onChange={(v) => update('voice_enabled', v)}
                    label="Voz de Mabel"
                  />
                </li>

                <li style={{ height: 1, background: 'var(--ink-100)' }} aria-hidden />

                {/* voice_mode_enabled — gated */}
                <li
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    justifyContent: 'space-between',
                    gap: 16,
                    opacity: form.voice_enabled ? 1 : 0.5,
                  }}
                >
                  <div style={{ flex: 1 }}>
                    <OptionLabel
                      title="Modo voz"
                      hint="Muestra el botón «Modo voz» en la cabecera del chat, para conversar con Mabel hablando."
                    />
                    <p
                      style={{
                        fontSize: 12.5,
                        color: 'var(--ink-500)',
                        margin: '4px 0 0',
                        lineHeight: 1.5,
                      }}
                    >
                      Conversa con Mabel hablando, con su retrato animado.
                    </p>
                  </div>
                  <Toggle
                    checked={form.voice_enabled && form.voice_mode_enabled}
                    onChange={(v) => update('voice_mode_enabled', v)}
                    label="Modo voz"
                    disabled={!form.voice_enabled}
                  />
                </li>

                <li style={{ height: 1, background: 'var(--ink-100)' }} aria-hidden />

                {/* tts_enabled (autoplay en chat texto) — gated */}
                <li
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    justifyContent: 'space-between',
                    gap: 16,
                    opacity: form.voice_enabled ? 1 : 0.5,
                  }}
                >
                  <div style={{ flex: 1 }}>
                    <OptionLabel
                      title="Mabel lee sus respuestas en el chat"
                      hint="Cuando Mabel responde en el chat, lee su mensaje en voz alta sin que tengas que pedirlo. Luego puedes cambiarlo con el botón «Voz activa» del chat."
                    />
                    <p
                      style={{
                        fontSize: 12.5,
                        color: 'var(--ink-500)',
                        margin: '4px 0 0',
                        lineHeight: 1.5,
                      }}
                    >
                      Mabel lee sus respuestas en voz alta. Opcional.
                    </p>
                  </div>
                  <Toggle
                    checked={form.voice_enabled && form.tts_enabled}
                    onChange={(v) => update('tts_enabled', v)}
                    label="Mabel lee sus respuestas en el chat"
                    disabled={!form.voice_enabled}
                  />
                </li>
              </ul>
            </section>
          )}
        </div>

        {/* Anterior · Omitir · Continuar son el pie de acciones del paso,
            igual que en el detalle de sesión: <footer> y no un div más. */}
        <footer
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            marginTop: 20,
          }}
        >
          {step > 0 ? (
            <button
              onClick={() => setStep(step - 1)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '11px 18px',
                background: 'transparent',
                color: 'var(--ink-600)',
                border: 'none',
                borderRadius: 10,
                fontSize: 13.5,
                fontWeight: 600,
                cursor: 'pointer',
                fontFamily: 'var(--font-sans)',
              }}
              onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--ink-100)')}
              onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
            >
              <ArrowLeft size={14} />
              Anterior
            </button>
          ) : (
            <div style={{ width: 92 }} />
          )}
          <div style={{ flex: 1 }} />
          <button
            onClick={handleSkip}
            disabled={saving}
            style={{
              padding: '11px 14px',
              background: 'transparent',
              color: 'var(--ink-500)',
              border: 'none',
              fontSize: 13,
              fontWeight: 500,
              cursor: saving ? 'not-allowed' : 'pointer',
              fontFamily: 'var(--font-sans)',
            }}
          >
            Omitir
          </button>
          {step < STEPS.length - 1 ? (
            <button
              onClick={() => setStep(step + 1)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                padding: '11px 22px',
                background: 'var(--mabel-600)',
                color: '#fff',
                border: 'none',
                borderRadius: 11,
                fontSize: 14,
                fontWeight: 600,
                cursor: 'pointer',
                fontFamily: 'var(--font-sans)',
                boxShadow: 'var(--shadow-brand)',
                transition: 'background var(--dur-fast) var(--ease-out)',
              }}
              onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--mabel-700)')}
              onMouseLeave={(e) => (e.currentTarget.style.background = 'var(--mabel-600)')}
            >
              Continuar
              <ArrowRight size={15} strokeWidth={2.25} />
            </button>
          ) : (
            <button
              onClick={handleSave}
              disabled={saving}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                padding: '11px 22px',
                background: 'var(--mabel-600)',
                color: '#fff',
                border: 'none',
                borderRadius: 11,
                fontSize: 14,
                fontWeight: 600,
                cursor: saving ? 'not-allowed' : 'pointer',
                fontFamily: 'var(--font-sans)',
                boxShadow: 'var(--shadow-brand)',
                opacity: saving ? 0.7 : 1,
                transition: 'background var(--dur-fast) var(--ease-out)',
              }}
              onMouseEnter={(e) => {
                if (!saving) e.currentTarget.style.background = 'var(--mabel-700)'
              }}
              onMouseLeave={(e) => {
                if (!saving) e.currentTarget.style.background = 'var(--mabel-600)'
              }}
            >
              {saving ? 'Guardando...' : 'Comenzar'}
              {!saving && <ArrowRight size={15} strokeWidth={2.25} />}
            </button>
          )}
        </footer>
      </div>
    </AuthShell>
  )
}
