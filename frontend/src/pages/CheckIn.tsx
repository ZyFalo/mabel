import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useOutletContext, useParams } from 'react-router-dom'
import PreguntaDeSueno from '../components/checkin/PreguntaDeSueno'
import PreguntaDeFocos from '../components/checkin/PreguntaDeFocos'
import PieDelCheckIn from '../components/checkin/PieDelCheckIn'
import SosButton from '../components/ui/SosButton'
import EscudoDeLaInstitucion from '../components/ui/EscudoDeLaInstitucion'
import LlmStatusChip from '../components/chat/LlmStatusChip'
import useLlmPrewarm from '../hooks/useLlmPrewarm'
import useReservaBajoElPie from '../hooks/useReservaBajoElPie'
import type { StudentOutletContext } from '../types/studentOutlet'
import { guardarCheckin, leerSesion } from '../api/sesiones'
import type { CheckinDeSesion, EnfoqueDelCheckin } from '../api/tipos'
import { useChatStore } from '../stores/chatStore'
import { useToastStore } from '../stores/toastStore'
import {
  MOOD_LEVELS,
  STRESS_LEVELS,
  ENERGY_LEVELS,
  LONELINESS_LEVELS,
  SLEEP_QUALITY_LEVELS,
  type MoodLevel,
  type SegmentedLevel,
  type SleepQualityLevel,
  moodLevelFromValue,
  normalizeFocus,
} from '../constants/checkin'
import Section from '../components/checkin/Section'
import Segmented from '../components/checkin/Segmented'

export default function CheckIn() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const location = useLocation()
  const { openCrisis } = useOutletContext<StudentOutletContext>()
  const addToast = useToastStore((s) => s.addToast)
  const createSession = useChatStore((s) => s.createSession)
  // Pre-warm + estado del LLM mientras el estudiante rellena el
  // formulario (GAP-2 review 2026-05-26). El check-in toma 30-90s,
  // tiempo de oro para que Modal complete su cold start antes del
  // primer mensaje. El chip discreto se muestra solo cuando hay algo
  // que comunicar (cold/down).
  // Polling 120s (CR-B9 review 2026-05-26): el check-in dura típicamente
  // <2 min, así que el polling raramente dispara más de una vez. Con
  // el cache server-side TTL 15s (CR-B3), incluso si dispara, suele
  // ser cache hit sin tocar el provider externo.
  const llm = useLlmPrewarm({ pollIntervalMs: 120000 })
  // Modo "new" (draft): no hay sesión todavía. Al submit creamos la
  // sesión + check-in atómicamente vía POST /sessions con
  // `checkin_payload`. "Saltar todo" vuelve al Home sin crear nada,
  // resolviendo el problema de las sesiones huérfanas creadas por
  // simple navegación al formulario.
  const isDraft = !id
  // Forward the pendingMessage (if any) so Chat.tsx can send it as the
  // user's first message after the check-in is recorded.
  const forwardState = (location.state as { pendingMessage?: string } | null)?.pendingMessage
    ? { pendingMessage: (location.state as { pendingMessage: string }).pendingMessage }
    : undefined

  // ---------- State ----------
  // TODOS los campos son opcionales. Click sobre la opción seleccionada
  // la des-selecciona (`toggleSingle` helper).
  const [mood, setMood] = useState<MoodLevel | null>(null)
  const [energy, setEnergy] = useState<SegmentedLevel | null>(null)
  const [stress, setStress] = useState<SegmentedLevel | null>(null)
  const [sleepQuality, setSleepQuality] = useState<SleepQualityLevel | null>(null)
  const [sleepHoursOpen, setSleepHoursOpen] = useState(false)
  const [sleepHours, setSleepHours] = useState<string>('')
  const [loneliness, setLoneliness] = useState<SegmentedLevel | null>(null)
  const [focus, setFocus] = useState<string[]>([])
  const [focusOther, setFocusOther] = useState('')
  const [note, setNote] = useState('')
  const [submitting, setSubmitting] = useState(false)

  // ---------- Precarga en modo ajuste ----------
  // Cuando se llega con una sesión (`/session/:id/checkin`) el estudiante
  // viene a CORREGIR, no a responder de cero, así que el formulario tiene
  // que abrirse con lo que ya dijo.
  //
  // No es cosmético: `buildPayload` escribe solo lo que hay en el estado.
  // Con el formulario vacío, corregir únicamente el ánimo borraría sueño,
  // enfoque y nota — el estudiante perdería respuestas sin tocarlas.
  //
  // Y si la carga falla no se deja editar: guardar encima de un formulario
  // que nunca llegó a cargar es justo la forma de destruir el check-in
  // original.
  const [cargando, setCargando] = useState(!isDraft)
  // ¿Venía ya respondido? Distingue «ajustar lo que dije» de «responderlo
  // ahora, con la conversación empezada», que son dos pantallas distintas
  // aunque sea el mismo formulario: en el segundo caso hablar de «cómo
  // llegaste» sería mentir sobre un momento que ya pasó.
  const [yaHabiaCheckin, setYaHabiaCheckin] = useState(false)

  useEffect(() => {
    if (isDraft || !id) return
    let cancelado = false
    leerSesion(id)
      .then((sesion) => {
        if (cancelado) return
        // Se mira `checkin_completed_at` y no si el payload trae algo: un
        // check-in respondido dejando todo en blanco existe igual, y
        // tratarlo como inexistente le diría al estudiante que está
        // respondiendo por primera vez algo que ya respondió.
        setYaHabiaCheckin(!!sesion?.checkin_completed_at)
        const p = sesion?.checkin_payload ?? {}
        // `moodLevelFromValue` redondea al nivel más cercano: los
        // check-ins antiguos se hicieron con un deslizador de 0 a 10 y
        // pueden traer un 7 que hoy no corresponde a ninguna carita.
        if (typeof p.mood === 'number') setMood(moodLevelFromValue(p.mood))
        if (typeof p.energy === 'number') {
          setEnergy(ENERGY_LEVELS.find((l) => l.value === p.energy) ?? null)
        }
        if (typeof p.stress === 'number') {
          setStress(STRESS_LEVELS.find((l) => l.value === p.stress) ?? null)
        }
        if (typeof p.loneliness === 'number') {
          setLoneliness(LONELINESS_LEVELS.find((l) => l.value === p.loneliness) ?? null)
        }
        if (typeof p.sleep_quality === 'string') {
          setSleepQuality(SLEEP_QUALITY_LEVELS.find((l) => l.value === p.sleep_quality) ?? null)
        }
        if (typeof p.sleep === 'number') {
          // El campo de horas está plegado por defecto; si había horas
          // guardadas hay que desplegarlo o el dato quedaría invisible y
          // se perdería al guardar.
          setSleepHoursOpen(true)
          setSleepHours(String(p.sleep))
        }
        setFocus(normalizeFocus(p.focus))
        if (typeof p.focus_other === 'string') setFocusOther(p.focus_other)
        if (typeof p.note === 'string') setNote(p.note)
        setCargando(false)
      })
      .catch(() => {
        if (cancelado) return
        addToast({
          type: 'error',
          message: 'No pudimos cargar tu check-in. Vuelve a intentarlo desde la conversación.',
        })
        navigate(`/session/${id}/chat`, { replace: true })
        // `cargando` se queda en verdadero A PROPÓSITO, y por eso esto no
        // es un `finally`. Bajarlo aquí pintaría el formulario vacío
        // durante la ventana que tarda el router en llevarse la pantalla,
        // y en esa ventana se puede empezar a marcar encima: al guardar,
        // `buildPayload` enviaría solo lo recién marcado y borraría el
        // resto del check-in.
      })
    return () => {
      cancelado = true
    }
  }, [id, isDraft, addToast, navigate])

  // ---------- Lo respondido (P03) ----------
  // Las horas cuentan solo si son un número entre 0 y 24: lo mismo que
  // `buildPayload` envía. Una sola definición para las dos cosas, para que
  // el contador no diga «respondida» de algo que no se va a guardar.
  function horasDormidas(): number | null {
    if (!sleepHoursOpen) return null
    const horas = parseFloat(sleepHours)
    return !Number.isNaN(horas) && horas >= 0 && horas <= 24 ? horas : null
  }
  // El contador del pie: una pregunta está respondida si tiene valor. El
  // sueño cuenta con la calidad o con las horas (una vez, aunque tenga las
  // dos); lo que ocupa, con un tema; la nota, con texto.
  const respondidas = [
    mood !== null,
    energy !== null,
    stress !== null,
    sleepQuality !== null || horasDormidas() !== null,
    loneliness !== null,
    focus.length > 0,
    note.trim() !== '',
  ].filter(Boolean).length

  // El pie se queda fijo sobre lo que se desplaza por debajo. Sin reservar
  // su alto en el contenedor que se desplaza (el `<main>` del layout), una
  // pregunta a la que se llega con el tabulador quedaría tapada por él: el
  // navegador desplaza hasta el borde de la ventana, no hasta el del pie.
  const pieRef = useRef<HTMLElement>(null)
  useReservaBajoElPie(pieRef, 'main', !cargando)

  // ---------- Toggle helpers (deselect on click-when-selected) ----------
  function toggleMood(lvl: MoodLevel) {
    setMood((prev) => (prev?.value === lvl.value ? null : lvl))
  }
  function toggleEnergy(lvl: SegmentedLevel) {
    setEnergy((prev) => (prev?.value === lvl.value ? null : lvl))
  }
  function toggleStress(lvl: SegmentedLevel) {
    setStress((prev) => (prev?.value === lvl.value ? null : lvl))
  }
  function toggleSleepQuality(lvl: SleepQualityLevel) {
    setSleepQuality((prev) => (prev?.value === lvl.value ? null : lvl))
  }
  function toggleLoneliness(lvl: SegmentedLevel) {
    setLoneliness((prev) => (prev?.value === lvl.value ? null : lvl))
  }
  function toggleFocus(value: string) {
    setFocus((prev) => (prev.includes(value) ? prev.filter((v) => v !== value) : [...prev, value]))
    // Si quitan "Otro", limpiar también el texto libre.
    if (value === 'Otro' && focus.includes('Otro')) {
      setFocusOther('')
    }
  }

  // ---------- Submit ----------
  /**
   * Construye el payload solo con los campos efectivamente llenados.
   * Si el estudiante no marcó NADA, omitimos el PATCH y entramos al
   * chat directo (equivalente a "Omitir") — evitamos persistir un
   * `checkin_payload: {}` que solo ensuciaría las métricas.
   */
  function buildPayload(): CheckinDeSesion {
    const p: CheckinDeSesion = {}
    if (mood) p.mood = mood.value
    if (energy) p.energy = energy.value
    if (stress) p.stress = stress.value
    if (sleepQuality) p.sleep_quality = sleepQuality.value
    const horas = horasDormidas()
    if (horas !== null) p.sleep = horas
    if (loneliness) p.loneliness = loneliness.value
    if (focus.length > 0) {
      // Un check-in antiguo puede traer un tema que ya no existe; el servidor lo rechazaría
      // con un 422, como antes de tener tipos.
      p.focus = focus as EnfoqueDelCheckin[]
      if (focus.includes('Otro') && focusOther.trim()) {
        p.focus_other = focusOther.trim()
      }
    }
    if (note.trim()) p.note = note.trim()
    return p
  }

  async function handleSubmit() {
    const payload = buildPayload()
    if (Object.keys(payload).length === 0) {
      // Nada llenado → equivalente a "Saltar todo".
      handleSkip()
      return
    }
    setSubmitting(true)
    try {
      if (isDraft) {
        // Lazy: creamos la sesión + check-in atómicamente. El backend
        // persiste el payload y marca `checkin_completed_at` en la
        // misma transacción de POST /sessions, evitando el window
        // donde una sesión quedaría sin check-in si el segundo paso
        // fallara. `previous_session_closed` cierra cualquier sesión
        // activa anterior (que el front muestra como toast).
        const session = await createSession({ checkinPayload: payload })
        if (session.previous_session_closed) {
          addToast({
            type: 'info',
            message: 'Conversación anterior finalizada automáticamente',
          })
        }
        navigate(`/session/${session.id}/chat`, { state: forwardState })
      } else {
        // Modo edit (legacy / sesiones huérfanas pre-2026-05-23 con
        // checkin_opt_in=true sin completar). PATCH normal.
        await guardarCheckin(id, payload)
        navigate(`/session/${id}/chat`, { state: forwardState })
      }
    } catch {
      addToast({
        type: 'error',
        message: 'No pudimos guardar el check-in. Intenta de nuevo.',
      })
    } finally {
      setSubmitting(false)
    }
  }

  function handleSkip() {
    if (isDraft) {
      // Sin sesión que abandonar — volvemos al Home directamente. El
      // estudiante decidió no llenar el check-in y tampoco escribir
      // mensaje aún; no se crea nada.
      navigate('/home')
    } else {
      // Sesión legacy ya existente sin check-in → entrar al chat
      // sin completarlo (preserva comportamiento previo).
      navigate(`/session/${id}/chat`, { state: forwardState })
    }
  }

  // ---------- Render ----------
  // Mientras llega lo ya respondido no se pinta el formulario. Verlo
  // vacío medio segundo invita a empezar a marcar encima, y lo que se
  // marque se perdería al llegar la respuesta.
  if (cargando) {
    return (
      <div
        className="fade-in"
        style={{
          minHeight: '100%',
          background: 'var(--ink-50)',
          padding: '40px 24px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontFamily: 'var(--font-sans)',
          fontSize: 14,
          color: 'var(--ink-500)',
        }}
      >
        <p role="status" style={{ margin: 0 }}>
          Cargando tu check-in…
        </p>
      </div>
    )
  }

  return (
    <div
      // El relleno lo pone `.checkin-columna` (index.css): 24 px a los
      // lados, 16 en un móvil estrecho, y nada abajo, porque el pie fijo
      // llega hasta el borde y con relleno se despegaría de él al final del
      // recorrido.
      className="fade-in checkin-columna"
      style={{
        minHeight: '100%',
        background: 'var(--ink-50)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
      }}
    >
      <SosButton variant="floating" onClick={openCrisis} />

      {/* La columna entera es una región con nombre, y el nombre lo pone el
          <h1> que ya está dentro — mismo criterio que el cierre de sesión.
          Al ser sección, el <header> y el <footer> de dentro quedan
          acotados a ella y NO se convierten en los landmarks `banner` /
          `contentinfo` de la página. */}
      <section aria-labelledby="titulo-checkin" style={{ width: '100%', maxWidth: 580 }}>
        {/* Hero header */}
        <header style={{ textAlign: 'center', marginBottom: 24 }}>
          <EscudoDeLaInstitucion size={56} style={{ margin: '0 auto 14px' }} />
          <h1
            id="titulo-checkin"
            style={{
              fontSize: 26,
              fontWeight: 700,
              color: 'var(--ink-900)',
              margin: '0 0 8px',
              letterSpacing: '-0.015em',
              lineHeight: 1.2,
              fontFamily: 'var(--font-sans)',
            }}
          >
            {/* Tres casos, no dos. Se llega aquí de tres maneras y el
                título no puede prometer un momento que ya pasó: desde el
                inicio (todavía no empieza), a corregir uno respondido, o
                a responderlo con la conversación ya empezada — y entonces
                «cómo llegaste» sería falso. */}
            {isDraft
              ? '¿Cómo estás llegando hoy?'
              : yaHabiaCheckin
                ? 'Ajusta cómo llegaste'
                : '¿Cómo estás ahora?'}
          </h1>
          {/* Chip discreto solo cuando hay algo accionable que avisar
              (cold/down). El estudiante puede aprovechar el tiempo del
              check-in mientras Mabel termina de calentar. CR-B8
              (review 2026-05-26): excluimos 'unknown' del condicional
              para evitar CLS y "Verificando..." flicker al primer
              mount mientras el health check inicial está en vuelo. */}
          {llm.status !== 'warm' && llm.status !== 'unknown' && (
            <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 12 }}>
              <LlmStatusChip status={llm.status} paraElEstudiante />
            </div>
          )}
          <p
            style={{
              fontSize: 14,
              color: 'var(--ink-500)',
              margin: 0,
              lineHeight: 1.55,
              maxWidth: 460,
              marginInline: 'auto',
            }}
          >
            {isDraft
              ? 'Siete preguntas suaves para que Mabel arranque entendiendo cómo estás. Ninguna es obligatoria.'
              : yaHabiaCheckin
                ? 'Cambia lo que quieras. Se guarda lo que respondas ahora, y queda anotado que lo ajustaste.'
                : 'Esta conversación empezó sin estas respuestas. Mabel las tendrá en cuenta a partir de ahora. Ninguna es obligatoria.'}
          </p>
        </header>

        {/* Card. El relleno, en `.checkin-tarjeta`: menos en un móvil
            estrecho, donde las caritas no cabían (decisión 51). */}
        <div
          className="checkin-tarjeta"
          style={{
            background: '#fff',
            border: '1px solid var(--ink-200)',
            borderRadius: 16,
            boxShadow: '0 4px 14px -6px rgba(26, 17, 16, 0.08)',
          }}
        >
          {/* 1. Mood — 5 iconos */}
          <Section
            label="¿Cómo te sientes ahora mismo?"
            helper={mood ? undefined : 'Toca la opción que más te represente.'}
          >
            {/* La rejilla y el relleno de cada carita, en `.checkin-caritas`
                y `.checkin-carita`: más juntas en una pregunta estrecha. */}
            <div role="radiogroup" aria-label="Estado de ánimo" className="checkin-caritas">
              {MOOD_LEVELS.map((lvl) => {
                const selected = mood?.value === lvl.value
                const Icon = lvl.icon
                return (
                  <button
                    key={lvl.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    aria-label={lvl.label}
                    onClick={() => toggleMood(lvl)}
                    className="checkin-carita"
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: 6,
                      borderRadius: 12,
                      border: `2px solid ${selected ? 'var(--mabel-600)' : 'var(--ink-200)'}`,
                      background: selected ? 'var(--mabel-50, #FDF2F2)' : '#fff',
                      cursor: 'pointer',
                      transition:
                        'transform 0.15s ease, border-color 0.15s ease, background 0.15s ease, color 0.15s ease',
                      transform: selected ? 'translateY(-2px)' : 'translateY(0)',
                      fontFamily: 'var(--font-sans)',
                      // Pinta la carita. Con `--ink-400` las opciones sin
                      // elegir se veían desvaídas (3,7:1); `--ink-500` es el
                      // mismo tono que su etiqueta (Q-5, 2026-09-26).
                      color: selected ? 'var(--mabel-600)' : 'var(--ink-500)',
                    }}
                    onMouseEnter={(e) => {
                      if (selected) return
                      e.currentTarget.style.borderColor = 'var(--mabel-600)'
                      e.currentTarget.style.color = 'var(--mabel-600)'
                    }}
                    onMouseLeave={(e) => {
                      if (selected) return
                      e.currentTarget.style.borderColor = 'var(--ink-200)'
                      e.currentTarget.style.color = 'var(--ink-500)'
                    }}
                  >
                    <Icon size={28} strokeWidth={selected ? 2.2 : 1.8} aria-hidden="true" />
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: selected ? 600 : 500,
                        color: selected ? 'var(--mabel-700)' : 'var(--ink-500)',
                        lineHeight: 1.2,
                        textAlign: 'center',
                      }}
                    >
                      {lvl.label}
                    </span>
                  </button>
                )
              })}
            </div>
          </Section>

          {/* 2. Energía */}
          <Section label="¿Con qué energía amaneciste para lo que tienes hoy?">
            <Segmented
              options={ENERGY_LEVELS}
              value={energy}
              onToggle={toggleEnergy}
              ariaLabel="Energía"
            />
          </Section>

          {/* 3. Estrés */}
          <Section label="¿Qué tanto te has sentido abrumada/o hoy?">
            <Segmented
              options={STRESS_LEVELS}
              value={stress}
              onToggle={toggleStress}
              ariaLabel="Estrés percibido"
            />
          </Section>

          {/* 4. Sueño calidad + horas opcional plegable */}
          <PreguntaDeSueno
            sleepQuality={sleepQuality}
            toggleSleepQuality={toggleSleepQuality}
            sleepHoursOpen={sleepHoursOpen}
            setSleepHoursOpen={setSleepHoursOpen}
            sleepHours={sleepHours}
            setSleepHours={setSleepHours}
          />

          {/* 5. Soledad / conexión */}
          <Section label="Hoy, ¿qué tan acompañada/o te sientes?">
            <Segmented
              options={LONELINESS_LEVELS}
              value={loneliness}
              onToggle={toggleLoneliness}
              ariaLabel="Conexión social"
            />
          </Section>

          {/* 6. Focos (multi, ampliado) */}
          <PreguntaDeFocos
            focus={focus}
            focusOther={focusOther}
            setFocusOther={setFocusOther}
            toggleFocus={toggleFocus}
          />

          {/* 7. Notas */}
          <Section label="¿Algo más que quieras compartir?" isLast>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value.slice(0, 500))}
              maxLength={500}
              rows={3}
              placeholder="Lo que tengas en mente, sin filtros…"
              aria-label="Algo más que quieras compartir"
              style={{
                width: '100%',
                padding: '10px 12px',
                border: '1px solid var(--ink-300)',
                borderRadius: 10,
                fontSize: 14,
                color: 'var(--ink-900)',
                fontFamily: 'var(--font-sans)',
                resize: 'none',
                outline: 'none',
                lineHeight: 1.5,
                transition: 'border-color 0.15s ease',
              }}
              onFocus={(e) => {
                e.currentTarget.style.borderColor = 'var(--mabel-600)'
                e.currentTarget.style.boxShadow = 'var(--ring-mabel)'
              }}
              onBlur={(e) => {
                e.currentTarget.style.borderColor = 'var(--ink-300)'
                e.currentTarget.style.boxShadow = 'none'
              }}
            />
            <p
              style={{
                fontSize: 11,
                color: 'var(--ink-500)',
                textAlign: 'right',
                margin: '4px 2px 0',
              }}
            >
              {note.length}/500
            </p>
          </Section>
        </div>

        {/* El pie de acciones, fijo al borde de la pantalla (P03): eran
            siete preguntas en 3 100 px de alto en el móvil, con
            «Continuar» al final de todo, y quien llega con malestar no
            sabía cuánto faltaba. Va sobre papel y con un filete arriba,
            porque lo de debajo pasa por detrás, y sobresale 16 px a cada
            lado de la tarjeta para que ese filete no se lea como parte de
            ella. Al final del recorrido descansa en su sitio, debajo de la
            última pregunta, así que no tapa nada que no se pueda alcanzar.

            El contador no es región viva: cada toque ya anuncia su opción, y
            repetir el recuento en cada uno sería ruido.

            `<footer>` y no un div más: es el pie de acciones del
            formulario, el mismo criterio que en el detalle y el cierre de
            sesión. Como cuelga del `<section>` de arriba, no se convierte
            en el landmark `contentinfo` de la página. */}
        <PieDelCheckIn
          pieRef={pieRef}
          respondidas={respondidas}
          handleSkip={handleSkip}
          handleSubmit={handleSubmit}
          submitting={submitting}
          isDraft={isDraft}
        />
      </section>
    </div>
  )
}
