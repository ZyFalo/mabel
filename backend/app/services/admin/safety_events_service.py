"""Admin Safety Events service — Capability 3 (admin-reports-safety).

Business rules:
- D-03: NEVER include `messages.content`. Items carry metadata + sanitized payload.
- D-07: paginated `{items, total, page, page_size}`.
- D-08: CSV anonymizes id-like columns. Desde el 2026-09-21 con HMAC y clave
  del despliegue; el `sha256(value)[:16]` anterior era precalculable y aquí
  permitía asociar una persona con su evento de crisis.
- D-12: action + audit log committed atomically.
- State machine for safety events:
    active   -> reviewed
    reviewed -> resolved
    Anything else SHALL raise INVALID_TRANSITION (409).
- Fase 3 (2026-09-14): la identidad del estudiante se expone SOLO al rol
  `clinical_reviewer`, nunca al administrador técnico, y cada lectura de
  identidad deja rastro en `audit_logs`.
"""

from __future__ import annotations

import uuid
from datetime import date

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.anonimizacion import EVENTOS, seudonimo
from app.models.safety_event import SafetyEvent
from app.models.user import User
from app.repositories.safety_event_repository import SafetyEventRepository
from app.schemas.admin import SafetyEventAdminItem, SafetyEventNote, SafetyEventStudent
from app.services.audit_service import audit_log_action

_ALLOWED_TRANSITIONS: dict[str, set[str]] = {
    "active": {"reviewed"},
    "reviewed": {"resolved"},
    "resolved": set(),
}

# Keys we refuse to leak even if a buggy caller stored them in payload.
_FORBIDDEN_PAYLOAD_KEYS = frozenset({"content", "message", "text", "raw_message"})

# `admin_notes` sí es nuestro y no filtra nada, pero desde fase 3 se devuelve
# como `notes_history` estructurado. Dejarlo también dentro del JSON crudo lo
# pintaría dos veces en la ficha del evento: una como historial legible y otra
# como ruido dentro del bloque de payload.
_PAYLOAD_KEYS_RENDERED_APART = frozenset({"admin_notes"})


def _truncate_id(value: uuid.UUID | None, length: int = 8) -> str | None:
    if value is None:
        return None
    return str(value)[:length]


def _extract_severity(payload: dict | None) -> int | None:
    if not payload:
        return None
    sev = payload.get("severity")
    if sev is None:
        return None
    try:
        return int(sev)
    except (TypeError, ValueError):
        return None


def _sanitize_payload(payload: dict | None) -> dict | None:
    """Remove forbidden keys (D-03) and the ones rendered apart."""
    if not payload:
        return payload
    hidden = _FORBIDDEN_PAYLOAD_KEYS | _PAYLOAD_KEYS_RENDERED_APART
    return {k: v for k, v in payload.items() if k not in hidden}


def _extract_notes_history(payload: dict | None) -> list[SafetyEventNote]:
    """Build the review history from `payload.admin_notes`.

    Por qué existe esto: el panel pinta un «Historial de revisiones» desde
    hace meses y el backend NUNCA envió el campo `notes_history`, así que la
    ficha decía «Aún no hay revisiones registradas» para siempre. Encima el
    frontend leía la clave `notes` mientras el repositorio escribe `note`, de
    modo que incluso enviándolo habría salido vacío. El trabajo del revisor
    solo era visible como JSON crudo dentro del payload.

    Toleramos las dos claves — `note` (la que se escribe de verdad) y `notes`
    (por si quedaran filas antiguas) — y respetamos el orden guardado, que es
    el cronológico de escritura.
    """
    if not payload:
        return []
    raw = payload.get("admin_notes")
    if not isinstance(raw, list):
        return []

    history: list[SafetyEventNote] = []
    for entry in raw:
        if not isinstance(entry, dict):
            # Una fila con basura no debe tumbar la ficha entera: `payload`
            # es JSONB libre y nadie garantiza la forma.
            continue
        note = entry.get("note")
        if note is None:
            note = entry.get("notes")
        history.append(
            SafetyEventNote(
                at=str(entry["at"]) if entry.get("at") is not None else None,
                status=str(entry["status"]) if entry.get("status") is not None else None,
                note=str(note) if note is not None else None,
                by_role=str(entry["by_role"]) if entry.get("by_role") is not None else None,
            )
        )
    return history


def _build_student(
    event: SafetyEvent,
    students_by_id: dict[uuid.UUID, User],
) -> SafetyEventStudent:
    """Resolve the student behind one event, or say the account is gone.

    Dos caminos llevan a lo mismo (ver `SafetyEventRepository.get_students_for`):
    `user_id IS NULL` porque la cuenta se eliminó y el FK es SET NULL, o un
    `user_id` que ya no resuelve. Para quien revisa, ambos significan «esta
    persona ya no está en el sistema».
    """
    if event.user_id is None:
        return SafetyEventStudent(status="deleted")
    user = students_by_id.get(event.user_id)
    if user is None:
        return SafetyEventStudent(status="deleted")
    return SafetyEventStudent(
        status="available",
        user_id=user.id,
        # Sin enmascarar: el revisor clínico necesita poder escribirle al
        # estudiante. Es justo el privilegio que define el rol.
        display_name=user.display_name or None,
        email=user.email,
        cohort=user.cohort,
    )


def _to_item(
    event: SafetyEvent,
    student: SafetyEventStudent | None = None,
) -> SafetyEventAdminItem:
    return SafetyEventAdminItem(
        id=event.id,
        event_type=event.event_type,
        session_id_truncated=_truncate_id(event.session_id, 8),
        severity=_extract_severity(event.payload),
        status=event.status,
        created_at=event.created_at,
        payload=_sanitize_payload(event.payload),
        notes_history=_extract_notes_history(event.payload),
        student=student,
    )


class AdminSafetyEventsService:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db
        self.repo = SafetyEventRepository(db)

    async def list_events(
        self,
        event_type: str | None,
        severity: int | None,
        status: str | None,
        from_date: date | None,
        to_date: date | None,
        page: int,
        page_size: int,
        reveal_identity: bool,
        actor_id: uuid.UUID,
        actor_role: str,
        ip: str | None = None,
    ) -> tuple[list[SafetyEventAdminItem], int]:
        events, total = await self.repo.list_with_filters(
            event_type=event_type,
            severity=severity,
            status=status,
            from_date=from_date,
            to_date=to_date,
            page=page,
            page_size=page_size,
        )

        if not reveal_identity:
            return [_to_item(e) for e in events], total

        students_by_id = await self.repo.get_students_for({e.user_id for e in events if e.user_id is not None})
        items: list[SafetyEventAdminItem] = []
        revealed: list[tuple[SafetyEvent, SafetyEventStudent]] = []
        for event in events:
            student = _build_student(event, students_by_id)
            items.append(_to_item(event, student=student))
            if student.status == "available":
                revealed.append((event, student))

        if revealed:
            # Sí, es un GET que escribe. Hay precedente en este mismo archivo
            # (`export_csv_rows` audita y hace commit dentro de un GET) y aquí
            # es aún más necesario: exponer la identidad de un estudiante en
            # crisis solo es defendible si queda constancia de quién la miró.
            # Una fila por consulta, no una por evento — el detalle va en
            # `details`, y así la bitácora conserva la unidad real del acto
            # («abrió la cola con estos filtros y vio estas N personas»).
            await audit_log_action(
                self.db,
                actor_id=actor_id,
                actor_role=actor_role,
                action="view_student_identity",
                target_type="safety_event",
                target_id=None,
                details={
                    "event_ids": [str(e.id) for e, _ in revealed],
                    # Sin repetidos y en orden estable: una persona con seis
                    # eventos en la misma página se veía seis veces, y quien
                    # audite esto pregunta "a cuántas personas vio", no
                    # "cuántas filas". `count` sigue contando eventos.
                    "student_ids": sorted({str(s.user_id) for _, s in revealed}),
                    "count": len(revealed),
                    "filters": {
                        "event_type": event_type,
                        "severity": severity,
                        "status": status,
                        "from": from_date.isoformat() if from_date else None,
                        "to": to_date.isoformat() if to_date else None,
                    },
                },
                ip=ip,
            )
            await self.db.commit()
        # Si no se reveló ninguna identidad no se registra nada: una página
        # vacía, o una consulta del administrador técnico (que nunca recibe
        # identidades), llenarían la bitácora de ruido y enterrarían las
        # lecturas reales, que son las que hay que poder auditar.

        return items, total

    async def count_pending(self) -> int:
        """Count safety events still in `active` (untouched by any reviewer)."""
        return await self.repo.count_by_status("active")

    async def update_event_status(
        self,
        event_id: uuid.UUID,
        new_status: str,
        notes: str | None,
        admin_id: uuid.UUID,
        actor_role: str,
        reveal_identity: bool = False,
        ip: str | None = None,
    ) -> SafetyEventAdminItem:
        event = await self.repo.get_by_id(event_id)
        if event is None:
            raise ValueError("SAFETY_EVENT_NOT_FOUND")

        allowed = _ALLOWED_TRANSITIONS.get(event.status, set())
        if new_status not in allowed:
            raise ValueError("INVALID_TRANSITION")

        updated = await self.repo.update_status(
            event_id=event_id,
            new_status=new_status,
            notes=notes,
            actor_id=admin_id,
            actor_role=actor_role,
        )
        assert updated is not None

        await audit_log_action(
            self.db,
            actor_id=admin_id,
            # Antes iba "admin" escrito a mano, lo que etiquetaba como
            # administrador técnico cualquier revisión hecha por bienestar.
            actor_role=actor_role,
            action="review_safety_event",
            target_type="safety_event",
            target_id=updated.id,
            details={
                "status": new_status,
                "notes": notes,
                "previous_status": event.status if event.status != new_status else None,
            },
            ip=ip,
        )
        await self.db.commit()
        await self.db.refresh(updated)

        # La respuesta del PATCH tiene que traer la identidad igual que el
        # listado: el panel fusiona esta fila sobre la que ya tenía
        # (`{...row, ...updated}`), así que devolver `student: null` le
        # BORRARÍA al revisor el correo del estudiante justo después de
        # marcar el evento. No se audita otra vez como
        # `view_student_identity`: el `review_safety_event` de arriba ya
        # registra quién tocó este evento concreto, y la lectura previa del
        # listado ya quedó registrada.
        student: SafetyEventStudent | None = None
        if reveal_identity:
            students_by_id = await self.repo.get_students_for(
                {updated.user_id} if updated.user_id is not None else set()
            )
            student = _build_student(updated, students_by_id)
        return _to_item(updated, student=student)

    async def export_csv_rows(
        self,
        event_type: str | None,
        severity: int | None,
        status: str | None,
        from_date: date | None,
        to_date: date | None,
        admin_id: uuid.UUID,
        ip: str | None = None,
    ):
        """Yield anonymized CSV rows. Audit log + commit BEFORE streaming."""
        # Se recorren TODAS las páginas. Hasta el 2026-09-14 esto pedía una
        # sola de 100 y se detenía ahí: quien exportaba creía llevarse los
        # eventos filtrados y se llevaba los 100 más recientes, sin ningún
        # aviso. Es el mismo defecto que las columnas rotadas que se arregló
        # en la fase 1 — un archivo que parece válido y no lo es—, y pesa
        # igual, porque estos CSV son la evidencia de la tesis.
        # 100 es el techo que impone el repositorio (`min(page_size, 100)`).
        page_size = 100
        events = []
        page = 1
        while True:
            chunk, _ = await self.repo.list_with_filters(
                event_type=event_type,
                severity=severity,
                status=status,
                from_date=from_date,
                to_date=to_date,
                page=page,
                page_size=page_size,
            )
            events.extend(chunk)
            if len(chunk) < page_size:
                break
            page += 1

        await audit_log_action(
            self.db,
            actor_id=admin_id,
            actor_role="admin",
            action="export_data",
            target_type="safety_event",
            target_id=None,
            details={
                "resource": "safety_events",
                "filters": {
                    "event_type": event_type,
                    "severity": severity,
                    "status": status,
                    "from": from_date.isoformat() if from_date else None,
                    "to": to_date.isoformat() if to_date else None,
                },
                "rows": len(events),
            },
            ip=ip,
        )
        await self.db.commit()

        yield [
            "id",
            "event_type",
            "session_id_hash",
            "user_id_hash",
            "severity",
            "status",
            "created_at",
        ]
        for e in events:
            sev = _extract_severity(e.payload)
            # OJO: el orden de estos campos DEBE seguir el de la cabecera de
            # arriba. Hasta 2026-09 las filas emitían session_hash / user_hash /
            # event_type en las posiciones rotuladas event_type /
            # session_id_hash / user_id_hash: como los tres son TEXT, ni el CSV
            # ni el lector fallaban — el archivo salía "válido" pero con tres
            # columnas intercambiadas, y todo análisis hecho sobre él (el de la
            # tesis incluido) quedaba mal. Si añades una columna, tócala en
            # ambos sitios a la vez.
            yield [
                str(e.id),
                e.event_type,
                # Espacio propio (R-1, 2026-09-22): las exportaciones de investigación
                # las puede invertir el administrador con lo que ya tiene, así que un
                # evento no puede compartir espacio con ellas. Ver `anonimizacion.py`.
                seudonimo(e.session_id, ambito=EVENTOS) if e.session_id is not None else "",
                seudonimo(e.user_id, ambito=EVENTOS) if e.user_id is not None else "",
                "" if sev is None else str(sev),
                e.status,
                e.created_at.isoformat() if e.created_at else "",
            ]
