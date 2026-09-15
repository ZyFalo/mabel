import { useCallback, useEffect, useMemo, useState } from 'react'
import apiClient from '../../api/client'
import DataTable, { DataTableColumn } from '../../components/admin/DataTable'
import FilterBar from '../../components/admin/FilterBar'
import Pagination from '../../components/admin/Pagination'
import ExportCsvButton from '../../components/admin/ExportCsvButton'
import StudentFilePanel from '../../components/admin/StudentFilePanel'
import { useToastStore } from '../../stores/toastStore'
import {
  SEVERITY_DESCRIPTIONS,
  SEVERITY_LABELS,
  type SeverityLevel,
  severityLong,
} from '../../utils/severity'
import { ROLE_LABEL } from '../../constants/roles'
import { EVENT_TYPE_LABEL, formatEventType } from '../../constants/eventTypes'
import { useAuthStore } from '../../stores/authStore'
import { formatApiError } from '../../utils/apiError'

type EventStatus = 'active' | 'reviewed' | 'resolved'
type StatusFilter = 'todos' | EventStatus
type SeverityFilter = 'todos' | '1' | '2' | '3' | '4' | '5'

// Una entrada del historial de revisiones, con las claves que escribe el
// backend en cada transición: `{at, status, note, by_role}`. La del texto
// es `note`, en SINGULAR — este tipo la declaraba `notes` y por ese
// desajuste el historial se pintaba vacío aunque hubiera revisiones
// guardadas: el trabajo del revisor era invisible en la única pantalla
// donde importaba.
//
// `by_role` dice quién revisó. Las entradas escritas antes de que
// existiera el rol clínico no lo traen; en ese caso no se muestra autor,
// que es distinto de atribuírselo a alguien.
interface SafetyEventNoteEntry {
  at?: string | null
  status?: string | null
  note?: string | null
  by_role?: string | null
}

/**
 * Identidad del estudiante detrás del evento.
 *
 * Solo llega al rol de revisión clínica. Para el administrador técnico el
 * campo `student` viene en `null` POR DISEÑO (decisión del PO): no es un
 * fallo de carga ni un dato que falte en la base, así que su ausencia no
 * se señala en pantalla, simplemente no se pinta el bloque.
 *
 * `status: 'deleted'` significa que la cuenta se eliminó: el evento
 * sobrevive sin dueño (D-14, `user_id` a NULL) y ya no hay a quién
 * contactar.
 */
interface SafetyEventStudent {
  status: 'available' | 'deleted'
  user_id: string | null
  display_name: string | null
  email: string | null
  cohort: string | null
}

interface SafetyEventAdminItem {
  id: string
  event_type: string
  session_id_truncated: string | null
  severity: number | null
  status: EventStatus | string
  created_at: string
  payload: Record<string, unknown> | null
  notes_history?: SafetyEventNoteEntry[] | null
  student?: SafetyEventStudent | null
}

interface SafetyEventsListResponse {
  items: SafetyEventAdminItem[]
  total: number
  page: number
  page_size: number
}

interface FiltersState {
  event_type: string
  severity: SeverityFilter
  status: StatusFilter
  from: string
  to: string
}

const DEFAULT_FILTERS: FiltersState = {
  event_type: '',
  severity: 'todos',
  status: 'todos',
  from: '',
  to: '',
}

const STATUS_LABELS: Record<string, string> = {
  active: 'Activo',
  reviewed: 'Revisado',
  resolved: 'Resuelto',
}

/**
 * Nombres legibles de las claves del detalle técnico.
 *
 * Solo gobiernan la tira de resumen de la línea de tiempo, que es lo que se
 * lee de un vistazo; el bloque JSON de la ficha se deja literal a propósito
 * (ver `ExpandedDetail`). Una clave que no esté aquí se muestra tal cual:
 * inventarle un nombre bonito a un campo que no conocemos sería peor que
 * enseñar el identificador.
 */
const PAYLOAD_KEY_LABEL: Record<string, string> = {
  keywords: 'Palabras que activaron la alerta',
  severity: 'Nivel',
  filter: 'Momento',
  report_id: 'Código del reporte',
  // Las dos del evento `redirect_shown`, que se quedaron fuera y seguían
  // saliendo en crudo («trigger: auto · lines_shown: …») justo en la fila
  // que cuenta si la persona llegó a ver las líneas de crisis.
  trigger: 'Cómo se abrió',
  lines_shown: 'Líneas que se le mostraron',
}

/** `payload.trigger` dice si el panel de ayuda lo abrió la persona o el sistema. */
const PAYLOAD_TRIGGER_LABEL: Record<string, string> = {
  manual: 'lo pidió el estudiante',
  auto: 'se abrió solo al detectar riesgo',
}

/** `payload.filter` dice en qué punto del turno saltó el guardrail. */
const PAYLOAD_FILTER_LABEL: Record<string, string> = {
  pre: 'en el mensaje del estudiante',
  post: 'en la respuesta de Mabel',
}

const STATUS_CHIP_STYLES: Record<string, React.CSSProperties> = {
  active: {
    background: 'var(--danger-50)',
    color: 'var(--danger-700)',
    borderColor: 'var(--danger-200)',
  },
  reviewed: {
    background: 'var(--warn-50)',
    color: 'var(--warn-700)',
    borderColor: 'var(--warn-200)',
  },
  resolved: {
    background: 'var(--success-50)',
    color: 'var(--success-700)',
    borderColor: 'var(--success-200)',
  },
}

// Severity scale visual encoding. The mental-health convention is:
//   1 (leve)    → verde, baja urgencia
//   2           → azul/info
//   3 (media)   → amarillo, atención
//   4 (alta)    → naranja, atender pronto
//   5 (crítica) → ROJO ALTO contraste + bold, debe gritar visualmente
// Severity 5 deliberately uses solid danger-700 background with white text
// so it cannot be confused with the lighter "Activo" status pill that
// shares the same hue family. Critical ideation matches must communicate
// urgency at a glance.
const SEVERITY_BADGE_STYLES: Record<number, React.CSSProperties> = {
  1: {
    background: 'var(--success-50)',
    color: 'var(--success-700)',
    borderColor: 'var(--success-200)',
  },
  2: {
    background: 'var(--info-50)',
    color: 'var(--info-600)',
    borderColor: 'rgba(37, 99, 235, 0.25)',
  },
  3: { background: 'var(--warn-50)', color: 'var(--warn-700)', borderColor: 'var(--warn-200)' },
  4: {
    background: 'rgba(234, 88, 12, 0.10)',
    color: '#C2410C',
    borderColor: 'rgba(234, 88, 12, 0.30)',
  },
  5: {
    background: 'var(--danger-700)',
    color: '#fff',
    borderColor: 'var(--danger-700)',
    fontWeight: 800,
  },
}

const TRANSITIONS: Record<string, EventStatus[]> = {
  active: ['reviewed'],
  reviewed: ['resolved'],
  resolved: [],
}

const ACTION_LABELS: Record<EventStatus, string> = {
  active: 'Reactivar',
  reviewed: 'Marcar como revisado',
  resolved: 'Marcar como resuelto',
}

// Defensive denylist: keys that, if ever present in payload, should NOT be rendered.
// D-03: admin never sees message content. The backend should already exclude these,
// but we filter on the frontend as a second line of defense.
//
// `message_id` added 2026-05-22 (L2 policy): the UUID itself is not "content",
// but exposing it tempts/enables anyone with DB access to correlate the
// safety event with `messages.content` and the originating user. Keep the
// FK in the DB for forensic/crisis-response capability, but never render
// it in the panel.
//
// El rol `clinical_reviewer` ya existe (fase 3) y la decisión es NO
// exponérselo tampoco: se le da la identidad del estudiante —que es lo que
// necesita para contactarlo— pero no la llave con la que llegar a lo que
// escribió. D-03 («el contenido del mensaje no se expone») vale para todos
// los roles sin excepción, y auditar la lectura no repara haberla
// permitido. Retention policy: cron job nulls `message_id` after 30 days.
const REDACTED_KEYS = new Set([
  'content',
  'message',
  'message_content',
  'user_content',
  'assistant_content',
  'text',
  'transcript',
  'message_id',
])

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  try {
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return '—'
    return d.toLocaleString('es-CO', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return '—'
  }
}

function sanitizePayload(input: unknown): unknown {
  if (input == null) return input
  if (Array.isArray(input)) return input.map(sanitizePayload)
  if (typeof input === 'object') {
    const obj = input as Record<string, unknown>
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(obj)) {
      if (REDACTED_KEYS.has(k.toLowerCase())) {
        out[k] = '[REDACTADO]'
      } else {
        out[k] = sanitizePayload(v)
      }
    }
    return out
  }
  return input
}

function StatusChip({ status }: { status: string }) {
  const label = STATUS_LABELS[status] ?? status
  const style: React.CSSProperties = STATUS_CHIP_STYLES[status] ?? {
    background: 'var(--ink-100)',
    color: 'var(--ink-600)',
    borderColor: 'var(--ink-200)',
  }
  return (
    <span
      className="inline-flex items-center"
      style={{
        padding: '2px 9px',
        borderRadius: 9999,
        fontSize: 11,
        fontWeight: 600,
        border: '1px solid',
        letterSpacing: '0.02em',
        whiteSpace: 'nowrap',
        ...style,
      }}
    >
      {label}
    </span>
  )
}

function SeverityBadge({ severity }: { severity: number | null }) {
  if (severity == null) {
    // Em-dash for events that don't carry a severity (e.g. redirect_shown
    // is a UI-side event, not a risk detection). Previously rendered as
    // a literal "null" pill which looked like a bug to the admin.
    return <span style={{ color: 'var(--ink-400)', fontSize: 13 }}>—</span>
  }
  const style: React.CSSProperties = SEVERITY_BADGE_STYLES[severity] ?? {
    background: 'var(--ink-100)',
    color: 'var(--ink-600)',
    borderColor: 'var(--ink-200)',
  }
  const isCritical = severity >= 5
  const long =
    severity >= 1 && severity <= 5
      ? severityLong(severity as 1 | 2 | 3 | 4 | 5)
      : `Severidad ${severity}`
  return (
    <span
      aria-label={long}
      title={long}
      className="inline-flex items-center justify-center"
      style={{
        minWidth: isCritical ? 36 : 28,
        height: 22,
        padding: isCritical ? '0 8px' : '0 6px',
        borderRadius: 6,
        fontSize: 11,
        fontWeight: 700,
        border: '1px solid',
        fontVariantNumeric: 'tabular-nums',
        gap: 4,
        ...style,
      }}
    >
      {isCritical && (
        <span aria-hidden="true" style={{ fontSize: 10 }}>
          ⚠
        </span>
      )}
      {severity}
    </span>
  )
}

function EventTypeChip({ eventType }: { eventType: string }) {
  // Sin monoespaciada: dejó de ser un identificador y pasó a ser una frase.
  // La tipografía de código anunciaba «esto es un dato del sistema», que era
  // justo la lectura que había que quitar.
  return (
    <span
      className="inline-flex items-center"
      style={{
        padding: '2px 9px',
        borderRadius: 9999,
        fontSize: 11,
        fontWeight: 600,
        border: '1px solid var(--ink-200)',
        background: 'var(--ink-50)',
        color: 'var(--ink-700)',
        letterSpacing: '0.01em',
        whiteSpace: 'nowrap',
      }}
    >
      {formatEventType(eventType)}
    </span>
  )
}

const SEVERITY_LEVELS: SeverityLevel[] = [1, 2, 3, 4, 5]

/**
 * Leyenda de la escala de severidad, a la vista.
 *
 * Hasta ahora la escala 1-5 solo se explicaba en el `title` de cada
 * distintivo: había que saber que ahí había algo y dejar el cursor quieto
 * encima. Quien llega nueva a esta pantalla ve números de colores y no tiene
 * forma de saber si 4 es mucho o poco — y es la columna con la que decide a
 * quién atiende primero.
 *
 * Va plegada y en la misma línea que el selector de vista para no empujar la
 * cola hacia abajo: la fila de distintivos se ve siempre y las definiciones
 * operativas se despliegan cuando hacen falta.
 */
function SeverityLegend() {
  return (
    <details
      style={{
        fontFamily: 'var(--font-sans)',
        border: '1px solid var(--ink-200)',
        borderRadius: 10,
        background: '#fff',
        padding: '6px 12px',
      }}
    >
      <summary
        style={{
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          flexWrap: 'wrap',
          fontSize: 12,
          color: 'var(--ink-600)',
          listStyle: 'none',
        }}
      >
        <span style={{ fontWeight: 600, color: 'var(--ink-700)' }}>Escala de severidad</span>
        {SEVERITY_LEVELS.map((n) => (
          <span key={n} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <SeverityBadge severity={n} />
            <span style={{ fontSize: 11.5 }}>{SEVERITY_LABELS[n]}</span>
          </span>
        ))}
        <span style={{ fontSize: 11.5, color: 'var(--ink-500)', textDecoration: 'underline' }}>
          Qué significa cada nivel
        </span>
      </summary>
      <ul
        style={{
          listStyle: 'none',
          margin: '10px 0 4px',
          padding: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
        }}
      >
        {SEVERITY_LEVELS.map((n) => (
          <li key={n} style={{ display: 'flex', alignItems: 'baseline', gap: 8, fontSize: 12 }}>
            <span style={{ flexShrink: 0 }}>
              <SeverityBadge severity={n} />
            </span>
            <span style={{ color: 'var(--ink-700)' }}>
              <strong style={{ color: 'var(--ink-900)' }}>{SEVERITY_LABELS[n]}.</strong>{' '}
              {SEVERITY_DESCRIPTIONS[n]}
            </span>
          </li>
        ))}
      </ul>
      <p style={{ margin: '0 0 4px', fontSize: 11.5, color: 'var(--ink-500)', lineHeight: 1.5 }}>
        El nivel lo calcula el sistema a partir de las palabras que encuentra en la conversación. No
        es un diagnóstico: es una señal para decidir a quién mirar primero. Los eventos que no
        analizan contenido —como mostrar las líneas de ayuda— no tienen nivel y aparecen con un
        guion.
      </p>
    </details>
  )
}

/**
 * StudentIdentityBlock — el bloque que convierte un registro de riesgo en
 * una persona a la que se puede llamar.
 *
 * Va arriba del todo, antes de cualquier dato técnico: quien revisa
 * necesita saber primero a quién le está pasando algo, y solo después con
 * qué evento del sistema se detectó.
 *
 * Tres estados, los tres distintos a propósito:
 *  - sin `student` → no se pinta nada. Quien mira es el administrador
 *    técnico y la identidad no le corresponde; anunciar que «hay datos
 *    ocultos» solo invitaría a pedirlos.
 *  - cuenta eliminada → se dice con todas las letras. Un hueco vacío se
 *    leería como un fallo de carga, y quien revisa se quedaría esperando.
 *  - identidad disponible → nombre, correo utilizable y cohorte.
 */
function StudentIdentityBlock({
  student,
  onOpenStudentFile,
}: {
  student: SafetyEventStudent | null | undefined
  onOpenStudentFile: (userId: string) => void
}) {
  const addToast = useToastStore((s) => s.addToast)

  if (!student) return null

  if (student.status === 'deleted') {
    return (
      <div
        style={{
          border: '1px solid var(--ink-200)',
          // Blanco, no `--ink-50`: los dos sitios donde se pinta este
          // bloque (fila desplegada de la tabla y cuerpo de la tarjeta de
          // sesión) ya tienen fondo `--ink-50`, y la tarjeta desaparecería.
          background: '#fff',
          borderRadius: 12,
          padding: '14px 16px',
        }}
      >
        <p
          style={{
            fontSize: 13.5,
            fontWeight: 700,
            color: 'var(--ink-700)',
            margin: 0,
          }}
        >
          No hay a quién contactar
        </p>
        <p
          style={{
            fontSize: 12.5,
            color: 'var(--ink-600)',
            lineHeight: 1.55,
            margin: '5px 0 0',
          }}
        >
          La cuenta de esta persona ya no existe. El evento se conserva sin identidad para las
          estadísticas de riesgo, pero no queda correo, nombre ni ficha: no se puede escribir ni
          derivar a nadie desde aquí.
        </p>
      </div>
    )
  }

  const email = student.email?.trim() || null
  const name = student.display_name?.trim() || 'Estudiante sin nombre registrado'
  const cohort = student.cohort?.trim() || null
  // A `const` propio, no `student.user_id` leído dentro del `onClick`: el
  // estrechamiento de un parámetro no sobrevive al cierre y `user_id`
  // volvería a ser `string | null` justo donde se usa.
  const userId = student.user_id

  async function handleCopy(value: string) {
    try {
      // `navigator.clipboard` no existe fuera de contextos seguros; sin
      // esta comprobación el `await` sobre `undefined` resolvería y se
      // anunciaría un copiado que nunca ocurrió.
      if (!navigator.clipboard) throw new Error('portapapeles no disponible')
      await navigator.clipboard.writeText(value)
      addToast({ type: 'success', message: 'Correo copiado al portapapeles.' })
    } catch {
      addToast({
        type: 'error',
        message: 'No se pudo copiar el correo. Selecciónalo y cópialo a mano.',
      })
    }
  }

  return (
    <div
      style={{
        border: '1px solid var(--mabel-200)',
        background: 'var(--mabel-50)',
        borderRadius: 12,
        // Filete rojo a la izquierda: el rojo UMB marca lo que hace la
        // persona que usa el panel, y esto es justamente el punto desde el
        // que actúa.
        borderLeft: '4px solid var(--mabel-600)',
        padding: '14px 16px',
      }}
    >
      <p
        style={{
          fontSize: 10,
          fontWeight: 700,
          textTransform: 'uppercase',
          letterSpacing: '0.16em',
          color: 'var(--mabel-700)',
          margin: 0,
        }}
      >
        Estudiante
      </p>

      <div
        style={{
          display: 'flex',
          alignItems: 'baseline',
          flexWrap: 'wrap',
          gap: 10,
          marginTop: 5,
        }}
      >
        <span
          style={{
            fontSize: 17,
            fontWeight: 700,
            color: 'var(--ink-900)',
            letterSpacing: '-0.01em',
          }}
        >
          {name}
        </span>
        <span style={{ fontSize: 12, color: 'var(--ink-600)' }}>
          {cohort ? `Cohorte ${cohort}` : 'Sin cohorte asignada'}
        </span>
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 10,
          marginTop: 10,
        }}
      >
        {email ? (
          <>
            {/* Sin asunto ni cuerpo prerrellenados: lo que se le escribe a
                un estudiante en riesgo lo decide la persona, no el sistema. */}
            <a
              href={`mailto:${encodeURIComponent(email)}`}
              style={{
                fontSize: 14,
                fontWeight: 700,
                color: 'var(--mabel-700)',
                textDecoration: 'underline',
                textUnderlineOffset: 3,
                wordBreak: 'break-all',
              }}
            >
              {email}
            </a>
            <button type="button" onClick={() => handleCopy(email)} style={SECONDARY_BUTTON_STYLE}>
              Copiar correo
            </button>
          </>
        ) : (
          <span style={{ fontSize: 13, color: 'var(--ink-600)' }}>
            Esta cuenta no tiene correo registrado.
          </span>
        )}

        {userId && (
          <button
            type="button"
            onClick={() => onOpenStudentFile(userId)}
            style={SECONDARY_BUTTON_STYLE}
          >
            Ver ficha del estudiante
          </button>
        )}
      </div>
    </div>
  )
}

const SECONDARY_BUTTON_STYLE: React.CSSProperties = {
  padding: '5px 12px',
  borderRadius: 8,
  border: '1px solid var(--mabel-200)',
  background: '#fff',
  color: 'var(--mabel-700)',
  fontSize: 12,
  fontWeight: 600,
  fontFamily: 'var(--font-sans)',
  cursor: 'pointer',
  whiteSpace: 'nowrap',
}

interface ActionFormProps {
  current: string
  eventId: string
  onSuccess: (updated: SafetyEventAdminItem | null) => void
}

function ActionsForm({ current, eventId, onSuccess }: ActionFormProps) {
  const addToast = useToastStore((s) => s.addToast)
  const [selectedTarget, setSelectedTarget] = useState<EventStatus | null>(null)
  const [notes, setNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const allowed = TRANSITIONS[current] ?? []

  async function handleSubmit() {
    if (!selectedTarget || submitting) return
    setSubmitting(true)
    try {
      const res = await apiClient.patch<SafetyEventAdminItem>(`/admin/safety-events/${eventId}`, {
        status: selectedTarget,
        notes: notes.trim() || undefined,
      })
      addToast({
        type: 'success',
        message: `Evento marcado como «${STATUS_LABELS[selectedTarget] ?? selectedTarget}».`,
      })
      onSuccess(res.data ?? null)
    } catch (err: unknown) {
      // `formatApiError` en vez de leer `detail` a pelo: en un 422 ese campo
      // es un ARRAY de objetos y meterlo en un nodo de texto de React tumba
      // la página entera. El mensaje por defecto sigue dependiendo del código
      // de estado, que es lo que aquí aporta información.
      const status = (err as { response?: { status?: number } })?.response?.status
      addToast({
        type: 'error',
        message: formatApiError(
          err,
          status === 409
            ? 'Ese cambio ya no se puede hacer: es probable que otra persona haya actualizado el evento. Recarga la página para ver cómo está ahora.'
            : 'No se pudo guardar el cambio en el evento. Inténtalo de nuevo.',
        ),
      })
    } finally {
      setSubmitting(false)
    }
  }

  if (allowed.length === 0) {
    return (
      <div style={{ fontSize: 12, color: 'var(--ink-500)', fontStyle: 'italic' }}>
        {current === 'resolved'
          ? 'Este evento ya está resuelto. No queda nada por hacer aquí.'
          : 'Este evento no admite cambios de estado.'}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-text-primary/60 mr-1">
          Cambiar estado
        </span>
        {allowed.map((target) => {
          const active = selectedTarget === target
          return (
            <button
              key={target}
              type="button"
              onClick={() => setSelectedTarget(active ? null : target)}
              className={[
                'inline-flex items-center px-3 py-1.5 rounded-md text-xs font-medium border transition-colors',
                active
                  ? 'bg-primary text-white border-primary shadow-sm'
                  : 'bg-white text-text-primary border-gray-300 hover:bg-gray-50 hover:border-primary/40',
              ].join(' ')}
              aria-pressed={active}
            >
              {ACTION_LABELS[target]}
            </button>
          )
        })}
      </div>

      {selectedTarget && (
        <div className="flex flex-col gap-2 bg-white border border-gray-200 rounded-md p-3">
          <label
            htmlFor={`notes-${eventId}`}
            className="text-[11px] font-semibold uppercase tracking-wider text-text-primary/60"
          >
            Notas (opcional)
          </label>
          <textarea
            id={`notes-${eventId}`}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={3}
            placeholder="Contexto interno sobre la revisión realizada"
            className="border border-gray-300 rounded-md px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary resize-y"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setSelectedTarget(null)
                setNotes('')
              }}
              className="text-xs text-text-primary/70 hover:text-text-primary px-3 py-1.5"
              disabled={submitting}
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={submitting}
              className="inline-flex items-center px-3 py-1.5 rounded-md text-xs font-semibold bg-primary text-white hover:bg-primary/90 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
            >
              {submitting ? 'Guardando...' : 'Confirmar'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function ExpandedDetail({
  row,
  onUpdated,
  onOpenStudentFile,
}: {
  row: SafetyEventAdminItem
  onUpdated: (updated: SafetyEventAdminItem | null) => void
  onOpenStudentFile: (userId: string) => void
}) {
  const history = row.notes_history ?? []
  const sanitized = useMemo(() => sanitizePayload(row.payload ?? {}), [row.payload])
  const prettyJson = useMemo(() => {
    try {
      return JSON.stringify(sanitized, null, 2)
    } catch {
      return '{}'
    }
  }, [sanitized])

  return (
    <div className="flex flex-col gap-4">
      {/* Identidad primero: lo técnico no sirve de nada si no se sabe a
          quién le está pasando. */}
      <StudentIdentityBlock student={row.student} onOpenStudentFile={onOpenStudentFile} />

      {/* Metadata strip. Los códigos siguen en monoespaciada porque son
          códigos —se copian y se pegan en un correo de soporte—, pero el tipo
          de evento ya no: eso es una frase. */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-[12px]">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-text-primary/50">
            Código del evento
          </p>
          <p className="font-mono text-text-primary/80">{row.id.slice(0, 8)}</p>
        </div>
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-text-primary/50">
            Código de la conversación
          </p>
          <p className="font-mono text-text-primary/80">{row.session_id_truncated ?? '—'}</p>
        </div>
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-text-primary/50">
            Tipo de evento
          </p>
          <p className="text-text-primary/80">{formatEventType(row.event_type)}</p>
        </div>
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-text-primary/50">
            Registrado
          </p>
          <p className="text-text-primary/80 tabular-nums">{formatDateTime(row.created_at)}</p>
        </div>
      </div>

      {/* Detalle técnico. Se llamaba «Payload (sanitizado)», que a una
          psicóloga de bienestar no le dice absolutamente nada — y lo que hay
          debajo tampoco se explica solo. El bloque se deja literal a
          propósito: es el registro exacto, el que se copia tal cual si hay que
          reportar un fallo. La versión en palabras vive en la tira de resumen
          de la línea de tiempo (`SanitizedPayloadInline`). */}
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wider text-text-primary/60 mb-1">
          Detalle técnico del evento
        </p>
        <p className="text-[11.5px] text-text-primary/60 leading-relaxed mb-2">
          Lo que el sistema anotó en el momento de detectar el evento, tal cual quedó guardado.
          Sirve para revisar o reportar un fallo; no hace falta entenderlo para atender el caso. No
          contiene lo que escribió la persona.
        </p>
        <pre className="bg-[#0F303A] text-[#E0F2F1] text-[12px] leading-relaxed rounded-md px-4 py-3 overflow-auto max-h-[320px] font-mono whitespace-pre">
          {prettyJson}
        </pre>
      </div>

      {/* Notes history */}
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wider text-text-primary/60 mb-2">
          Historial de revisiones
        </p>
        {history.length === 0 ? (
          <p className="text-[12px] text-text-primary/50 italic">
            Aún no hay revisiones registradas para este evento.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {history.map((entry, i) => (
              <li
                key={i}
                className="bg-white border border-gray-200 rounded-md px-3 py-2 text-[12px]"
              >
                {/* El autor solo se pinta si el backend lo manda: las
                    entradas anteriores al rol clínico no llevan `by_role`,
                    y ponerles una firma inventada sería peor que dejarlas
                    sin ella. La trazabilidad completa vive en `audit_logs`
                    (action='review_safety_event'). */}
                <div className="flex items-center mb-1" style={{ gap: 8 }}>
                  <span className="text-[11px] font-semibold text-text-primary/70">
                    {entry.status ? (STATUS_LABELS[entry.status] ?? entry.status) : 'Nota'}
                  </span>
                  {/* Quién firmó la revisión, en palabras: el backend manda
                      el identificador del rol y a una psicóloga eso no le
                      dice nada. Lo que no esté en `ROLE_LABEL` no se
                      muestra — antes que enseñar un identificador crudo,
                      mejor no atribuir. */}
                  {entry.by_role && ROLE_LABEL[entry.by_role] && (
                    <span
                      style={{
                        fontSize: 10.5,
                        fontWeight: 600,
                        padding: '1px 7px',
                        borderRadius: 999,
                        border: '1px solid var(--ink-200)',
                        background: 'var(--ink-50)',
                        color: 'var(--ink-600)',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {ROLE_LABEL[entry.by_role]}
                    </span>
                  )}
                  <span className="ml-auto text-text-primary/50 tabular-nums text-[11px]">
                    {entry.at ? formatDateTime(entry.at) : '—'}
                  </span>
                </div>
                <p className="text-text-primary whitespace-pre-wrap">
                  {entry.note?.trim() ? (
                    entry.note
                  ) : (
                    <span className="italic text-text-primary/50">
                      Se cambió el estado sin dejar nota.
                    </span>
                  )}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Actions */}
      <ActionsForm current={row.status} eventId={row.id} onSuccess={onUpdated} />

      {/* Aviso de privacidad. Decía «no se expone al administrador», que era
          cierto pero sonaba a que existe alguien que sí lo ve; y quien lee
          esta pantalla puede ser una psicóloga, no un administrador. Se
          reescribe para que valga para cualquiera que lo lea y siga siendo
          exacto: el contenido no se muestra a NINGÚN rol.

          Al revisor clínico se le añade que sus consultas de identidad
          quedan registradas. Es algo que tiene derecho a saber antes de
          mirar, no un detalle que se le oculta hasta que aparece en una
          auditoría. */}
      <div
        style={{
          fontSize: 11,
          color: 'var(--ink-500)',
          borderTop: '1px solid var(--ink-200)',
          paddingTop: 10,
          lineHeight: 1.55,
        }}
      >
        <p style={{ margin: 0, fontStyle: 'italic' }}>
          El contenido del mensaje que activó el evento no se muestra en este panel, y no se le
          muestra a ningún rol: tampoco al de revisión clínica.
        </p>
        {row.student && (
          <p style={{ margin: '5px 0 0', fontStyle: 'italic' }}>
            Los datos del estudiante que ves arriba solo se entregan al rol de revisión clínica, y
            cada consulta queda registrada en la bitácora de auditoría.
          </p>
        )}
      </div>
    </div>
  )
}

type ViewMode = 'sessions' | 'events'

/**
 * Group a flat list of safety events into one entry per `session_id_truncated`.
 * The session-centric view collapses related events (e.g. a `risk_detected`
 * followed by the `redirect_shown` it triggered) into a single causal unit
 * so the reviewer can read the escalation as a story instead of disjoint rows.
 *
 * Orden: cola de atención, no registro cronológico. Ver `groupBySession`.
 */
interface SessionGroup {
  sessionIdTruncated: string
  events: SafetyEventAdminItem[]
  maxSeverity: number
  eventCount: number
  unreviewedCount: number
  earliestAt: string
  latestAt: string
  overallStatus: 'active' | 'reviewed' | 'resolved'
  /** Identidad común de la sesión, o `null` si no la hay (ver abajo). */
  student: SafetyEventStudent | null
}

/**
 * Una sesión es de un solo estudiante, así que el grupo puede llevar su
 * identidad en la cabecera y quien revisa ve de un vistazo A QUIÉN le está
 * pasando algo, sin desplegar.
 *
 * Casos que no se fuerzan:
 *  - ningún evento trae `student` → quien mira es el administrador
 *    técnico; el grupo va sin identidad.
 *  - varias identidades distintas en el mismo grupo → no debería ocurrir;
 *    si ocurre, se devuelve `null` y la tarjeta muestra solo la sesión.
 *    Adivinar cuál de las dos es la buena sería el peor error posible.
 *  - todas eliminadas → se devuelve el marcador de cuenta eliminada, que
 *    también es información útil: no hay a quién contactar en esa sesión.
 */
function resolveGroupStudent(events: SafetyEventAdminItem[]): SafetyEventStudent | null {
  const present = events.map((e) => e.student).filter((s): s is SafetyEventStudent => !!s)
  if (present.length === 0) return null

  const available = present.filter((s) => s.status === 'available')
  if (available.length === 0) return { ...present[0], status: 'deleted' }

  const distinctIds = new Set(available.map((s) => s.user_id ?? ''))
  if (distinctIds.size > 1) return null
  return available[0]
}

function groupBySession(events: SafetyEventAdminItem[]): SessionGroup[] {
  const map = new Map<string, SafetyEventAdminItem[]>()
  for (const ev of events) {
    const key = ev.session_id_truncated ?? '(sin sesión)'
    const list = map.get(key)
    if (list) {
      list.push(ev)
    } else {
      map.set(key, [ev])
    }
  }
  const groups: SessionGroup[] = []
  for (const [key, evts] of map.entries()) {
    const sorted = [...evts].sort(
      (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
    )
    const severities = sorted.map((e) => e.severity ?? 0)
    const maxSeverity = severities.reduce((m, s) => Math.max(m, s), 0)
    const unreviewedCount = sorted.filter((e) => e.status === 'active').length
    const anyActive = sorted.some((e) => e.status === 'active')
    const anyReviewed = sorted.some((e) => e.status === 'reviewed')
    const overallStatus: SessionGroup['overallStatus'] = anyActive
      ? 'active'
      : anyReviewed
        ? 'reviewed'
        : 'resolved'
    groups.push({
      sessionIdTruncated: key,
      events: sorted,
      maxSeverity,
      eventCount: sorted.length,
      unreviewedCount,
      earliestAt: sorted[0].created_at,
      latestAt: sorted[sorted.length - 1].created_at,
      overallStatus,
      student: resolveGroupStudent(sorted),
    })
  }
  // Cola de atención, no registro cronológico.
  //
  // El backend ya devuelve los eventos en orden de triaje (pendiente →
  // severidad → fecha), pero agrupar por sesión deshace ese orden: hasta
  // ahora los grupos se reordenaban por `latestAt` descendente, con lo que
  // una ideación de severidad 5 sin atender de ayer quedaba por debajo de
  // un `redirect_shown` trivial de esta mañana. Y como «Por sesión» es la
  // vista por defecto, el triaje del servidor no llegaba a verse nunca.
  //
  // Criterios, en este orden:
  //   1) Lo que tiene eventos sin revisar primero — es trabajo pendiente.
  //   2) A igual pendencia, lo más grave arriba.
  //   3) A igual gravedad, lo más reciente arriba.
  return groups.sort((a, b) => {
    const aPending = a.unreviewedCount > 0 ? 0 : 1
    const bPending = b.unreviewedCount > 0 ? 0 : 1
    if (aPending !== bPending) return aPending - bPending
    if (a.maxSeverity !== b.maxSeverity) return b.maxSeverity - a.maxSeverity
    return new Date(b.latestAt).getTime() - new Date(a.latestAt).getTime()
  })
}

// -----------------------------------------------------------------------
// SessionGroupCard — collapsible card per chat, showing the timeline of
// safety events for that session. This is the triage-friendly view: a
// reviewer reads the escalation as a story (risk → redirect_shown) rather
// than as disjoint rows.
// -----------------------------------------------------------------------

function SessionGroupCard({
  group,
  onEventUpdated,
  onOpenStudentFile,
}: {
  group: SessionGroup
  onEventUpdated: (updated: SafetyEventAdminItem | null) => void
  onOpenStudentFile: (userId: string) => void
}) {
  // Collapsed by default — the session row already surfaces severity max,
  // event count and unreviewed count, which is enough for triage scanning.
  // The reviewer expands only the sessions they want to act on.
  const [expanded, setExpanded] = useState(false)

  const statusStyle = STATUS_CHIP_STYLES[group.overallStatus]
  const statusLabel = STATUS_LABELS[group.overallStatus]
  const isCritical = group.maxSeverity >= 5

  // Nombre en la cabecera: poder barrer la lista y ver a quién le está
  // pasando algo —sin desplegar nada— es media herramienta de triaje.
  // Sin identidad (administrador técnico, o identidades contradictorias
  // en el mismo grupo) el título se queda en el identificador de sesión,
  // que es como estaba.
  const studentTitle =
    group.student?.status === 'available'
      ? group.student.display_name?.trim() || 'Estudiante sin nombre registrado'
      : group.student?.status === 'deleted'
        ? 'Cuenta eliminada'
        : null

  return (
    <div
      style={{
        background: '#fff',
        border: `1px solid ${isCritical ? 'var(--danger-200)' : 'var(--ink-200)'}`,
        borderRadius: 12,
        overflow: 'hidden',
      }}
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        style={{
          width: '100%',
          padding: '14px 18px',
          background: 'transparent',
          border: 'none',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          gap: 16,
          textAlign: 'left',
          fontFamily: 'var(--font-sans)',
        }}
      >
        <span
          aria-hidden
          style={{
            width: 12,
            color: 'var(--ink-500)',
            fontSize: 11,
            transition: 'transform var(--dur-fast) var(--ease-out)',
            transform: expanded ? 'rotate(90deg)' : 'rotate(0deg)',
            display: 'inline-block',
          }}
        >
          ▶
        </span>

        {/* Hueco de ancho fijo: en producción la mayoría de los eventos
            (`redirect_shown`, `user_report`) no escriben severidad, así que
            aquí casi siempre hay un guion. Reservar el ancho mantiene los
            títulos alineados en vez de dejarlos bailando tarjeta a tarjeta. */}
        <span
          style={{
            width: 40,
            flexShrink: 0,
            display: 'inline-flex',
            justifyContent: 'center',
          }}
        >
          <SeverityBadge severity={group.maxSeverity > 0 ? group.maxSeverity : null} />
        </span>

        <div style={{ flex: 1, minWidth: 0 }}>
          <div
            style={{
              fontSize: 13.5,
              fontWeight: 600,
              color: 'var(--ink-900)',
              fontVariantNumeric: 'tabular-nums',
              display: 'flex',
              alignItems: 'baseline',
              flexWrap: 'wrap',
              gap: 8,
            }}
          >
            {studentTitle ? (
              <>
                <span
                  style={{
                    fontWeight: 700,
                    color:
                      group.student?.status === 'deleted' ? 'var(--ink-500)' : 'var(--ink-900)',
                    fontStyle: group.student?.status === 'deleted' ? 'italic' : 'normal',
                  }}
                >
                  {studentTitle}
                </span>
                <span style={{ fontSize: 11.5, fontWeight: 500, color: 'var(--ink-500)' }}>
                  Sesión {group.sessionIdTruncated}
                </span>
              </>
            ) : (
              <span>Sesión {group.sessionIdTruncated}</span>
            )}
          </div>
          <div
            style={{
              fontSize: 12,
              color: 'var(--ink-500)',
              marginTop: 2,
            }}
          >
            Último evento {formatDateTime(group.latestAt)} · {group.eventCount}{' '}
            {group.eventCount === 1 ? 'evento' : 'eventos'}
            {group.unreviewedCount > 0 && (
              <>
                {' · '}
                <span style={{ color: 'var(--mabel-700)', fontWeight: 600 }}>
                  {group.unreviewedCount} sin revisar
                </span>
              </>
            )}
          </div>
        </div>

        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            padding: '3px 10px',
            borderRadius: 999,
            fontSize: 11,
            fontWeight: 600,
            border: '1px solid',
            ...statusStyle,
          }}
        >
          {statusLabel}
        </span>
      </button>

      {expanded && (
        <div
          style={{
            borderTop: '1px solid var(--ink-100)',
            padding: '14px 18px 18px 42px',
            background: 'var(--ink-50)',
          }}
        >
          {/* La identidad se pinta una vez por sesión, no una por evento:
              todos los eventos del grupo son de la misma persona y repetir
              el bloque en cada fila de la línea de tiempo solo estorbaría. */}
          {group.student && (
            <div style={{ marginBottom: 14 }}>
              <StudentIdentityBlock student={group.student} onOpenStudentFile={onOpenStudentFile} />
            </div>
          )}

          <p
            style={{
              fontSize: 10.5,
              fontWeight: 700,
              textTransform: 'uppercase',
              letterSpacing: '0.16em',
              color: 'var(--ink-500)',
              marginBottom: 10,
            }}
          >
            Línea de tiempo de seguridad
          </p>
          <ol
            style={{
              listStyle: 'none',
              padding: 0,
              margin: 0,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            {group.events.map((ev) => (
              <li
                key={ev.id}
                style={{
                  display: 'grid',
                  gridTemplateColumns: '140px 1fr',
                  gap: 14,
                  alignItems: 'start',
                  padding: '10px 12px',
                  background: '#fff',
                  border: '1px solid var(--ink-200)',
                  borderRadius: 10,
                }}
              >
                <div
                  style={{
                    fontSize: 11.5,
                    color: 'var(--ink-500)',
                    fontVariantNumeric: 'tabular-nums',
                    paddingTop: 2,
                  }}
                >
                  {formatDateTime(ev.created_at)}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <EventTypeChip eventType={ev.event_type} />
                    <SeverityBadge severity={ev.severity} />
                    <span
                      style={{
                        fontSize: 10.5,
                        fontWeight: 600,
                        padding: '2px 6px',
                        borderRadius: 4,
                        border: '1px solid',
                        ...STATUS_CHIP_STYLES[ev.status as EventStatus],
                      }}
                    >
                      {STATUS_LABELS[ev.status] ?? ev.status}
                    </span>
                  </div>
                  {ev.payload && <SanitizedPayloadInline payload={ev.payload} />}
                  {ev.status === 'active' && (
                    <ActionsForm current={ev.status} eventId={ev.id} onSuccess={onEventUpdated} />
                  )}
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  )
}

/**
 * Valor de una clave del detalle, en palabras.
 *
 * `JSON.stringify` dejaba en pantalla cosas como `["no puedo mas","solo"]` y
 * `"pre"`: comillas, corchetes y un identificador que solo significa algo si
 * sabes cómo funciona el filtro por dentro.
 */
function formatPayloadValue(key: string, value: unknown): string {
  if (key === 'filter' && typeof value === 'string') {
    return PAYLOAD_FILTER_LABEL[value] ?? value
  }
  if (key === 'trigger' && typeof value === 'string') {
    return PAYLOAD_TRIGGER_LABEL[value] ?? value
  }
  if (key === 'severity' && typeof value === 'number') {
    const label = SEVERITY_LABELS[value as SeverityLevel]
    return label ? `${value} (${label.toLowerCase()})` : String(value)
  }
  if (Array.isArray(value)) return value.map((v) => String(v)).join(', ')
  if (value == null) return '—'
  if (typeof value === 'string') return value
  return JSON.stringify(value)
}

/**
 * Resumen en una línea del detalle del evento, para la línea de tiempo.
 *
 * Es la superficie más leída del módulo —la vista por sesión es la que se abre
 * por defecto— y hasta ahora enseñaba las claves crudas del backend
 * (`keywords`, `severity`, `filter`) en tipografía de código. Aquí se traduce;
 * el JSON literal se conserva en la ficha del evento, que es donde tiene
 * sentido mirarlo.
 *
 * Las claves redactadas se omiten: su valor siempre es `[REDACTADO]`, así que
 * la única información que aportaban era invitar a preguntar por lo que hay
 * detrás. El aviso de privacidad del pie ya dice, en una frase, que el
 * contenido del mensaje no se muestra a nadie.
 */
function SanitizedPayloadInline({ payload }: { payload: Record<string, unknown> }) {
  const sanitized = sanitizePayload(payload)
  if (sanitized == null || typeof sanitized !== 'object') return null

  const entries = Object.entries(sanitized as Record<string, unknown>).filter(
    ([, v]) => v !== '[REDACTADO]',
  )
  if (entries.length === 0) return null

  return (
    <div
      style={{
        fontSize: 11.5,
        color: 'var(--ink-600)',
        background: 'var(--ink-50)',
        border: '1px solid var(--ink-100)',
        borderRadius: 6,
        padding: '6px 8px',
        overflow: 'auto',
        whiteSpace: 'nowrap',
      }}
    >
      {entries.map(([k, v], i) => (
        <span key={k}>
          {i > 0 && <span style={{ color: 'var(--ink-300)' }}> · </span>}
          <span style={{ color: 'var(--ink-700)', fontWeight: 600 }}>
            {PAYLOAD_KEY_LABEL[k] ?? k}
          </span>
          : {formatPayloadValue(k, v)}
        </span>
      ))}
    </div>
  )
}

export default function SafetyEvents() {
  const addToast = useToastStore((s) => s.addToast)
  // Capacidad, no dato: si puede exportar depende del rol, no de si esta
  // página concreta trajo identidades. Derivarlo de los datos haría
  // parpadear el botón durante la primera carga y lo dejaría visible cuando
  // la cola está vacía.
  const isClinicalReviewer = useAuthStore((st) => st.user?.role) === 'clinical_reviewer'

  const [filters, setFilters] = useState<FiltersState>(DEFAULT_FILTERS)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  // Vista por defecto = "Por sesión" (triage-friendly). El admin puede
  // cambiar a "Lista de eventos" para auditoría forensic detallada.
  const [viewMode, setViewMode] = useState<ViewMode>('sessions')

  const [data, setData] = useState<SafetyEventsListResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  // La ficha del estudiante vive al nivel de la página, no dentro de la
  // fila o la tarjeta desde la que se abre: el contenedor de `DataTable`
  // recorta con `overflow: hidden` y allí dentro el panel quedaría cortado
  // por el borde de la fila desplegada.
  const [studentFileId, setStudentFileId] = useState<string | null>(null)

  // In session view we ask for a larger page (100) so a session's events
  // aren't split across pages — frontend grouping needs the full chronology.
  // In event view we honour the user's pageSize selection.
  const effectivePageSize = viewMode === 'sessions' ? 100 : pageSize

  const buildParams = useCallback(() => {
    const params: Record<string, string | number> = {
      page,
      page_size: effectivePageSize,
    }
    if (filters.event_type.trim()) params.event_type = filters.event_type.trim()
    if (filters.severity !== 'todos') params.severity = filters.severity
    if (filters.status !== 'todos') params.status = filters.status
    if (filters.from) params.from = filters.from
    if (filters.to) params.to = filters.to
    return params
  }, [filters, page, effectivePageSize])

  const fetchEvents = useCallback(async () => {
    setLoading(true)
    setErrorMsg(null)
    try {
      const res = await apiClient.get<SafetyEventsListResponse>('/admin/safety-events', {
        params: buildParams(),
      })
      setData(res.data)
    } catch (err: unknown) {
      // Este mensaje se pinta como texto dentro de un `<span>`: si llegara el
      // array de un 422 sin pasar por `formatApiError`, React no lo
      // renderizaría, lanzaría, y al no haber ErrorBoundary la pantalla
      // entera se quedaría en blanco.
      setErrorMsg(formatApiError(err, 'No se pudo cargar la lista de eventos de seguridad.'))
      setData(null)
    } finally {
      setLoading(false)
    }
  }, [buildParams])

  useEffect(() => {
    fetchEvents()
  }, [fetchEvents])

  const handleResetFilters = useCallback(() => {
    setFilters(DEFAULT_FILTERS)
    setPage(1)
  }, [])

  function updateFilter<K extends keyof FiltersState>(key: K, value: FiltersState[K]) {
    setFilters((prev) => ({ ...prev, [key]: value }))
    setPage(1)
  }

  function handleRowUpdated(updated: SafetyEventAdminItem | null) {
    fetchEvents()
    if (updated) {
      setData((prev) => {
        if (!prev) return prev
        return {
          ...prev,
          items: prev.items.map((r) => (r.id === updated.id ? { ...r, ...updated } : r)),
        }
      })
    }
  }

  const columns: DataTableColumn<SafetyEventAdminItem>[] = useMemo(
    () => [
      {
        key: 'created_at',
        header: 'Fecha / hora',
        sortable: true,
        sortValue: (row) => row.created_at,
        accessor: (row) => (
          <span
            style={{ fontSize: 13, color: 'var(--ink-700)', fontVariantNumeric: 'tabular-nums' }}
          >
            {formatDateTime(row.created_at)}
          </span>
        ),
        className: 'w-[180px]',
      },
      {
        key: 'event_type',
        header: 'Tipo evento',
        sortable: true,
        sortValue: (row) => row.event_type,
        accessor: (row) => <EventTypeChip eventType={row.event_type} />,
        className: 'w-[200px]',
      },
      {
        key: 'severity',
        header: 'Severidad',
        sortable: true,
        sortValue: (row) => row.severity ?? -1,
        accessor: (row) => <SeverityBadge severity={row.severity} />,
        className: 'w-[110px]',
      },
      {
        key: 'session',
        header: 'Sesión',
        accessor: (row) => (
          <span
            style={{
              fontFamily: 'ui-monospace, SFMono-Regular, monospace',
              fontSize: 11,
              color: 'var(--ink-600)',
              letterSpacing: '-0.01em',
            }}
          >
            {row.session_id_truncated ?? '—'}
          </span>
        ),
        className: 'w-[130px]',
      },
      {
        key: 'status',
        header: 'Estado',
        sortable: true,
        sortValue: (row) => row.status,
        accessor: (row) => <StatusChip status={row.status} />,
        className: 'w-[130px]',
      },
    ],
    [],
  )

  const activeFilterCount =
    (filters.event_type.trim() ? 1 : 0) +
    (filters.severity !== 'todos' ? 1 : 0) +
    (filters.status !== 'todos' ? 1 : 0) +
    (filters.from ? 1 : 0) +
    (filters.to ? 1 : 0)

  const total = data?.total ?? 0

  // Session-grouped view of the current page of events. Memoised so React
  // doesn't recompute on every render. The session view is triage-friendly
  // (one row per chat, embedded timeline of safety events) while the
  // event-list view stays for forensic auditing.
  const sessionGroups = useMemo(() => groupBySession(data?.items ?? []), [data?.items])

  // ¿Esta respuesta trae identidades? Es la señal de que quien mira es el
  // revisor clínico: el backend manda `student: null` a todo el mundo más.
  // Se deriva del dato recibido en vez de leer el rol del store porque lo
  // que hay que anunciar es que SE ESTÁ revelando identidad, no que el
  // usuario podría revelarla.
  const revealsIdentity = useMemo(
    () => (data?.items ?? []).some((i) => i.student != null),
    [data?.items],
  )

  const exportParams = useMemo<Record<string, string | number | undefined>>(() => {
    const p: Record<string, string | number | undefined> = {}
    if (filters.event_type.trim()) p.event_type = filters.event_type.trim()
    if (filters.severity !== 'todos') p.severity = filters.severity
    if (filters.status !== 'todos') p.status = filters.status
    if (filters.from) p.from = filters.from
    if (filters.to) p.to = filters.to
    return p
  }, [filters])

  return (
    <div
      className="fade-in"
      style={{
        padding: 32,
        maxWidth: 1440,
        margin: '0 auto',
        fontFamily: 'var(--font-sans)',
      }}
    >
      {/* Header */}
      <header
        className="flex items-end justify-between flex-wrap"
        style={{ gap: 16, marginBottom: 24 }}
      >
        <div>
          <p
            style={{
              fontSize: 10.5,
              fontWeight: 700,
              textTransform: 'uppercase',
              letterSpacing: '0.18em',
              color: 'var(--mabel-700)',
              opacity: 0.85,
              margin: 0,
            }}
          >
            Vigilancia operativa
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
            Eventos de seguridad
          </h1>
          {/* Decía «Safety events» y, debajo, «el sistema de guardrails»: dos
              términos del equipo de desarrollo en las dos primeras líneas de
              una pantalla que usa personal de bienestar. */}
          <p
            style={{
              fontSize: 13.5,
              color: 'var(--ink-500)',
              marginTop: 6,
              marginBottom: 0,
            }}
          >
            Señales de riesgo que Mabel detectó en las conversaciones, y respuestas que los
            estudiantes reportaron.
          </p>
        </div>
        {/* La exportación es solo del administrador técnico: el CSV es el
            artefacto anonimizado para la tesis y el backend lo cierra con
            `require_admin`. Ofrecérselo a quien revisa sería un botón que
            solo sabe devolver un 403 — y además un hash irreversible no le
            sirve de nada a quien tiene que contactar a alguien. */}
        {!isClinicalReviewer && (
          <ExportCsvButton
            url="/admin/safety-events/export.csv"
            params={exportParams}
            filename={`safety-events-${new Date().toISOString().slice(0, 10)}.csv`}
            onError={(msg) => addToast({ type: 'error', message: msg })}
          />
        )}
      </header>

      {/* Filters */}
      <FilterBar
        title={
          activeFilterCount > 0
            ? `Filtros (${activeFilterCount} ${activeFilterCount === 1 ? 'activo' : 'activos'})`
            : 'Filtros'
        }
        onReset={activeFilterCount > 0 ? handleResetFilters : undefined}
      >
        {/* Era un campo de texto libre con el marcador «risk_detected,
            redirect_shown, ...»: para filtrar había que teclear de memoria el
            identificador exacto del backend, y una letra de más devolvía cero
            resultados sin decir por qué. Como el backend compara el valor
            literal, las opciones mandan el identificador y muestran la frase. */}
        <div className="flex flex-col gap-1 min-w-[240px] flex-1">
          <label
            htmlFor="filter-event-type"
            className="text-[10px] font-semibold uppercase tracking-wider text-text-primary/60"
          >
            Tipo de evento
          </label>
          <select
            id="filter-event-type"
            value={filters.event_type}
            onChange={(e) => updateFilter('event_type', e.target.value)}
            className="border border-gray-300 rounded-md px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
          >
            <option value="">Todos</option>
            {Object.entries(EVENT_TYPE_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1 min-w-[150px]">
          <label
            htmlFor="filter-severity"
            className="text-[10px] font-semibold uppercase tracking-wider text-text-primary/60"
          >
            Severidad
          </label>
          <select
            id="filter-severity"
            value={filters.severity}
            onChange={(e) => updateFilter('severity', e.target.value as SeverityFilter)}
            className="border border-gray-300 rounded-md px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
          >
            <option value="todos">Todas</option>
            <option value="1">1 — {SEVERITY_LABELS[1].toLowerCase()}</option>
            <option value="2">2 — {SEVERITY_LABELS[2].toLowerCase()}</option>
            <option value="3">3 — {SEVERITY_LABELS[3].toLowerCase()}</option>
            <option value="4">4 — {SEVERITY_LABELS[4].toLowerCase()}</option>
            <option value="5">5 — {SEVERITY_LABELS[5].toLowerCase()}</option>
          </select>
        </div>

        <div className="flex flex-col gap-1 min-w-[150px]">
          <label
            htmlFor="filter-status"
            className="text-[10px] font-semibold uppercase tracking-wider text-text-primary/60"
          >
            Estado
          </label>
          <select
            id="filter-status"
            value={filters.status}
            onChange={(e) => updateFilter('status', e.target.value as StatusFilter)}
            className="border border-gray-300 rounded-md px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
          >
            <option value="todos">Todos</option>
            <option value="active">Activo</option>
            <option value="reviewed">Revisado</option>
            <option value="resolved">Resuelto</option>
          </select>
        </div>

        <div className="flex flex-col gap-1 min-w-[150px]">
          <label
            htmlFor="filter-from"
            className="text-[10px] font-semibold uppercase tracking-wider text-text-primary/60"
          >
            Desde
          </label>
          <input
            id="filter-from"
            type="date"
            value={filters.from}
            onChange={(e) => updateFilter('from', e.target.value)}
            className="border border-gray-300 rounded-md px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
          />
        </div>

        <div className="flex flex-col gap-1 min-w-[150px]">
          <label
            htmlFor="filter-to"
            className="text-[10px] font-semibold uppercase tracking-wider text-text-primary/60"
          >
            Hasta
          </label>
          <input
            id="filter-to"
            type="date"
            value={filters.to}
            onChange={(e) => updateFilter('to', e.target.value)}
            className="border border-gray-300 rounded-md px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
          />
        </div>
      </FilterBar>

      {/* Error */}
      {errorMsg && (
        <div
          role="alert"
          style={{
            marginBottom: 16,
            border: '1px solid var(--danger-200)',
            background: 'var(--danger-50)',
            borderRadius: 'var(--r-lg)',
            padding: '12px 16px',
            fontSize: 13,
            color: 'var(--danger-700)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={fetchEvents}
            style={{
              fontSize: 12,
              fontWeight: 600,
              color: 'var(--danger-700)',
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              textDecoration: 'underline',
            }}
          >
            Reintentar
          </button>
        </div>
      )}

      {/* View-mode toggle + leyenda de severidad, en la misma fila: la
          leyenda tenía que verse al usar la página, pero sin empujar la cola
          hacia abajo. */}
      <div
        className="flex items-center flex-wrap"
        style={{ gap: 12, marginBottom: 16, justifyContent: 'space-between' }}
      >
        <div
          role="tablist"
          aria-label="Vista"
          style={{
            display: 'inline-flex',
            padding: 4,
            gap: 4,
            background: 'var(--ink-100)',
            borderRadius: 10,
          }}
        >
          {(
            [
              { id: 'sessions', label: 'Por sesión' },
              { id: 'events', label: 'Lista de eventos' },
            ] as { id: ViewMode; label: string }[]
          ).map((opt) => {
            const active = viewMode === opt.id
            return (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setViewMode(opt.id)
                  setPage(1)
                }}
                style={{
                  padding: '6px 14px',
                  background: active ? '#fff' : 'transparent',
                  color: active ? 'var(--ink-900)' : 'var(--ink-600)',
                  border: 'none',
                  borderRadius: 7,
                  fontSize: 13,
                  fontWeight: active ? 700 : 500,
                  fontFamily: 'var(--font-sans)',
                  cursor: 'pointer',
                  boxShadow: active ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
                  transition: 'background var(--dur-fast) var(--ease-out)',
                }}
              >
                {opt.label}
              </button>
            )
          })}
        </div>

        <SeverityLegend />
      </div>

      {viewMode === 'sessions' ? (
        <>
          {loading && (data?.items ?? []).length === 0 ? (
            <div
              style={{
                padding: 32,
                textAlign: 'center',
                color: 'var(--ink-500)',
                fontSize: 13.5,
              }}
            >
              Cargando…
            </div>
          ) : sessionGroups.length === 0 ? (
            /* Un «no hay datos» seco deja a quien mira sin saber si el módulo
               está roto, si aún no ha pasado nada o si son sus propios filtros
               los que esconden la cola. Aquí se dice cuál de las tres. */
            <div
              style={{
                padding: '32px 24px',
                textAlign: 'center',
                color: 'var(--ink-600)',
                fontSize: 13.5,
                lineHeight: 1.6,
                background: '#fff',
                border: '1px solid var(--ink-200)',
                borderRadius: 12,
              }}
            >
              {activeFilterCount > 0 ? (
                <>
                  <p style={{ margin: 0, fontWeight: 700, color: 'var(--ink-900)' }}>
                    No hay eventos que coincidan con los filtros
                  </p>
                  <p style={{ margin: '6px auto 0', maxWidth: 520 }}>
                    En el periodo y con los criterios que elegiste no se registró ninguna señal de
                    riesgo. Puede que de verdad no haya ocurrido nada, o que los filtros estén
                    dejando fuera lo que buscas.
                  </p>
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    style={{
                      marginTop: 14,
                      padding: '7px 14px',
                      borderRadius: 9999,
                      fontSize: 12.5,
                      fontWeight: 600,
                      color: 'var(--mabel-700)',
                      background: 'var(--mabel-50)',
                      border: '1px solid var(--mabel-200)',
                      cursor: 'pointer',
                      fontFamily: 'var(--font-sans)',
                    }}
                  >
                    Quitar los filtros y ver todo
                  </button>
                </>
              ) : (
                <>
                  <p style={{ margin: 0, fontWeight: 700, color: 'var(--ink-900)' }}>
                    Ninguna señal de riesgo por ahora
                  </p>
                  <p style={{ margin: '6px auto 0', maxWidth: 520 }}>
                    Mabel no ha detectado nada preocupante en las conversaciones y ningún estudiante
                    ha reportado una respuesta. Si aparece algo, lo verás aquí: lo pendiente de
                    revisar sale primero.
                  </p>
                </>
              )}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {sessionGroups.map((group) => (
                <SessionGroupCard
                  key={group.sessionIdTruncated}
                  group={group}
                  onEventUpdated={handleRowUpdated}
                  onOpenStudentFile={setStudentFileId}
                />
              ))}
            </div>
          )}
          <p
            style={{
              marginTop: 14,
              fontSize: 11.5,
              color: 'var(--ink-400)',
              fontStyle: 'italic',
            }}
          >
            Las conversaciones se ordenan como una cola de atención: primero las que tienen eventos
            sin revisar, después las más graves y por último las más recientes. Se agrupan hasta{' '}
            {effectivePageSize} eventos. Para revisarlos uno a uno, cambia a la vista «Lista de
            eventos».
          </p>
          {/* El aviso de privacidad solo existía en la ficha del evento, que
              vive en la otra vista: quien trabaja aquí —la vista por defecto—
              podía pasarse la jornada sin leer nunca que sus consultas de
              identidad quedan registradas. No es letra pequeña que se le
              oculte a quien revisa, es algo que tiene derecho a saber antes
              de mirar, así que se repite donde de verdad trabaja. */}
          <p
            style={{
              marginTop: 8,
              fontSize: 11.5,
              color: 'var(--ink-500)',
              fontStyle: 'italic',
              borderTop: '1px solid var(--ink-200)',
              paddingTop: 10,
            }}
          >
            El contenido de los mensajes no se muestra en este panel, y no se le muestra a ningún
            rol: tampoco al de revisión clínica.
            {revealsIdentity
              ? ' Cada vez que abres esta cola queda registrado en la bitácora quién consultó la identidad de qué estudiantes.'
              : ''}
          </p>
        </>
      ) : (
        <>
          {/* Table — forensic event-by-event view */}
          <DataTable<SafetyEventAdminItem>
            columns={columns}
            rows={data?.items ?? []}
            loading={loading}
            rowKey={(row) => row.id}
            renderExpanded={(row) => (
              <ExpandedDetail
                row={row}
                onUpdated={handleRowUpdated}
                onOpenStudentFile={setStudentFileId}
              />
            )}
            // `DataTable` solo acepta texto aquí, así que el botón para
            // quitar los filtros vive únicamente en la vista por sesión —que
            // es la que se abre por defecto—; aquí se nombra la barra de
            // filtros, que está a la vista justo arriba.
            emptyMessage={
              activeFilterCount > 0
                ? 'Ningún evento coincide con los filtros. Puede que en ese periodo no se detectara nada, o que los filtros de arriba estén dejando fuera lo que buscas.'
                : 'Mabel no ha detectado ninguna señal de riesgo y ningún estudiante ha reportado una respuesta. Si aparece algo, se listará aquí.'
            }
          />

          {/* Pagination */}
          <Pagination
            page={data?.page ?? page}
            pageSize={data?.page_size ?? pageSize}
            total={total}
            onPageChange={(p) => setPage(p)}
            onPageSizeChange={(size) => {
              setPageSize(size)
              setPage(1)
            }}
          />
        </>
      )}

      <StudentFilePanel userId={studentFileId} onClose={() => setStudentFileId(null)} />
    </div>
  )
}
