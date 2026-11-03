import type {
  EstadoDeEvento,
  EstudianteDelEvento,
  EventoDelPanel,
  ListadoDeEventos,
  NotaDeEvento,
} from '../../../api/tipos'

export type EventStatus = EstadoDeEvento
export type StatusFilter = 'todos' | EventStatus
export type SeverityFilter = 'todos' | '1' | '2' | '3' | '4' | '5'

/**
 * Una entrada del historial de revisiones, con las claves que escribe el backend en cada
 * transición: `{at, status, note, by_role}`. La del texto es `note`, en SINGULAR: este tipo la
 * declaraba `notes` y por ese desajuste el historial se pintaba vacío aunque hubiera
 * revisiones guardadas, y el trabajo del revisor era invisible en la única pantalla donde
 * importaba (de ahí que ahora sea el del contrato y no una copia).
 *
 * `by_role` dice quién revisó; las entradas de antes del rol clínico no lo traen y entonces no
 * se muestra autor, que es distinto de atribuírselo a alguien. `note_hidden`: la nota existe
 * pero su texto no viaja a quien mira (es de revisión clínica y quien mira es la
 * administración, cambio `eventos-sin-llaves`); sin esa marca se pintaría «sin dejar nota».
 * `note_purged_at`: cuándo se retiró el texto (SEG-09b), a los 180 días o al eliminarse la
 * cuenta del estudiante; a la administración no le llega en las notas clínicas.
 */
export type SafetyEventNoteEntry = NotaDeEvento

/**
 * Identidad del estudiante detrás del evento.
 *
 * Solo llega al rol de revisión clínica. Para el administrador técnico el campo `student` viene
 * en `null` POR DISEÑO (decisión del PO): no es un fallo de carga ni un dato que falte en la
 * base, así que su ausencia no se señala en pantalla, simplemente no se pinta el bloque.
 *
 * `status: 'deleted'` significa que la cuenta se eliminó: el evento sobrevive sin dueño (D-14,
 * `user_id` a NULL) y ya no hay a quién contactar.
 */
export type SafetyEventStudent = EstudianteDelEvento

/**
 * Un evento de la cola. `created_at` es la hora exacta y solo la recibe revisión clínica (a la
 * administración le llega `null`); `created_on`, el día en Bogotá («2026-10-13»), lo reciben los
 * dos roles.
 */
export type SafetyEventAdminItem = EventoDelPanel

export type SafetyEventsListResponse = ListadoDeEventos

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
