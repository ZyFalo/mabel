"""Lo que el panel cambia deja su fila en la bitácora.

Qué protege. La bitácora es la evidencia de cumplimiento del piloto: dice quién
hizo qué y cuándo. Revisar un reporte, revisar un evento de seguridad y
reactivar una cuenta escriben su fila en la misma transacción que el cambio
(D-12), pero ninguna prueba lo comprobaba: quitar la escritura dejaba la suite
en verde. Lo registró el cambio ⑬ `coherencia-del-panel` (mutaciones M23 y
M23b), y la reactivación (M23c) se añadió al llevarlo a `repaso-del-panel`, el
2026-10-17.

Cada acción pasa aquí por su servicio real con el doble de `tests/support.py`,
que guarda lo que se añade a la sesión, y tiene que dejar exactamente una fila,
con su acción, su destino y el administrador como actor.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

import pytest

from app.models.message_report import MessageReport
from app.models.safety_event import SafetyEvent
from app.services.admin.reports_service import AdminReportsService
from app.services.admin.safety_events_service import AdminSafetyEventsService
from app.services.admin.users_service import AdminUsersService
from tests.support import FakeAsyncSession, make_user

ADMIN = make_user("admin")
CUANDO = datetime(2026, 10, 14, 15, 0, tzinfo=UTC)


async def _pasar_un_reporte_a_revisado():
    reporte = MessageReport(
        id=uuid.uuid4(),
        message_id=uuid.uuid4(),
        reporter_id=uuid.uuid4(),
        reason="harmful",
        details=None,
        status="open",
        severity=3,
        created_at=CUANDO,
        updated_at=None,
    )
    db = FakeAsyncSession([ADMIN], reportes=[reporte])

    await AdminReportsService(db).update_report_status(
        report_id=reporte.id, new_status="triaged", notes=None, admin_id=ADMIN.id
    )
    return db, reporte.id, reporte.status == "triaged"


async def _pasar_un_evento_a_revisado():
    evento = SafetyEvent(
        id=uuid.uuid4(),
        user_id=uuid.uuid4(),
        session_id=uuid.uuid4(),
        event_type="risk_detected",
        payload={"severity": 4, "keywords": ["no puedo más"]},
        status="active",
        created_at=CUANDO,
    )
    db = FakeAsyncSession([ADMIN], eventos=[evento])

    await AdminSafetyEventsService(db).update_event_status(
        event_id=evento.id, new_status="reviewed", notes=None, admin_id=ADMIN.id, actor_role="admin"
    )
    return db, evento.id, evento.status == "reviewed"


async def _reactivar_una_cuenta():
    estudiante = make_user("student", disabled_at=CUANDO, disabled_reason="incumplimiento de las normas de uso")
    db = FakeAsyncSession([ADMIN, estudiante])

    await AdminUsersService(db).enable_user(estudiante.id, admin_id=ADMIN.id)
    return db, estudiante.id, estudiante.disabled_at is None


# Cada acción, la fila que tiene que dejar y sobre qué.
ACCIONES = {
    "reporte": (_pasar_un_reporte_a_revisado, "review_report", "message_report"),
    "evento": (_pasar_un_evento_a_revisado, "review_safety_event", "safety_event"),
    "reactivar": (_reactivar_una_cuenta, "enable_user", "user"),
}


@pytest.mark.parametrize("accion", list(ACCIONES))
async def test_deja_una_fila_con_el_administrador_como_actor(accion):
    hacer, que, sobre = ACCIONES[accion]

    db, objetivo, cambio = await hacer()

    assert cambio and db.commit_count == 1, f"la premisa falló: «{accion}» no cambió nada o no lo confirmó"
    assert db.audit_actions == [que], (
        f"{accion}: la bitácora tiene {db.audit_actions} y tenía que tener una sola fila «{que}»: "
        f"el cambio queda sin rastro de quién lo hizo"
    )
    fila = db.audit_rows[0]
    assert (fila.actor_id, fila.actor_role) == (ADMIN.id, "admin"), "la fila no dice que fue el administrador"
    assert (fila.target_type, fila.target_id) == (sobre, objetivo), "la fila no dice sobre qué se hizo"
