import uuid
from datetime import date, datetime
from typing import Any, Generic, Literal, TypeVar

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.schemas.auth import validar_correo, validar_correo_institucional, validar_nombre_visible

T = TypeVar("T")


class PaginatedResponse(BaseModel, Generic[T]):
    """Standard envelope for admin list endpoints (D-07)."""

    items: list[T]
    total: int
    page: int
    page_size: int


class UserAdminListItem(BaseModel):
    """Row used in #28 Users table. Email is masked (D-04)."""

    id: uuid.UUID
    email_masked: str
    display_name: str
    role: str
    created_at: datetime
    last_session_at: datetime | None = None
    consent_status: str
    total_sessions: int = 0
    disabled_at: datetime | None = None
    cohort: str | None = None

    model_config = ConfigDict(from_attributes=True)


class SetCohortRequest(BaseModel):
    """Payload for PATCH /admin/users/:id/cohort. None clears the cohort."""

    cohort: str | None = Field(default=None, max_length=64)


class BulkCohortRequest(BaseModel):
    """Payload for PATCH /admin/users/cohort/bulk.

    `cohort=None` clears the cohort for every listed user. `user_ids` must be
    non-empty. Backend silently skips admins (the UI does too) and reports
    them in `skipped_admin`.
    """

    user_ids: list[uuid.UUID] = Field(min_length=1, max_length=500)
    cohort: str | None = Field(default=None, max_length=64)


class BulkCohortResponse(BaseModel):
    """Summary returned by the bulk cohort endpoint."""

    updated: int
    unchanged: int
    not_found: list[uuid.UUID] = []
    skipped_admin: list[uuid.UUID] = []


class UserAdminDetail(BaseModel):
    """Full detail for #29 User detail page."""

    # Identity
    id: uuid.UUID
    email_masked: str
    # Correo sin enmascarar. El enmascarado no le sirve a quien tiene que
    # *contactar* al estudiante tras un evento de riesgo, que es el punto
    # entero del rol clínico. `email_masked` se conserva —el administrador
    # técnico sigue viendo solo eso (D-04)— y este campo únicamente se
    # rellena para el revisor clínico; para cualquier otro rol queda en
    # `None`.
    email: str | None = None
    display_name: str
    role: str
    created_at: datetime
    disabled_at: datetime | None = None
    disabled_reason: str | None = None
    cohort: str | None = None

    # Consent
    consent_status: str
    consent_version: str | None = None
    # `consent_scope` was missing from the response shape until
    # 2026-05-23: the frontend at UserDetail.tsx already read it (via
    # `formatScope(user.consent.scope)`) but the field never arrived,
    # so the "Alcance" cell always rendered "—" even when the user
    # had a clear scope choice in BD.
    consent_scope: str | None = None
    consent_accepted_at: datetime | None = None
    consent_revoked_at: datetime | None = None

    # Preferences flags (no content) — admin sees flags only
    save_history: bool | None = None
    tts_enabled: bool | None = None
    asr_enabled: bool | None = None
    voice: str | None = None
    notifications_email: bool | None = None

    # Statistics
    total_sessions: int = 0
    total_messages: int = 0
    last_session_at: datetime | None = None
    total_reports_filed: int = 0
    # Cuántos eventos de riesgo tiene esa persona. Admite `None`, y `None`
    # es lo que recibe todo rol que no sea `clinical_reviewer`: el recuento
    # viaja atado a la identidad, no al panel (D-29). Se devuelve nulo y no
    # 0 a propósito —un 0 se lee como «no tiene ninguno», y lo cierto es
    # que quien pregunta no puede saberlo—. El motivo, en `get_user_detail`.
    total_safety_events: int | None = None

    model_config = ConfigDict(from_attributes=True)


class ReportNoteEntry(BaseModel):
    """One audited entry parsed from `message_reports.details`.

    The `details` column stores newline-separated entries in the format
    `[ISO_timestamp] <new_status>: <notes>` (see message_report_repository).
    We parse it back into structured rows for the admin UI's note history.
    """

    at: datetime | None = None
    status: str | None = None
    notes: str | None = None

    model_config = ConfigDict(from_attributes=True)


class ReportAdminItem(BaseModel):
    """Row used in #26 Reports table. Never includes message content (D-03)."""

    id: uuid.UUID
    message_id: uuid.UUID
    # Full reporter UUID — needed so the admin UI can deep-link to
    # /admin/users/<id> (justified: an admin already has access to user
    # detail pages, this just removes a redundant lookup). The truncated
    # form below is kept so the table cell can keep its anonymized look.
    reporter_id: uuid.UUID
    reporter_id_truncated: str
    reason: str
    severity: int | None = None
    status: str
    created_at: datetime
    triaged_at: datetime | None = None
    # Original free-text context entered by the reporting student at filing
    # time. Comes from `message_reports.details` BEFORE any admin transition
    # appends notes. Surfaced separately from `notes_history` so the admin
    # UI does not mis-attribute the student's words as an admin note.
    reporter_context: str | None = None
    # Chronological notes added by admins on each status transition.
    notes_history: list[ReportNoteEntry] = []

    model_config = ConfigDict(from_attributes=True)


class SafetyEventStudent(BaseModel):
    """Identidad del estudiante detrás de un evento de seguridad.

    Bloque separado (y no campos sueltos en el item) porque su presencia
    entera depende del rol de quien pregunta: solo el revisor clínico lo
    recibe, y cada entrega queda auditada como `view_student_identity`.
    """

    status: Literal["available", "deleted"]
    user_id: uuid.UUID | None = None
    display_name: str | None = None
    email: str | None = None
    cohort: str | None = None


class SafetyEventNote(BaseModel):
    """Una entrada del historial de revisiones (vive en payload.admin_notes).

    Los nombres reproducen tal cual las claves que escribe
    `SafetyEventRepository.update_status`: `at` / `status` / `note` — en
    singular la última, que es justamente el desajuste `note`/`notes` por el
    que el historial nunca llegó a pintarse en el panel. Todo es opcional
    porque las entradas ya escritas en producción no tienen `by_role`: se
    añade con el rol clínico y los registros anteriores se quedan sin él.
    """

    at: str | None = None
    status: str | None = None
    note: str | None = None
    by_role: str | None = None
    # La nota existe y su texto no viaja a quien mira: es de revisión clínica y
    # quien mira es el administrador (cambio `eventos-sin-llaves`, 2026-10-13).
    # Campo propio, porque `note: None` a secas ya significaba otra cosa en el
    # panel: «se cambió el estado sin dejar nota».
    note_hidden: bool = False
    # Cuándo se retiró el texto de la nota: a los 180 días o al borrarse la
    # cuenta del estudiante (SEG-09b, 2026-10-17). Por lo mismo que
    # `note_hidden`, un campo propio. El administrador no lo recibe en las
    # notas clínicas: le diría qué eventos eran de una cuenta borrada.
    note_purged_at: str | None = None


class SafetyEventAdminItem(BaseModel):
    """Row used in #25 Safety events table. session_id is truncated, payload excludes content (D-03).

    `student` llega en `None` para el administrador técnico POR DISEÑO
    (decisión del PO, 2026-09-13): la identidad solo se expone al rol
    clínico, que es quien tiene que contactar o derivar. Un `None` aquí no
    es un fallo de carga ni un dato que falte en BD.

    Cuando sí viene, `status="deleted"` significa que la cuenta ya no
    existe: `safety_events.user_id` es `SET NULL` al eliminarla (D-14), así
    que el evento sobrevive sin dueño — se conserva la señal de riesgo para
    métricas, pero ya no hay a quién contactar.

    Desde el 2026-10-13 (cambio `eventos-sin-llaves`) hay DOS vistas del mismo
    evento, y no solo un campo de diferencia. Al administrador le llega el día
    (`created_on`) y no la hora (`created_at` en `None`), el `payload` reducido
    a una lista de claves permitidas, las notas del revisor sin su texto y,
    en los eventos que nacen de un reporte, ninguna conversación
    (`session_id_truncated` en `None`). Todo eso son llaves con las que el
    evento se unía a lo que el administrador ve con nombre en otras pantallas.
    Las arma `services/admin/safety_events_service.py`.
    """

    id: uuid.UUID
    event_type: str
    session_id_truncated: str | None = None
    severity: int | None = None
    status: str
    # La hora exacta, solo en la vista clínica. `None` y no una medianoche
    # inventada: una hora falsa se acaba pintando, ordenando o restando.
    created_at: datetime | None = None
    # El día en Bogotá. En las dos vistas.
    created_on: date | None = None
    payload: dict | None = None
    # El frontend ya pintaba este historial; el backend nunca lo enviaba,
    # así que el trabajo del revisor solo se veía como JSON crudo dentro
    # de `payload`.
    notes_history: list[SafetyEventNote] = Field(default_factory=list)
    student: SafetyEventStudent | None = None

    model_config = ConfigDict(from_attributes=True)


class AuditLogItem(BaseModel):
    """Row used in #31 Audit logs table.

    Evolucion 007: `admin_id`/`admin_email_masked` renamed to `actor_id`/
    `actor_email_masked` and `actor_role` exposed so the admin panel can
    distinguish admin actions from student-originated ones (register,
    consent, delete, etc.) and the rare `system` events (failed logins,
    cronjobs).
    """

    id: uuid.UUID
    actor_id: uuid.UUID | None = None
    actor_role: str
    actor_email_masked: str | None = None
    action: str
    target_type: str | None = None
    target_id: str | None = None
    # R-1 (2026-09-22): la fila tiene destino, pero no se enseña. Es la ficha
    # de un estudiante abierta por la revisión clínica (D-29); `target_id`
    # llega entonces en `None`. Ver `bitacora_para_el_administrador`.
    target_hidden: bool = False
    details: dict | None = None
    ip: str | None = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class ChangeUserEmailRequest(BaseModel):
    """Payload para PATCH /admin/users/:id/email. Motivo obligatorio (auditado).

    El correo nuevo tiene que ser del dominio institucional, con el mismo
    validador que el registro (decisión 17b del PO, 2026-10-13; cambio
    `alcances-del-admin`). Desde el 2026-09-19 se admitía cualquier dominio,
    con un aviso en pantalla, y con eso el administrador podía mover la cuenta
    de un estudiante a un buzón suyo y entrar con «¿Olvidaste tu contraseña?».
    El validador trae además el formato de la parte local y los topes de RFC
    5321, que cubren un defecto real: en el QA del 2026-09-14 entró una cuenta
    con ~1.000 caracteres antes de la arroba.

    El motivo sigue el contrato de `DisableUserRequest` y
    `ChangeUserRoleRequest`: mínimo 10 caracteres. Cambiar el correo de
    alguien es cambiar su forma de entrar al sistema; la bitácora tiene que
    poder responder por qué se hizo.
    """

    email: str
    reason: str = Field(min_length=10, max_length=500)

    @field_validator("email")
    @classmethod
    def _institucional(cls, v: str) -> str:
        return validar_correo_institucional(v)


class DisableUserRequest(BaseModel):
    """Payload for PATCH /admin/users/:id/disable. Reason mandatory (audited)."""

    reason: str = Field(min_length=10)


class ChangeUserRoleRequest(BaseModel):
    """Payload para PATCH /admin/users/:id/role. Motivo obligatorio (auditado).

    `role` excluye 'admin' a propósito: crear administradores desde el panel
    ampliaría la superficie de escalada de privilegios sin que el piloto lo
    necesite — las cuentas admin se siguen provisionando fuera de banda.
    El motivo sigue el mismo contrato que `DisableUserRequest`, y por la
    misma razón: la acción queda en `audit_logs` y un motivo vacío deja el
    registro sin valor explicativo cuando alguien lo audite meses después.
    """

    role: Literal["student", "clinical_reviewer"]
    reason: str = Field(min_length=10, max_length=500)


class CreateClinicalReviewerRequest(BaseModel):
    """Payload para POST /admin/users/clinical-reviewers (decisión 36, 2026-10-17).

    Da de alta a la persona de revisión clínica sin que tenga que registrarse:
    el registro solo admite el dominio institucional de los estudiantes, y el
    correo de Bienestar puede ser de otro. Por eso el correo admite cualquier
    dominio, con el formato y los topes del registro (`validar_correo`). El
    nombre sigue las reglas del nombre visible, y el motivo, el contrato de
    `ChangeUserRoleRequest`: la acción es la misma, conceder el rol.
    """

    email: str
    display_name: str
    reason: str = Field(min_length=10, max_length=500)

    @field_validator("email")
    @classmethod
    def _formato_y_tamano(cls, v: str) -> str:
        return validar_correo(v)

    @field_validator("display_name")
    @classmethod
    def _nombre(cls, v: str) -> str:
        return validar_nombre_visible(v)


class CreateClinicalReviewerResponse(BaseModel):
    """Respuesta del alta. Sin la ficha: el panel la abre con `?user=<id>`.

    `invitation_sent` dice si salió el correo con el enlace para elegir la
    contraseña. Si no salió, la cuenta existe igual y la persona puede usar
    «¿Olvidaste tu contraseña?».
    """

    id: uuid.UUID
    invitation_sent: bool


class BulkUserActionRequest(BaseModel):
    """Payload for POST /admin/users/bulk-action.

    Drives the three bulk lifecycle operations from the admin Users table:
    `disable`, `enable`, and `delete`. The service layer enforces additional
    invariants (admin protection, must-be-disabled-before-delete) and reports
    skips back via :class:`BulkUserActionResponse`; this schema just enforces
    the surface contract (size bounds + reason requirement when disabling).
    """

    user_ids: list[uuid.UUID] = Field(min_length=1, max_length=500)
    action: Literal["disable", "enable", "delete"]
    reason: str | None = Field(default=None, min_length=10, max_length=500)

    @model_validator(mode="after")
    def _require_reason_for_disable(self) -> "BulkUserActionRequest":
        # `disable` is audited per-target with the supplied reason; allowing
        # an empty reason here would let an admin bypass the same constraint
        # the single-user `/disable` endpoint enforces (DisableUserRequest).
        if self.action == "disable" and (self.reason is None or not self.reason.strip()):
            raise ValueError("reason es requerido para action='disable' (min 10 caracteres)")
        return self


class BulkUserActionResponse(BaseModel):
    """Summary returned by POST /admin/users/bulk-action.

    `applied` counts users that effectively received the action; the three
    `skipped_*` lists give the UI enough context to render a per-row reason
    for non-application. `skipped_must_disable_first` is only populated when
    `action='delete'` (it is empty otherwise).
    """

    action: Literal["disable", "enable", "delete"]
    applied: int
    skipped_admin: list[uuid.UUID] = []
    skipped_already_state: list[uuid.UUID] = []
    skipped_must_disable_first: list[uuid.UUID] = []
    not_found: list[uuid.UUID] = []


# Tope de una nota de revisión (SEG-09a, decisión del PO del 2026-09-26). Las
# notas se acumulan en la fila del evento o del reporte y no tenían límite: una
# petición hecha a mano podía hacerla crecer sin fin. 2 000 caracteres son
# varias veces una nota profesional larga. El panel pone el mismo tope en el
# campo (`NOTA_DE_REVISION_MAX` en `frontend/src/constants/notasDeRevision.ts`).
REVIEW_NOTE_MAX_LENGTH = 2000


class ReportStatusUpdate(BaseModel):
    """Payload for PATCH /admin/reports/:id. Enforced transitions in service layer."""

    status: Literal["triaged", "resolved", "dismissed"]
    notes: str | None = Field(default=None, max_length=REVIEW_NOTE_MAX_LENGTH)


class SafetyEventStatusUpdate(BaseModel):
    """Payload for PATCH /admin/safety-events/:id. Enforced transitions in service layer."""

    status: Literal["reviewed", "resolved"]
    notes: str | None = Field(default=None, max_length=REVIEW_NOTE_MAX_LENGTH)


# --- Capability 5: admin-config-audit ---


class SystemConfigItem(BaseModel):
    """Row used in #30 Admin Config page. Value is opaque JSON shape per key."""

    key: str
    value: Any
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class ConfigUpdateRequest(BaseModel):
    """Payload for PATCH /admin/config/:key. Shape validated server-side per key."""

    value: Any


class ConsentVersionCreate(BaseModel):
    """Payload for POST /admin/consent-versions. New row starts as `draft`.

    `body` mantiene su suelo de 10 caracteres a propósito, muy por debajo de
    los 500 que exige publicar. El borrador es donde se redacta: subirle el
    mínimo impediría guardar un documento a medio escribir y empujaría a
    redactarlo fuera de la herramienta, que es justo como se acaba pegando
    un texto sin revisar. Lo que se bloquea es publicar, no guardar — ver
    `config_service.MIN_CONSENT_BODY_CHARS` y la guarda de marcadores sin
    rellenar (`_PLACEHOLDER_RE`), que viven las dos en
    `publish_consent_version`.
    """

    version: str = Field(min_length=1)
    title: str = Field(min_length=1)
    body: str = Field(min_length=10)


class ConsentVersionItem(BaseModel):
    id: uuid.UUID
    version: str
    title: str
    body: str
    status: str
    published_at: datetime | None = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class LLMLastTestInfo(BaseModel):
    """Snapshot of the most recent LLM connectivity test.

    Persisted as `system_config.llm_last_test` JSON so the panel can
    show last-test info across page reloads / backend restarts.
    `at` is an ISO-8601 string at the wire boundary (Pydantic
    serializes UTC datetime that way).

    `model` is included (F4 fix) so the panel can detect the
    "stale chip after .env swap" case: admin tests model X, edits
    `.env` to switch to model Y, restarts; without the field the
    chip "Última prueba: OK" would falsely imply Y was validated.
    The frontend compares this field against `LLMInfoResponse.model`
    and surfaces a warning when they differ.
    """

    at: datetime
    ok: bool
    latency_ms: int
    model: str | None = None
    error: str | None = None


class LLMTestResponse(BaseModel):
    """Response for POST /admin/config/llm/test (and its old path, /gemini/test).

    F8: includes `last_test` so the frontend can refresh the chip
    without a second GET /admin/llm-info roundtrip. The persisted
    snapshot is built server-side and mirrored in this field so the
    UI stays in sync with what's in BD.
    """

    ok: bool
    latency_ms: int
    # El del adaptador probado (T-1, 2026-09-26). Nulo solo si ni siquiera se
    # pudo construir el adaptador: entonces no hay modelo al que atribuirle
    # el fallo, y un nombre sacado del entorno sería plausible y falso.
    model: str | None = None
    error: str | None = None
    last_test: LLMLastTestInfo | None = None


class ServiceCheck(BaseModel):
    """One service in the /admin/services-health snapshot.

    `status` is constrained to keep the frontend's switch logic simple:
      - "ok"     — service is healthy.
      - "fail"   — service is misconfigured / unreachable / wrong version.
      - "warn"   — service works but with caveats (e.g. fallback model).
      - "na"     — informational row only, no checkable state (uptime,
                   version strings, etc.).
    """

    label: str
    status: str  # "ok" | "fail" | "warn" | "na"
    value: str  # display string for the value column
    detail: str | None = None  # tooltip / secondary line


class ServicesHealthResponse(BaseModel):
    """Aggregate response for GET /admin/services-health.

    Replaces the previous frontend-only mock that hardcoded "Configurado"
    for TTS/ASR even when the binary / model was missing. Now the
    backend introspects each service and reports the real state.
    """

    checked_at: datetime
    services: list[ServiceCheck]


class LLMEngineInfo(BaseModel):
    """Una ficha de motor declarada (`services/llm/motores.py`), para el panel.

    Los campos `*_env` dicen de qué variable de entorno sale cada valor, o van
    nulos si la ficha lo escribe tal cual. Cambiar una variable exige reiniciar;
    cambiar una ficha, desplegar. Ninguna se edita desde el panel (adicional 2).
    """

    id: str
    name: str
    description: str
    active: bool
    adapter: str
    adapter_label: str
    # Nulo con el SDK de Gemini, que no habla HTTP con una dirección propia.
    base_url: str | None = None
    base_url_env: str | None = None
    model: str
    model_env: str | None = None
    # Las variables de la clave, en orden (vale la primera con valor), y la que
    # la da ahora. La clave, enmascarada como en el motor activo.
    api_key_env: list[str]
    api_key_source: str | None = None
    api_key_masked: str
    api_key_configured: bool
    timeout_ms: int
    timeout_env: str | None = None
    cold_start_deadline_s: int | None = None
    max_tokens: int | None = None
    title_max_tokens: int | None = None
    context_window: int | None = None
    context_margin: int | None = None
    input_budget: int | None = None
    # Lo que se añade a cada petición para que no razone en oculto.
    reasoning_off: dict[str, Any] | None = None
    fixed_prompt: bool
    system_prompt: str
    health_url: str | None = None
    banned_families: list[str]
    banned_companies: list[str]
    warning_on_select: str | None = None
    # La variable que le falta en este servidor para responder (hoy, la
    # dirección: `LLM_BASE_URL`). Nulo si nada. Sin configurar no se elige.
    missing: str | None = None


class LLMInfoResponse(BaseModel):
    """Las fichas declaradas y la del motor activo (/admin/config #04).

    Los campos de arriba son los del motor activo, que decide
    `system_config.llm_provider_active` y el panel cambia sin reiniciar. Salen
    todos de UNA ficha, la del activo: hasta el 2026-10-17 el modelo salía de
    ella y la dirección, el tiempo y la clave de `LLM_PROVIDER`, y el panel
    mezclaba la dirección de Modal con el modelo de Gemini (ARQ3-02). `engines`
    trae todas las fichas, en el orden en que se declaran. `last_test` lo
    actualiza `POST /admin/config/llm/test` y se guarda en `system_config`, así
    que sobrevive a los reinicios.
    """

    # El id de la ficha activa.
    provider: str
    # Nulo con el SDK de Gemini.
    base_url: str | None = None
    model: str
    # Masked form: "●●●●●●a8f7" if configured, "(no configurada)" if empty.
    # The raw key is NEVER returned over the wire — even to admins —
    # to avoid leaking it via browser history, screen-sharing during
    # demos, or HAR exports for debugging.
    api_key_masked: str
    api_key_configured: bool
    timeout_ms: int
    last_test: LLMLastTestInfo | None = None
    engines: list[LLMEngineInfo] = []


# --- Fase 5: importación de los instrumentos del estudio ---


class StudyImportRowResult(BaseModel):
    """Veredicto de UNA fila del archivo, en el orden en que venía.

    `line` es el número de línea física del archivo **contando la
    cabecera**, no el índice de la fila: quien corrige el CSV lo abre en
    una hoja de cálculo, donde la cabecera es la línea 1 y el primer dato
    la 2. Devolver un índice de fila obligaría a sumar uno a mano en cada
    corrección.

    `reason` va siempre en español y dice qué arreglar. Cuando una fila
    falla por varios motivos se devuelven todos unidos por «; » — quien
    importa quiere ver los ocho problemas de una vez, no descubrirlos de
    uno en uno subiendo el archivo ocho veces.
    """

    line: int
    status: Literal["create", "update", "rejected"]
    reason: str | None = None
    # Los valores tal y como venían en el archivo (sin normalizar), para
    # que la pantalla pueda enseñar la fila junto al motivo del rechazo.
    raw: dict[str, str]


class StudyImportReport(BaseModel):
    """Informe de una importación, idéntico en previsualización y en firme.

    Los contadores conservan el nombre `will_*` en los dos modos a
    propósito: el frontend sube el archivo dos veces (una con
    `dry_run=true` para previsualizar y otra con `dry_run=false` para
    confirmar) y así programa contra UN solo tipo. Con `dry_run=false`
    léase «creadas» y «actualizadas» — son las que de verdad se
    escribieron.
    """

    kind: Literal["surveys", "empathy"]
    dry_run: bool
    total_rows: int
    will_create: int
    will_update: int
    rejected: int
    rows: list[StudyImportRowResult]
