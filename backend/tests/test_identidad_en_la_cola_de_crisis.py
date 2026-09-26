"""La identidad del estudiante en la cola de crisis: solo para el revisor clínico, y con rastro.

Qué protege. El contrato D-29 separa a quien opera el sistema (`admin`) de
quien atiende a las personas (`clinical_reviewer`): solo el segundo puede
saber qué estudiante está detrás de un evento de crisis. Esa decisión la
toma una línea, `_reveals_identity` en `routers/admin/safety_events_router.py`,
y el servicio la obedece en el listado y en el PATCH. Hasta el 2026-09-25
ninguna prueba vigilaba nada de eso: con `_reveals_identity` invertida en
memoria pasaban las 595 pruebas, y la ruta real le entregaba la identidad
al administrador (R2-3 / Q-1 de `docs/AUDITORIA_CODIGO_2026-09-24.md`).

Lo que vigila, por orden de gravedad:

1. **El administrador no recibe la identidad**, ni en el listado ni en la
   respuesta del PATCH, **y el servicio ni siquiera la lee**. Lo que no se
   lee no se puede escapar por un campo, una traza o un CSV futuros.
2. **Cada revelación deja una fila `view_student_identity`, y solo una.**
   Exponer quién está en crisis solo es defendible si queda constancia de
   quién lo miró. Una fila por consulta, no por evento.
3. **El revisor clínico sí recibe la identidad**, también en el PATCH. Es la
   mitad que se rompe en silencio: un arreglo demasiado celoso le borraría
   el correo del estudiante justo después de marcar el evento.

Montaje. Sin base de datos, como el resto de las baterías del panel. La
ruta y el servicio son los reales; solo se sustituyen los cuatro métodos
de acceso a datos de `SafetyEventRepository`, y la sesión es
`FakeAsyncSession`, que registra las filas de la bitácora. Así la prueba
atraviesa el cableado real: la ruta decide con `_reveals_identity` y el
servicio bifurca con esa bandera.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

import pytest

from app.models.safety_event import SafetyEvent
from app.models.user import User
from app.repositories.safety_event_repository import SafetyEventRepository
from app.routers.admin import safety_events_router as ruta
from app.schemas.admin import SafetyEventStatusUpdate
from tests.support import FakeAsyncSession, make_user, peticion

NOMBRE = "Ana Pérez"
CORREO = "ana.perez@academia.umb.edu.co"


def evento(user_id: uuid.UUID | None, status: str = "active") -> SafetyEvent:
    return SafetyEvent(
        id=uuid.uuid4(),
        user_id=user_id,
        session_id=uuid.uuid4(),
        event_type="risk_detected",
        payload={"severity": 4},
        status=status,
        created_at=datetime.now(UTC),
    )


class Datos:
    """Lo que «hay» en la tabla, y cuántas veces se leyó una identidad."""

    def __init__(self, eventos: list[SafetyEvent], estudiantes: list[User]) -> None:
        self.eventos = eventos
        self.estudiantes = {e.id: e for e in estudiantes}
        self.identidades_leidas = 0


@pytest.fixture
def estudiante() -> User:
    return make_user(email=CORREO, display_name=NOMBRE)


@pytest.fixture
def datos(monkeypatch, estudiante) -> Datos:
    d = Datos([evento(estudiante.id)], [estudiante])

    async def list_with_filters(self, **_):
        return list(d.eventos), len(d.eventos)

    async def get_students_for(self, user_ids):
        d.identidades_leidas += 1
        return {uid: d.estudiantes[uid] for uid in user_ids if uid in d.estudiantes}

    async def get_by_id(self, event_id):
        return next((e for e in d.eventos if e.id == event_id), None)

    async def update_status(self, event_id, new_status, **_):
        e = await get_by_id(self, event_id)
        e.status = new_status
        return e

    for nombre, funcion in {
        "list_with_filters": list_with_filters,
        "get_students_for": get_students_for,
        "get_by_id": get_by_id,
        "update_status": update_status,
    }.items():
        monkeypatch.setattr(SafetyEventRepository, nombre, funcion)
    return d


async def listar(usuario: User, db: FakeAsyncSession):
    return await ruta.list_admin_safety_events(
        request=peticion(),
        event_type=None,
        severity=None,
        status_filter=None,
        from_=None,
        to=None,
        page=1,
        page_size=20,
        current_user=usuario,
        db=db,
    )


async def cambiar_estado(usuario: User, db: FakeAsyncSession, event_id: uuid.UUID):
    return await ruta.patch_admin_safety_event(
        event_id=event_id,
        body=SafetyEventStatusUpdate(status="reviewed"),
        request=peticion(),
        current_user=usuario,
        db=db,
    )


class TestQuienVeLaIdentidad:
    async def test_el_revisor_clinico_ve_la_identidad(self, datos):
        pagina = await listar(make_user("clinical_reviewer"), FakeAsyncSession())

        alumno = pagina.items[0].student
        assert alumno is not None and alumno.status == "available"
        assert (alumno.display_name, alumno.email) == (NOMBRE, CORREO)

    async def test_el_administrador_recibe_la_cola_sin_identidad(self, datos):
        db = FakeAsyncSession()
        pagina = await listar(make_user("admin"), db)

        assert pagina.items[0].student is None, "el administrador recibió la identidad del estudiante (D-29)"
        assert datos.identidades_leidas == 0, "el servicio leyó la identidad para el administrador"
        assert "view_student_identity" not in db.audit_actions

    async def test_el_patch_del_administrador_no_revela(self, datos):
        item = await cambiar_estado(make_user("admin"), FakeAsyncSession(), datos.eventos[0].id)

        assert item.student is None, "el PATCH le devolvió la identidad al administrador (D-29)"
        assert datos.identidades_leidas == 0, "el PATCH leyó la identidad para el administrador"

    async def test_el_patch_del_revisor_trae_la_identidad(self, datos):
        """El panel fusiona la respuesta sobre la fila: sin identidad, se la borraría."""
        item = await cambiar_estado(make_user("clinical_reviewer"), FakeAsyncSession(), datos.eventos[0].id)

        assert item.student is not None and item.student.email == CORREO


class TestRastroDeLaRevelacion:
    async def test_cada_revelacion_escribe_una_fila(self, datos, estudiante):
        # Dos eventos de la misma persona y uno de una cuenta eliminada.
        datos.eventos += [evento(estudiante.id), evento(None)]
        db = FakeAsyncSession()

        await listar(make_user("clinical_reviewer"), db)

        filas = [f for f in db.audit_rows if f.action == "view_student_identity"]
        assert len(filas) == 1, f"se esperaba una fila de revelación por consulta, hubo {len(filas)}"
        assert filas[0].detail["count"] == 2, "cuenta los eventos revelados, no la cuenta eliminada"
        assert filas[0].detail["student_ids"] == [str(estudiante.id)], "una persona con dos eventos es una persona"

    async def test_sin_nadie_que_revelar_no_se_escribe_nada(self, datos):
        datos.eventos[:] = [evento(None)]
        db = FakeAsyncSession()

        await listar(make_user("clinical_reviewer"), db)

        assert "view_student_identity" not in db.audit_actions
