import uuid
from typing import Literal

from sqlalchemy.ext.asyncio import AsyncSession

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
        "update_system_config",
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
