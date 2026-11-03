"""La ficha de una cuenta: el correo y los eventos solo para revisión clínica (D-29), y su rastro.

Movida tal cual desde `users_service.py` el 2026-11-03 (cambio `archivos-grandes`).
"""

from __future__ import annotations

import uuid

from sqlalchemy import func, select

from app.core.enmascarado import mask_email
from app.models.consent import Consent
from app.models.consent_version import ConsentVersion
from app.models.message import Message
from app.models.message_report import MessageReport
from app.models.preference import Preference
from app.models.safety_event import SafetyEvent
from app.models.session import Session as SessionModel
from app.schemas.admin import UserAdminDetail
from app.services.admin.usuarios.base import BaseDeUsuarios
from app.services.audit_service import audit_log_action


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


class FichaDeUsuario(BaseDeUsuarios):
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
        user = await self.user_repo.get_by_id(user_id)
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
                select(ConsentVersion).where(ConsentVersion.id == latest_consent.consent_version_id)
            )
            version = version_result.scalar_one_or_none()
            if version is not None:
                consent_version_label = version.version

        # Preferences
        pref_result = await self.db.execute(select(Preference).where(Preference.user_id == user.id))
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
            select(func.count(MessageReport.id)).where(MessageReport.reporter_id == user.id)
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
