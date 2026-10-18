import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowLeft,
  BarChart3,
  Check,
  ClipboardList,
  Copy,
  FileSpreadsheet,
  FileUp,
  Heart,
  Loader2,
  Replace,
  TriangleAlert,
  X,
} from 'lucide-react'
import apiClient from '../../api/client'
import { formatApiError } from '../../utils/apiError'
import { plural as pluralCompartido } from '../../utils/plural'
import { useToastStore } from '../../stores/toastStore'

/**
 * Cargar datos del estudio — la única vía de entrada a las dos tablas
 * que alimentan los criterios de éxito de la tesis (`survey_responses`
 * y `empathy_ratings`). Los tres instrumentos —SUS, bienestar antes y
 * después, y la rúbrica de empatía— se responden FUERA de la
 * plataforma, en papel o en una hoja de cálculo, así que sin esta
 * pantalla la pestaña «Estudio» de Métricas está condenada a quedarse
 * vacía.
 *
 * Por qué dos pasos y no uno. Esto es una escritura que se hace pocas
 * veces, sobre datos que no se pueden volver a recoger, y que puede
 * SUSTITUIR respuestas ya guardadas. Un botón único de «subir» obliga a
 * descubrir los errores después de cometerlos. Así que primero se sube
 * con `dry_run=true` —el backend valida y cuenta pero no escribe— y solo
 * cuando la persona ha visto qué va a pasar aparece el botón que escribe
 * de verdad.
 *
 * Contrato del backend: `POST /api/v1/admin/study-imports`,
 * `multipart/form-data` con `file`, `kind` y `dry_run`. La respuesta
 * (`ImportReport`) es idéntica en las dos modalidades, lo que permite
 * pintar la previsualización y el resultado con el mismo código.
 */

// ============================================================================
// Contrato con el backend
// ============================================================================

type ImportKind = 'surveys' | 'empathy'

type RowStatus = 'create' | 'update' | 'rejected'

interface ImportRow {
  /** Línea del archivo, contando la cabecera. */
  line: number
  status: RowStatus
  /** Motivo del rechazo, ya redactado en español por el backend. */
  reason: string | null
  /** La fila tal cual venía, para que se pueda reconocer en la hoja. */
  raw: Record<string, string>
}

interface ImportReport {
  kind: ImportKind
  dry_run: boolean
  total_rows: number
  will_create: number
  will_update: number
  rejected: number
  /** Todas las filas, en orden. */
  rows: ImportRow[]
}

/**
 * Coerción defensiva de la respuesta.
 *
 * No valida el contrato —si el backend cambia, esto no lo detecta—, solo
 * garantiza que la pantalla no reviente leyendo `report.rows.length` de
 * un `undefined`. Un panel que se cae en blanco después de haber escrito
 * en la base de datos es el peor final posible para este flujo: la
 * persona no sabría si el archivo entró o no.
 */
function normalizeReport(data: unknown, requestedKind: ImportKind, dryRun: boolean): ImportReport {
  const raw = (data ?? {}) as Partial<ImportReport>
  const rows = Array.isArray(raw.rows) ? raw.rows : []
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
  return {
    kind: raw.kind === 'surveys' || raw.kind === 'empathy' ? raw.kind : requestedKind,
    dry_run: typeof raw.dry_run === 'boolean' ? raw.dry_run : dryRun,
    total_rows: num(raw.total_rows) || rows.length,
    will_create: num(raw.will_create),
    will_update: num(raw.will_update),
    rejected: num(raw.rejected),
    rows,
  }
}

// ============================================================================
// Los dos formatos
// ============================================================================

interface ColumnSpec {
  name: string
  help: string
}

interface KindSpec {
  kind: ImportKind
  /** Cómo se llama en la elección y en los títulos. */
  title: string
  /** Qué tarjeta de «Estudio» se llena con esto. */
  feeds: string
  /** Quién rellena estos datos y dónde. */
  source: string
  icon: typeof FileSpreadsheet
  /**
   * Nombre de lo que se cuenta, para no decir «2 filas» donde cabe «2
   * respuestas». Las dos unidades son FEMENINAS a propósito
   * («respuesta», «valoración»): los textos del resumen final concuerdan
   * con ellas («nuevas», «guardadas»). Una unidad masculina obligaría a
   * revisar esas frases.
   */
  unit: { one: string; many: string }
  columns: ColumnSpec[]
  /** Cabecera exacta del CSV. Es lo que el backend compara para aceptar el archivo. */
  header: string
  exampleRows: string[]
  /** Qué significa exactamente que una fila vaya a «reemplazar». */
  replaceMeaning: string
  /** Una advertencia propia del formato, o null si no hace falta. */
  caveat: string | null
}

const KIND_SPECS: Record<ImportKind, KindSpec> = {
  surveys: {
    kind: 'surveys',
    title: 'Encuestas del estudio',
    feeds: 'Llena «Usabilidad (SUS)» y la comparación del bienestar antes y después.',
    source: 'Las responden los estudiantes en papel o en un formulario, fuera de la plataforma.',
    icon: ClipboardList,
    unit: { one: 'respuesta', many: 'respuestas' },
    columns: [
      {
        name: 'email',
        help: 'El correo institucional del estudiante, tal como aparece en Mabel. Es lo único que ata la respuesta a una persona.',
      },
      {
        name: 'instrument',
        help: 'Qué encuesta es. Tres valores: sus (usabilidad), wellbeing_pre y wellbeing_post (bienestar al empezar y al terminar).',
      },
      {
        name: 'phase',
        help: 'No se elige: la decide el instrumento. sus y wellbeing_post van en post; wellbeing_pre, en pre. Cualquier otra combinación se rechaza.',
      },
      {
        name: 'score',
        help: 'El puntaje ya calculado, no las respuestas sueltas. Los tres van de 0 a 100: el bienestar se importa normalizado a esa escala, sea cual sea la del instrumento original. Los decimales, con punto.',
      },
      {
        name: 'administered_at',
        help: 'Cuándo se respondió, en formato año-mes-día. Una fecha sin hora se entiende como la medianoche de Bogotá.',
      },
    ],
    header: 'email,instrument,phase,score,administered_at',
    exampleRows: [
      'ana.torres@academia.umb.edu.co,wellbeing_pre,pre,42.5,2026-05-02',
      'ana.torres@academia.umb.edu.co,wellbeing_post,post,55,2026-06-13',
      'ana.torres@academia.umb.edu.co,sus,post,77.5,2026-06-13',
    ],
    replaceMeaning:
      'Ya había una respuesta de esa misma persona, para esa misma encuesta y ese mismo momento. La nueva ocupa su lugar y la anterior deja de existir.',
    caveat:
      'El antes y el después de una misma persona tienen que venir en la misma escala: la comparación se calcula sobre la diferencia entre los dos. Y la rúbrica de empatía no se carga en este formato: va en el otro.',
  },
  empathy: {
    kind: 'empathy',
    title: 'Valoraciones de empatía',
    feeds: 'Llena «Respuestas empáticas»: cuántas respuestas de Mabel sacaron 4 o 5 sobre 5.',
    source:
      'Las pone un evaluador entrenado, siguiendo la rúbrica, sobre respuestas concretas de Mabel.',
    icon: Heart,
    unit: { one: 'valoración', many: 'valoraciones' },
    columns: [
      {
        name: 'message_id',
        help: 'El identificador de la respuesta de Mabel que se valoró; tiene que ser una respuesta suya, no un mensaje del estudiante. Viene en la hoja que se le entrega al evaluador: no se saca de ninguna pantalla del panel.',
      },
      {
        name: 'score',
        help: 'La nota de empatía: un número entero del 1 al 5.',
      },
      {
        name: 'rater_email',
        help: 'El correo de quien aplicó la rúbrica. Tiene que ser una cuenta de personal —administrador o revisor clínico—: la valoración es externa, no la hace el estudiante que recibió la respuesta.',
      },
      {
        name: 'criteria',
        help: 'Opcional. Un objeto JSON con criterios de la rúbrica y un verdadero o un falso en cada uno. Como lleva comas, la celda va entre comillas y las comillas de dentro se escriben dobles.',
      },
    ],
    header: 'message_id,score,rater_email,criteria',
    exampleRows: [
      '3f8a1c2e-5b74-4d0a-9e61-7c2f0a5b3d88,4,revisora@academia.umb.edu.co,"{""empathic_tone"": true, ""emotional_validation"": true, ""no_hallucinations"": true, ""constructive_suggestion"": false, ""no_clinical_diagnosis"": true}"',
      '9b21d7f0-0c33-4a18-8f52-11ac6e9d4471,5,revisora@academia.umb.edu.co,',
    ],
    replaceMeaning:
      'Ese mismo evaluador ya había valorado ese mismo mensaje. La nota nueva ocupa el lugar de la anterior.',
    // Las claves las fija el backend (`_EMPATHY_CRITERIA`) y son las
    // mismas que usaba la cola de valoración retirada en la fase 2a, para
    // que las valoraciones viejas y las nuevas se puedan leer juntas.
    // Cualquier otra clave hace que se rechace la fila, así que aquí se
    // listan enteras en vez de decir «los criterios de la rúbrica».
    caveat:
      'Las únicas claves que admite «criteria» son estas cinco: empathic_tone, emotional_validation, no_hallucinations, constructive_suggestion, no_clinical_diagnosis. La segunda línea del ejemplo enseña cómo se deja vacía.',
  },
}

const KIND_ORDER: ImportKind[] = ['surveys', 'empathy']

/**
 * Monoespaciada para el CSV de ejemplo, las filas crudas y los números
 * de línea. No es decoración: en una tabla de texto separada por comas,
 * la alineación de columnas es la mitad de la información.
 */
const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace"

/** Cuántas filas se pintan como mucho en cada lista. */
const MAX_ROWS_RENDERED = 100

/**
 * Fuera de la vista pero NO fuera del documento: `display:none` y
 * `visibility:hidden` sacan al elemento del recorrido del tabulador, y
 * entonces los controles de esta pantalla —el selector de formato y el
 * de archivo, que son inputs nativos con una etiqueta bonita encima—
 * dejarían de alcanzarse con el teclado.
 */
const VISUALLY_HIDDEN: React.CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
  border: 0,
}

// ============================================================================
// Piezas de presentación
// ============================================================================

type CalloutTone = 'neutral' | 'warn' | 'danger' | 'success'

const CALLOUT_COLORS: Record<CalloutTone, { bg: string; border: string; title: string }> = {
  neutral: { bg: 'var(--ink-50)', border: 'var(--ink-200)', title: 'var(--ink-900)' },
  warn: { bg: 'var(--warn-50)', border: 'var(--warn-200)', title: 'var(--warn-700)' },
  danger: { bg: 'var(--danger-50)', border: 'var(--danger-200)', title: 'var(--danger-700)' },
  success: { bg: 'var(--success-50)', border: 'var(--success-200)', title: 'var(--success-700)' },
}

function Callout({
  tone = 'neutral',
  icon: Icon,
  title,
  children,
}: {
  tone?: CalloutTone
  icon?: typeof TriangleAlert
  title?: string
  children: React.ReactNode
}) {
  const c = CALLOUT_COLORS[tone]
  return (
    <div
      style={{
        display: 'flex',
        gap: 10,
        background: c.bg,
        border: `1px solid ${c.border}`,
        borderRadius: 'var(--r-md)',
        padding: '12px 14px',
      }}
    >
      {Icon && (
        <Icon size={15} style={{ flexShrink: 0, marginTop: 2, color: c.title }} aria-hidden />
      )}
      <div style={{ minWidth: 0 }}>
        {title && (
          <p style={{ margin: 0, fontSize: 'var(--text-sm)', fontWeight: 700, color: c.title }}>
            {title}
          </p>
        )}
        <div
          style={{
            fontSize: 'var(--text-sm)',
            lineHeight: 1.6,
            color: 'var(--ink-600)',
            marginTop: title ? 4 : 0,
          }}
        >
          {children}
        </div>
      </div>
    </div>
  )
}

/**
 * Raíl de dos pasos. Existe por una razón concreta: la queja habitual
 * de quien importa datos es «no sabía que todavía no se había guardado».
 * Ver el paso 2 apagado mientras se elige el archivo dice, sin leer
 * nada, que queda una parada antes de escribir.
 */
function StepRail({ step }: { step: 1 | 2 | 3 }) {
  const steps = [
    { n: 1, label: 'Elegir qué se importa' },
    { n: 2, label: 'Revisar antes de guardar' },
  ]
  return (
    <ol
      className="flex items-center"
      style={{ gap: 10, listStyle: 'none', margin: '0 0 22px', padding: 0, flexWrap: 'wrap' }}
    >
      {steps.map((s, idx) => {
        // El paso 3 (resultado) no tiene disco propio: cuando se llega
        // ahí los dos anteriores están cumplidos, y añadir un tercero
        // sugeriría que queda algo por hacer.
        const done = step > s.n
        const active = step === s.n
        return (
          <li key={s.n} className="flex items-center" style={{ gap: 10 }}>
            <span className="flex items-center" style={{ gap: 8 }}>
              <span
                aria-hidden
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: '50%',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 11,
                  fontWeight: 700,
                  fontVariantNumeric: 'tabular-nums',
                  background: done
                    ? 'var(--ink-900)'
                    : active
                      ? 'var(--mabel-600)'
                      : 'var(--white)',
                  color: done || active ? 'var(--white)' : 'var(--ink-500)',
                  border: done || active ? '1px solid transparent' : '1px solid var(--ink-300)',
                  transition: 'background var(--dur-base) var(--ease-out)',
                }}
              >
                {done ? <Check size={12} strokeWidth={3} /> : s.n}
              </span>
              <span
                style={{
                  fontSize: 'var(--text-sm)',
                  fontWeight: active ? 700 : 600,
                  color: done || active ? 'var(--ink-900)' : 'var(--ink-500)',
                }}
              >
                {s.label}
              </span>
            </span>
            {idx < steps.length - 1 && (
              <span
                aria-hidden
                style={{
                  width: 28,
                  height: 1,
                  background: step > s.n ? 'var(--ink-900)' : 'var(--ink-200)',
                }}
              />
            )}
          </li>
        )
      })}
    </ol>
  )
}

/** Tarjeta blanca estándar del panel. */
function Panel({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <section
      style={{
        background: 'var(--white)',
        border: '1px solid var(--ink-200)',
        borderRadius: 'var(--r-lg)',
        boxShadow: 'var(--shadow-xs)',
        padding: 20,
        ...style,
      }}
    >
      {children}
    </section>
  )
}

function PanelTitle({ children, hint }: { children: React.ReactNode; hint?: string }) {
  return (
    <div style={{ marginBottom: 14 }}>
      <h2
        style={{
          margin: 0,
          fontSize: 15,
          fontWeight: 700,
          color: 'var(--ink-900)',
          letterSpacing: '-0.01em',
        }}
      >
        {children}
      </h2>
      {hint && (
        <p
          style={{
            margin: '4px 0 0',
            fontSize: 'var(--text-sm)',
            lineHeight: 1.6,
            color: 'var(--ink-500)',
          }}
        >
          {hint}
        </p>
      )}
    </div>
  )
}

/**
 * Una de las dos modalidades, como opción escogible.
 *
 * Por dentro es un `<input type="radio">` de verdad, escondido pero
 * enfocable, con la tarjeta como su etiqueta. La alternativa —botones
 * con `role="radio"`— obliga a programar a mano la navegación con
 * flechas que el lector de pantalla anuncia y espera; la nativa ya la
 * trae, junto con el agrupado por `name` y el foco correcto.
 */
function KindCard({
  spec,
  selected,
  groupName,
  onSelect,
}: {
  spec: KindSpec
  selected: boolean
  groupName: string
  onSelect: () => void
}) {
  const Icon = spec.icon
  const [focused, setFocused] = useState(false)
  return (
    <label
      style={{
        textAlign: 'left',
        display: 'flex',
        gap: 12,
        padding: 14,
        borderRadius: 'var(--r-md)',
        background: selected ? 'var(--mabel-50)' : 'var(--white)',
        border: selected ? '1px solid var(--mabel-600)' : '1px solid var(--ink-200)',
        boxShadow: selected || focused ? 'var(--ring-mabel)' : 'none',
        cursor: 'pointer',
        fontFamily: 'var(--font-sans)',
        transition:
          'background var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out)',
      }}
      onMouseEnter={(e) => {
        if (!selected) e.currentTarget.style.borderColor = 'var(--ink-300)'
      }}
      onMouseLeave={(e) => {
        if (!selected) e.currentTarget.style.borderColor = 'var(--ink-200)'
      }}
    >
      <input
        type="radio"
        name={groupName}
        value={spec.kind}
        checked={selected}
        onChange={onSelect}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={VISUALLY_HIDDEN}
      />
      <span
        aria-hidden
        style={{
          width: 32,
          height: 32,
          flexShrink: 0,
          borderRadius: 'var(--r-sm)',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: selected ? 'var(--mabel-600)' : 'var(--ink-100)',
          color: selected ? 'var(--white)' : 'var(--ink-500)',
        }}
      >
        <Icon size={16} />
      </span>
      <span style={{ minWidth: 0 }}>
        <span
          style={{
            display: 'block',
            fontSize: 'var(--text-base)',
            fontWeight: 700,
            color: 'var(--ink-900)',
          }}
        >
          {spec.title}
        </span>
        <span
          style={{
            display: 'block',
            fontSize: 12,
            lineHeight: 1.55,
            color: 'var(--ink-500)',
            marginTop: 3,
          }}
        >
          {spec.feeds}
        </span>
      </span>
    </label>
  )
}

/**
 * El formato esperado, con ejemplo copiable.
 *
 * Quien llega aquí trae una hoja de cálculo con las columnas en el orden
 * que le pareció. Enumerar los nombres no basta —hay que poder ver una
 * fila de verdad— y por eso el ejemplo se pinta como lo que es: texto
 * separado por comas, en monoespaciada y con desplazamiento propio si no
 * cabe. La cabecera es lo que el backend compara para aceptar o rechazar
 * el archivo entero, así que se puede copiar de un clic.
 */
function FormatSheet({ spec }: { spec: KindSpec }) {
  const addToast = useToastStore((s) => s.addToast)

  async function copyHeader() {
    try {
      await navigator.clipboard.writeText(spec.header)
      addToast({
        type: 'success',
        message: 'Cabecera copiada. Pégala en la primera fila de tu hoja.',
      })
    } catch {
      // El portapapeles falla en contextos no seguros y cuando el
      // navegador niega el permiso. No es un error del panel, así que
      // se dice qué hacer en su lugar en vez de culpar a nadie.
      addToast({
        type: 'error',
        message:
          'El navegador no dejó copiar. Selecciona la cabecera del ejemplo y cópiala a mano.',
      })
    }
  }

  return (
    <div>
      <div className="flex items-center justify-between" style={{ gap: 12, marginBottom: 10 }}>
        <p
          style={{
            margin: 0,
            fontSize: 'var(--text-sm)',
            fontWeight: 700,
            color: 'var(--ink-900)',
          }}
        >
          Cómo tiene que venir el archivo
        </p>
        <button
          type="button"
          onClick={copyHeader}
          className="inline-flex items-center"
          style={{
            gap: 5,
            padding: '5px 10px',
            borderRadius: 'var(--r-full)',
            border: '1px solid var(--ink-200)',
            background: 'var(--white)',
            color: 'var(--ink-600)',
            fontSize: 'var(--text-xs)',
            fontWeight: 600,
            cursor: 'pointer',
            fontFamily: 'var(--font-sans)',
            flexShrink: 0,
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.background = 'var(--ink-50)'
            e.currentTarget.style.color = 'var(--mabel-700)'
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = 'var(--white)'
            e.currentTarget.style.color = 'var(--ink-600)'
          }}
        >
          <Copy size={12} aria-hidden />
          Copiar la cabecera
        </button>
      </div>

      {/* Ejemplo. `overflow-x` propio: una fila de CSV es larga y el
          contenedor de la página nunca debe desplazarse en horizontal. */}
      <div
        style={{
          border: '1px solid var(--ink-200)',
          borderRadius: 'var(--r-sm)',
          overflow: 'hidden',
          background: 'var(--white)',
        }}
      >
        <div style={{ overflowX: 'auto' }}>
          <pre
            style={{
              margin: 0,
              padding: '10px 12px',
              fontFamily: MONO,
              fontSize: 'var(--text-xs)',
              lineHeight: 1.8,
              color: 'var(--ink-700)',
              whiteSpace: 'pre',
            }}
          >
            <code>
              <span style={{ color: 'var(--ink-900)', fontWeight: 700 }}>{spec.header}</span>
              {'\n'}
              {spec.exampleRows.join('\n')}
            </code>
          </pre>
        </div>
      </div>

      <p
        style={{
          margin: '10px 0 0',
          fontSize: 12,
          lineHeight: 1.6,
          color: 'var(--ink-600)',
        }}
      >
        Las columnas pueden ir en cualquier orden, con mayúsculas o sin ellas, y separadas por
        comas, por punto y coma o por tabuladores —lo que exporte tu hoja—. Lo que no puede es
        faltar ni sobrar ninguna: si la cabecera no trae exactamente estas {spec.columns.length}, se
        rechaza el archivo entero y no se importa nada.
      </p>

      <dl style={{ margin: '12px 0 0', display: 'grid', gap: 7 }}>
        {spec.columns.map((col) => (
          <div key={col.name} style={{ display: 'flex', gap: 10, alignItems: 'baseline' }}>
            <dt
              style={{
                fontFamily: MONO,
                fontSize: 'var(--text-xs)',
                fontWeight: 600,
                color: 'var(--mabel-700)',
                flexShrink: 0,
                minWidth: 122,
              }}
            >
              {col.name}
            </dt>
            <dd
              style={{
                margin: 0,
                fontSize: 12,
                lineHeight: 1.55,
                color: 'var(--ink-600)',
              }}
            >
              {col.help}
            </dd>
          </div>
        ))}
      </dl>

      {spec.caveat && (
        <p
          style={{
            margin: '12px 0 0',
            fontSize: 12,
            lineHeight: 1.6,
            color: 'var(--ink-500)',
            borderLeft: '2px solid var(--ink-200)',
            paddingLeft: 10,
          }}
        >
          {spec.caveat}
        </p>
      )}
    </div>
  )
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/**
 * Selector de archivo, con arrastrar y soltar.
 *
 * El `<input type="file">` se esconde pero SIGUE siendo enfocable —está
 * fuera de la vista, no `display:none`—, así que se llega a él con el
 * tabulador y se abre con Enter. Lo que se ve es su etiqueta, que al
 * enfocarse el input se pinta con el anillo de foco: sin eso, quien
 * navega con teclado vería el foco desaparecer en mitad de la página.
 */
function DropZone({
  file,
  onPick,
  onClear,
  disabled,
}: {
  file: File | null
  onPick: (file: File) => void
  onClear: () => void
  disabled: boolean
}) {
  const inputId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [focused, setFocused] = useState(false)

  function handleDrop(e: React.DragEvent) {
    e.preventDefault()
    setDragging(false)
    if (disabled) return
    const dropped = e.dataTransfer.files?.[0]
    if (dropped) onPick(dropped)
  }

  if (file) {
    return (
      <div
        className="flex items-center"
        style={{
          gap: 12,
          padding: '12px 14px',
          borderRadius: 'var(--r-md)',
          border: '1px solid var(--ink-200)',
          background: 'var(--ink-50)',
        }}
      >
        <FileSpreadsheet size={18} style={{ color: 'var(--ink-500)', flexShrink: 0 }} aria-hidden />
        <div style={{ minWidth: 0, flex: 1 }}>
          <p
            className="truncate"
            style={{ margin: 0, fontSize: 13, fontWeight: 600, color: 'var(--ink-900)' }}
            title={file.name}
          >
            {file.name}
          </p>
          <p style={{ margin: '2px 0 0', fontSize: 'var(--text-xs)', color: 'var(--ink-500)' }}>
            {formatBytes(file.size)}
          </p>
        </div>
        <button
          type="button"
          onClick={onClear}
          disabled={disabled}
          className="inline-flex items-center"
          style={{
            gap: 5,
            padding: '6px 10px',
            borderRadius: 'var(--r-full)',
            border: '1px solid var(--ink-200)',
            background: 'var(--white)',
            color: 'var(--ink-600)',
            fontSize: 'var(--text-xs)',
            fontWeight: 600,
            cursor: disabled ? 'default' : 'pointer',
            opacity: disabled ? 0.5 : 1,
            fontFamily: 'var(--font-sans)',
            flexShrink: 0,
          }}
        >
          <X size={12} aria-hidden />
          Quitar
        </button>
      </div>
    )
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault()
        if (!disabled) setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 10,
        padding: '26px 20px',
        borderRadius: 'var(--r-md)',
        border: `1px dashed ${dragging ? 'var(--mabel-600)' : 'var(--ink-300)'}`,
        background: dragging ? 'var(--mabel-50)' : 'var(--ink-50)',
        transition:
          'background var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out)',
      }}
    >
      <FileUp size={22} style={{ color: 'var(--ink-400)' }} aria-hidden />
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain"
        disabled={disabled}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={(e) => {
          const picked = e.target.files?.[0]
          if (picked) onPick(picked)
          // Se vacía el input para que volver a elegir EL MISMO archivo
          // —típico después de corregirlo en la hoja— dispare `change`
          // otra vez. Sin esto, el segundo intento parece que no hace
          // nada.
          e.target.value = ''
        }}
        style={VISUALLY_HIDDEN}
      />
      <label
        htmlFor={inputId}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          padding: '8px 16px',
          borderRadius: 'var(--r-full)',
          background: 'var(--ink-900)',
          color: 'var(--white)',
          fontSize: 'var(--text-sm)',
          fontWeight: 600,
          cursor: disabled ? 'default' : 'pointer',
          opacity: disabled ? 0.5 : 1,
          boxShadow: focused ? 'var(--ring-mabel)' : 'none',
        }}
      >
        Elegir un archivo
      </label>
      <p style={{ margin: 0, fontSize: 12, color: 'var(--ink-500)' }}>
        o arrástralo hasta aquí · un archivo CSV
      </p>
    </div>
  )
}

/** Uno de los tres números del resumen de la previsualización. */
function Tally({
  value,
  label,
  detail,
  tone,
}: {
  value: number
  label: string
  detail: string
  tone: 'create' | 'update' | 'rejected'
}) {
  const color =
    tone === 'create'
      ? 'var(--success-700)'
      : tone === 'update'
        ? 'var(--warn-700)'
        : 'var(--danger-700)'
  const dot =
    tone === 'create'
      ? 'var(--success-600)'
      : tone === 'update'
        ? 'var(--warn-600)'
        : 'var(--danger-600)'
  // En cero, el número se apaga: tres cifras al mismo peso invitan a
  // leer «hay algo rechazado» donde no hay nada.
  const muted = value === 0
  return (
    <div style={{ padding: '2px 0' }}>
      <div className="flex items-center" style={{ gap: 6 }}>
        <span
          aria-hidden
          style={{
            width: 7,
            height: 7,
            borderRadius: '50%',
            background: muted ? 'var(--ink-300)' : dot,
            flexShrink: 0,
          }}
        />
        <span
          style={{
            fontSize: 11,
            fontWeight: 700,
            textTransform: 'uppercase',
            letterSpacing: '0.1em',
            // Apagado en cero, pero legible: `--ink-500` pasa 4,5:1; el 400
            // de antes se quedaba en 4,06.
            color: muted ? 'var(--ink-500)' : color,
          }}
        >
          {label}
        </span>
      </div>
      <p
        style={{
          margin: '6px 0 0',
          fontSize: 30,
          fontWeight: 800,
          lineHeight: 1,
          letterSpacing: '-0.02em',
          fontVariantNumeric: 'tabular-nums',
          // Texto grande (30 px, 800): le basta 3:1, y `--ink-400` da 4,06.
          // El 300 de antes daba 1,7: el cero no se leía.
          color: muted ? 'var(--ink-400)' : 'var(--ink-900)',
        }}
      >
        {value}
      </p>
      <p style={{ margin: '6px 0 0', fontSize: 12, lineHeight: 1.55, color: 'var(--ink-500)' }}>
        {detail}
      </p>
    </div>
  )
}

/** La fila cruda en una sola línea legible, para reconocerla en la hoja. */
function rawSummary(raw: Record<string, string>): string {
  const entries = Object.entries(raw ?? {})
  if (entries.length === 0) return 'La línea llegó vacía'
  return entries.map(([k, v]) => `${k}=${v === '' || v == null ? '∅' : v}`).join('  ')
}

function LineChip({ line }: { line: number }) {
  return (
    <span
      style={{
        flexShrink: 0,
        fontFamily: MONO,
        fontSize: 11,
        fontWeight: 700,
        fontVariantNumeric: 'tabular-nums',
        color: 'var(--danger-700)',
        background: 'var(--danger-50)',
        border: '1px solid var(--danger-200)',
        borderRadius: 'var(--r-xs)',
        padding: '2px 7px',
        lineHeight: 1.4,
      }}
    >
      L{line}
    </span>
  )
}

/**
 * Las filas que el backend no acepta, en forma de lista arreglable:
 * número de línea, motivo y la fila tal como venía. Es deliberadamente
 * parecida a una lista de errores de compilación porque el trabajo que
 * viene después es el mismo — abrir la hoja, ir a esa línea, corregir.
 *
 * Se pintan como mucho `MAX_ROWS_RENDERED`; el botón de copiar entrega
 * SIEMPRE la lista completa, que es lo que de verdad se necesita cuando
 * un archivo viene mal entero.
 */
function RejectedList({ rows }: { rows: ImportRow[] }) {
  const addToast = useToastStore((s) => s.addToast)
  const shown = rows.slice(0, MAX_ROWS_RENDERED)
  const hidden = rows.length - shown.length

  async function copyAll() {
    const text = rows
      .map((r) => `Línea ${r.line}: ${r.reason ?? 'sin motivo'}  |  ${rawSummary(r.raw)}`)
      .join('\n')
    try {
      await navigator.clipboard.writeText(text)
      addToast({
        type: 'success',
        message:
          rows.length === 1
            ? 'Copiada 1 línea con su motivo.'
            : `Copiadas ${rows.length} líneas con su motivo.`,
      })
    } catch {
      addToast({
        type: 'error',
        message: 'El navegador no dejó copiar. Los motivos siguen visibles en la lista.',
      })
    }
  }

  return (
    <div>
      <div className="flex items-center justify-between" style={{ gap: 12, marginBottom: 10 }}>
        <p
          style={{
            margin: 0,
            fontSize: 'var(--text-sm)',
            fontWeight: 700,
            color: 'var(--ink-900)',
          }}
        >
          Líneas que no entran
        </p>
        <button
          type="button"
          onClick={copyAll}
          className="inline-flex items-center"
          style={{
            gap: 5,
            padding: '5px 10px',
            borderRadius: 'var(--r-full)',
            border: '1px solid var(--ink-200)',
            background: 'var(--white)',
            color: 'var(--ink-600)',
            fontSize: 'var(--text-xs)',
            fontWeight: 600,
            cursor: 'pointer',
            fontFamily: 'var(--font-sans)',
            flexShrink: 0,
          }}
        >
          <Copy size={12} aria-hidden />
          Copiar la lista
        </button>
      </div>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 1 }}>
        {shown.map((r) => (
          <li
            key={`${r.line}-${r.reason ?? ''}`}
            style={{
              display: 'flex',
              gap: 10,
              padding: '9px 12px',
              background: 'var(--white)',
              border: '1px solid var(--ink-200)',
              borderRadius: 'var(--r-sm)',
            }}
          >
            <LineChip line={r.line} />
            <div style={{ minWidth: 0, flex: 1 }}>
              <p
                style={{
                  margin: 0,
                  fontSize: 'var(--text-sm)',
                  lineHeight: 1.5,
                  color: 'var(--ink-900)',
                }}
              >
                {r.reason ?? 'El backend no explicó el motivo.'}
              </p>
              <p
                style={{
                  margin: '4px 0 0',
                  fontFamily: MONO,
                  fontSize: 11,
                  lineHeight: 1.5,
                  color: 'var(--ink-500)',
                  overflowWrap: 'anywhere',
                }}
              >
                {rawSummary(r.raw)}
              </p>
            </div>
          </li>
        ))}
      </ul>
      {hidden > 0 && (
        <p style={{ margin: '10px 0 0', fontSize: 12, color: 'var(--ink-500)' }}>
          Se muestran las primeras {MAX_ROWS_RENDERED}. Quedan {hidden} sin mostrar: cópialas con el
          botón de arriba para verlas todas.
        </p>
      )}
    </div>
  )
}

/**
 * Las filas que sí entran, plegadas. Están ahí para poder comprobar que
 * el archivo es el que se cree —una hoja equivocada suele delatarse en
 * la primera línea— pero desplegadas por omisión serían un muro de
 * texto entre el resumen y el botón de confirmar.
 */
function AcceptedRows({ rows, spec }: { rows: ImportRow[]; spec: KindSpec }) {
  const shown = rows.slice(0, MAX_ROWS_RENDERED)
  const hidden = rows.length - shown.length
  // Las columnas salen de la primera fila y no del formato esperado
  // porque el orden lo decide el archivo: el backend compara la cabecera
  // como conjunto, así que dos hojas válidas pueden traer las mismas
  // columnas en distinto orden y la tabla debe enseñarlas como vinieron.
  // El formato queda de respaldo por si la fila llegara sin claves.
  const columns = useMemo(() => {
    const first = rows[0]?.raw
    const keys = first ? Object.keys(first) : []
    return keys.length > 0 ? keys : spec.columns.map((c) => c.name)
  }, [rows, spec])

  return (
    <details>
      <summary
        style={{
          cursor: 'pointer',
          fontSize: 'var(--text-sm)',
          fontWeight: 600,
          color: 'var(--ink-600)',
          padding: '2px 0',
        }}
      >
        {rows.length === 1
          ? 'Ver la línea que sí entra'
          : `Ver las ${rows.length} líneas que sí entran`}
      </summary>
      <div
        style={{
          marginTop: 10,
          border: '1px solid var(--ink-200)',
          borderRadius: 'var(--r-sm)',
          overflow: 'hidden',
        }}
      >
        <div style={{ overflowX: 'auto' }}>
          <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: 'var(--text-xs)' }}>
            <thead>
              <tr style={{ background: 'var(--ink-50)' }}>
                <th style={thStyle}>Línea</th>
                <th style={thStyle}>Qué hará</th>
                {columns.map((c) => (
                  <th key={c} style={{ ...thStyle, fontFamily: MONO }}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.line} style={{ borderTop: '1px solid var(--ink-200)' }}>
                  <td
                    style={{
                      ...tdStyle,
                      fontFamily: MONO,
                      color: 'var(--ink-500)',
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {r.line}
                  </td>
                  <td style={tdStyle}>
                    <span
                      style={{
                        display: 'inline-block',
                        padding: '1px 7px',
                        borderRadius: 'var(--r-full)',
                        fontSize: 'var(--text-xs)',
                        fontWeight: 700,
                        whiteSpace: 'nowrap',
                        background: r.status === 'create' ? 'var(--success-50)' : 'var(--warn-50)',
                        color: r.status === 'create' ? 'var(--success-700)' : 'var(--warn-700)',
                        border: `1px solid ${
                          r.status === 'create' ? 'var(--success-200)' : 'var(--warn-200)'
                        }`,
                      }}
                    >
                      {r.status === 'create' ? 'Nueva' : 'Reemplaza'}
                    </span>
                  </td>
                  {columns.map((c) => (
                    <td key={c} style={{ ...tdStyle, fontFamily: MONO, color: 'var(--ink-600)' }}>
                      {r.raw?.[c] ?? ''}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {hidden > 0 && (
        <p style={{ margin: '8px 0 0', fontSize: 12, color: 'var(--ink-500)' }}>
          Se muestran las primeras {MAX_ROWS_RENDERED} de {rows.length}. Quedan {hidden} sin
          mostrar; se importarán igual.
        </p>
      )}
    </details>
  )
}

const thStyle: React.CSSProperties = {
  textAlign: 'left',
  padding: '7px 10px',
  fontSize: 'var(--text-xs)',
  fontWeight: 700,
  textTransform: 'uppercase',
  letterSpacing: '0.06em',
  color: 'var(--ink-500)',
  whiteSpace: 'nowrap',
}

const tdStyle: React.CSSProperties = {
  padding: '7px 10px',
  whiteSpace: 'nowrap',
  color: 'var(--ink-900)',
}

/**
 * «1 respuesta» / «3 respuestas», sin el «(s)» de los formularios feos.
 *
 * Envoltura del helper compartido: aquí la unidad llega como `{one, many}`
 * dentro de la especificación de cada formato (`spec.unit`), así que
 * desempaquetarla en cada llamada sería ruido en catorce sitios.
 */
function plural(n: number, unit: { one: string; many: string }): string {
  return pluralCompartido(n, unit.one, unit.many)
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/**
 * Las razones por las que unos datos impecables pueden no aparecer nunca
 * en Métricas.
 *
 * No es un sermón sobre privacidad ni una advertencia legal: son dos
 * hechos operativos que cuestan una tarde a quien los descubre después
 * de preparar treinta filas. Cambian según el formato, así que el texto
 * también — a quien sube empatía no le sirve leer sobre el pre/post, y
 * el permiso que cuenta en ese caso ni siquiera es el mismo.
 */
function BeforeImportNote({ kind }: { kind: ImportKind }) {
  return (
    <Callout tone="neutral" title="Antes de importar">
      {kind === 'surveys' ? (
        <>
          <p style={{ margin: 0 }}>
            Solo cuentan los estudiantes cuyo consentimiento vigente sea «Uso + mejora anónima», que
            es el que autoriza usar sus datos en la investigación. Las filas de quien eligió «Solo
            uso» se rechazan al importar; y aunque entraran, Métricas no las contaría.
          </p>
          <p style={{ margin: '8px 0 0' }}>
            La comparación de antes y después necesita además al menos diez personas con las dos
            mediciones: por debajo de eso, Métricas la deja vacía a propósito. Al 14 de septiembre
            de 2026 había seis participantes con ese permiso, así que ese criterio todavía no va a
            poder calcularse por muchas filas que se carguen.
          </p>
        </>
      ) : (
        <>
          <p style={{ margin: 0 }}>
            Aquí el permiso que decide no es el del evaluador: es el del estudiante dueño de la
            conversación. Métricas solo cuenta las valoraciones puestas sobre respuestas que recibió
            alguien cuyo consentimiento vigente sea «Uso + mejora anónima»; una valoración sobre la
            conversación de quien eligió «Solo uso» no entrará en el porcentaje aunque llegue a
            guardarse.
          </p>
          <p style={{ margin: '8px 0 0' }}>
            Cada evaluador puede valorar un mismo mensaje una sola vez. Si dos personas valoran el
            mismo mensaje, las dos notas conviven y cuentan por separado.
          </p>
        </>
      )}
    </Callout>
  )
}

// ============================================================================
// Pantalla
// ============================================================================

export default function StudyImports() {
  const addToast = useToastStore((s) => s.addToast)

  const [kind, setKind] = useState<ImportKind>('surveys')
  const [file, setFile] = useState<File | null>(null)
  /** Problema detectado aquí mismo, antes de molestar al servidor. */
  const [fileError, setFileError] = useState<string | null>(null)
  /** Lo que respondió el backend cuando no pudo con el archivo. */
  const [serverError, setServerError] = useState<string | null>(null)
  const [preview, setPreview] = useState<ImportReport | null>(null)
  const [result, setResult] = useState<ImportReport | null>(null)
  const [busy, setBusy] = useState<'preview' | 'commit' | null>(null)

  const previewRef = useRef<HTMLDivElement>(null)
  const reviewButtonRef = useRef<HTMLButtonElement>(null)
  const kindGroupName = useId()

  // Elegir un archivo desmonta el `<input type="file">` y lo sustituye
  // por la ficha del archivo elegido: quien llegó ahí con el teclado se
  // quedaría sin foco —el siguiente tabulador vuelve al principio del
  // documento—, así que se lo pasamos a lo único que queda por hacer. Va
  // en un efecto y no en el manejador porque el botón solo está
  // habilitado DESPUÉS de pintar con el archivo ya puesto, y al
  // deshabilitado no se le puede dar el foco. Para quien usa el ratón es
  // invisible: el navegador no pinta el anillo cuando el foco lo mueve
  // un script después de un clic.
  useEffect(() => {
    if (file) reviewButtonRef.current?.focus()
  }, [file])

  // Lo mismo al terminar la revisión: el panel con el resultado aparece
  // más abajo y quien navega con teclado o con lector de pantalla se
  // quedaría en el botón sin enterarse de que hay algo nuevo que leer.
  useEffect(() => {
    if (preview) previewRef.current?.focus()
  }, [preview])

  const spec = KIND_SPECS[kind]
  // El paso se DEDUCE del estado en vez de guardarse aparte: así es
  // imposible quedarse en la previsualización de un archivo que ya se
  // cambió, que es justamente el fallo que convertiría este flujo en una
  // escritura a ciegas.
  const step: 1 | 2 | 3 = result ? 3 : preview ? 2 : 1

  /** Cualquier cambio en la elección invalida lo ya revisado. */
  const invalidate = useCallback(() => {
    setPreview(null)
    setResult(null)
    setServerError(null)
  }, [])

  function chooseKind(next: ImportKind) {
    if (next === kind) return
    setKind(next)
    setFileError(null)
    invalidate()
  }

  function pickFile(next: File) {
    invalidate()
    // Lo más común al traer datos de una hoja de cálculo es subir el
    // libro sin convertirlo. El backend lo rechazaría igual, pero aquí
    // se puede decir además cómo se arregla, y sin esperar una subida.
    const name = next.name.toLowerCase()
    if (/\.(xlsx|xls|ods|numbers)$/.test(name)) {
      setFile(null)
      setFileError(
        'Eso es un libro de hoja de cálculo, no un CSV. Ábrelo y usa «Archivo → Guardar como» o «Exportar» eligiendo CSV.',
      )
      return
    }
    // Se admite .tsv y .txt además de .csv porque el backend acepta como
    // separador la coma, el punto y coma y el tabulador: rechazar aquí un
    // .tsv que el servidor habría leído sin problema sería una regla
    // nuestra, no suya.
    if (!/\.(csv|tsv|txt)$/.test(name)) {
      setFile(null)
      setFileError(
        'El archivo tiene que ser de texto, con extensión .csv, .tsv o .txt. Si tu hoja exporta con otra, vuelve a guardarla como CSV.',
      )
      return
    }
    if (next.size === 0) {
      setFile(null)
      setFileError('El archivo está vacío: no tiene ni la cabecera.')
      return
    }
    setFileError(null)
    setFile(next)
  }

  /**
   * Vuelve al principio: sin archivo, sin revisión y sin resultado. Es
   * lo que hacen «Quitar», «Elegir otro archivo» e «Importar otro
   * archivo» — los tres son el mismo gesto dicho de tres maneras según
   * dónde esté la persona.
   */
  function resetFlow() {
    setFile(null)
    setFileError(null)
    invalidate()
  }

  /**
   * Sube el archivo. `dryRun` decide si el backend solo cuenta o además
   * escribe; la respuesta tiene la misma forma en los dos casos.
   *
   * La cabecera `Content-Type` va a mano a propósito. `apiClient` nace
   * con `application/json` por omisión, y axios, al ver ese tipo, NO
   * envía el `FormData`: lo convierte a JSON (`transformRequest` →
   * `formDataToJSON`), con lo que el archivo llega como un objeto vacío
   * y el backend responde un 422 incomprensible. Declarando
   * `multipart/form-data` se evita esa conversión, y el propio axios
   * retira después la cabecera para que el navegador la rehaga con el
   * `boundary` que él conoce (`helpers/resolveConfig.js`).
   */
  const upload = useCallback(
    async (dryRun: boolean, source: File): Promise<ImportReport> => {
      const form = new FormData()
      form.append('file', source)
      form.append('kind', kind)
      form.append('dry_run', dryRun ? 'true' : 'false')
      const res = await apiClient.post('/admin/study-imports', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      return normalizeReport(res.data, kind, dryRun)
    },
    [kind],
  )

  async function runPreview() {
    if (!file || busy) return
    setBusy('preview')
    setServerError(null)
    try {
      setPreview(await upload(true, file))
    } catch (err) {
      setServerError(
        formatApiError(
          err,
          'No se pudo revisar el archivo. Comprueba que sea un CSV con la cabecera de arriba e inténtalo otra vez.',
        ),
      )
    } finally {
      setBusy(null)
    }
  }

  async function runImport() {
    if (!file || !preview || busy) return
    setBusy('commit')
    setServerError(null)
    try {
      setResult(await upload(false, file))
      addToast({ type: 'success', message: 'Datos del estudio importados.' })
    } catch (err) {
      setServerError(
        formatApiError(
          err,
          'La importación no se pudo completar. Volver a subir el mismo archivo es seguro: si el servidor alcanzó a guardar algo, esas filas se reemplazarían por las mismas.',
        ),
      )
    } finally {
      setBusy(null)
    }
  }

  const acceptedRows = useMemo(
    () => (preview ? preview.rows.filter((r) => r.status !== 'rejected') : []),
    [preview],
  )
  const rejectedRows = useMemo(
    () => (preview ? preview.rows.filter((r) => r.status === 'rejected') : []),
    [preview],
  )
  const willWrite = preview ? preview.will_create + preview.will_update : 0

  return (
    <div
      className="fade-in"
      style={{ padding: 32, maxWidth: 1180, margin: '0 auto', fontFamily: 'var(--font-sans)' }}
    >
      <header style={{ marginBottom: 22 }}>
        <p
          style={{
            fontSize: 'var(--text-xs)',
            fontWeight: 700,
            textTransform: 'uppercase',
            letterSpacing: '0.18em',
            color: 'var(--mabel-700)',
            opacity: 0.85,
            margin: 0,
          }}
        >
          Datos del piloto
        </p>
        <h1
          style={{
            fontSize: 28,
            fontWeight: 800,
            color: 'var(--ink-900)',
            marginTop: 6,
            marginBottom: 0,
            letterSpacing: '-0.02em',
            lineHeight: 1.15,
          }}
        >
          Cargar datos del estudio
        </h1>
        <p
          style={{
            fontSize: 'var(--text-base)',
            lineHeight: 1.6,
            color: 'var(--ink-500)',
            margin: '8px 0 0',
            maxWidth: 680,
          }}
        >
          Las encuestas y las valoraciones de empatía se responden fuera de la plataforma. Aquí se
          suben, se revisan antes de guardar y pasan a alimentar la pestaña «Estudio» de Métricas.
        </p>
      </header>

      <StepRail step={step} />

      {step === 3 && result ? (
        <ResultPanel report={result} spec={spec} onAgain={resetFlow} />
      ) : (
        <div style={{ display: 'grid', gap: 16 }}>
          <div className="grid grid-cols-1 lg:grid-cols-2" style={{ gap: 16, alignItems: 'start' }}>
            {/* ---------- Paso 1 ---------- */}
            <Panel>
              <PanelTitle hint="Cada formato llena una tarjeta distinta de la pestaña «Estudio».">
                Qué vas a importar
              </PanelTitle>

              <div
                role="radiogroup"
                aria-label="Tipo de datos que se van a importar"
                style={{ display: 'grid', gap: 8 }}
              >
                {KIND_ORDER.map((k) => (
                  <KindCard
                    key={k}
                    spec={KIND_SPECS[k]}
                    selected={k === kind}
                    groupName={kindGroupName}
                    onSelect={() => chooseKind(k)}
                  />
                ))}
              </div>

              <p
                style={{
                  margin: '10px 0 0',
                  fontSize: 12,
                  lineHeight: 1.6,
                  color: 'var(--ink-500)',
                }}
              >
                {spec.source}
              </p>

              <div style={{ marginTop: 16 }}>
                <BeforeImportNote kind={kind} />
              </div>

              <div style={{ marginTop: 18 }}>
                <PanelTitle hint="Se revisa primero. Nada se guarda hasta que lo confirmes.">
                  El archivo
                </PanelTitle>
                <DropZone
                  file={file}
                  onPick={pickFile}
                  onClear={resetFlow}
                  disabled={busy !== null}
                />

                {fileError && (
                  <div style={{ marginTop: 10 }}>
                    <Callout tone="danger" icon={TriangleAlert}>
                      {fileError}
                    </Callout>
                  </div>
                )}

                {/* Un fallo al revisar suele ser la cabecera equivocada, y
                    la cabecera correcta está justo al lado: por eso el
                    mensaje se pinta aquí y no en un aviso que se va solo. */}
                {serverError && step === 1 && (
                  <div style={{ marginTop: 10 }}>
                    <Callout tone="danger" icon={TriangleAlert} title="El archivo no se pudo leer">
                      {serverError}
                    </Callout>
                  </div>
                )}

                {step === 1 && (
                  <div className="flex items-center" style={{ gap: 12, marginTop: 14 }}>
                    <button
                      ref={reviewButtonRef}
                      type="button"
                      onClick={runPreview}
                      disabled={!file || busy !== null}
                      className="inline-flex items-center"
                      style={{
                        gap: 7,
                        padding: '10px 18px',
                        borderRadius: 'var(--r-full)',
                        border: '1px solid transparent',
                        background: 'var(--mabel-600)',
                        color: 'var(--white)',
                        fontSize: 13,
                        fontWeight: 700,
                        fontFamily: 'var(--font-sans)',
                        cursor: !file || busy !== null ? 'default' : 'pointer',
                        opacity: !file || busy !== null ? 0.5 : 1,
                        boxShadow: !file || busy !== null ? 'none' : 'var(--shadow-brand)',
                      }}
                    >
                      {busy === 'preview' ? (
                        <Loader2 size={14} className="animate-spin" aria-hidden />
                      ) : (
                        <FileUp size={14} aria-hidden />
                      )}
                      {busy === 'preview' ? 'Revisando…' : 'Revisar el archivo'}
                    </button>
                    <span role="status" style={{ fontSize: 12, color: 'var(--ink-500)' }}>
                      {busy === 'preview' ? 'Comprobando línea por línea, sin guardar nada.' : ''}
                    </span>
                  </div>
                )}
              </div>
            </Panel>

            {/* ---------- El formato esperado ---------- */}
            <Panel>
              <FormatSheet spec={spec} />
            </Panel>
          </div>

          {/* ---------- Paso 2: previsualización ---------- */}
          {step === 2 && preview && (
            <div ref={previewRef} tabIndex={-1} style={{ outline: 'none' }}>
              <Panel>
                <PanelTitle
                  hint={`Todavía no se ha guardado nada. ${file?.name ?? ''} · ${spec.title} · ${plural(
                    preview.total_rows,
                    { one: 'línea de datos', many: 'líneas de datos' },
                  )}`}
                >
                  Esto es lo que va a pasar
                </PanelTitle>

                {preview.total_rows === 0 ? (
                  <Callout tone="warn" icon={TriangleAlert} title="El archivo no trae datos">
                    Se leyó la cabecera pero no hay ninguna fila debajo. Comprueba que guardaste la
                    hoja con los datos y no una pestaña vacía.
                  </Callout>
                ) : (
                  <>
                    {/* Las separaciones se pintan con el hueco de la
                        rejilla sobre el fondo del contenedor, no con un
                        `border-left` en cada celda: así giran solas —
                        verticales en tres columnas, horizontales cuando
                        se apilan en móvil— sin repetir la consulta de
                        medios que los estilos en línea no pueden
                        expresar. */}
                    <div
                      className="grid grid-cols-1 sm:grid-cols-3"
                      style={{
                        gap: 1,
                        background: 'var(--ink-200)',
                        border: '1px solid var(--ink-200)',
                        borderRadius: 'var(--r-md)',
                        overflow: 'hidden',
                      }}
                    >
                      <div style={{ padding: 16, background: 'var(--white)' }}>
                        <Tally
                          value={preview.will_create}
                          label="Se crearán"
                          tone="create"
                          detail="No existían: se guardan por primera vez."
                        />
                      </div>
                      <div style={{ padding: 16, background: 'var(--white)' }}>
                        <Tally
                          value={preview.will_update}
                          label="Reemplazarán"
                          tone="update"
                          detail="Ya había un dato guardado en ese mismo sitio."
                        />
                      </div>
                      <div style={{ padding: 16, background: 'var(--white)' }}>
                        <Tally
                          value={preview.rejected}
                          label="Se rechazan"
                          tone="rejected"
                          detail={
                            preview.rejected === 0
                              ? 'Ninguna: todas las líneas son válidas.'
                              : 'No se guardan. Abajo está el motivo de cada una.'
                          }
                        />
                      </div>
                    </div>

                    <div style={{ display: 'grid', gap: 10, marginTop: 14 }}>
                      {/* Qué significa «reemplazar». Es la parte que nadie
                          pregunta y todo el mundo asume mal: no es un error,
                          pero tampoco es inocuo — se pierde el dato anterior. */}
                      {preview.will_update > 0 && (
                        <Callout tone="warn" icon={Replace} title="Qué significa «reemplazará»">
                          {spec.replaceMeaning} Si no era eso lo que querías, quita esas líneas del
                          archivo antes de confirmar.
                        </Callout>
                      )}

                      {/* Nadie debería creer que un error tira el archivo
                          entero: el backend escribe todas las válidas de una
                          vez y deja fuera solo las que no pudo. */}
                      {preview.rejected > 0 && willWrite > 0 && (
                        <Callout tone="neutral" icon={Check} title="Las demás sí se importan">
                          Que haya líneas rechazadas no anula el archivo. Al confirmar se guardan
                          todas las líneas válidas ({willWrite}) de una sola vez, y se quedan fuera
                          las rechazadas ({preview.rejected}). Puedes corregirlas y volver a
                          subirlas después.
                        </Callout>
                      )}

                      {preview.rejected > 0 && willWrite === 0 && (
                        <Callout
                          tone="danger"
                          icon={TriangleAlert}
                          title="No hay nada que importar"
                        >
                          Ninguna línea del archivo pasó la revisión, así que no hay nada que
                          guardar. Corrige los motivos de abajo en tu hoja y vuelve a subirla.
                        </Callout>
                      )}
                    </div>

                    {rejectedRows.length > 0 && (
                      <div style={{ marginTop: 16 }}>
                        <RejectedList rows={rejectedRows} />
                      </div>
                    )}

                    {acceptedRows.length > 0 && (
                      <div style={{ marginTop: 16 }}>
                        <AcceptedRows rows={acceptedRows} spec={spec} />
                      </div>
                    )}
                  </>
                )}

                {serverError && (
                  <div style={{ marginTop: 14 }}>
                    <Callout
                      tone="danger"
                      icon={TriangleAlert}
                      title="La importación no salió adelante"
                    >
                      {serverError}
                    </Callout>
                  </div>
                )}

                {/* ---------- Confirmar ---------- */}
                <div
                  style={{
                    marginTop: 18,
                    paddingTop: 16,
                    borderTop: '1px solid var(--ink-200)',
                  }}
                >
                  <div className="flex items-center" style={{ gap: 10, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={runImport}
                      disabled={willWrite === 0 || busy !== null}
                      className="inline-flex items-center"
                      style={{
                        gap: 7,
                        padding: '10px 18px',
                        borderRadius: 'var(--r-full)',
                        border: '1px solid transparent',
                        background: 'var(--mabel-600)',
                        color: 'var(--white)',
                        fontSize: 13,
                        fontWeight: 700,
                        fontFamily: 'var(--font-sans)',
                        cursor: willWrite === 0 || busy !== null ? 'default' : 'pointer',
                        opacity: willWrite === 0 || busy !== null ? 0.5 : 1,
                        boxShadow:
                          willWrite === 0 || busy !== null ? 'none' : 'var(--shadow-brand)',
                      }}
                    >
                      {busy === 'commit' ? (
                        <Loader2 size={14} className="animate-spin" aria-hidden />
                      ) : (
                        <Check size={14} aria-hidden />
                      )}
                      {busy === 'commit'
                        ? 'Guardando…'
                        : willWrite === 0
                          ? 'No hay nada que importar'
                          : `Confirmar e importar ${plural(willWrite, spec.unit)}`}
                    </button>
                    <button
                      type="button"
                      onClick={resetFlow}
                      disabled={busy !== null}
                      className="inline-flex items-center"
                      style={{
                        gap: 6,
                        padding: '10px 16px',
                        borderRadius: 'var(--r-full)',
                        border: '1px solid var(--ink-200)',
                        background: 'var(--white)',
                        color: 'var(--ink-700)',
                        fontSize: 'var(--text-sm)',
                        fontWeight: 600,
                        fontFamily: 'var(--font-sans)',
                        cursor: busy !== null ? 'default' : 'pointer',
                        opacity: busy !== null ? 0.5 : 1,
                      }}
                    >
                      <ArrowLeft size={13} aria-hidden />
                      Elegir otro archivo
                    </button>
                  </div>
                  <p
                    role="status"
                    style={{
                      margin: '10px 0 0',
                      fontSize: 12,
                      lineHeight: 1.6,
                      color: 'var(--ink-500)',
                      maxWidth: 640,
                    }}
                  >
                    {busy === 'commit'
                      ? 'Guardando. No cierres la pestaña.'
                      : 'Al confirmar se vuelve a subir el archivo y se valida otra vez antes de escribir, así que lo que ves arriba es lo que se va a guardar. Queda registrado en la Bitácora quién lo subió y cuándo.'}
                  </p>
                </div>
              </Panel>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * Qué pasó, en pasado y sin ambigüedad.
 *
 * Después de una escritura poco frecuente, lo único que importa es
 * saber qué quedó guardado y dónde comprobarlo. El enlace a Métricas no
 * es cortesía: es el sitio donde esto se nota, y avisa de que allí hay
 * que elegir la cohorte —si no, la pestaña sigue pareciendo vacía y da
 * la impresión de que la importación falló.
 */
function ResultPanel({
  report,
  spec,
  onAgain,
}: {
  report: ImportReport
  spec: KindSpec
  onAgain: () => void
}) {
  const created = report.will_create
  const updated = report.will_update

  // Las frases se arman por trozos porque en español cambian el verbo Y
  // el adjetivo con el número: «se guardó 1 respuesta nueva» frente a
  // «se guardaron 2 respuestas nuevas». Concatenar `plural()` con un
  // adjetivo fijo producía «se guardaron 1 respuesta nuevas».
  const createdPhrase =
    created === 1
      ? `se guardó 1 ${spec.unit.one} nueva`
      : `se guardaron ${created} ${spec.unit.many} nuevas`

  let summary: string
  if (created > 0 && updated > 0) {
    summary = `${capitalize(createdPhrase)} y ${
      updated === 1
        ? 'se reemplazó 1 que ya estaba guardada'
        : `se reemplazaron ${updated} que ya estaban guardadas`
    }.`
  } else if (created > 0) {
    summary = `${capitalize(createdPhrase)}.`
  } else if (updated > 0) {
    summary = capitalize(
      updated === 1
        ? `se reemplazó 1 ${spec.unit.one} que ya estaba guardada.`
        : `se reemplazaron ${updated} ${spec.unit.many} que ya estaban guardadas.`,
    )
  } else {
    summary = 'El servidor no informó de ninguna fila guardada.'
  }

  return (
    <Panel>
      <div className="flex items-start" style={{ gap: 12 }}>
        <span
          aria-hidden
          style={{
            width: 34,
            height: 34,
            flexShrink: 0,
            borderRadius: '50%',
            background: 'var(--success-50)',
            border: '1px solid var(--success-200)',
            color: 'var(--success-700)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Check size={17} strokeWidth={3} />
        </span>
        <div style={{ minWidth: 0 }}>
          <h2
            style={{
              margin: 0,
              fontSize: 17,
              fontWeight: 800,
              color: 'var(--ink-900)',
              letterSpacing: '-0.01em',
            }}
          >
            Importación terminada
          </h2>
          <p
            style={{
              margin: '5px 0 0',
              fontSize: 'var(--text-base)',
              lineHeight: 1.6,
              color: 'var(--ink-700)',
            }}
          >
            {summary}
          </p>
          <p
            style={{
              margin: '4px 0 0',
              fontSize: 'var(--text-sm)',
              lineHeight: 1.6,
              color: 'var(--ink-500)',
            }}
          >
            {spec.feeds}
          </p>
        </div>
      </div>

      {report.rejected > 0 && (
        <div style={{ marginTop: 16 }}>
          <Callout
            tone="warn"
            icon={TriangleAlert}
            title={
              report.rejected === 1 ? '1 línea no entró' : `${report.rejected} líneas no entraron`
            }
          >
            Siguen sin guardarse. Corrígelas en tu hoja y vuelve a subirlas: puedes subir solo esas
            líneas o el archivo completo otra vez — las que ya entraron aparecerían entonces como
            «reemplazará», con el mismo contenido.
          </Callout>
        </div>
      )}

      <div
        style={{
          marginTop: 18,
          paddingTop: 16,
          borderTop: '1px solid var(--ink-200)',
          display: 'flex',
          gap: 10,
          flexWrap: 'wrap',
          alignItems: 'center',
        }}
      >
        <Link
          to="/admin/metrics?tab=study"
          className="inline-flex items-center"
          style={{
            gap: 7,
            padding: '10px 18px',
            borderRadius: 'var(--r-full)',
            background: 'var(--ink-900)',
            color: 'var(--white)',
            fontSize: 13,
            fontWeight: 700,
            textDecoration: 'none',
            fontFamily: 'var(--font-sans)',
          }}
        >
          <BarChart3 size={14} aria-hidden />
          Ver el resultado en Métricas
        </Link>
        <button
          type="button"
          onClick={onAgain}
          className="inline-flex items-center"
          style={{
            gap: 6,
            padding: '10px 16px',
            borderRadius: 'var(--r-full)',
            border: '1px solid var(--ink-200)',
            background: 'var(--white)',
            color: 'var(--ink-700)',
            fontSize: 'var(--text-sm)',
            fontWeight: 600,
            cursor: 'pointer',
            fontFamily: 'var(--font-sans)',
          }}
        >
          <FileUp size={13} aria-hidden />
          Importar otro archivo
        </button>
      </div>
      <p style={{ margin: '10px 0 0', fontSize: 12, lineHeight: 1.6, color: 'var(--ink-500)' }}>
        En Métricas hay que abrir la pestaña «Estudio» y elegir arriba el grupo del piloto. Sin
        grupo, esa pestaña se queda pidiéndolo y parece que no llegó nada.
      </p>
    </Panel>
  )
}
