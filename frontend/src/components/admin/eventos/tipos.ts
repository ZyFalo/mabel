export type EventStatus = 'active' | 'reviewed' | 'resolved'
export type StatusFilter = 'todos' | EventStatus
export type SeverityFilter = 'todos' | '1' | '2' | '3' | '4' | '5'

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
export interface SafetyEventNoteEntry {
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
export interface SafetyEventStudent {
  status: 'available' | 'deleted'
  user_id: string | null
  display_name: string | null
  email: string | null
  cohort: string | null
}

export interface SafetyEventAdminItem {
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

export interface SafetyEventsListResponse {
  items: SafetyEventAdminItem[]
  total: number
  page: number
  page_size: number
}

export interface FiltersState {
  event_type: string
  severity: SeverityFilter
  status: StatusFilter
  from: string
  to: string
}

export const DEFAULT_FILTERS: FiltersState = {
  event_type: '',
  severity: 'todos',
  status: 'todos',
  from: '',
  to: '',
}

export type ViewMode = 'sessions' | 'events'
