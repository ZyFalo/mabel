/**
 * Los tipos del panel que SÍ se comparten.
 *
 * QUÉ CUBRE HOY, dicho sin adornos: el listado de cuentas, y nada más. Este
 * archivo nació con quince tipos, aspirando a ser la fuente única para las
 * ocho páginas, y solo llegó a usarlo `Users.tsx`. Un review lo señaló el
 * 2026-09-21: quince tipos, dos usados, y las otras tres páginas migradas
 * conservando sus interfaces locales. Es decir, no había eliminado una copia:
 * había añadido una tercera, y `tsc` jamás detectaría que divergen.
 *
 * Por qué NO se completó la adopción, que es lo que parecería obvio: las
 * interfaces de Reportes, Eventos y Bitácora no son copias tontas. Tipan
 * `reason`, `status`, `actor_role` y `action` con uniones cerradas propias
 * —`ReportStatus`, `AuditAction`— que este archivo no tiene, porque se
 * escribió mirando `schemas/admin.py`, donde el backend los emite como `str`.
 * Adoptarlas aquí tal cual PERDERÍA información de tipo en esas tres páginas.
 * Unificarlas de verdad exige decidir dónde vive cada vocabulario, y eso es
 * un trabajo aparte, no un efecto colateral de esta migración.
 *
 * Así que el archivo se recortó a lo que de verdad se usa. Lo que no tiene
 * consumidor no está: un tipo que nadie comprueba no es una fuente de
 * verdad, es una segunda opinión que nadie contrasta.
 *
 * La divergencia que este archivo SÍ corrige, y que motivó escribirlo:
 * `Users.tsx` declaraba `display_name` anulable frente al `str` NO anulable
 * que emite el backend, lo que obligaba a comprobaciones que nunca se
 * cumplen. (Las otras dos que encontré están en `Dashboard.tsx`, que no
 * pasó por esta migración: un `event_type?` y `type?` donde el backend solo
 * emite el primero, y una severidad `string | number | null` frente a
 * `int | None`. Había una tercera, dos formas heredadas de `mood_distribution`,
 * que se fue con la gráfica el 2026-10-17: el panel ya no lee el check-in.)
 *
 * Regla para mantener esto: si el backend no lo emite, aquí no está. Una
 * unión «por si acaso» no es defensiva, es una forma de no saber qué llega.
 *
 * Las fechas viajan como texto ISO y aquí son `string`, no `Date`: nadie las
 * convierte, se formatean con `utils/formatoDeFechas`.
 */

/** El sobre de los listados. `PaginatedResponse` en `schemas/admin.py:12`. */
export interface RespuestaPaginada<T> {
  items: T[]
  total: number
  page: number
  page_size: number
}

/** Fila del listado de cuentas. `UserAdminListItem` en `schemas/admin.py:21`. */
export interface UsuarioEnListado {
  id: string
  email_masked: string
  /** NO anulable en el backend, por mucho que `Users.tsx` dijera lo contrario. */
  display_name: string
  role: string
  created_at: string
  last_session_at: string | null
  consent_status: string
  total_sessions: number
  disabled_at: string | null
  cohort: string | null
}

/** El sobre ya paginado, que es como lo consume la página. */
export type ListadoDeUsuarios = RespuestaPaginada<UsuarioEnListado>
