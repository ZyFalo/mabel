/**
 * Los tipos del panel, copiados del backend una sola vez.
 *
 * Las ocho páginas declaraban ~20 interfaces a mano replicando
 * `backend/app/schemas/admin.py`, y ya habían divergido de la verdad. Las
 * cuatro divergencias confirmadas al escribir este archivo, todas en el
 * sentido peligroso —el frontend aceptando más de lo que el backend emite,
 * que es como se acumulan ramas muertas que nadie se atreve a quitar—:
 *
 *   - `Dashboard.tsx:65-74` mantenía dos formas heredadas de
 *     `mood_distribution` cuando el backend solo emite los cinco tramos.
 *   - `Dashboard.tsx:77-78` aceptaba `event_type?` **y** `type?` aunque el
 *     backend solo emite `event_type`.
 *   - `Dashboard.tsx:91` declaraba `severity: string | number | null` frente
 *     a `int | None`.
 *   - `Users.tsx:20` declaraba `display_name` anulable frente a `str` NO
 *     anulable, lo que obligaba a comprobaciones que nunca se cumplen.
 *
 * Regla para mantener esto: si el backend no lo emite, aquí no está. Una
 * unión «por si acaso» no es defensiva, es una forma de no saber qué llega.
 *
 * Las fechas viajan como texto ISO y aquí son `string`, no `Date`: nadie las
 * convierte: se formatean con `utils/formatoDeFechas`.
 */

/** El sobre de los listados. `PaginatedResponse` en `schemas/admin.py:12`. */
export interface RespuestaPaginada<T> {
  items: T[]
  total: number
  page: number
  page_size: number
}

/** Fila del listado de cuentas. `UserAdminListItem`. */
export interface UsuarioEnListado {
  id: string
  email_masked: string
  /** NO anulable en el backend, por mucho que Users.tsx dijera lo contrario. */
  display_name: string
  role: string
  created_at: string
  last_session_at: string | null
  consent_status: string
  total_sessions: number
  disabled_at: string | null
  cohort: string | null
}

/** Fila de la bandeja de reportes. `ReportAdminItem`. */
export interface ReporteEnListado {
  id: string
  message_id: string
  reporter_id: string
  reporter_id_truncated: string
  reason: string
  severity: number | null
  status: string
  created_at: string
  triaged_at: string | null
  reporter_context: string | null
  notes_history: NotaDeReporte[]
}

/** `ReportNoteEntry`. */
export interface NotaDeReporte {
  at: string | null
  status: string | null
  notes: string | null
}

/**
 * Quién está detrás de un evento de riesgo. `SafetyEventStudent`.
 *
 * D-29 en forma de tipo: `display_name` y `email` llegan en `null` para el
 * administrador y con valor solo para el revisor clínico. No es que «a veces
 * falten»: es que el administrador NO puede verlos, y el tipo lo dice.
 *
 * `status` distingue la cuenta que ya no existe —`safety_events.user_id` es
 * SET NULL al eliminarla (D-14)— de la que existe pero no se revela.
 */
export interface EstudianteDelEvento {
  status: 'available' | 'deleted'
  user_id: string | null
  display_name: string | null
  email: string | null
  cohort: string | null
}

/** `SafetyEventNote`. Ojo: la clave es `note`, en singular, no `notes`. */
export interface NotaDeEvento {
  at: string | null
  status: string | null
  note: string | null
  by_role: string | null
}

/** Fila de la cola de crisis. `SafetyEventAdminItem`. */
export interface EventoDeRiesgo {
  id: string
  event_type: string
  session_id_truncated: string | null
  severity: number | null
  status: string
  created_at: string
  payload: Record<string, unknown> | null
  notes_history: NotaDeEvento[]
  student: EstudianteDelEvento | null
}

/** Fila de la bitácora. `AuditLogItem`. */
export interface EntradaDeBitacora {
  id: string
  actor_id: string | null
  actor_role: string
  actor_email_masked: string | null
  action: string
  target_type: string | null
  target_id: string | null
  details: Record<string, unknown> | null
  ip: string | null
  created_at: string
}

/** Ficha completa de una cuenta. `UserAdminDetail`. */
export interface FichaDeUsuario {
  id: string
  email_masked: string
  /** Sin enmascarar. Solo llega al revisor clínico; al admin, `null`. */
  email: string | null
  display_name: string
  role: string
  created_at: string
  disabled_at: string | null
  disabled_reason: string | null
  cohort: string | null

  consent_status: string
  consent_version: string | null
  consent_scope: string | null
  consent_accepted_at: string | null
  consent_revoked_at: string | null

  save_history: boolean | null
  tts_enabled: boolean | null
  asr_enabled: boolean | null
  voice: string | null
  notifications_email: boolean | null

  total_sessions: number
  total_messages: number
  last_session_at: string | null
  total_reports_filed: number
  /**
   * `null` cuando quien mira no puede verlo. La consulta ni se emite: es el
   * arreglo de R-2, donde este conteo viajaba junto al nombre completo.
   */
  total_safety_events: number | null
}

/** Respuesta de una acción sobre varias cuentas. `BulkUserActionResponse`. */
export interface ResultadoDeAccionMasiva {
  action: 'disable' | 'enable' | 'delete'
  applied: number
  skipped_admin: string[]
  skipped_already_state: string[]
  skipped_must_disable_first: string[]
  not_found: string[]
}

/** Respuesta del cambio de grupo masivo. `BulkCohortResponse`. */
export interface ResultadoDeGrupoMasivo {
  updated: number
  unchanged: number
  not_found: string[]
  skipped_admin: string[]
}

// Sobres ya paginados, que es como los consumen las páginas.
export type ListadoDeUsuarios = RespuestaPaginada<UsuarioEnListado>
export type ListadoDeReportes = RespuestaPaginada<ReporteEnListado>
export type ListadoDeEventos = RespuestaPaginada<EventoDeRiesgo>
export type ListadoDeBitacora = RespuestaPaginada<EntradaDeBitacora>
