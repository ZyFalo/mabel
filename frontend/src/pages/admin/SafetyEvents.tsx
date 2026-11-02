import { useCallback, useId, useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, ChevronRight } from 'lucide-react'
import apiClient from '../../api/client'
import DataTable, { DataTableColumn } from '../../components/admin/DataTable'
import FilterBar from '../../components/admin/FilterBar'
import Pagination from '../../components/admin/Pagination'
import ExportCsvButton from '../../components/admin/ExportCsvButton'
import StudentFilePanel from '../../components/admin/StudentFilePanel'
import BannerDeError from '../../components/admin/BannerDeError'
import RangoDeFechas from '../../components/admin/RangoDeFechas'
import Chip from '../../components/admin/Chip'
import ChipDeRol from '../../components/admin/ChipDeRol'
import PaginaDelPanel, { CabeceraDePagina } from '../../components/admin/PaginaDelPanel'
import { PanelDePestana, Pestanas } from '../../components/admin/Pestanas'
import { DistintivoDeSeveridad, LeyendaDeSeveridad } from '../../components/admin/Severidad'
import { useListadoAdmin } from '../../hooks/useListadoAdmin'
import { fechaConLoQueHaya, fechaYHora, soloFecha } from '../../utils/formatoDeFechas'
import { useToastStore } from '../../stores/toastStore'
import { useAdminStore, type EstadoDeLosContadores } from '../../stores/adminStore'
import { SEVERITY_LABELS, type SeverityLevel } from '../../utils/severity'
import { ROLE_LABEL } from '../../constants/roles'
import { EVENT_TYPE_LABEL, formatEventType } from '../../constants/eventTypes'
import { ESTADOS_DE_EVENTO, nombreDelEstado, tonoDelEstado } from '../../constants/estadosDeEventos'
import { DIAS_DEL_TEXTO_DE_UNA_NOTA, NOTA_DE_REVISION_MAX } from '../../constants/notasDeRevision'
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
  /**
   * La nota existe, pero su texto no viaja a quien mira: es de revisión
   * clínica y quien mira es el administrador (cambio `eventos-sin-llaves`).
   * Sin esta marca, una nota oculta se pintaría como «sin dejar nota».
   */
  note_hidden?: boolean
  /**
   * Cuándo se retiró el texto de la nota (SEG-09b): a los 180 días de
   * escribirse, o al eliminarse la cuenta del estudiante. Por lo mismo que
   * `note_hidden`, sin esta marca se pintaría «sin dejar nota». Al
   * administrador no le llega en las notas clínicas: le diría qué eventos eran
   * de una cuenta borrada.
   */
  note_purged_at?: string | null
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
  /** La hora exacta. Solo la recibe revisión clínica; al administrador le llega `null`. */
  created_at: string | null
  /** El día en Bogotá («2026-10-13»). Lo reciben los dos roles. */
  created_on?: string | null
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
  // La de la segunda capa (`filter: 'derivacion'`, cambio
  // `deteccion-en-dos-capas`): a qué líneas derivó Mabel.
  lineas_nombradas: 'Líneas que nombró Mabel',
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
  // La segunda capa: ninguna clave casó, pero Mabel derivó a una línea de
  // crisis (decisiones 21 y 52 del PO).
  derivacion: 'en la respuesta de Mabel, que derivó a una línea de crisis',
}

// El tono de cada estado (rojo sin revisar, ámbar revisado, verde resuelto)
// vive en `constants/estadosDeEventos.ts` desde el 2026-10-17: aquí había dos
// copias, un mapa para `Chip` y otro con los colores en crudo para la píldora
// pequeña de la línea de tiempo, que ahora es `Chip tamano="compacto"` (⑬).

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

// Vive en `utils/formatoDeFechas`: había once copias de esto en el panel.
const formatDateTime = fechaYHora

const UN_DIA_EN_MS = 24 * 60 * 60 * 1000

/**
 * Cómo se dice que el texto de una nota se retiró (SEG-09b), y por qué.
 *
 * El texto se borra a los 180 días de escribirse, o antes, al eliminarse la
 * cuenta del estudiante (solo las de revisión clínica). El servidor manda la
 * fecha de la retirada y la de la nota, y con las dos se sabe cuál de las dos
 * fue: decir «a los 180 días» de una que se retiró a la semana sería falso.
 * Si alguna de las dos no se puede leer, se dice solo la fecha.
 */
function avisoDeNotaRetirada(entry: SafetyEventNoteEntry): string {
  const cuando = soloFecha(entry.note_purged_at)
  const escrita = entry.at ? Date.parse(entry.at) : Number.NaN
  const retirada = entry.note_purged_at ? Date.parse(entry.note_purged_at) : Number.NaN
  if (Number.isNaN(escrita) || Number.isNaN(retirada)) return `Nota retirada el ${cuando}.`
  return retirada - escrita >= DIAS_DEL_TEXTO_DE_UNA_NOTA * UN_DIA_EN_MS
    ? `Nota retirada el ${cuando}, a los ${DIAS_DEL_TEXTO_DE_UNA_NOTA} días de escribirse.`
    : `Nota retirada el ${cuando}, al eliminarse la cuenta del estudiante.`
}

/**
 * El momento de un evento que recibe quien mira: su hora, o solo su día.
 *
 * El servidor entrega la hora a revisión clínica y nada más que el día al
 * administrador, que no puede cruzarla con las horas de sesión de cada
 * estudiante (cambio `eventos-sin-llaves`, 2026-10-13). Todo lo que pinta u
 * ordena por «cuándo» pasa por aquí, para no leer `created_at` a secas.
 */
function momentoDe(ev: Pick<SafetyEventAdminItem, 'created_at' | 'created_on'>): string | null {
  return ev.created_at ?? ev.created_on ?? null
}

function cuandoOcurrio(ev: Pick<SafetyEventAdminItem, 'created_at' | 'created_on'>): string {
  return fechaConLoQueHaya(momentoDe(ev))
}

/** Para ordenar: un día sin hora vale por su medianoche, y lo que no se entiende, por cero. */
function instanteDe(momento: string | null): number {
  const t = momento ? new Date(momento).getTime() : Number.NaN
  return Number.isNaN(t) ? 0 : t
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

function EventTypeChip({ eventType }: { eventType: string }) {
  // Sin monoespaciada: dejó de ser un identificador y pasó a ser una frase.
  // La tipografía de código anunciaba «esto es un dato del sistema», que era
  // justo la lectura que había que quitar.
  return <Chip tono="neutro">{formatEventType(eventType)}</Chip>
}

/** El rótulo de cada bloque del detalle de un evento. */
const ROTULO_DE_BLOQUE = 'text-[11px] font-semibold uppercase tracking-wider text-text-primary/60'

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
            fontSize: 'var(--text-base)',
            fontWeight: 700,
            color: 'var(--ink-700)',
            margin: 0,
          }}
        >
          No hay a quién contactar
        </p>
        <p
          style={{
            fontSize: 'var(--text-sm)',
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
          {cohort ? `Grupo ${cohort}` : 'Sin grupo asignado'}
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
  const esRevisionClinica = useAuthStore((st) => st.user?.role) === 'clinical_reviewer'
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
        message: `Evento marcado como «${nombreDelEstado(selectedTarget)}».`,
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
            maxLength={NOTA_DE_REVISION_MAX}
            placeholder="Contexto interno sobre la revisión realizada"
            aria-describedby={`notes-aviso-${eventId}`}
            className="border border-gray-300 rounded-md px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary resize-y"
          />
          {/* Quién lee la nota y cuánto dura su texto (SEG-09b), antes de
              escribirla: es lo que decide qué se pone en ella. Distinto según
              quién escribe, porque la verdad es distinta: la nota de revisión
              clínica no le llega a la administración (cambio
              `eventos-sin-llaves`), y la de un administrador la leen los dos
              roles. Va como descripción del campo para que también la oiga
              quien usa un lector de pantalla. */}
          <p
            id={`notes-aviso-${eventId}`}
            className="m-0 italic leading-snug text-ink-500"
            style={{ fontSize: 'var(--text-xs)' }}
          >
            {esRevisionClinica
              ? `Solo revisión clínica lee esta nota. Su texto se borra a los ${DIAS_DEL_TEXTO_DE_UNA_NOTA} días.`
              : `Esta nota la leen la administración y revisión clínica. Su texto se borra a los ${DIAS_DEL_TEXTO_DE_UNA_NOTA} días.`}
          </p>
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
  const resumen = useMemo(() => entradasDelResumen(row.payload), [row.payload])

  // El orden es el de lo que se viene a hacer (cambio `repaso-del-panel`,
  // 2026-10-17): a quién le pasa, qué pasó, qué hago, qué se hizo ya, y al
  // final los códigos y el registro técnico. Hasta entonces el detalle abría
  // con los códigos y un bloque de JSON y dejaba la acción para el final.
  return (
    <div className="flex flex-col gap-4">
      {/* Identidad primero: lo técnico no sirve de nada si no se sabe a
          quién le está pasando. */}
      <StudentIdentityBlock student={row.student} onOpenStudentFile={onOpenStudentFile} />

      {/* Qué pasó, en palabras: lo mismo que el registro técnico de abajo,
          traducido. Es lo que ya pintaba la línea de tiempo del revisor. */}
      {resumen.length > 0 && (
        <div>
          <p className={`${ROTULO_DE_BLOQUE} mb-1`}>Qué anotó el sistema</p>
          <ResumenDelEvento entradas={resumen} />
        </div>
      )}

      <ActionsForm current={row.status} eventId={row.id} onSuccess={onUpdated} />

      {/* Notes history */}
      <div>
        <p className={`${ROTULO_DE_BLOQUE} mb-2`}>Historial de revisiones</p>
        {history.length === 0 ? (
          <p className="text-[12px] text-ink-500 italic">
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
                <div className="flex flex-wrap items-center mb-1" style={{ gap: 8 }}>
                  <span className="text-[11px] font-semibold text-text-primary/70">
                    {entry.status ? nombreDelEstado(entry.status) : 'Nota'}
                  </span>
                  {/* Quién firmó la revisión, en palabras y con el color de
                      su rol en todo el panel. Lo que no esté en `ROLE_LABEL`
                      no se muestra: antes que enseñar un identificador crudo,
                      mejor no atribuir. */}
                  {entry.by_role && ROLE_LABEL[entry.by_role] && <ChipDeRol rol={entry.by_role} />}
                  <span className="ml-auto text-ink-500 tabular-nums text-[11px] whitespace-nowrap">
                    {entry.at ? formatDateTime(entry.at) : '—'}
                  </span>
                </div>
                <p className="text-text-primary whitespace-pre-wrap">
                  {entry.note?.trim() ? (
                    entry.note
                  ) : entry.note_purged_at ? (
                    // Hubo nota y su texto ya no existe (SEG-09b): «sin dejar
                    // nota» diría que el revisor no anotó nada.
                    <span className="italic text-ink-500">{avisoDeNotaRetirada(entry)}</span>
                  ) : entry.note_hidden ? (
                    // Hay nota, y no es para quien mira. Decir «sin dejar
                    // nota» sería falso, y callarlo, peor: el administrador
                    // tiene que saber que el caso está anotado. No dice si su
                    // texto sigue o ya se retiró: el administrador no recibe
                    // esa marca en las notas clínicas (`note_purged_at`), así
                    // que la frase tiene que ser cierta en los dos casos.
                    <span className="italic text-ink-500">
                      Hay una nota de revisión clínica. Su texto no se muestra a la administración.
                    </span>
                  ) : (
                    <span className="italic text-ink-500">Se cambió el estado sin dejar nota.</span>
                  )}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Los datos del evento. Los códigos siguen en monoespaciada porque son
          códigos —se copian y se pegan en un correo de soporte—, pero el tipo
          de evento ya no: eso es una frase. */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-[12px]">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-500">
            Código del evento
          </p>
          <p className="font-mono text-text-primary/80">{row.id.slice(0, 8)}</p>
        </div>
        {/* Solo cuando hay conversación que nombrar: al administrador no le
            llega la de ningún evento (cambio `eventos-sueltos`), y un campo
            siempre vacío parecería un dato que falta. */}
        {row.session_id_truncated && (
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-500">
              Código de la conversación
            </p>
            <p className="font-mono text-text-primary/80">{row.session_id_truncated}</p>
          </div>
        )}
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-500">
            Tipo de evento
          </p>
          <p className="text-text-primary/80">{formatEventType(row.event_type)}</p>
        </div>
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-500">
            Registrado
          </p>
          <p className="text-text-primary/80 tabular-nums">{cuandoOcurrio(row)}</p>
        </div>
      </div>

      {/* El registro técnico, plegado. Se llamaba «Payload (sanitizado)», que a
          una psicóloga de bienestar no le dice nada, y abría el detalle sobre un
          fondo verde azulado que no era del sistema de diseño. Se deja literal
          a propósito: es el registro exacto, el que se copia tal cual si hay
          que reportar un fallo. La versión en palabras está arriba. */}
      <details>
        {/* `list-item` conserva el triángulo que dice que se despliega; el
            relleno le da los 24 px de una zona táctil. */}
        <summary
          className={ROTULO_DE_BLOQUE}
          style={{ cursor: 'pointer', display: 'list-item', padding: '5px 0' }}
        >
          Registro técnico del evento
        </summary>
        <p className="text-xs text-text-primary/60 leading-relaxed mt-2 mb-2">
          Lo que el sistema anotó en el momento de detectar el evento, tal cual quedó guardado.
          Sirve para revisar o reportar un fallo; no hace falta entenderlo para atender el caso. No
          contiene lo que escribió la persona.
        </p>
        {/* Una región que se alcanza con el tabulador: si el registro es más
            largo que la caja, se desplaza con las flechas. */}
        <div
          role="region"
          aria-label="Registro técnico del evento"
          tabIndex={0}
          style={{
            background: 'var(--ink-900)',
            borderRadius: 'var(--r-sm)',
            maxHeight: 320,
            overflow: 'auto',
          }}
        >
          <pre
            className="font-mono whitespace-pre"
            style={{
              margin: 0,
              padding: '12px 16px',
              color: 'var(--ink-50)',
              fontSize: 'var(--text-xs)',
              lineHeight: 'var(--leading-relaxed)',
            }}
          >
            {prettyJson}
          </pre>
        </div>
      </details>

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
          fontSize: 'var(--text-xs)',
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
  /** Lo que identifica al grupo en la lista. No se pinta. */
  clave: string
  /**
   * El código de la conversación, o `null` si el evento llega sin ella: un
   * evento que nace de un reporte, visto por el administrador.
   */
  sessionIdTruncated: string | null
  events: SafetyEventAdminItem[]
  maxSeverity: number
  eventCount: number
  unreviewedCount: number
  earliestAt: string | null
  latestAt: string | null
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

/** «Sesión a1b2c3d4», o lo que es el grupo cuando no hay conversación que nombrar. */
function tituloDeLaConversacion(group: SessionGroup): string {
  return group.sessionIdTruncated
    ? `Sesión ${group.sessionIdTruncated}`
    : 'Sin conversación asociada'
}

function groupBySession(events: SafetyEventAdminItem[]): SessionGroup[] {
  const map = new Map<string, SafetyEventAdminItem[]>()
  for (const ev of events) {
    // Un evento sin conversación es su propio grupo. Antes caían todos bajo
    // «(sin sesión)», y ahora serían los reportes de todos los estudiantes en
    // una sola tarjeta, como si fueran de la misma persona.
    const key = ev.session_id_truncated ?? `evento:${ev.id}`
    const list = map.get(key)
    if (list) {
      list.push(ev)
    } else {
      map.set(key, [ev])
    }
  }
  const groups: SessionGroup[] = []
  for (const [key, evts] of map.entries()) {
    const sorted = [...evts].sort((a, b) => instanteDe(momentoDe(a)) - instanteDe(momentoDe(b)))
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
      clave: key,
      sessionIdTruncated: sorted[0].session_id_truncated,
      events: sorted,
      maxSeverity,
      eventCount: sorted.length,
      unreviewedCount,
      earliestAt: momentoDe(sorted[0]),
      latestAt: momentoDe(sorted[sorted.length - 1]),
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
    return instanteDe(b.latestAt) - instanteDe(a.latestAt)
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

  const statusLabel = nombreDelEstado(group.overallStatus)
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
          padding: '14px 16px',
          background: 'transparent',
          border: 'none',
          cursor: 'pointer',
          textAlign: 'left',
          fontFamily: 'var(--font-sans)',
          display: 'block',
        }}
      >
        {/* Tres líneas legibles (cambio `repaso-del-panel`): a quién, de qué
            conversación y cuándo, y cuánto queda. Hasta el 2026-10-17 todo
            iba en una columna estrecha entre la gravedad y el estado, y en el
            móvil la fecha se partía en tres líneas. El estado baja debajo de
            los textos en una pantalla estrecha (`panel.css`). */}
        <span className="grupo-de-conversacion__cabecera">
          <ChevronRight
            size={16}
            aria-hidden="true"
            style={{
              color: 'var(--ink-500)',
              transition: 'transform var(--dur-fast) var(--ease-out)',
              transform: expanded ? 'rotate(90deg)' : 'rotate(0deg)',
            }}
          />

          {/* Hueco de ancho fijo: en producción la mayoría de los eventos
              (`redirect_shown`, `user_report`) no escriben severidad, así que
              aquí casi siempre hay un guion. Reservar el ancho mantiene los
              títulos alineados en vez de dejarlos bailando tarjeta a tarjeta. */}
          <span style={{ width: 40, display: 'inline-flex', justifyContent: 'center' }}>
            <DistintivoDeSeveridad severidad={group.maxSeverity > 0 ? group.maxSeverity : null} />
          </span>

          <span style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span
              style={{
                fontSize: 'var(--text-base)',
                fontWeight: 700,
                overflowWrap: 'anywhere',
                color: group.student?.status === 'deleted' ? 'var(--ink-500)' : 'var(--ink-900)',
                fontStyle: group.student?.status === 'deleted' ? 'italic' : 'normal',
              }}
            >
              {studentTitle ?? tituloDeLaConversacion(group)}
            </span>
            <span
              style={{
                fontSize: 'var(--text-sm)',
                color: 'var(--ink-500)',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {studentTitle ? (
                <>{tituloDeLaConversacion(group)} · último evento </>
              ) : (
                'Último evento '
              )}
              <span style={{ whiteSpace: 'nowrap' }}>{fechaConLoQueHaya(group.latestAt)}</span>
            </span>
            <span style={{ fontSize: 'var(--text-sm)', color: 'var(--ink-600)' }}>
              {group.eventCount} {group.eventCount === 1 ? 'evento' : 'eventos'}
              {group.unreviewedCount > 0 && (
                <>
                  {' · '}
                  <span style={{ color: 'var(--mabel-700)', fontWeight: 700 }}>
                    {group.unreviewedCount} sin revisar
                  </span>
                </>
              )}
            </span>
          </span>

          <span className="grupo-de-conversacion__estado">
            <Chip tono={tonoDelEstado(group.overallStatus)}>{statusLabel}</Chip>
          </span>
        </span>
      </button>

      {expanded && (
        <div className="grupo-de-conversacion__cuerpo">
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
              fontSize: 'var(--text-xs)',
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
            {group.events.map((ev) => {
              const resumen = entradasDelResumen(ev.payload)
              return (
                <li
                  key={ev.id}
                  className="linea-de-tiempo__evento"
                  style={{
                    padding: '10px 12px',
                    background: '#fff',
                    border: '1px solid var(--ink-200)',
                    borderRadius: 10,
                  }}
                >
                  <div
                    style={{
                      fontSize: 'var(--text-xs)',
                      color: 'var(--ink-500)',
                      fontVariantNumeric: 'tabular-nums',
                      paddingTop: 2,
                    }}
                  >
                    {cuandoOcurrio(ev)}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
                    <div className="flex flex-wrap items-center" style={{ gap: 8 }}>
                      <EventTypeChip eventType={ev.event_type} />
                      <DistintivoDeSeveridad severidad={ev.severity} />
                      {/* La píldora pequeña y cuadrada de las listas densas: no
                          compite con el tipo de evento y la severidad. */}
                      <Chip tono={tonoDelEstado(String(ev.status))} tamano="compacto">
                        {nombreDelEstado(ev.status)}
                      </Chip>
                    </div>
                    {resumen.length > 0 && <ResumenDelEvento entradas={resumen} />}
                    {ev.status === 'active' && (
                      <ActionsForm current={ev.status} eventId={ev.id} onSuccess={onEventUpdated} />
                    )}
                  </div>
                </li>
              )
            })}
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
 * Lo que anotó el sistema, en palabras: una línea por dato.
 *
 * Es la superficie más leída del módulo —la línea de tiempo del revisor, y
 * desde el 2026-10-17 también el detalle de la lista— y hasta entonces
 * enseñaba las claves crudas del backend (`keywords`, `severity`, `filter`).
 * Aquí se traduce; el registro literal se conserva, plegado, en el detalle.
 * Hasta el 2026-10-17 iba todo en una sola línea sin partir, con su propio
 * desplazamiento lateral, que en el móvil escondía casi todo.
 *
 * Las claves redactadas se omiten: su valor siempre es `[REDACTADO]`, así que
 * la única información que aportaban era invitar a preguntar por lo que hay
 * detrás. El aviso de privacidad del pie ya dice, en una frase, que el
 * contenido del mensaje no se muestra a nadie.
 */
function entradasDelResumen(payload: Record<string, unknown> | null | undefined) {
  if (!payload) return []
  const sanitized = sanitizePayload(payload)
  if (sanitized == null || typeof sanitized !== 'object') return []
  return Object.entries(sanitized as Record<string, unknown>).filter(([, v]) => v !== '[REDACTADO]')
}

function ResumenDelEvento({ entradas }: { entradas: [string, unknown][] }) {
  return (
    <ul className="resumen-del-evento">
      {entradas.map(([k, v]) => (
        <li key={k}>
          <span className="resumen-del-evento__clave">{PAYLOAD_KEY_LABEL[k] ?? k}</span>:{' '}
          {formatPayloadValue(k, v)}
        </li>
      ))}
    </ul>
  )
}

/**
 * Cuántos eventos quedan sin revisar, arriba de la cola (P09).
 *
 * Es el número del menú lateral (`useAdminStore`): al administrador le llega
 * en el Resumen (`safety_events_active`) y a revisión clínica de
 * `/admin/safety-events/pending-count`. No se pide nada nuevo. Mientras no ha
 * llegado no se dice un cero: «Nada sin revisar» con un número que nadie ha
 * medido sería la frase más peligrosa del panel.
 */
function EstadoDeLaCola({
  pendientes,
  estado,
}: {
  pendientes: number
  estado: EstadoDeLosContadores
}) {
  return (
    <div className="cola-estado">
      {/* «Nada sin revisar» solo con una medida que llegó: con la última
          fallida se dice que no se pudo comprobar (hallazgo 3 de la revisión). */}
      {estado === 'fallo' && (
        <p
          className="cola-estado__cifra inline-flex items-center"
          style={{ margin: 0, gap: 8, color: 'var(--warn-700)' }}
        >
          <AlertTriangle size={22} aria-hidden="true" />
          <span className="cola-estado__unidad">
            No se pudo comprobar cuántos quedan sin revisar
          </span>
        </p>
      )}
      {estado === 'medidos' &&
        (pendientes > 0 ? (
          <p className="cola-estado__cifra" style={{ margin: 0, color: 'var(--danger-700)' }}>
            {pendientes.toLocaleString('es-CO')}{' '}
            <span className="cola-estado__unidad">sin revisar</span>
          </p>
        ) : (
          <p
            className="cola-estado__cifra inline-flex items-center"
            style={{ margin: 0, gap: 8, color: 'var(--success-700)' }}
          >
            <CheckCircle2 size={22} aria-hidden="true" />
            <span className="cola-estado__unidad">Nada sin revisar</span>
          </p>
        ))}
      {/* El orden de verdad: el servidor manda la cola por triaje, y la vista
          por conversaciones lo conserva. P09 decía «más recientes primero»,
          que no es el orden de la cola. */}
      <p className="cola-estado__orden" style={{ margin: 0 }}>
        Lo pendiente y lo más grave, primero.
      </p>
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
  // El número del menú lateral, para el contador de arriba (P09).
  const pendientes = useAdminStore((s) => s.activeSafetyEvents)
  const estadoDeLosPendientes = useAdminStore((s) => s.estadoDeLosContadores)
  const idVista = useId()

  const [filters, setFilters] = useState<FiltersState>(DEFAULT_FILTERS)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  // Revisión clínica empieza en «Por sesión», la vista de triaje, y puede
  // pasar a la lista. El administrador solo tiene la lista: no recibe la
  // conversación de ningún evento (cambio `eventos-sueltos`, 2026-10-13), y
  // «Por sesión» le daría una tarjeta por evento, todas sin conversación. Se
  // decide por el rol y no por los datos, como el botón de la ficha, para que
  // no parpadee durante la primera carga.
  const [viewMode, setViewMode] = useState<ViewMode>('sessions')
  const vista: ViewMode = isClinicalReviewer ? viewMode : 'events'

  // La ficha del estudiante vive al nivel de la página, no dentro de la
  // fila o la tarjeta desde la que se abre: el contenedor de `DataTable`
  // recorta con `overflow: hidden` y allí dentro el panel quedaría cortado
  // por el borde de la fila desplegada.
  const [studentFileId, setStudentFileId] = useState<string | null>(null)

  // In session view we ask for a larger page (100) so a session's events
  // aren't split across pages — frontend grouping needs the full chronology.
  // In event view we honour the user's pageSize selection.
  const effectivePageSize = vista === 'sessions' ? 100 : pageSize

  const {
    event_type: filtroTipo,
    severity: filtroSeveridad,
    status: filtroEstado,
    from: desde,
    to: hasta,
  } = filters

  // Dependencias campo a campo y no el objeto `filters` entero: con el objeto,
  // cualquier cambio le da identidad nueva y vuelve a disparar la consulta.
  //
  // `effectivePageSize` entra aquí y no en el hook porque esta pantalla pide
  // 100 en la vista por sesión —agrupar la cronología de una sesión partida
  // entre dos páginas daría un resumen falso— y respeta la elección de la
  // persona en la otra vista.
  const construirParametros = useCallback(() => {
    const params: Record<string, string | number> = { page, page_size: effectivePageSize }
    if (filtroTipo.trim()) params.event_type = filtroTipo.trim()
    if (filtroSeveridad !== 'todos') params.severity = filtroSeveridad
    if (filtroEstado !== 'todos') params.status = filtroEstado
    if (desde) params.from = desde
    if (hasta) params.to = hasta
    return params
  }, [filtroTipo, filtroSeveridad, filtroEstado, desde, hasta, page, effectivePageSize])

  const {
    datos: data,
    cargando: loading,
    error: errorMsg,
    recargar: fetchEvents,
    fusionar: fusionarEventos,
  } = useListadoAdmin<SafetyEventsListResponse>({
    ruta: '/admin/safety-events',
    construirParametros,
    mensajeDeError: 'No se pudo cargar la lista de eventos de seguridad.',
  })

  const handleResetFilters = useCallback(() => {
    setFilters(DEFAULT_FILTERS)
    setPage(1)
  }, [])

  function updateFilter<K extends keyof FiltersState>(key: K, value: FiltersState[K]) {
    setFilters((prev) => ({ ...prev, [key]: value }))
    setPage(1)
  }

  function handleRowUpdated(updated: SafetyEventAdminItem | null) {
    // Las dos cosas. La recarga trae el resto de la cola; la fusión pinta AHORA
    // el evento que el servidor acaba de confirmar, que es justo la fila que
    // quien revisa acaba de marcar.
    //
    // `silencioso` es lo que hace que la fusión se vea: sin él, la recarga
    // enciende el indicador de carga en el mismo lote de React y la fila
    // recién revisada desaparece detrás de un «Cargando…».
    fetchEvents({ silencioso: true })
    // El contador de arriba y la píldora del menú, al momento: sin esto
    // seguían diciendo el número de antes hasta el siguiente sondeo, un
    // minuto después de que quien revisa marcara el evento.
    void useAdminStore.getState().fetchOnce()
    if (updated) {
      fusionarEventos((anterior) => ({
        ...anterior,
        items: anterior.items.map((r) => (r.id === updated.id ? { ...r, ...updated } : r)),
      }))
    }
  }

  // ¿Esta respuesta trae horas? Como `revealsIdentity` más abajo, se deriva
  // de lo recibido y no del rol: el servidor manda la hora a revisión clínica
  // y solo el día al administrador. Sin eventos no se sabe, y se dice «Fecha».
  const hayHoras = useMemo(
    () => (data?.items ?? []).some((i) => i.created_at != null),
    [data?.items],
  )

  const columns: DataTableColumn<SafetyEventAdminItem>[] = useMemo(
    () =>
      (
        [
          {
            key: 'created_at',
            // «Fecha» a secas para quien solo recibe el día: prometer una hora
            // que no va a salir sería peor que no nombrarla.
            header: hayHoras ? 'Fecha / hora' : 'Fecha',
            sortable: true,
            sortValue: (row) => momentoDe(row) ?? '',
            accessor: (row) => (
              <span
                style={{
                  fontSize: 'var(--text-sm)',
                  color: 'var(--ink-700)',
                  fontVariantNumeric: 'tabular-nums',
                  whiteSpace: 'nowrap',
                }}
              >
                {cuandoOcurrio(row)}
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
            // En una pantalla estrecha, cada evento es una tarjeta con su tipo
            // de título y los demás datos debajo.
            enTarjeta: 'titulo',
          },
          {
            key: 'severity',
            header: 'Severidad',
            sortable: true,
            sortValue: (row) => row.severity ?? -1,
            accessor: (row) => <DistintivoDeSeveridad severidad={row.severity} />,
            className: 'w-[110px]',
          },
          {
            key: 'session',
            header: 'Sesión',
            accessor: (row) => (
              <span
                style={{
                  fontFamily: 'ui-monospace, SFMono-Regular, monospace',
                  fontSize: 'var(--text-xs)',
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
            accessor: (row) => (
              <Chip tono={tonoDelEstado(String(row.status))}>{nombreDelEstado(row.status)}</Chip>
            ),
            className: 'w-[130px]',
          },
        ] satisfies DataTableColumn<SafetyEventAdminItem>[]
      )
        // La columna de la conversación, solo para revisión clínica: al
        // administrador no le llega la de ningún evento (`eventos-sueltos`).
        .filter((columna) => columna.key !== 'session' || isClinicalReviewer),
    [hayHoras, isClinicalReviewer],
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

  const vistaPorConversaciones = (
    <>
      {/* Tres estados, y el del medio es el que más importa de todo el panel.

          Con un error NO se dice nada sobre la cola. Esta vista es la de
          por defecto y no usa `DataTable`, así que la prop `error` que
          protege a las otras tablas no llega hasta aquí: el arreglo se
          hizo en el componente de tabla y esta rama se quedó fuera. Sin
          la guarda, `datos` es `null` tras un fallo, `sessionGroups`
          queda vacío, y debajo del banner rojo se leía «Ninguna señal de
          riesgo por ahora — Mabel no ha detectado nada preocupante en las
          conversaciones».

          Quien revisa esta cola es personal de bienestar. Durante una
          caída del servidor leería que ningún estudiante está en riesgo,
          y cerraría la pestaña. El banner de arriba ya explica qué pasó y
          ofrece reintentar; lo que no puede hacer esta pantalla es
          afirmar algo que no sabe.

          El comentario vive aquí y no dentro del ternario a propósito: en
          la posición de `? `, prettier lo reordena —en `DataTable` llegó a
          dejar un texto ininteligible, y aquí empujó el `?` al otro lado
          del bloque. */}
      {loading && (data?.items ?? []).length === 0 ? (
        <div
          style={{
            padding: 32,
            textAlign: 'center',
            color: 'var(--ink-500)',
            fontSize: 'var(--text-base)',
          }}
        >
          Cargando…
        </div>
      ) : errorMsg ? null : sessionGroups.length === 0 ? (
        /* Un «no hay datos» seco deja a quien mira sin saber si el módulo
           está roto, si aún no ha pasado nada o si son sus propios filtros
           los que esconden la cola. Aquí se dice cuál de las tres. */
        <div
          style={{
            padding: '32px 24px',
            textAlign: 'center',
            color: 'var(--ink-600)',
            fontSize: 'var(--text-base)',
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
                riesgo. Puede que de verdad no haya ocurrido nada, o que los filtros estén dejando
                fuera lo que buscas.
              </p>
              <button
                type="button"
                onClick={handleResetFilters}
                style={{
                  marginTop: 14,
                  padding: '7px 14px',
                  borderRadius: 9999,
                  fontSize: 'var(--text-sm)',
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
                Mabel no ha detectado nada preocupante en las conversaciones y ningún estudiante ha
                reportado una respuesta. Si aparece algo, lo verás aquí: lo pendiente de revisar
                sale primero.
              </p>
            </>
          )}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {sessionGroups.map((group) => (
            <SessionGroupCard
              key={group.clave}
              group={group}
              onEventUpdated={handleRowUpdated}
              onOpenStudentFile={setStudentFileId}
            />
          ))}
        </div>
      )}

      {/* La paginación, también aquí (cambio `repaso-del-panel`). Esta vista
          pedía 100 eventos y no tenía páginas: con 249 eventos, 149 no se
          alcanzaban desde ella. El tamaño no se elige: agrupar necesita las
          100. */}
      {!errorMsg && total > 0 && (
        <Pagination
          page={data?.page ?? page}
          pageSize={data?.page_size ?? effectivePageSize}
          total={total}
          onPageChange={(p) => setPage(p)}
          unidad="eventos"
        />
      )}
      <p
        style={{
          marginTop: 14,
          fontSize: 'var(--text-xs)',
          color: 'var(--ink-500)',
          fontStyle: 'italic',
        }}
      >
        Las conversaciones se ordenan como una cola de atención: primero las que tienen eventos sin
        revisar, después las más graves y por último las más recientes. Cada página agrupa{' '}
        {effectivePageSize} eventos; si los de una conversación caen en dos páginas, aparece en las
        dos, cada vez con los suyos. Para revisarlos uno a uno, cambia a la vista «Lista de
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
          fontSize: 'var(--text-xs)',
          color: 'var(--ink-500)',
          fontStyle: 'italic',
          borderTop: '1px solid var(--ink-200)',
          paddingTop: 10,
        }}
      >
        El contenido de los mensajes no se muestra en este panel, y no se le muestra a ningún rol:
        tampoco al de revisión clínica.
        {revealsIdentity
          ? ' Cada vez que abres esta cola queda registrado en la bitácora quién consultó la identidad de qué estudiantes.'
          : ''}
      </p>
    </>
  )

  const vistaDeLista = (
    <>
      {/* Table — forensic event-by-event view. Cards when it doesn't fit. */}
      <DataTable<SafetyEventAdminItem>
        columns={columns}
        rows={data?.items ?? []}
        loading={loading}
        // Tras un fallo la tabla calla. Aquí es lo más delicado del panel:
        // «no hay eventos» bajo un banner rojo se lee como que no hay
        // nadie en riesgo, y quien revisa la cola cierra la pestaña.
        error={!!errorMsg}
        titulo="Eventos de riesgo detectados en las conversaciones"
        anchoMinimoDeTabla={640}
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

      {/* Sin datos —cargando, o tras un fallo— no se pinta: bajo el aviso
          rojo, «Mostrando 0 – 0 de 0 eventos» diría que no hay ninguno. */}
      {data && !errorMsg && (
        <Pagination
          page={data.page ?? page}
          pageSize={data.page_size ?? pageSize}
          total={total}
          onPageChange={(p) => setPage(p)}
          onPageSizeChange={(size) => {
            setPageSize(size)
            setPage(1)
          }}
          unidad="eventos"
        />
      )}
    </>
  )

  return (
    <PaginaDelPanel>
      {/* Decía «Safety events» y, debajo, «el sistema de guardrails»: dos
          términos del equipo de desarrollo en las dos primeras líneas de una
          pantalla que usa personal de bienestar.

          La exportación es solo del administrador técnico: el CSV es el
          artefacto anonimizado para la tesis y el backend lo cierra con
          `require_admin`. Ofrecérselo a quien revisa sería un botón que solo
          sabe devolver un 403 — y además un hash irreversible no le sirve de
          nada a quien tiene que contactar a alguien. */}
      <CabeceraDePagina
        antetitulo="Vigilancia operativa"
        titulo="Eventos de seguridad"
        descripcion="Señales de riesgo que Mabel detectó en las conversaciones, y respuestas que los estudiantes reportaron."
        acciones={
          isClinicalReviewer ? undefined : (
            <ExportCsvButton
              url="/admin/safety-events/export.csv"
              params={exportParams}
              filename={`safety-events-${new Date().toISOString().slice(0, 10)}.csv`}
              onError={(msg) => addToast({ type: 'error', message: msg })}
            />
          )
        }
      />

      {/* Lo primero que se viene a saber: cuántos quedan (P09). */}
      <EstadoDeLaCola pendientes={pendientes} estado={estadoDeLosPendientes} />

      {/* Los filtros y la escala de severidad, plegados en una pantalla
          estrecha: eran casi una pantalla entera antes del primer evento. */}
      <FilterBar
        aplicados={activeFilterCount}
        onReset={handleResetFilters}
        extra={<LeyendaDeSeveridad />}
      >
        {/* Era un campo de texto libre con el marcador «risk_detected,
            redirect_shown, ...»: para filtrar había que teclear de memoria el
            identificador exacto del backend, y una letra de más devolvía cero
            resultados sin decir por qué. Como el backend compara el valor
            literal, las opciones mandan el identificador y muestran la frase. */}
        <div className="flex flex-col gap-1 min-w-[200px] flex-1">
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
            {ESTADOS_DE_EVENTO.map((estado) => (
              <option key={estado} value={estado}>
                {nombreDelEstado(estado)}
              </option>
            ))}
          </select>
        </div>

        <RangoDeFechas
          desde={filters.from}
          hasta={filters.to}
          onCambiar={(extremo, valor) => updateFilter(extremo === 'desde' ? 'from' : 'to', valor)}
        />
      </FilterBar>

      {/* Error */}
      {errorMsg && (
        <BannerDeError
          mensaje={errorMsg}
          onReintentar={fetchEvents}
          queSeReintenta="la cola de eventos de riesgo"
        />
      )}

      {isClinicalReviewer ? (
        <>
          {/* El conmutador de vista, con las flechas de unas pestañas de
              verdad (`Pestanas`): declaraba `role="tablist"` sin ellas. */}
          <div style={{ marginBottom: 16 }}>
            <Pestanas<ViewMode>
              pestanas={[
                { clave: 'sessions', etiqueta: 'Por sesión' },
                { clave: 'events', etiqueta: 'Lista de eventos' },
              ]}
              activa={vista}
              alCambiar={(clave) => {
                setViewMode(clave)
                setPage(1)
              }}
              nombre="Vista"
              idBase={idVista}
              variante="suave"
            />
          </div>
          <PanelDePestana idBase={idVista} clave={vista}>
            {vista === 'sessions' ? vistaPorConversaciones : vistaDeLista}
          </PanelDePestana>
        </>
      ) : (
        vistaDeLista
      )}

      <StudentFilePanel userId={studentFileId} onClose={() => setStudentFileId(null)} />
    </PaginaDelPanel>
  )
}
