import uuid
from typing import Literal

from sqlalchemy import and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.audit_log import AuditLog
from app.repositories.audit_log_repository import AuditLogRepository

# Allowed actions across all actor roles.
# Validation of (actor_role + action) coherence is intentionally NOT enforced
# at the application layer: the CHECK constraint on `audit_logs.actor_role`
# in PostgreSQL is the single source of truth for legal role values, and the
# action vocabulary is shared so cross-role evolutions (e.g. a future
# 'system' cronjob that runs 'export_data') don't require code changes here.
#
# Evolucion 007: extended from admin-only to include student-originated
# actions (register, login, account delete, consent grant/revoke, password
# reset flow) and a reserved 'system' bucket for non-user-driven actions
# (failed login attempts, future cronjobs).
ALLOWED_ACTIONS = frozenset(
    {
        # --- admin ---
        "login",
        "view_user",
        "disable_user",
        "enable_user",
        "delete_user",
        "update_cohort",
        "change_config",
        "review_report",
        "review_safety_event",
        "export_data",
        # --- student ---
        "user_register",
        "user_login",
        "user_login_failed",
        "user_delete",
        "consent_granted",
        "consent_revoked",
        "password_reset_requested",
        "password_reset_completed",
        "password_changed",  # PUT /auth/change-password (DR-fix Ley 1581 art. 25, 2026-05-24)
        # PATCH /users/me — el estudiante cambia su nombre visible. Se
        # audita porque es un dato personal y la Ley 1581 art. 8.c le
        # reconoce el derecho a rectificarlo: la bitácora es la prueba de
        # que la rectificación ocurrió y cuándo.
        "profile_updated",
        # --- student: control de datos (mig 012, 2026-05-23) ---
        # Documentado en docs/DATA_RETENTION_POLICY.md.
        "history_toggle_off",
        "history_toggle_on",
        "session_hidden",
        "session_deleted_hard",
        "user_messages_hard_delete",
        # --- student: rating de corazones (mig 011, 2026-05-23) ---
        # Trazabilidad investigativa: el rating es metrica
        # research-relevant; auditoria permite responder "quien
        # cambio su calificacion y cuando" sin tocar la tabla
        # session_ratings que solo guarda el valor final.
        "session_rated",
        # --- clinical_reviewer (fase 3, mig 014) ---
        # `view_student_identity` es LA accion que hace defendible exponer
        # la identidad del estudiante detras de un evento de seguridad: sin
        # este registro seria una fuga de datos de salud mental; con el, es
        # un acceso trazable (quien miro, que evento, cuando). Se registra
        # en cada consulta, no una vez por sesion.
        "view_student_identity",
        # --- admin: gestion del rol clinico ---
        # Conceder o retirar el acceso a identidades es en si mismo un
        # evento auditable: responde "quien le dio a esta persona permiso
        # para ver quien esta en crisis" sin depender de la memoria de
        # nadie.
        "grant_clinical_reviewer",
        "revoke_clinical_reviewer",
        # --- system: alta o ascenso de un administrador (2026-10-17) ---
        # Lo escribe `scripts/seed_admin.py` como `system` cuando crea la
        # cuenta de `ADMIN_EMAIL` o asciende a administradora una que ya
        # existía (decisión 17c del PO, cambio `alcances-del-admin`). Hasta
        # entonces solo quedaba el registro de arranque de Railway. El rol de
        # administrador no se da desde el panel (17d).
        "grant_admin",
        # --- admin: instrumentos del estudio (fase 5) ---
        # Los tres criterios de éxito de la tesis se alimentan de datos que
        # se recogen fuera de la aplicación y entran por archivo. Sin este
        # registro nadie podría responder «quién metió estas puntuaciones y
        # cuándo», que es exactamente la pregunta que un jurado hace sobre un
        # dato que no generó el sistema. Solo se escribe cuando la
        # importación se confirma (`dry_run=false`); la previsualización no
        # toca nada y no deja rastro.
        "study_import",
        # --- admin: limpieza de los datos de prueba (2026-10-18) ---
        # No la escribe el panel ni ningún Python: la escribe a mano el SQL que
        # ejecuta el PO justo antes del estudio
        # (`scripts/limpieza_de_datos_de_prueba.sql`, decisión 5), firmada por
        # su cuenta de administración. Es la única huella de que se borró lo del
        # periodo de pruebas, y de cuántas filas había en cada tabla.
        "limpieza_de_datos_de_prueba",
        # --- system ---
        # (reserved for future cronjobs / non-user-driven events)
    }
)


async def audit_log_action(
    db: AsyncSession,
    *,
    actor_id: uuid.UUID | None,
    actor_role: Literal["admin", "student", "system", "clinical_reviewer"],
    action: str,
    target_type: str | None = None,
    target_id: uuid.UUID | None = None,
    details: dict | None = None,
    ip: str | None = None,
) -> None:
    """Append an audit log row inside the caller's transaction.

    Per D-12 (atomicity), this utility does NOT commit. The caller is
    responsible for the surrounding commit, so the log is rolled back
    together with any failed action.

    Kwargs-only signature (after the `*`) forces every caller to be
    explicit about `actor_role`, which makes the audit feed honest about
    whether an action was driven by an admin, a student, or the system.
    There is intentionally NO default for `actor_role`: the previous
    `= "admin"` silently mislabeled new student/system call sites that
    forgot the kwarg (matched by the corresponding DROP DEFAULT in
    migration 008 and the missing `server_default` on the model).
    """
    repo = AuditLogRepository(db)
    await repo.create(
        actor_id=actor_id,
        actor_role=actor_role,
        action=action,
        target_type=target_type,
        target_id=target_id,
        details=details,
        ip=ip,
    )


# Las claves de `audit_logs.detail`, en tres listas (R-1 residual, D12 de
# `sesion-y-cabeceras`, 2026-10-17). Cada clave que el código escribe con
# `audit_log_action` va en EXACTAMENTE una, y lo vigila
# `tests/test_claves_de_la_bitacora.py`, que nombra la clave y su
# `archivo:línea` si aparece una sin clasificar. Hasta esa fecha solo existía
# la primera, mantenida a mano: cubría 5 de las 53 claves que se escribían, y
# una clave nueva con un dato personal sobrevivía al borrado sin que nada
# avisara. Clasificar una clave es una línea; decidir en cuál va es lo que
# importa:
#
#   - `_CLAVES_IDENTIFICADORAS`: dicen quién es el ACTOR, y se borran con su
#     cuenta (`anonimizar_bitacora`).
#   - `_CLAVES_SIN_DATOS_PERSONALES`: sin el actor, no dicen de quién son.
#   - `_CLAVES_DE_TEXTO_LIBRE`: lo que el personal escribe sobre otra persona.
#     Su actor es el personal, así que borrar la cuenta del estudiante no las
#     alcanza; su regla es la retención (D13): `notes` de `review_safety_event`
#     se retira a los 180 días (`scripts/redact_old_message_ids.py`).
#
# Una llamada cuyo `details` no es un literal está en `_LLAMADAS_REVISADAS`,
# más abajo, con las claves que puede escribir.

# Claves de `audit_logs.detail` que dicen QUIÉN, y que por tanto se borran
# cuando se elimina la cuenta de esa persona. De dónde sale cada una, leyendo
# los sitios que llaman a `audit_log_action`:
#
#   - `email`        → filas ANTERIORES al 2026-09-22 de `user_register`,
#                      `user_login_failed` y `password_reset_requested` (y de
#                      `user_delete` antes del 2026-09-17). Desde R-1 nada se
#                      escribe con el correo en claro, y
#                      `backend/scripts/enmascarar_correos_de_la_bitacora.sql`
#                      renombra las antiguas. Se queda en la lista por si se
#                      restaura una copia anterior a esa fecha: la limpieza ya
#                      no BUSCA filas por el correo (2026-10-17), pero sigue
#                      quitando esta clave de las que encuentra.
#   - `email_masked` → esas tres acciones desde el 2026-09-22. La inicial y el
#                      dominio siguen diciendo quién.
#   - `from`/`to`    → `profile_updated`: el nombre visible anterior y el
#                      nuevo. Se conserva `field`, que dice qué se rectificó
#                      sin decir a qué.
#   - `anterior`/`nuevo`, y sus `_masked` → las dos correcciones de dominio del
#                      2026-09-19 (D-24), que se insertaron a mano con la
#                      persona como actor: primero en claro y, tras
#                      `enmascarar_correos_de_la_bitacora.sql`, enmascarados.
#                      La rectificación de correo que hace un ADMINISTRADOR
#                      usa las mismas claves `_masked`, pero esa fila no la
#                      alcanza la limpieza —su actor es el administrador— y
#                      se conserva a propósito, como `delete_user`.
#   `from` y `to` son también el rango de fechas de la exportación de Métricas
#   (`metrics_router`). Esa fila es de un administrador, que no se borra desde
#   el panel, así que la lista no la toca nunca.
_CLAVES_IDENTIFICADORAS = (
    "email",
    "email_masked",
    "from",
    "to",
    "anterior",
    "nuevo",
    "anterior_masked",
    "nuevo_masked",
)

# Claves que, quitado el actor, no dicen de quién son. Se conservan al borrar
# la cuenta: son el «qué pasó».
_CLAVES_SIN_DATOS_PERSONALES = (
    # Estados y roles: valores de un vocabulario cerrado.
    "status",
    "previous_status",
    "new_status",
    "role",
    "previous_role",
    "scope",
    "behavior",
    "operation",
    "ok",
    # Recuentos.
    "count",
    "affected_sessions",
    "deleted_messages",
    "messages_deleted",
    "sessions_deleted",
    "rows",
    "total_rows",
    "created",
    "updated",
    "rejected",
    # Cuántas filas borró de cada tabla la limpieza de los datos de prueba
    # (`scripts/limpieza_de_datos_de_prueba.sql`): un número por tabla, de toda
    # la base, sin nadie detrás.
    "filas_borradas",
    # Filtros, formatos y marcas. `filters` guarda lo que se pidió; desde R-1
    # (2026-09-22) el de la bitácora guarda cuentas resueltas (`actor_ids`),
    # no lo tecleado.
    "filters",
    "format",
    "resource",
    "tab",
    "kind",
    "field",
    "remember_me",
    "bulk",
    "new_account",
    "source",
    "override",
    # Versiones y valores técnicos: el consentimiento, la configuración del
    # sistema (`key`, `old_value`, `new_value`, que también escribe a mano
    # `scripts/lineas_de_crisis_de_produccion.sql`) y la prueba del modelo.
    "version",
    "version_id",
    "title",
    "key",
    "old_value",
    "new_value",
    "model",
    "latency_ms",
    "error",
    # Lo que el estudiante valoró, y cuándo se deshabilitó una cuenta.
    "rating",
    "previous_rating",
    "was_disabled_at",
    # Referencias a filas, como `target_id`: los eventos y las personas que
    # vio la revisión clínica (`view_student_identity`). Son el rastro de
    # un privilegio y se conservan; el administrador no las ve
    # (`admin/bitacora_para_el_administrador.py`).
    "event_ids",
    "student_ids",
)

# Lo que escribe el personal sobre otra persona: no dice quién es el actor
# (es el personal) y puede nombrar a quien se refiere. `anonimizar_bitacora`
# no lo alcanza, porque la fila es del personal; lo gobierna la retención.
# `notes` de `review_safety_event` (SEG-09b, 2026-10-17) se retira a los 180
# días (`scripts/redact_old_message_ids.py`) y, si es de revisión clínica, al
# borrar la cuenta del estudiante (`services/notas_de_revision.py`). Las
# demás se quedan como rastro de quien actuó.
_CLAVES_DE_TEXTO_LIBRE = (
    "notes",
    "reason",
    "disabled_reason",
    "previous_reason",
    # El grupo de una cuenta, antes y después, y el grupo de un filtro.
    "old",
    "new",
    "cohort",
    # El nombre del archivo de una importación, que pone quien lo sube.
    "filename",
)

# Las llamadas cuyo `details` no es un literal, revisadas a mano, con las
# claves que pueden escribir. Se nombran por archivo y función, no por línea.
_LLAMADAS_REVISADAS: dict[str, frozenset[str]] = {
    # Las tres operaciones del consentimiento pasan `details` literal a este
    # ayudante, que es quien escribe.
    "app/services/consent_service.py::_audit_consent_change": frozenset({"scope", "version_id", "operation"}),
    # Un cambio de `system_config`: la clave, el valor anterior y el nuevo, y
    # `override` cuando se fuerza una clave bloqueada durante el estudio.
    "app/routers/admin/config_router.py::patch_admin_config": frozenset({"key", "old_value", "new_value", "override"}),
}


async def anonimizar_bitacora(db: AsyncSession, *, user_id: uuid.UUID) -> None:
    """Quita de `audit_logs` los datos personales de una cuenta que se borra.

    La llaman los dos caminos de borrado: el de la propia persona
    (`AccountService.delete_account`, desde el 2026-09-17) y el del panel
    (`AdminUsersService.delete_user` y el borrado masivo, desde el
    2026-09-22). Hasta esa fecha el panel no limpiaba nada: borrar una cuenta
    desde allí dejaba en la bitácora la IP, los nombres y el correo de quien
    se iba.

    Conserva `action`, `target_type`, `target_id` y las fechas —qué pasó y
    cuándo— y quita quién: las claves de `_CLAVES_IDENTIFICADORAS` y la IP.

    Encuentra las filas solo por la cuenta, con dos criterios, y cada uno
    cubre algo que el otro no:

    - `actor_id`: lo que la persona hizo estando autenticada.
    - `target_id` en los `user_login_failed`: un intento fallido se escribe
      sin actor —no hay identidad de confianza— y con la cuenta intentada
      como destino. Se acota a esa acción a propósito: las acciones de un
      administrador sobre la cuenta también la tienen de destino, y su IP es
      la del administrador, no la de quien se va.

    Hasta el 2026-10-17 había un tercero, transitorio: el correo en claro
    dentro de `detail`, para los `user_login_failed` anteriores al
    2026-09-22, que lo guardaban tecleado y sin destino. Desde R-1 no se
    escribe ninguno, y `enmascarar_correos_de_la_bitacora.sql` enmascaró los
    viejos y les dio la cuenta como destino. Con 0 filas con `detail ? 'email'`
    en producción y en local, se retiró (D12 de `sesion-y-cabeceras`). Si se
    restaura una copia anterior al 2026-09-23, cuando se enmascararon en
    producción, ese script se corre antes de reabrir el servicio
    (`docs/DEPLOY_RUNBOOK.md` §7.2.bis).

    La fila `delete_user` que escribe el panel —con su `email_masked`— no la
    alcanza ninguno de los dos: es el rastro deliberado de que un
    administrador borró una cuenta.

    Va ANTES del DELETE por obligación: después, `actor_id` ya es NULL y no
    habría forma de encontrar esas filas. No hace commit (D-12).
    """
    resultado = await db.execute(
        select(AuditLog).where(
            or_(
                AuditLog.actor_id == user_id,
                and_(
                    AuditLog.action == "user_login_failed",
                    AuditLog.target_id == user_id,
                ),
            )
        )
    )
    for fila in resultado.scalars().all():
        if fila.detail:
            limpio = {k: v for k, v in fila.detail.items() if k not in _CLAVES_IDENTIFICADORAS}
            # Se reasigna en vez de mutar en el sitio: SQLAlchemy no detecta
            # los cambios hechos dentro de un JSONB.
            fila.detail = limpio or None
        fila.ip_address = None
    await db.flush()
