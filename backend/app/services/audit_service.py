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


# Claves de `audit_logs.detail` que dicen QUIÉN, y que por tanto se borran
# cuando se elimina la cuenta de esa persona. De dónde sale cada una, leyendo
# los sitios que llaman a `audit_log_action`:
#
#   - `email`        → filas ANTERIORES al 2026-09-22 de `user_register`,
#                      `user_login_failed` y `password_reset_requested` (y de
#                      `user_delete` antes del 2026-09-17). Desde R-1 nada se
#                      escribe con el correo en claro, y
#                      `backend/scripts/enmascarar_correos_de_la_bitacora.sql`
#                      renombra las antiguas.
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
#
# Quien añada un `details` con un dato personal nuevo tiene que añadir su
# clave aquí. Si no lo hace, ese dato sobrevivirá al borrado de la cuenta —
# que es exactamente el defecto que esta lista vino a cerrar.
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


async def anonimizar_bitacora(db: AsyncSession, *, user_id: uuid.UUID, email: str) -> None:
    """Quita de `audit_logs` los datos personales de una cuenta que se borra.

    La llaman los dos caminos de borrado: el de la propia persona
    (`AccountService.delete_account`, desde el 2026-09-17) y el del panel
    (`AdminUsersService.delete_user` y el borrado masivo, desde el
    2026-09-22). Hasta esa fecha el panel no limpiaba nada: borrar una cuenta
    desde allí dejaba en la bitácora la IP, los nombres y el correo de quien
    se iba.

    Conserva `action`, `target_type`, `target_id` y las fechas —qué pasó y
    cuándo— y quita quién: las claves de `_CLAVES_IDENTIFICADORAS` y la IP.

    Encuentra las filas por tres criterios, y cada uno cubre algo que los
    otros no:

    - `actor_id`: lo que la persona hizo estando autenticada.
    - El correo en claro dentro de `detail`: los `user_login_failed`
      antiguos, que se escribían sin actor —en un intento fallido no hay
      identidad de confianza— y con el correo tecleado. TRANSITORIO: desde
      R-1 no se escribe ninguno y el script de enmascarado renombra los que
      hay; cuando haya corrido en todos los entornos, este criterio ya no
      encuentra nada y puede retirarse.
    - `target_id` en los `user_login_failed`: los nuevos llevan la cuenta
      intentada como destino, porque ya no llevan el correo en claro. Se
      acota a esa acción a propósito: las acciones de un administrador sobre
      la cuenta también la tienen de destino, y su IP es la del
      administrador, no la de quien se va.

    La fila `delete_user` que escribe el panel —con su `email_masked`— no la
    alcanza ninguno de los tres: es el rastro deliberado de que un
    administrador borró una cuenta.

    Va ANTES del DELETE por obligación: después, `actor_id` ya es NULL y no
    habría forma de encontrar esas filas. No hace commit (D-12).
    """
    resultado = await db.execute(
        select(AuditLog).where(
            or_(
                AuditLog.actor_id == user_id,
                AuditLog.detail["email"].astext == email,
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
