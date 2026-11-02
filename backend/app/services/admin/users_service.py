"""Admin Users service — Capability 2 (admin-users).

Implements list/detail/disable user operations for the admin panel.

Privacy/audit rules:
- Emails are masked to `f"{first_char}***@{domain}"` (D-04)
- `messages.content` is NEVER serialized in admin responses (D-03)
- `view_user` and `disable_user` actions write an `audit_logs` row inside
  the same transaction as the action (D-12).
- Fase 3 (2026-09-14): `get_user_detail` añade el correo SIN enmascarar
  cuando quien consulta es `clinical_reviewer`. Es la única excepción a
  D-04 y existe por una razón concreta: ese rol atiende a estudiantes en
  riesgo y con `a***@dominio` no puede escribirle a nadie. El
  administrador técnico sigue viendo solo la máscara.
- 2026-09-21 (R-2): `total_safety_events` pasa por la MISMA puerta que el
  correo. Estaba fuera: el recuento de eventos de riesgo se devolvía a
  todo el mundo junto al nombre completo, que es el vínculo que el rol
  clínico existe para no regalar (D-29). Ahora es `None` para `admin`.
"""

from __future__ import annotations

import asyncio
import secrets
import uuid
from collections.abc import Sequence
from datetime import UTC, date, datetime, timedelta, timezone

from sqlalchemy import and_, func, or_, select
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.enmascarado import mask_email  # vive en core desde 2026-09-22; se sigue exportando desde aquí
from app.core.fechas import fin_del_dia_en_bogota, inicio_del_dia_en_bogota
from app.models.consent import Consent
from app.models.consent_version import ConsentVersion
from app.models.message import Message
from app.models.message_report import MessageReport
from app.models.password_reset_token import PasswordResetToken
from app.models.preference import Preference
from app.models.safety_event import SafetyEvent
from app.models.session import Session as SessionModel
from app.models.user import User
from app.repositories.consent_repository import LATEST_CONSENT_ORDER
from app.repositories.password_reset_repository import PasswordResetRepository
from app.schemas.admin import UserAdminDetail, UserAdminListItem
from app.services.audit_service import anonimizar_bitacora, audit_log_action
from app.services.auth_service import AuthService, nuevo_token_de_contrasena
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
_STAFF_ROLES = frozenset({"admin", "clinical_reviewer"})

# Cuánto vale el enlace con el que la persona de revisión clínica elige su
# contraseña al darla de alta. Más que el de la recuperación (una hora): puede
# tardar en abrir el correo. Si caduca, la recuperación de siempre sirve.
HORAS_DEL_ENLACE_DE_ALTA = 72


def _voz_del_estudiante(accesibilidad: object) -> tuple[bool | None, bool | None]:
    """(lectura en voz alta, micrófono) tal como los usa la app del estudiante.

    La app lee `preferences.accessibility` así (`frontend/src/pages/Chat.tsx`):
    `voice_enabled` es el interruptor general, encendido salvo que diga
    `false`; con él encendido el chat ofrece el micrófono, y lee las respuestas
    en voz alta solo si además `tts_enabled` es `true`. Se compara con `is`,
    como allí con `!==` y `===`: un valor que no sea un booleano no enciende la
    lectura ni apaga el interruptor general.

    Hasta el 2026-10-17 (DEF-03) la ficha deducía la lectura de
    `tts_voice is not None` —y `tts_voice` nunca se guarda— y dejaba el
    micrófono en `None`: decía «No» a quien sí tenía la voz.

    Sin `accessibility` (o con algo que no es un objeto), la app lee lo mismo
    que con uno vacío: `acc?.voice_enabled !== false`, el interruptor general
    encendido, y la lectura apagada. La ficha decía «Sin datos» hasta el
    2026-10-18 (hallazgo 5 de la revisión de código de la rama
    `repaso-del-panel`). Lo que no se sabe es lo de quien no tiene fila de
    preferencias: eso lo decide quien llama, que no llega aquí.
    """
    acc = accesibilidad if isinstance(accesibilidad, dict) else {}
    voz = acc.get("voice_enabled") is not False
    return voz and acc.get("tts_enabled") is True, voz


class AdminUsersService:
    """Service for admin operations on the `users` table.

    Notes on consent_status computation:
      For each user we derive one of {ok, no_consent, revoked, new_version_required}
      using the same semantics as `ConsentService.get_consent_status`.
      The list endpoint asks for the latest consent of every user in ONE query
      (`DISTINCT ON (user_id)`, ordered by `LATEST_CONSENT_ORDER`) and for
      their conversation totals in another, so it makes the same number of
      queries whatever the page size (E-4, cambio `rendimiento`; it was 3 + 2N).
      The status itself is still derived here, in Python, with the same
      `_derive_consent_status` as the user card.
    """

    def __init__(self, db: AsyncSession):
        self.db = db

    # ----- internal helpers -------------------------------------------------

    async def _get_active_version(self) -> ConsentVersion | None:
        result = await self.db.execute(
            select(ConsentVersion).where(ConsentVersion.status == "active")
        )
        return result.scalar_one_or_none()

    def _derive_consent_status(
        self,
        latest: Consent | None,
        active_version_id: uuid.UUID | None,
    ) -> str:
        if active_version_id is None:
            return "no_consent"
        if latest is None:
            return "no_consent"
        if latest.revoked_at is not None:
            return "revoked"
        if latest.consent_version_id != active_version_id:
            return "new_version_required"
        return "ok"

    async def _get_latest_consents(self, de_quienes) -> dict[uuid.UUID, Consent]:
        """El último consentimiento de cada usuario que cumple `de_quienes`, en UNA consulta.

        `de_quienes` es la condición sobre `Consent.user_id`: los ids de una página,
        o los usuarios que pasan los filtros del listado como subconsulta (y no como
        una lista de ids, que con muchos usuarios no cabe en una sentencia).

        La usan el listado, por lotes, y la ficha (`get_user_detail`), con un solo
        usuario. `DISTINCT ON (user_id)`, ordenado por usuario y después por la regla de
        «el último consentimiento» (`LATEST_CONSENT_ORDER`, en el repositorio de
        consentimientos: el más reciente y, si dos empatan, el de `id` mayor), se queda
        con uno por usuario, y sirve el índice `idx_consents_user_latest (user_id,
        accepted_at DESC)`. La regla es la misma que la del acceso del estudiante, la
        elegibilidad para la investigación, la exportación y el borrado del historial:
        con un empate, el panel enseña lo mismo que deciden ellos (tercera revisión de
        código, 2026-10-18). El orden TIENE que ser descendente: ascendente daría el más
        antiguo, y un estudiante que aceptó la versión vieja y después la nueva saldría
        como «nueva versión requerida».
        """
        result = await self.db.execute(
            select(Consent)
            .ext(distinct_on(Consent.user_id))
            .where(de_quienes)
            .order_by(Consent.user_id, *LATEST_CONSENT_ORDER)
        )
        return {c.user_id: c for c in result.scalars().all()}

    async def _get_session_stats(
        self, user_id: uuid.UUID
    ) -> tuple[int, datetime | None]:
        result = await self.db.execute(
            select(
                func.count(SessionModel.id),
                func.max(SessionModel.started_at),
            ).where(SessionModel.user_id == user_id)
        )
        row = result.one()
        return int(row[0] or 0), row[1]

    async def _get_sessions_stats(
        self, user_ids: Sequence[uuid.UUID]
    ) -> dict[uuid.UUID, tuple[int, datetime | None]]:
        """Cuántas conversaciones tiene cada usuario y cuándo empezó la última, en UNA consulta.

        La ficha de un usuario sigue con `_get_session_stats`; esta es la del
        listado. Un usuario sin conversaciones no sale en el resultado: quien
        llama lo toma por `(0, None)`. Sirve el índice `idx_sessions_user_time`.
        """
        result = await self.db.execute(
            select(
                SessionModel.user_id,
                func.count(SessionModel.id),
                func.max(SessionModel.started_at),
            )
            .where(SessionModel.user_id.in_(user_ids))
            .group_by(SessionModel.user_id)
        )
        return {row[0]: (int(row[1] or 0), row[2]) for row in result.all()}

    # ----- list -------------------------------------------------------------

    async def list_users(
        self,
        q: str | None = None,
        status: str | None = None,  # "active" | "disabled"
        consent_status: str | None = None,  # "ok"|"no_consent"|"revoked"|"new_version_required"
        created_from: date | None = None,
        created_to: date | None = None,
        cohort: str | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[UserAdminListItem], int]:
        page = max(1, page)
        page_size = max(1, min(page_size, 100))

        active_version = await self._get_active_version()
        active_version_id = active_version.id if active_version else None

        # Base filters that can be expressed in SQL.
        conditions = []
        if q:
            like = f"%{q.lower()}%"
            conditions.append(
                or_(
                    func.lower(User.email).like(like),
                    func.lower(func.coalesce(User.display_name, "")).like(like),
                )
            )
        if status == "active":
            conditions.append(User.disabled_at.is_(None))
        elif status == "disabled":
            conditions.append(User.disabled_at.is_not(None))
        # El día que filtra es el de Bogotá, el que se ve en la tabla. Hasta
        # el 2026-10-17 se cortaba en UTC, a las 19:00 de aquí: pedir el lunes
        # dejaba fuera a quien se registró el lunes desde las 19:00.
        if created_from is not None:
            conditions.append(User.created_at >= inicio_del_dia_en_bogota(created_from))
        if created_to is not None:
            conditions.append(User.created_at <= fin_del_dia_en_bogota(created_to))
        if cohort is not None:
            conditions.append(User.cohort == cohort)

        where_clause = and_(*conditions) if conditions else None

        # El filtro de consentimiento se aplica en Python tras derivar el estado de
        # cada usuario (la misma regla que la ficha, en un solo sitio). Lo que ya no
        # se hace es pedir el consentimiento usuario por usuario: se pide el de todos
        # los que pasan los demás filtros en una sola consulta.
        if consent_status is None:
            # Fast path: SQL-side pagination + count.
            count_stmt = select(func.count()).select_from(User)
            list_stmt = select(User)
            if where_clause is not None:
                count_stmt = count_stmt.where(where_clause)
                list_stmt = list_stmt.where(where_clause)
            # Desempate por `id` en los dos caminos: sin un orden total, las
            # cuentas con la misma `created_at` se repiten o se pierden entre
            # páginas (el defecto PER2-03 de la bitácora).
            list_stmt = (
                list_stmt.order_by(User.created_at.desc(), User.id.desc())
                .offset((page - 1) * page_size)
                .limit(page_size)
            )
            total = int((await self.db.execute(count_stmt)).scalar_one())
            users_result = await self.db.execute(list_stmt)
            users: Sequence[User] = users_result.scalars().all()
            # Solo los de la página; sin nadie no hay a quién preguntarle.
            latest_by_user = (
                await self._get_latest_consents(Consent.user_id.in_([u.id for u in users]))
                if users
                else {}
            )
        else:
            # Fetch all matching users, derive status, then paginate in Python.
            list_stmt = select(User)
            users_filter = select(User.id)
            if where_clause is not None:
                list_stmt = list_stmt.where(where_clause)
                users_filter = users_filter.where(where_clause)
            list_stmt = list_stmt.order_by(User.created_at.desc(), User.id.desc())
            users_result = await self.db.execute(list_stmt)
            all_users = list(users_result.scalars().all())

            # El último consentimiento de todos ellos, en una consulta, con los
            # mismos filtros como subconsulta.
            latest_by_user = (
                await self._get_latest_consents(Consent.user_id.in_(users_filter))
                if all_users
                else {}
            )
            filtered: list[User] = [
                u
                for u in all_users
                if self._derive_consent_status(latest_by_user.get(u.id), active_version_id)
                == consent_status
            ]

            total = len(filtered)
            start = (page - 1) * page_size
            end = start + page_size
            users = filtered[start:end]

        # Las conversaciones de la página, en una consulta.
        stats_by_user = (
            await self._get_sessions_stats([u.id for u in users]) if users else {}
        )

        items: list[UserAdminListItem] = []
        for u in users:
            cs = self._derive_consent_status(latest_by_user.get(u.id), active_version_id)
            total_sessions, last_session_at = stats_by_user.get(u.id, (0, None))
            items.append(
                UserAdminListItem(
                    id=u.id,
                    email_masked=mask_email(u.email),
                    display_name=u.display_name or "",
                    role=u.role,
                    created_at=u.created_at,
                    last_session_at=last_session_at,
                    consent_status=cs,
                    total_sessions=total_sessions,
                    disabled_at=u.disabled_at,
                    cohort=u.cohort,
                )
            )

        return items, total

    # ----- detail -----------------------------------------------------------

    async def get_user_detail(
        self,
        user_id: uuid.UUID,
        admin_id: uuid.UUID,
        actor_role: str,
        ip: str | None = None,
    ) -> UserAdminDetail | None:
        """Return the full user card, audited (D-12).

        `actor_role` no es decorativo: decide si el correo viaja sin
        enmascarar (solo `clinical_reviewer`) y es lo que queda escrito en
        la fila de `audit_logs`. Hasta fase 3 esa fila decía siempre
        "admin", así que la bitácora no habría podido distinguir quién
        consultó una ficha.
        """
        user_result = await self.db.execute(select(User).where(User.id == user_id))
        user = user_result.scalar_one_or_none()
        if user is None:
            return None

        # Consent
        active_version = await self._get_active_version()
        active_version_id = active_version.id if active_version else None
        # La misma regla que el listado (una sola, con un desempate): la ficha la llama con un
        # solo usuario.
        latest_consent = (await self._get_latest_consents(Consent.user_id == user.id)).get(user.id)
        cs = self._derive_consent_status(latest_consent, active_version_id)

        consent_version_label: str | None = None
        if latest_consent is not None:
            version_result = await self.db.execute(
                select(ConsentVersion).where(
                    ConsentVersion.id == latest_consent.consent_version_id
                )
            )
            version = version_result.scalar_one_or_none()
            if version is not None:
                consent_version_label = version.version

        # Preferences
        pref_result = await self.db.execute(
            select(Preference).where(Preference.user_id == user.id)
        )
        pref = pref_result.scalar_one_or_none()

        save_history: bool | None = None
        tts_enabled: bool | None = None
        asr_enabled: bool | None = None
        if pref is not None:
            save_history = pref.save_history
            tts_enabled, asr_enabled = _voz_del_estudiante(pref.accessibility)

        # Statistics
        total_sessions, last_session_at = await self._get_session_stats(user.id)

        # Total messages across user's sessions.
        msg_count_result = await self.db.execute(
            select(func.count(Message.id))
            .select_from(Message)
            .join(SessionModel, Message.session_id == SessionModel.id)
            .where(SessionModel.user_id == user.id)
        )
        total_messages = int(msg_count_result.scalar_one() or 0)

        # Reports filed by this user.
        reports_count_result = await self.db.execute(
            select(func.count(MessageReport.id)).where(
                MessageReport.reporter_id == user.id
            )
        )
        total_reports_filed = int(reports_count_result.scalar_one() or 0)

        # `email_masked` se conserva tal cual para todos: el panel lo sigue
        # usando como etiqueta corta. `email` solo se rellena para el revisor
        # clínico, que es quien tiene que poder contactar al estudiante.
        #
        # Y solo si la ficha es de un ESTUDIANTE (tarea #46, 2026-09-26): la
        # identidad que D-29 reserva al revisor es la del estudiante detrás
        # de un evento, no la del personal. Antes, un revisor que pidiera la
        # ficha de un administrador recibía su correo sin enmascarar.
        reveals_identity = actor_role == "clinical_reviewer" and user.role == "student"

        # Safety events linked to this user — solo para quien ya ve la
        # identidad.
        #
        # El recuento parecía un dato inocuo de actividad, al lado de
        # «conversaciones» y «mensajes», y no lo es: la ficha lo pinta dos
        # paneles debajo del nombre completo, así que devolvérselo al
        # administrador técnico le deja leer «Juan Pérez — Eventos de
        # seguridad: 3» sin salir de una pantalla que tiene permitida. Unir
        # «persona con nombre» y «episodio de crisis» es exactamente lo que
        # el rol `clinical_reviewer` existe para NO regalar (D-29), y el PO
        # confirmó que administración y revisión clínica serán personas
        # distintas: no hay mitigación organizativa que lo cubra.
        #
        # Para el administrador la consulta no se hace siquiera: lo que no
        # se lee no se puede filtrar por descuido más adelante. Si alguna
        # vez hace falta señal de volumen para operar, va agregada en
        # Métricas, nunca por persona.
        total_safety_events: int | None = None
        if reveals_identity:
            safety_count_result = await self.db.execute(
                select(func.count(SafetyEvent.id)).where(SafetyEvent.user_id == user.id)
            )
            total_safety_events = int(safety_count_result.scalar_one() or 0)

        detail = UserAdminDetail(
            id=user.id,
            email_masked=mask_email(user.email),
            email=user.email if reveals_identity else None,
            display_name=user.display_name or "",
            role=user.role,
            created_at=user.created_at,
            disabled_at=user.disabled_at,
            disabled_reason=user.disabled_reason,
            cohort=user.cohort,
            consent_status=cs,
            consent_version=consent_version_label,
            consent_scope=latest_consent.scope if latest_consent else None,
            consent_accepted_at=latest_consent.accepted_at if latest_consent else None,
            consent_revoked_at=latest_consent.revoked_at if latest_consent else None,
            save_history=save_history,
            tts_enabled=tts_enabled,
            asr_enabled=asr_enabled,
            notifications_email=None,  # not tracked yet in preferences
            total_sessions=total_sessions,
            total_messages=total_messages,
            last_session_at=last_session_at,
            total_reports_filed=total_reports_filed,
            total_safety_events=total_safety_events,
        )

        # Audit log + commit so the access is recorded atomically (D-12).
        #
        # Si la ficha entregó la identidad, la fila lo dice (SEG-10): es la
        # acción que D-29 designa para toda lectura de identidad, la misma que
        # escribe la cola de crisis, y filtrar la bitácora por ella tiene que
        # ver también estas lecturas. `source` la distingue de la de la cola.
        await audit_log_action(
            self.db,
            actor_id=admin_id,
            actor_role=actor_role,
            action="view_student_identity" if reveals_identity else "view_user",
            target_type="user",
            target_id=user.id,
            details={"source": "user_detail"} if reveals_identity else None,
            ip=ip,
        )
        await self.db.commit()

        return detail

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
          - no es de personal (`_STAFF_ROLES`): el admin se siembra por
            variables de entorno y cambiarle el correo desde aquí lo dejaría
            fuera de su propia siembra;
          - el correo nuevo no es el que ya tiene, para no escribir una fila
            de auditoría que no corresponde a ningún cambio;
          - nadie más lo usa — `users.email` es UNIQUE y sin esto el fallo
            saldría como un 500 de integridad en vez de un mensaje claro;
          - la comparación de duplicados va en minúsculas porque el validador
            normaliza, pero lo ya guardado en producción no pasó por él.
        """
        result = await self.db.execute(select(User).where(User.id == user_id))
        user = result.scalar_one_or_none()
        if user is None or user.deleted_at is not None:
            raise ValueError("USER_NOT_FOUND")
        if user.role in _STAFF_ROLES:
            raise ValueError("CANNOT_CHANGE_EMAIL_ON_STAFF")

        nuevo = nuevo_email.strip().lower()
        if (user.email or "").lower() == nuevo:
            raise ValueError("EMAIL_UNCHANGED")

        ocupado = await self.db.execute(
            select(User).where(func.lower(User.email) == nuevo, User.id != user_id)
        )
        if ocupado.scalar_one_or_none() is not None:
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
        result = await self.db.execute(select(User).where(User.id == user_id))
        user = result.scalar_one_or_none()
        if user is None:
            raise ValueError("USER_NOT_FOUND")
        if user.role in _STAFF_ROLES:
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
        result = await self.db.execute(select(User).where(User.id == user_id))
        user = result.scalar_one_or_none()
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

    # ----- role -------------------------------------------------------------

    async def change_user_role(
        self,
        user_id: uuid.UUID,
        new_role: str,  # "student" | "clinical_reviewer"
        reason: str,
        admin_id: uuid.UUID,
        ip: str | None = None,
    ) -> User:
        """Grant or revoke the clinical reviewer role. Commits atomically (D-12).

        Este endpoint reparte el único privilegio del sistema que permite
        ver la identidad de un estudiante en crisis, así que las guardas no
        son burocracia:

        - `CANNOT_CHANGE_OWN_ROLE` va ANTES que la guarda de administrador a
          propósito. Solo un admin llega hasta aquí (`require_admin`), de
          modo que si se comprobara primero el rol del objetivo, el caso
          "me lo doy a mí mismo" saldría siempre con el mensaje de
          administrador y la regla sería inalcanzable — y es la regla que
          impide que alguien se auto-conceda acceso clínico.
        - `CANNOT_CHANGE_ADMIN_ROLE`: una cuenta de administrador no se toca
          por aquí. Degradar al último admin dejaría el panel sin dueño, y
          el rol clínico no se apila sobre el técnico (por eso es un valor
          de `users.role`, no un flag).
        - `USER_DISABLED`: promover una cuenta deshabilitada crearía un
          revisor que no puede ni iniciar sesión (el middleware corta en
          403), y al rehabilitarla el privilegio aparecería de la nada.
        - `ROLE_UNCHANGED`: sin esto, repetir la acción escribiría una
          concesión falsa en la bitácora con una justificación nueva.
        """
        result = await self.db.execute(select(User).where(User.id == user_id))
        user = result.scalar_one_or_none()
        if user is None:
            raise ValueError("USER_NOT_FOUND")
        if user.id == admin_id:
            raise ValueError("CANNOT_CHANGE_OWN_ROLE")
        if user.role == "admin":
            raise ValueError("CANNOT_CHANGE_ADMIN_ROLE")
        if user.disabled_at is not None:
            raise ValueError("USER_DISABLED")
        if user.role == new_role:
            raise ValueError("ROLE_UNCHANGED")

        previous_role = user.role
        user.role = new_role

        # Dos acciones distintas y no una sola `change_role`: en la bitácora
        # lo que hay que poder buscar es "quién recibió acceso a identidades
        # y por qué", y un filtro por acción debe responderlo sin leer el
        # `details` de cada fila.
        action = (
            "grant_clinical_reviewer"
            if new_role == "clinical_reviewer"
            else "revoke_clinical_reviewer"
        )
        await audit_log_action(
            self.db,
            actor_id=admin_id,
            actor_role="admin",
            action=action,
            target_type="user",
            target_id=user.id,
            details={"reason": reason, "previous_role": previous_role},
            ip=ip,
        )

        # Al retirar el rol, los enlaces abiertos de la cuenta dejan de
        # servir (cambio `alcances-del-admin`): el de 72 horas del alta se
        # mandó para entrar como revisión clínica. Si la cuenta se dio de alta
        # con un correo equivocado, sin esto quien lo recibió entraba igual.
        if previous_role == "clinical_reviewer":
            await PasswordResetRepository(self.db).anular_los_abiertos(user.id)

        # UPDATE + fila de auditoría en la misma transacción (D-12): o queda
        # constancia del cambio o no hay cambio.
        await self.db.commit()
        await self.db.refresh(user)
        return user

    # ----- alta de revisión clínica ----------------------------------------

    async def create_clinical_reviewer(
        self,
        email: str,
        display_name: str,
        reason: str,
        admin_id: uuid.UUID,
        ip: str | None = None,
    ) -> tuple[User, str]:
        """Da de alta una cuenta de revisión clínica. Devuelve (cuenta, token del enlace).

        Existe porque el registro solo admite el dominio institucional de los
        estudiantes, y el correo de la persona de Bienestar puede ser de otro
        (decisión 36 del PO, 2026-10-17). Antes había que abrir el registro a
        su dominio, y con él a cualquiera que tuviera un correo de ese dominio.

        En una transacción:
          - si el correo ya tiene cuenta, `EMAIL_ALREADY_EXISTS` y nada más:
            a una cuenta que existe se le da el rol desde su ficha;
          - la cuenta nace con el rol y con una contraseña que nadie conoce,
            el hash de un secreto aleatorio que no se guarda. Hasta que use el
            enlace, nadie puede entrar con ella;
          - `grant_clinical_reviewer`, la misma acción que conceder el rol,
            con `new_account`, para que el filtro de la bitácora responda
            «quién recibió acceso a identidades y por qué» sin leer detalles;
          - el enlace para elegir la contraseña, en `password_reset_tokens`,
            con su propia caducidad.

        El correo con el enlace lo manda la ruta, después del commit.
        """
        correo = email.strip().lower()
        # En minúsculas, como `change_user_email`: lo ya guardado en producción
        # no pasó por el validador. `all()` y no `scalar_one_or_none()`: si dos
        # filas viejas difieren solo en mayúsculas, sigue siendo «ya existe».
        ocupado = await self.db.execute(select(User).where(func.lower(User.email) == correo))
        if ocupado.scalars().all():
            raise ValueError("EMAIL_ALREADY_EXISTS")

        # bcrypt en un hilo, como en el resto de la aplicación (E-2).
        inutilizable = await asyncio.to_thread(AuthService.hash_password, secrets.token_urlsafe(32))
        user = User(
            id=uuid.uuid4(),
            email=correo,
            hashed_password=inutilizable,
            display_name=display_name,
            role="clinical_reviewer",
            created_at=datetime.now(UTC),
        )
        self.db.add(user)
        try:
            await self.db.flush()
        except IntegrityError:
            # Dos altas del mismo correo a la vez: las dos pasan la consulta de
            # arriba y la base deja entrar a una (`users.email` es UNIQUE). La
            # otra recibe el 409 de siempre, no un 500.
            await self.db.rollback()
            raise ValueError("EMAIL_ALREADY_EXISTS") from None

        await audit_log_action(
            self.db,
            actor_id=admin_id,
            actor_role="admin",
            action="grant_clinical_reviewer",
            target_type="user",
            target_id=user.id,
            details={"reason": reason, "previous_role": None, "new_account": True},
            ip=ip,
        )

        crudo, token_hash = nuevo_token_de_contrasena()
        self.db.add(
            PasswordResetToken(
                user_id=user.id,
                token_hash=token_hash,
                expires_at=datetime.now(UTC) + timedelta(hours=HORAS_DEL_ENLACE_DE_ALTA),
            )
        )

        await self.db.commit()
        return user, crudo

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
        result = await self.db.execute(select(User).where(User.id == user_id))
        user = result.scalar_one_or_none()
        if user is None:
            raise ValueError("USER_NOT_FOUND")
        if user.role in _STAFF_ROLES:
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
                "was_disabled_at": was_disabled_at.isoformat()
                if was_disabled_at
                else None,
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
          quedó en `skipped_admin` por compatibilidad; ver `_STAFF_ROLES`.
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

        result = await self.db.execute(select(User).where(User.id.in_(user_ids)))
        found: dict[uuid.UUID, User] = {u.id: u for u in result.scalars().all()}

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
            if user.role in _STAFF_ROLES:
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
                        "was_disabled_at": was_disabled_at.isoformat()
                        if was_disabled_at
                        else None,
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
        result = await self.db.execute(select(User).where(User.id == user_id))
        user = result.scalar_one_or_none()
        if user is None:
            raise ValueError("USER_NOT_FOUND")
        if user.role in _STAFF_ROLES:
            # Misma regla que `set_cohort_bulk`: una cuenta de personal no
            # puede quedar etiquetada como participante del estudio.
            #
            # Faltaba aquí, y solo aquí: el endpoint masivo la devolvía en
            # `skipped_admin` mientras el individual respondía 200 y la
            # etiquetaba. No contamina los datos de la tesis —
            # `get_research_eligible_user_ids` filtra además por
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

        result = await self.db.execute(select(User).where(User.id.in_(user_ids)))
        found: dict[uuid.UUID, User] = {u.id: u for u in result.scalars().all()}

        not_found = [uid for uid in user_ids if uid not in found]
        skipped_admin: list[uuid.UUID] = []
        updated = 0
        unchanged = 0

        for uid in user_ids:
            user = found.get(uid)
            if user is None:
                continue
            if user.role in _STAFF_ROLES:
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
