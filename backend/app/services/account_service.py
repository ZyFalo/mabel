import csv
import io
import uuid

import bcrypt
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.audit_log import AuditLog
from app.models.consent import Consent
from app.models.consent_version import ConsentVersion
from app.models.message import Message
from app.models.message_report import MessageReport
from app.models.preference import Preference
from app.models.session import Session
from app.models.user import User
from app.repositories.user_repository import UserRepository
from app.services.audit_service import audit_log_action

# Claves de `audit_logs.detail` que dicen QUIÉN, y que por tanto se borran
# cuando la persona elimina su cuenta. De dónde sale cada una, leyendo los
# sitios que llaman a `audit_log_action`:
#
#   - `email`     → `user_register`, `user_delete`, `user_login_failed`,
#                   `password_reset_requested`.
#   - `from`/`to` → `profile_updated`: el nombre visible anterior y el nuevo.
#                   Se conserva `field`, que dice qué se rectificó sin decir
#                   a qué.
#
# Quien añada un `details` con un dato personal nuevo tiene que añadir su
# clave aquí. Si no lo hace, ese dato sobrevivirá al borrado de la cuenta —
# que es exactamente el defecto que esta lista vino a cerrar.
_CLAVES_IDENTIFICADORAS = ("email", "from", "to")


class AccountService:
    def __init__(self, user_repo: UserRepository, db: AsyncSession) -> None:
        self.user_repo = user_repo
        self.db = db

    async def delete_account(
        self,
        user_id: uuid.UUID,
        confirmation: str,
    ) -> None:
        """Elimina la cuenta y los datos personales que deja por detrás.

        La interfaz promete «se borran tu cuenta y tus datos personales».
        Hasta el 2026-09-17 no era cierto: el correo del estudiante se
        guardaba en `audit_logs.details` justo antes del borrado y nada lo
        limpiaba después, así que la fila sobrevivía —`actor_id` es ON
        DELETE SET NULL— con el correo en texto plano, indefinidamente.
        Con él quedaban el nombre anterior y el nuevo de cada rectificación
        y la IP de cada acción.

        Ahora la bitácora conserva **qué pasó y cuándo**, y deja de
        conservar **quién**: se guardan `action`, `target_type` y las marcas
        de tiempo, que es lo que sostiene la trazabilidad (Ley 1581 art. 25)
        sin identificar a nadie una vez que la cuenta ya no está.

        La fila `user_delete` se escribe por eso sin `details` y sin IP: el
        correo era el único contenido que llevaba, y escribirlo para
        borrarlo dos líneas después sería teatro. Por eso este método ya no
        recibe `ip` — no habría dónde ponerla.

        Todo ocurre en la misma transacción. El commit lo dispara
        `user_repo.delete()`, así que no puede quedar una cuenta borrada con
        la bitácora a medio limpiar ni al revés.
        """
        if confirmation != "ELIMINAR":
            raise ValueError("INVALID_CONFIRMATION")

        user = await self.user_repo.get_by_id(user_id)
        if user is None:
            raise ValueError("USER_NOT_FOUND")

        # El audit se escribe ANTES del DELETE porque `actor_id` todavía
        # tiene que ser un FK válido en el INSERT.
        await audit_log_action(
            self.db,
            actor_id=user_id,
            actor_role="student",
            action="user_delete",
            target_type="user",
            target_id=user_id,
            details=None,
            ip=None,
        )

        await self._anonimizar_bitacora(user_id, user.email)

        deleted = await self.user_repo.delete(user_id)
        if not deleted:
            raise ValueError("USER_NOT_FOUND")

    async def _anonimizar_bitacora(self, user_id: uuid.UUID, email: str) -> None:
        """Quita de `audit_logs` los datos personales de quien se va.

        Dos criterios de búsqueda, y los dos hacen falta. `actor_id`
        encuentra lo que la persona hizo estando autenticada. El correo
        dentro de `detail` encuentra las filas que nunca tuvieron actor:
        `user_login_failed` se escribe con `actor_id=None` a propósito —en
        un intento fallido no hay identidad de confianza— y lleva el correo
        tecleado. Sin el segundo criterio, el correo de quien borró su
        cuenta seguiría en la bitácora una vez por cada vez que se equivocó
        de contraseña.

        Va antes del DELETE por obligación, no por gusto: después,
        `actor_id` ya es NULL y no habría forma de encontrar esas filas.
        """
        resultado = await self.db.execute(
            select(AuditLog).where(
                or_(
                    AuditLog.actor_id == user_id,
                    AuditLog.detail["email"].astext == email,
                )
            )
        )
        for fila in resultado.scalars().all():
            if fila.detail:
                limpio = {k: v for k, v in fila.detail.items() if k not in _CLAVES_IDENTIFICADORAS}
                # Se reasigna en vez de mutar en el sitio: SQLAlchemy no
                # detecta los cambios hechos dentro de un JSONB.
                fila.detail = limpio or None
            fila.ip_address = None
        await self.db.flush()

    async def update_profile(
        self,
        user_id: uuid.UUID,
        display_name: str,
        ip: str | None = None,
    ) -> User:
        """Cambia el nombre visible del estudiante.

        Es el único dato personal editable: el correo es la identidad
        institucional y el resto de columnas de `users` las gobierna el
        panel, no la persona.

        Se audita porque la Ley 1581 art. 8.c reconoce el derecho de
        rectificación, y la bitácora es la prueba de que se ejerció. Se
        guarda el nombre anterior y el nuevo — sin eso, la fila diría que
        algo cambió sin decir qué, que no sirve para nada.

        La auditoría va en la MISMA transacción que el cambio (D-12): o se
        guardan los dos, o ninguno. Un nombre cambiado sin rastro es
        exactamente lo que la bitácora existe para impedir.
        """
        user = await self.user_repo.get_by_id(user_id)
        if user is None:
            raise ValueError("USER_NOT_FOUND")

        anterior = user.display_name
        if anterior == display_name:
            return user

        user.display_name = display_name
        await self.db.flush()

        await audit_log_action(
            self.db,
            actor_id=user_id,
            actor_role="student",
            action="profile_updated",
            target_type="user",
            target_id=user_id,
            details={"field": "display_name", "from": anterior, "to": display_name},
            ip=ip,
        )
        await self.db.commit()
        await self.db.refresh(user)
        return user

    async def change_password(
        self, user: User, current_password: str, new_password: str
    ) -> None:
        if not bcrypt.checkpw(current_password.encode(), user.hashed_password.encode()):
            raise ValueError("WRONG_PASSWORD")
        if current_password == new_password:
            raise ValueError("SAME_PASSWORD")
        hashed = bcrypt.hashpw(new_password.encode(), bcrypt.gensalt(rounds=12)).decode()
        await self.user_repo.update_password(user.id, hashed)

    async def export_data(self, user_id: uuid.UUID, fmt: str) -> dict | str:
        user = await self.user_repo.get_by_id(user_id)
        if not user:
            raise ValueError("USER_NOT_FOUND")

        # Account data
        account = {
            "email": user.email,
            "display_name": user.display_name,
            "role": user.role,
            "created_at": user.created_at.isoformat() if user.created_at else None,
        }

        # Consent data
        consent_data = None
        result = await self.db.execute(
            select(Consent, ConsentVersion.version)
            .join(ConsentVersion, Consent.consent_version_id == ConsentVersion.id)
            .where(Consent.user_id == user_id)
            .order_by(Consent.accepted_at.desc())
            .limit(1)
        )
        row = result.first()
        if row:
            consent_obj, version_str = row
            consent_data = {
                "scope": consent_obj.scope,
                "accepted_at": consent_obj.accepted_at.isoformat() if consent_obj.accepted_at else None,
                "revoked_at": consent_obj.revoked_at.isoformat() if consent_obj.revoked_at else None,
                "version": version_str,
            }

        # Preferences data
        prefs_data = None
        pref_result = await self.db.execute(
            select(Preference).where(Preference.user_id == user_id)
        )
        pref = pref_result.scalar_one_or_none()
        if pref:
            prefs_data = {
                "save_history": pref.save_history,
                "ui_language": pref.ui_language,
                "tts_voice": pref.tts_voice,
                "accessibility": pref.accessibility,
                "checkin_enabled": pref.checkin_enabled,
                "preferred_chat_mode": pref.preferred_chat_mode,
            }

        # Usage statistics (counts only, no content)
        sessions_count = await self.db.execute(
            select(func.count()).select_from(Session).where(Session.user_id == user_id)
        )
        total_sessions = sessions_count.scalar() or 0

        messages_count = await self.db.execute(
            select(func.count())
            .select_from(Message)
            .join(Session, Message.session_id == Session.id)
            .where(Session.user_id == user_id)
        )
        total_messages = messages_count.scalar() or 0

        reports_count = await self.db.execute(
            select(func.count())
            .select_from(MessageReport)
            .where(MessageReport.reporter_id == user_id)
        )
        total_reports = reports_count.scalar() or 0

        usage_stats = {
            "total_sessions": total_sessions,
            "total_messages": total_messages,
            "total_reports": total_reports,
        }

        data = {
            "account": account,
            "consent": consent_data,
            "preferences": prefs_data,
            "usage_stats": usage_stats,
        }

        if fmt == "csv":
            return self._to_csv(data)
        return data

    @staticmethod
    def _to_csv(data: dict) -> str:
        output = io.StringIO()
        writer = csv.writer(output)
        writer.writerow(["key", "value"])

        def flatten(obj: dict | None, prefix: str = "") -> None:
            if obj is None:
                return
            for k, v in obj.items():
                full_key = f"{prefix}.{k}" if prefix else k
                if isinstance(v, dict):
                    flatten(v, full_key)
                else:
                    writer.writerow([full_key, str(v) if v is not None else ""])

        for section_key, section_val in data.items():
            if isinstance(section_val, dict):
                flatten(section_val, section_key)
            else:
                writer.writerow([section_key, str(section_val) if section_val is not None else ""])

        return output.getvalue()
