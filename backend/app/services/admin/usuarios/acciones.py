"""Lo que el panel hace con una cuenta: el correo, deshabilitar, rehabilitar, eliminar, las acciones
masivas y la cohorte, siempre fuera de las cuentas de personal.

Movido tal cual desde `users_service.py` el 2026-11-03 (cambio `archivos-grandes`).
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timezone

from app.core.enmascarado import mask_email
from app.models.user import User
from app.schemas.vocabularios import ROLES_DEL_PERSONAL
from app.services.admin.usuarios.base import BaseDeUsuarios
from app.services.audit_service import anonimizar_bitacora, audit_log_action
from app.services.notas_de_revision import retirar_notas_clinicas

# Cuentas de personal: no son participantes del estudio y no se gestionan
# con el ciclo de vida pensado para estudiantes (deshabilitar, eliminar,
# asignar cohorte). Hasta fase 3 la única era `admin` y la comprobación
# estaba escrita a mano en cinco sitios; al nacer `clinical_reviewer` eso
# dejó una cuenta de bienestar expuesta a que una acción masiva la
# deshabilitara o la borrara igual que a un estudiante.
#
# Los nombres del contrato público (`skipped_admin`, `CANNOT_DISABLE_ADMIN`,
# `CANNOT_DELETE_ADMIN`) se CONSERVAN a propósito pese a cubrir ahora más
# roles: los lee el panel y están documentados en `docs/API_REFERENCE.md`.
# Renombrarlos sería un cambio incompatible a cambio de estética. Lo que sí
# se corrigió es el texto que ve la persona, que ya no habla solo de
# administradores.
#
# La lista se declara una sola vez, en `app/schemas/vocabularios.py`
# (`ROLES_DEL_PERSONAL`, desde el 2026-11-03): la puerta del consentimiento y
# el guion del token de pruebas la leen de allí, y el cliente la compara con la
# suya (`STAFF_ROLES`). Este archivo la usa tal cual: hasta la revisión de código del
# 2026-11-03 la envolvía en un alias, `_STAFF_ROLES`, que `users_service` reexportaba.


class AccionesSobreLaCuenta(BaseDeUsuarios):
    # ----- cambio de correo -------------------------------------------------

    async def change_user_email(
        self,
        user_id: uuid.UUID,
        nuevo_email: str,
        reason: str,
        admin_id: uuid.UUID,
        ip: str | None = None,
    ) -> tuple[User, str]:
        """Cambia `users.email`. Devuelve (usuario, correo_anterior).

        Existe para que el correo de un participante se corrija desde el
        panel y no con SQL a mano: hasta el 2026-09-19 cada corrección exigía
        una sentencia escrita para la ocasión, sin validación previa y sin
        rastro salvo el que se añadiera a mano.

        Devuelve el correo anterior porque el router lo necesita para avisar
        a los DOS buzones, y a esa altura ya no se puede leer: el objeto
        `user` viene modificado.

        El dominio institucional lo exige el esquema, `ChangeUserEmailRequest`,
        con el validador del registro (decisión 17b, 2026-10-13). Aquí, cinco
        guardas más, y ninguna es decorativa:
          - la cuenta existe y no está eliminada;
          - no es de personal (`ROLES_DEL_PERSONAL`): el admin se siembra por
            variables de entorno y cambiarle el correo desde aquí lo dejaría
            fuera de su propia siembra;
          - el correo nuevo no es el que ya tiene, para no escribir una fila
            de auditoría que no corresponde a ningún cambio;
          - nadie más lo usa — `users.email` es UNIQUE y sin esto el fallo
            saldría como un 500 de integridad en vez de un mensaje claro;
          - la comparación de duplicados va en minúsculas porque el validador
            normaliza, pero lo ya guardado en producción no pasó por él.
        """
        user = await self.user_repo.get_by_id(user_id)
        if user is None or user.deleted_at is not None:
            raise ValueError("USER_NOT_FOUND")
        if user.role in ROLES_DEL_PERSONAL:
            raise ValueError("CANNOT_CHANGE_EMAIL_ON_STAFF")

        nuevo = nuevo_email.strip().lower()
        if (user.email or "").lower() == nuevo:
            raise ValueError("EMAIL_UNCHANGED")

        if await self.user_repo.get_by_email_excluding(nuevo, user_id) is not None:
            raise ValueError("EMAIL_ALREADY_EXISTS")

        anterior = user.email
        user.email = nuevo
        await self.db.flush()

        # `profile_updated` y no una acción nueva: su comentario en
        # ALLOWED_ACTIONS dice que existe para rectificar datos personales
        # (Ley 1581 art. 8.c), que es exactamente esto.
        #
        # Los dos correos van ENMASCARADOS. `audit_logs` sobrevive al
        # borrado de la cuenta, así que lo que se escriba aquí es lo que
        # queda para siempre; `delete_user` ya guarda `email_masked` por el
        # mismo motivo.
        await audit_log_action(
            self.db,
            actor_id=admin_id,
            actor_role="admin",
            action="profile_updated",
            target_type="user_email",
            target_id=user.id,
            details={
                "reason": reason,
                "anterior_masked": mask_email(anterior),
                "nuevo_masked": mask_email(nuevo),
            },
            ip=ip,
        )

        await self.db.commit()
        await self.db.refresh(user)
        return user, anterior

    # ----- disable ----------------------------------------------------------

    async def disable_user(
        self,
        user_id: uuid.UUID,
        reason: str,
        admin_id: uuid.UUID,
        ip: str | None = None,
    ) -> User:
        user = await self.user_repo.get_by_id(user_id)
        if user is None:
            raise ValueError("USER_NOT_FOUND")
        if user.role in ROLES_DEL_PERSONAL:
            raise ValueError("CANNOT_DISABLE_ADMIN")
        if user.disabled_at is not None:
            raise ValueError("ALREADY_DISABLED")

        user.disabled_at = datetime.now(UTC)
        user.disabled_reason = reason

        # Audit log INSIDE the same transaction (D-12).
        await audit_log_action(
            self.db,
            actor_id=admin_id,
            actor_role="admin",
            action="disable_user",
            target_type="user",
            target_id=user.id,
            details={"reason": reason},
            ip=ip,
        )

        await self.db.commit()
        await self.db.refresh(user)
        return user

    # ----- enable -----------------------------------------------------------

    async def enable_user(
        self,
        user_id: uuid.UUID,
        admin_id: uuid.UUID,
        ip: str | None = None,
    ) -> User:
        """Re-enable a previously disabled user.

        Reverse of `disable_user`. Clears `disabled_at` and `disabled_reason`
        so the CHECK constraint `chk_users_disabled_reason` (which requires
        a reason whenever disabled_at is set) stays satisfied. Writes its
        own audit_log row so the timeline of disable/enable cycles is
        preserved.
        """
        user = await self.user_repo.get_by_id(user_id)
        if user is None:
            raise ValueError("USER_NOT_FOUND")
        if user.disabled_at is None:
            raise ValueError("ALREADY_ENABLED")

        previous_reason = user.disabled_reason
        user.disabled_at = None
        user.disabled_reason = None

        await audit_log_action(
            self.db,
            actor_id=admin_id,
            actor_role="admin",
            action="enable_user",
            target_type="user",
            target_id=user.id,
            details={"previous_reason": previous_reason},
            ip=ip,
        )

        await self.db.commit()
        await self.db.refresh(user)
        return user

    # ----- delete -----------------------------------------------------------

    async def delete_user(
        self,
        user_id: uuid.UUID,
        admin_id: uuid.UUID,
        ip: str | None = None,
    ) -> None:
        """Hard-delete a previously disabled user.

        Guardrails:
        - 404 if the user does not exist.
        - 403 (`CANNOT_DELETE_ADMIN`) for admin accounts.
        - 409 (`USER_NOT_DISABLED`) if `disabled_at IS NULL` — deletion is
          gated on a prior disable so the operator never skips the
          deshabilitar/eliminar two-step flow used by the admin UI.

        The audit log is written BEFORE the DELETE so the row survives even
        if the DELETE fails (the surrounding commit is atomic). The FK
        `audit_logs.actor_id` is ON DELETE SET NULL (admin survives anyway),
        and `audit_logs.target_id` is a plain UUID column with no FK so it
        keeps the deleted user's id forever (Evo 005b pattern).
        """
        user = await self.user_repo.get_by_id(user_id)
        if user is None:
            raise ValueError("USER_NOT_FOUND")
        if user.role in ROLES_DEL_PERSONAL:
            raise ValueError("CANNOT_DELETE_ADMIN")
        if user.disabled_at is None:
            raise ValueError("USER_NOT_DISABLED")

        # Snapshot identity BEFORE the row disappears.
        email_masked = mask_email(user.email)
        was_disabled_at = user.disabled_at
        disabled_reason = user.disabled_reason

        # Audit FIRST so the log row is guaranteed even if delete blows up
        # mid-transaction (the commit is atomic — rollback nukes both).
        await audit_log_action(
            self.db,
            actor_id=admin_id,
            actor_role="admin",
            action="delete_user",
            target_type="user",
            target_id=user.id,
            details={
                "email_masked": email_masked,
                "was_disabled_at": was_disabled_at.isoformat() if was_disabled_at else None,
                "disabled_reason": disabled_reason,
            },
            ip=ip,
        )
        await self.db.flush()
        # La misma limpieza que cuando la persona borra su cuenta (desde el
        # 2026-09-22): antes, borrar desde el panel dejaba su IP, sus nombres
        # y su correo en la bitácora. La fila `delete_user` de arriba no la
        # alcanza. Antes del DELETE, que pone `actor_id` a NULL.
        await anonimizar_bitacora(self.db, user_id=user.id)
        # Y el texto de sus notas de revisión clínica (SEG-09b, 2026-10-17),
        # como cuando la persona borra su cuenta. Antes del DELETE.
        await retirar_notas_clinicas(self.db, user_id=user.id)
        await self.db.delete(user)
        await self.db.commit()

    # ----- bulk action ------------------------------------------------------

    async def bulk_action(
        self,
        user_ids: list[uuid.UUID],
        action: str,  # "disable" | "enable" | "delete"
        reason: str | None,
        admin_id: uuid.UUID,
        ip: str | None = None,
    ) -> dict:
        """Apply the same lifecycle action to many users in one transaction.

        All audit rows + state changes happen inside a single atomic commit:
        if anything raises mid-loop the whole batch is rolled back. Skips are
        bucketed per the API contract so the UI can render row-level reasons:
        - `skipped_admin`: staff accounts — `admin` y `clinical_reviewer`
          (never touched, regardless of action). El nombre del bucket se
          quedó en `skipped_admin` por compatibilidad; ver `ROLES_DEL_PERSONAL`.
        - `skipped_already_state`: user already in the requested state
          (disable on already-disabled, enable on already-enabled). Empty
          for the `delete` action.
        - `skipped_must_disable_first`: active users when action='delete'.
          The contract is intentional: deletion is a two-step flow (disable
          THEN delete) so an active user cannot be removed in one click.
        - `not_found`: ids that did not resolve to any row.
        """
        if not user_ids:
            return {
                "action": action,
                "applied": 0,
                "skipped_admin": [],
                "skipped_already_state": [],
                "skipped_must_disable_first": [],
                "not_found": [],
            }

        found: dict[uuid.UUID, User] = {u.id: u for u in await self.user_repo.get_by_ids(user_ids)}

        not_found = [uid for uid in user_ids if uid not in found]
        skipped_admin: list[uuid.UUID] = []
        skipped_already_state: list[uuid.UUID] = []
        skipped_must_disable_first: list[uuid.UUID] = []
        applied = 0
        # Match the file's existing style (`disable_user` uses the same).
        now = datetime.now(timezone.utc)  # noqa: UP017

        # Two passes: gather state changes + audit rows first so any
        # validation error short-circuits before we issue DELETEs, then
        # execute the deletes. This keeps the transaction atomic AND keeps
        # the audit-before-delete ordering required for the delete action.
        users_to_delete: list[User] = []

        for uid in user_ids:
            user = found.get(uid)
            if user is None:
                continue
            if user.role in ROLES_DEL_PERSONAL:
                skipped_admin.append(uid)
                continue

            if action == "disable":
                if user.disabled_at is not None:
                    skipped_already_state.append(uid)
                    continue
                user.disabled_at = now
                # Pydantic guarantees `reason` is non-None + min_length=10
                # when action='disable', but we still narrow for the type
                # checker and the CHECK constraint chk_users_disabled_reason.
                user.disabled_reason = reason or ""
                await audit_log_action(
                    self.db,
                    actor_id=admin_id,
                    actor_role="admin",
                    action="disable_user",
                    target_type="user",
                    target_id=user.id,
                    details={"reason": reason, "bulk": True},
                    ip=ip,
                )
                applied += 1

            elif action == "enable":
                if user.disabled_at is None:
                    skipped_already_state.append(uid)
                    continue
                previous_reason = user.disabled_reason
                user.disabled_at = None
                user.disabled_reason = None
                await audit_log_action(
                    self.db,
                    actor_id=admin_id,
                    actor_role="admin",
                    action="enable_user",
                    target_type="user",
                    target_id=user.id,
                    details={"previous_reason": previous_reason, "bulk": True},
                    ip=ip,
                )
                applied += 1

            elif action == "delete":
                if user.disabled_at is None:
                    # Two-step gate: caller must disable first.
                    skipped_must_disable_first.append(uid)
                    continue
                # Snapshot BEFORE we queue the delete so the audit row has a
                # stable copy of the identity even if the DELETE fails.
                email_masked = mask_email(user.email)
                was_disabled_at = user.disabled_at
                disabled_reason = user.disabled_reason
                await audit_log_action(
                    self.db,
                    actor_id=admin_id,
                    actor_role="admin",
                    action="delete_user",
                    target_type="user",
                    target_id=user.id,
                    details={
                        "email_masked": email_masked,
                        "was_disabled_at": was_disabled_at.isoformat() if was_disabled_at else None,
                        "disabled_reason": disabled_reason,
                        "bulk": True,
                    },
                    ip=ip,
                )
                users_to_delete.append(user)
                applied += 1

        # Flush audit rows + state changes, THEN issue deletes so the audit
        # rows are guaranteed to be in the same atomic commit as the deletes.
        await self.db.flush()
        # La misma limpieza que en el borrado individual, y antes del DELETE.
        for u in users_to_delete:
            await anonimizar_bitacora(self.db, user_id=u.id)
            await retirar_notas_clinicas(self.db, user_id=u.id)
        for u in users_to_delete:
            await self.db.delete(u)

        await self.db.commit()

        return {
            "action": action,
            "applied": applied,
            "skipped_admin": skipped_admin,
            "skipped_already_state": skipped_already_state,
            "skipped_must_disable_first": skipped_must_disable_first,
            "not_found": not_found,
        }

    # ----- cohort assignment ------------------------------------------------

    async def set_cohort(
        self,
        user_id: uuid.UUID,
        cohort: str | None,
        admin_id: uuid.UUID,
        ip: str | None = None,
    ) -> User:
        """Set or clear `users.cohort`. Writes audit_logs + commits atomically (D-12)."""
        user = await self.user_repo.get_by_id(user_id)
        if user is None:
            raise ValueError("USER_NOT_FOUND")
        if user.role in ROLES_DEL_PERSONAL:
            # Misma regla que `set_cohort_bulk`: una cuenta de personal no
            # puede quedar etiquetada como participante del estudio.
            #
            # Faltaba aquí, y solo aquí: el endpoint masivo la devolvía en
            # `skipped_admin` mientras el individual respondía 200 y la
            # etiquetaba. No contamina los datos de la tesis —
            # `ResearchEligibilityRepository.eligible_user_ids` filtra además por
            # `role == 'student'`— pero sí el panel: `dashboard_kpis(cohort=…)`
            # cuenta por `User.cohort` sin mirar el rol, así que un miembro
            # del personal etiquetado infla el total de esa cohorte.
            # Detectado el 2026-09-15 al escribir las pruebas de D-04/roles.
            raise ValueError("CANNOT_SET_COHORT_ON_STAFF")

        old_cohort = user.cohort
        user.cohort = cohort
        await self.db.flush()

        await audit_log_action(
            self.db,
            actor_id=admin_id,
            actor_role="admin",
            action="change_config",
            target_type="user_cohort",
            target_id=user.id,
            details={"old": old_cohort, "new": cohort},
            ip=ip,
        )

        await self.db.commit()
        await self.db.refresh(user)
        return user

    async def set_cohort_bulk(
        self,
        user_ids: list[uuid.UUID],
        cohort: str | None,
        admin_id: uuid.UUID,
        ip: str | None = None,
    ) -> dict:
        """Assign or clear cohort for multiple users in a single transaction.

        Each user gets an individual `audit_logs` row (per D-12) so the
        change is traceable per-target. Missing users go into `not_found`;
        staff accounts (`admin`, `clinical_reviewer`) are silently skipped
        (the UI hides them from selection but we guard server-side too) and
        reported in `skipped_admin`.

        Returns:
            {
              updated: int,         # number of users whose cohort changed
              unchanged: int,       # cohort was already equal to target
              not_found: [uuid],
              skipped_admin: [uuid],
            }
        """
        if not user_ids:
            return {
                "updated": 0,
                "unchanged": 0,
                "not_found": [],
                "skipped_admin": [],
            }

        found: dict[uuid.UUID, User] = {u.id: u for u in await self.user_repo.get_by_ids(user_ids)}

        not_found = [uid for uid in user_ids if uid not in found]
        skipped_admin: list[uuid.UUID] = []
        updated = 0
        unchanged = 0

        for uid in user_ids:
            user = found.get(uid)
            if user is None:
                continue
            if user.role in ROLES_DEL_PERSONAL:
                # The UI prevents this — never let a staff account be tagged
                # as a study participant. Server-side guard for robustness.
                # Desde fase 3 cubre también al revisor clínico: una cuenta
                # de bienestar con cohorte asignada entraría en las
                # agregaciones de la tesis como si fuera participante.
                skipped_admin.append(uid)
                continue
            old_cohort = user.cohort
            if old_cohort == cohort:
                unchanged += 1
                continue
            user.cohort = cohort
            await audit_log_action(
                self.db,
                actor_id=admin_id,
                actor_role="admin",
                action="update_cohort",
                target_type="user_cohort",
                target_id=user.id,
                details={"old": old_cohort, "new": cohort, "bulk": True},
                ip=ip,
            )
            updated += 1

        await self.db.commit()
        return {
            "updated": updated,
            "unchanged": unchanged,
            "not_found": not_found,
            "skipped_admin": skipped_admin,
        }
