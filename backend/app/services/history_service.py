"""Servicio de control de historial — soft-hide + hard-delete con
ramificacion por scope de consentimiento.

Documentado en `docs/DATA_RETENTION_POLICY.md`. Implementa los flujos
del menu 3-puntos del sidebar + del toggle "Guardar historial" en
Settings + del boton "Eliminar definitivamente" en SessionDetail + del
boton "Borrar todas mis conversaciones" de Ajustes -> Mis datos (desde el
2026-10-17; antes la ruta de la supresion masiva existia sin ninguna
interfaz).

Compliance critico (B-04 del agente etico, 2026-05-23): si el usuario
firmo scope=`solo_uso`, el toggle OFF debe ejecutar **hard DELETE**
real en lugar de soft-hide — `solo_uso` no autoriza retencion para
analisis o investigacion. Esa ramificacion vive aqui (no en BD)
porque depende de `consents.scope` actual del usuario, dato vivo.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.centinelas import ACCESS_DENIED, SESSION_NOT_FOUND
from app.models.consent import Consent
from app.models.session import Session as SessionModel
from app.repositories.consent_repository import LATEST_CONSENT_ORDER
from app.repositories.preference_repository import PreferenceRepository
from app.services.audit_service import audit_log_action


class HistoryService:
    """Encapsula soft-hide y hard-delete de sesiones para el usuario.

    Patron D-12, con dos clases de metodo:

    - Los de **flujo** (`turn_history_off`, `turn_history_on`, `hide`,
      `delete_session` y `delete_all_sessions`, desde el 2026-11-03) son los que
      llaman las rutas de `data_control_router.py`: hacen la accion, ponen
      `save_history` cuando la accion la cambia, escriben la fila de bitacora y
      confirman UNA vez, despues de ella. Hasta esa fecha el router hacia la
      bitacora y el commit, y mutaba la preferencia a mano para esquivar el
      commit que entonces hacia `PreferenceRepository.update` (A-4 de
      `capas-y-transacciones`).
    - Los de **accion** (`apply_history_toggle_off`, `hide_session`,
      `hard_delete_session` y `hard_delete_all_user_messages`) no confirman:
      solo hacen `flush`, y los usan los de flujo.
    """

    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    # --------------------------------------------------------------
    # Helpers internos
    # --------------------------------------------------------------

    async def _get_active_scope(self, user_id: uuid.UUID) -> str | None:
        """Lee el scope del consentimiento activo (mas reciente) del
        usuario. Devuelve None si no hay consentimiento — en ese caso
        el caller debe tratar al usuario como `solo_uso` (mas
        restrictivo, no asumir base legal extendida).

        «Mas reciente» con la regla de todas las lecturas del ultimo
        consentimiento (`LATEST_CONSENT_ORDER`): con dos empatados, el de
        `id` mayor, el mismo que ve la puerta y enseña el panel.
        """
        result = await self.db.execute(
            select(Consent.scope)
            .where(Consent.user_id == user_id, Consent.revoked_at.is_(None))
            .order_by(*LATEST_CONSENT_ORDER)
            .limit(1)
        )
        return result.scalar_one_or_none()

    @staticmethod
    def _scope_allows_retention(scope: str | None) -> bool:
        """True si el scope autoriza retener data para investigacion/
        mejora. `solo_uso` y la ausencia de consentimiento NO autorizan.
        """
        return scope in ("uso_mejora_anon", "uso_investigacion")

    async def que_hara_apagar_el_historial(self, user_id: uuid.UUID) -> dict:
        """Lo que hara apagar el historial de esta persona: `{behavior, scope}`.

        `behavior` es `soft_hide` o `hard_delete`. La decision es esta y solo
        esta: la usa `apply_history_toggle_off` para hacerlo, y
        `GET /users/me/consent-status` para que el dialogo lo anuncie. Antes el
        dialogo lo deducia del `scope` de esa ruta, que solo llega con estado
        `ok`, mientras aqui vale el ultimo consentimiento no revocado de
        cualquier version: con una version nueva publicada anunciaba un borrado
        para siempre, y el servidor ocultaba y conservaba (revision del lado del
        estudiante, 2026-11-01).
        """
        scope = await self._get_active_scope(user_id)
        behavior = "soft_hide" if self._scope_allows_retention(scope) else "hard_delete"
        return {"behavior": behavior, "scope": scope}

    # --------------------------------------------------------------
    # Flujos de las rutas de control de datos: accion + bitacora + commit
    # --------------------------------------------------------------

    async def turn_history_off(self, user_id: uuid.UUID, *, ip: str | None) -> dict:
        """Apaga el historial: borra u oculta segun el alcance, y pone `save_history` a False.

        Si la persona no tiene preferencias aun, no se crean: no tiene sentido
        marcar un toggle que nunca toco. La accion, la preferencia y la fila
        `history_toggle_off` se confirman juntas.
        """
        result = await self.apply_history_toggle_off(user_id)
        pref_repo = PreferenceRepository(self.db)
        pref = await pref_repo.get_by_user_id(user_id)
        if pref is not None and pref.save_history:
            await pref_repo.update(pref, save_history=False)
        await audit_log_action(
            self.db,
            actor_id=user_id,
            actor_role="student",
            action="history_toggle_off",
            target_type="user",
            target_id=user_id,
            details={
                "behavior": result["behavior"],
                "scope": result["scope"],
                "affected_sessions": result["affected_sessions"],
                "deleted_messages": result["deleted_messages"],
            },
            ip=ip,
        )
        await self.db.commit()
        return {
            "behavior": result["behavior"],
            "affected_sessions": result["affected_sessions"],
            "deleted_messages": result["deleted_messages"],
        }

    async def turn_history_on(self, user_id: uuid.UUID, *, ip: str | None) -> dict:
        """Enciende el historial. No des-oculta lo que ya estaba oculto (es de un solo sentido)."""
        pref_repo = PreferenceRepository(self.db)
        pref = await pref_repo.get_by_user_id(user_id)
        if pref is not None and not pref.save_history:
            await pref_repo.update(pref, save_history=True)
        await audit_log_action(
            self.db,
            actor_id=user_id,
            actor_role="student",
            action="history_toggle_on",
            target_type="user",
            target_id=user_id,
            details={},
            ip=ip,
        )
        await self.db.commit()
        return {"ok": True}

    async def hide(self, session_id: uuid.UUID, user_id: uuid.UUID, *, ip: str | None) -> dict:
        """Oculta una conversacion. Solo escribe bitacora si de verdad cambia (un doble clic no cuenta)."""
        _, changed = await self.hide_session(session_id, user_id)
        if changed:
            await audit_log_action(
                self.db,
                actor_id=user_id,
                actor_role="student",
                action="session_hidden",
                target_type="session",
                target_id=session_id,
                details={"reason": "user_per_session"},
                ip=ip,
            )
        await self.db.commit()
        return {"ok": True, "changed": changed}

    async def delete_session(self, session_id: uuid.UUID, user_id: uuid.UUID, *, ip: str | None) -> None:
        """Borra una conversacion con sus mensajes, y deja `session_deleted_hard` con cuantos eran."""
        deleted_messages = await self.hard_delete_session(session_id, user_id)
        await audit_log_action(
            self.db,
            actor_id=user_id,
            actor_role="student",
            action="session_deleted_hard",
            target_type="session",
            target_id=session_id,
            details={"messages_deleted": deleted_messages},
            ip=ip,
        )
        await self.db.commit()

    async def delete_all_sessions(self, user_id: uuid.UUID, *, ip: str | None) -> dict:
        """Borra todas las conversaciones, y deja `user_messages_hard_delete` con los recuentos."""
        result = await self.hard_delete_all_user_messages(user_id)
        await audit_log_action(
            self.db,
            actor_id=user_id,
            actor_role="student",
            action="user_messages_hard_delete",
            target_type="user",
            target_id=user_id,
            details={
                "sessions_deleted": result["affected_sessions"],
                "messages_deleted": result["deleted_messages"],
            },
            ip=ip,
        )
        await self.db.commit()
        return result

    # --------------------------------------------------------------
    # Acciones individuales por sesion (menu 3-puntos del sidebar)
    # --------------------------------------------------------------

    async def hide_session(self, session_id: uuid.UUID, user_id: uuid.UUID) -> tuple[SessionModel, bool]:
        """Marca una sesion como oculta (soft-hide). El contenido
        permanece intacto. Una sesion ya oculta retorna sin cambios
        (idempotente para no fallar en doble-click).

        Devuelve `(session, changed)`. `changed=False` indica que la
        sesion ya estaba oculta y no se hizo nada — el router usa
        este flag para evitar emitir audit_log_action duplicados ante
        re-clicks (code-review #4, 2026-05-23).
        """
        session = await self._get_owned_session(session_id, user_id)
        if session.hidden_at is not None:
            return session, False
        session.hidden_at = datetime.now(UTC)
        session.hidden_reason = "user_per_session"
        await self.db.flush()
        await self.db.refresh(session)
        return session, True

    async def hard_delete_session(self, session_id: uuid.UUID, user_id: uuid.UUID) -> int:
        """Hard DELETE de una sesion individual. CASCADE elimina sus
        messages. Devuelve el numero de messages eliminados (para
        audit log details).
        """
        session = await self._get_owned_session(session_id, user_id)
        # Contamos messages antes del DELETE para incluirlos en audit.
        from app.models.message import Message

        count_result = await self.db.execute(select(Message.id).where(Message.session_id == session.id))
        messages_count = len(count_result.scalars().all())
        await self.db.delete(session)
        await self.db.flush()
        return messages_count

    # --------------------------------------------------------------
    # Acciones masivas (toggle OFF history, "Borrar todas mis conversaciones")
    # --------------------------------------------------------------

    async def apply_history_toggle_off(self, user_id: uuid.UUID) -> dict:
        """Aplica el toggle OFF `save_history`.

        Ramifica por scope:
          - `solo_uso` (o sin consentimiento) → hard DELETE de todas
            las sesiones + messages del usuario. No hay base legal
            para retener.
          - `uso_mejora_anon` / `uso_investigacion` → soft hide
            masivo (sessions.hidden_at = NOW()) sobre las sesiones
            que aun esten visibles.

        Returns `{behavior, scope, affected_sessions, deleted_messages}`
        para que el router lo persista en el audit log.
        """
        decision = await self.que_hara_apagar_el_historial(user_id)
        scope = decision["scope"]

        if decision["behavior"] == "hard_delete":
            # Hard delete real: cuenta primero para audit, luego DELETE.
            from app.models.message import Message

            sessions_q = select(SessionModel.id).where(SessionModel.user_id == user_id)
            session_ids = (await self.db.execute(sessions_q)).scalars().all()
            if not session_ids:
                return {
                    "behavior": "hard_delete",
                    "scope": scope,
                    "affected_sessions": 0,
                    "deleted_messages": 0,
                }
            from sqlalchemy import func

            msg_count_result = await self.db.execute(
                select(func.count(Message.id)).where(Message.session_id.in_(session_ids))
            )
            msg_count = int(msg_count_result.scalar() or 0)
            await self.db.execute(delete(SessionModel).where(SessionModel.user_id == user_id))
            await self.db.flush()
            return {
                "behavior": "hard_delete",
                "scope": scope,
                "affected_sessions": len(session_ids),
                "deleted_messages": msg_count,
            }

        # Soft hide masivo: solo afecta las que aun estan visibles
        # (idempotente: re-toggle OFF no re-marca lo ya oculto).
        now = datetime.now(UTC)
        result = await self.db.execute(
            update(SessionModel)
            .where(
                SessionModel.user_id == user_id,
                SessionModel.hidden_at.is_(None),
            )
            .values(hidden_at=now, hidden_reason="user_toggle_off")
        )
        await self.db.flush()
        return {
            "behavior": "soft_hide",
            "scope": scope,
            "affected_sessions": result.rowcount,
            "deleted_messages": 0,
        }

    async def hard_delete_all_user_messages(self, user_id: uuid.UUID) -> dict:
        """Supresion del historial ("Borrar todas mis conversaciones",
        `DELETE /users/me/messages`) — hard DELETE de TODAS las
        sesiones + messages del usuario, preservando user, preferences
        y consents (la cuenta sigue activa). Ejercicio del derecho de
        supresion (Ley 1581 art. 8 lit. e).

        Lo que cae en cascada (mensajes, valoraciones, reportes de mensajes
        y sus valoraciones de empatia) lo decide la base; los eventos de
        seguridad se quedan con `session_id` a NULL. Aqui solo se cuenta y
        se borra `sessions`.
        """
        from sqlalchemy import func

        from app.models.message import Message

        sessions_q = select(SessionModel.id).where(SessionModel.user_id == user_id)
        session_ids = (await self.db.execute(sessions_q)).scalars().all()
        if not session_ids:
            return {"affected_sessions": 0, "deleted_messages": 0}

        msg_count_result = await self.db.execute(
            select(func.count(Message.id)).where(Message.session_id.in_(session_ids))
        )
        msg_count = int(msg_count_result.scalar() or 0)
        await self.db.execute(delete(SessionModel).where(SessionModel.user_id == user_id))
        await self.db.flush()
        return {
            "affected_sessions": len(session_ids),
            "deleted_messages": msg_count,
        }

    # --------------------------------------------------------------
    # Internos
    # --------------------------------------------------------------

    async def _get_owned_session(self, session_id: uuid.UUID, user_id: uuid.UUID) -> SessionModel:
        """Carga la sesion (incluyendo ocultas) y valida propiedad.

        `include_hidden=True` aqui es CRITICO: para hide/delete una
        sesion oculta, necesitamos poder cargarla. Sin esto, una
        sesion ya oculta no se podria eliminar definitivamente
        despues — error inalcanzable hoy pero que se hubiera vuelto
        bug latente con cualquier feature futura.
        """
        # NOTA: usamos query directa para no acoplarnos al
        # SessionRepository que filtra por hidden por defecto.
        result = await self.db.execute(select(SessionModel).where(SessionModel.id == session_id))
        session = result.scalar_one_or_none()
        if session is None:
            raise ValueError(SESSION_NOT_FOUND)
        if session.user_id != user_id:
            raise ValueError(ACCESS_DENIED)
        return session
