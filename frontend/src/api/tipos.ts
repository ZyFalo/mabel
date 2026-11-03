/**
 * Los tipos de la API, con nombre propio (cambio `contratos-en-las-fronteras`, D10).
 *
 * Todos salen del contrato que publica el servidor (`generado/openapi.json`, que
 * escribe `python -m scripts.exportar_openapi` desde `backend/`), convertido en tipos por
 * `npm run api:tipos` (`generado/esquema.d.ts`). Son solo tipos: nada de esto llega al
 * bundle. El resto del cliente importa de aquí y no toca `components['schemas'][…]`:
 * si el servidor renombra, quita o cambia de tipo un campo, `tsc` cae donde se use, y
 * un valor nuevo de un vocabulario cerrado rompe el mapa de etiquetas que no lo nombre.
 */
import type { components } from './generado/esquema'

type Esquemas = components['schemas']

// --- Los vocabularios cerrados (`backend/app/schemas/vocabularios.py`) ---

/** El rol de una cuenta: `student`, `admin` o `clinical_reviewer`. */
export type Rol = Esquemas['UserResponse']['role']
/** Quién escribió una fila de la bitácora: los roles más `system`. */
export type RolDeActor = Esquemas['AuditLogItem']['actor_role']
/** El estado de un evento de seguridad. */
export type EstadoDeEvento = Esquemas['SafetyEventAdminItem']['status']
/** El estado de un reporte. */
export type EstadoDeReporte = Esquemas['ReportAdminItem']['status']
/** El motivo de un reporte. */
export type MotivoDeReporte = Esquemas['ReportAdminItem']['reason']
/** El estado del consentimiento de una cuenta. */
export type EstadoDeConsentimiento = Esquemas['UserAdminListItem']['consent_status']
/** El estado del modelo según `/llm/health`. */
export type EstadoDelModelo = Esquemas['SaludDelModelo']['status']

// --- Respuestas ---

export type UsuarioDeLaSesion = Esquemas['UserResponse']
export type UsuarioEnListado = Esquemas['UserAdminListItem']
export type ListadoDeUsuarios = Esquemas['PaginatedResponse_UserAdminListItem_']
export type FichaDeUsuario = Esquemas['UserAdminDetail']
export type ResumenDelPanel = Esquemas['ResumenDelPanel']
/** Uno de los cinco últimos eventos de seguridad del Resumen: sin hora, solo el día en Bogotá. */
export type EventoRecienteDelResumen = Esquemas['EventoReciente']
export type MetricasDeUso = Esquemas['MetricasDeUso']
export type MetricasDeBienestar = Esquemas['MetricasDeBienestar']
export type MetricasTecnicas = Esquemas['MetricasTecnicas']
export type MetricasDeSeguridad = Esquemas['MetricasDeSeguridad']
export type SaludDelModelo = Esquemas['SaludDelModelo']

// --- El estudiante: conversaciones, reportes, cuenta y consentimiento ---

export type SesionEnLista = Esquemas['SessionResponse']
export type SesionCreada = Esquemas['CreateSessionResponse']
export type SesionConDetalle = Esquemas['SessionDetailResponse']
export type DatosDeSesionNueva = Esquemas['CreateSessionRequest']
export type CheckinDeSesion = Esquemas['CheckinPayload']
/** Lo que se puede enfocar en un check-in: los valores que el servidor admite en `focus`. */
export type EnfoqueDelCheckin = Extract<
  NonNullable<Esquemas['CheckinPayload']['focus']>,
  readonly unknown[]
>[number]
export type MensajeGuardado = Esquemas['MessageResponse']
export type ValoracionDeSesion = Esquemas['SessionRatingResponse']
export type DatosDeReporte = Esquemas['CreateReportRequest']
export type ReporteCreado = Esquemas['ReportResponse']
export type ComprobacionDeReporte = Esquemas['ReportCheckResponse']

export type SesionIniciada = Esquemas['LoginResponse']
export type DatosDeInicioDeSesion = Esquemas['LoginRequest']
export type DatosDeRegistro = Esquemas['RegisterRequest']
export type ComprobacionDelEnlace = Esquemas['TokenValidationResponse']
export type ContrasenaCambiada = Esquemas['ChangePasswordResponse']

export type VersionDelConsentimiento = Esquemas['ConsentVersionResponse']
/** Lo que dice `GET /users/me/consent-status`: el estado, la versión, el alcance y qué pasa al apagar el historial. */
export type SituacionDelConsentimiento = Esquemas['ConsentStatusResponse']
export type AlcanceDelConsentimiento = Esquemas['ScopeEnum']

export type Preferencias = Esquemas['PreferencesResponse']
export type CambioDePreferencias = Esquemas['UpdatePreferencesRequest']

export type HistorialApagado = Esquemas['HistoryToggleOffResponse']
export type MensajesBorrados = Esquemas['DeleteHistoryResponse']

export type ConfiguracionDelSos = Esquemas['SosConfigResponse']
export type InstitucionPublica = Esquemas['InstitucionPublicaResponse']

// --- El panel: cuentas ---

export type DatosDeAccionEnLote = Esquemas['BulkUserActionRequest']
export type AccionEnLote = Esquemas['BulkUserActionRequest']['action']
export type ResultadoDeAccionEnLote = Esquemas['BulkUserActionResponse']
export type ResultadoDeGrupoEnLote = Esquemas['BulkCohortResponse']
export type DatosDeAltaDeRevision = Esquemas['CreateClinicalReviewerRequest']
export type AltaDeRevision = Esquemas['CreateClinicalReviewerResponse']
/** Los roles que el panel puede dar: el estudiante y la revisión clínica. */
export type RolAsignable = Esquemas['ChangeUserRoleRequest']['role']

// --- El panel: reportes, eventos de seguridad y bitácora ---

export type ReporteDelPanel = Esquemas['ReportAdminItem']
export type ListadoDeReportes = Esquemas['PaginatedResponse_ReportAdminItem_']
export type NotaDeReporte = Esquemas['ReportNoteEntry']
/** Los estados a los que se puede pasar un reporte desde el panel. */
export type EstadoAlQuePasaUnReporte = Esquemas['ReportStatusUpdate']['status']
export type EventoDelPanel = Esquemas['SafetyEventAdminItem']
export type ListadoDeEventos = Esquemas['PaginatedResponse_SafetyEventAdminItem_']
export type NotaDeEvento = Esquemas['SafetyEventNote']
export type EstudianteDelEvento = Esquemas['SafetyEventStudent']
/** Los estados a los que se puede pasar un evento desde el panel. */
export type EstadoAlQuePasaUnEvento = Esquemas['SafetyEventStatusUpdate']['status']
export type FilaDeBitacora = Esquemas['AuditLogItem']
export type ListadoDeBitacora = Esquemas['PaginatedResponse_AuditLogItem_']

// --- El panel: configuración y estado del sistema ---

/** Una clave de `system_config` con su valor: la forma del valor depende de la clave. */
export type ElementoDeConfiguracion = Esquemas['SystemConfigItem']
export type VersionDeConsentimiento = Esquemas['ConsentVersionItem']
export type DatosDeBorradorDeConsentimiento = Esquemas['ConsentVersionCreate']
export type EstadoDelSistema = Esquemas['ServicesHealthResponse']
export type ComprobacionDelSistema = Esquemas['ServiceCheck']
/** Lo que `GET /admin/llm-info` dice del modelo: el activo, la última prueba y las fichas declaradas. */
export type InfoDelModelo = Esquemas['LLMInfoResponse']
export type FichaDelMotor = Esquemas['LLMEngineInfo']
export type UltimaPruebaDelModelo = Esquemas['LLMLastTestInfo']
export type ResultadoDeLaPrueba = Esquemas['LLMTestResponse']

// --- Los eventos del stream del chat (`backend/app/schemas/chat.py`) ---

export type EventoDeFirma = Esquemas['FirmaEvent']
export type EventoDeRiesgo = Esquemas['RiskEvent']
export type EventoDeTexto = Esquemas['TokenEvent']
export type EventoDeError = Esquemas['ErrorEvent']
export type EventoDeCierre = Esquemas['DoneEvent']
