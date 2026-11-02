"""Lo que el diálogo anuncia al apagar el historial es lo que el servidor hace (revisión del 2026-11-01).

Apagar el historial borra para siempre o solo oculta, según el consentimiento, y el
diálogo tiene que decirlo ANTES de pedir la confirmación (Ley 1581, art. 4). Lo
deducía de `scope` en `GET /users/me/consent-status`, que solo llega con estado
`ok`, mientras el servidor decide con el último consentimiento no revocado de
cualquier versión (`HistoryService._get_active_scope`). Con una versión nueva
publicada, el diálogo anunciaba «Se borran para siempre» y el servidor ocultaba y
conservaba.

Ahora la decisión es una, `HistoryService.que_hara_apagar_el_historial`, y esa ruta
la anuncia en `al_apagar_historial`. Esta es la prueba de propiedad: en cada estado
de consentimiento, lo que anuncia el campo coincide con lo que `toggle-off` hace de
verdad con las sesiones. Se recorre por HTTP, con el doble de `tests/support.py`,
que evalúa el WHERE, el ORDER BY y el LIMIT de los consentimientos. Contra PostgreSQL,
con filas de verdad: `tests/postgres/test_apagar_el_historial_en_postgres.py`.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.sql.dml import Delete, Update

from app.core.database import get_db
from app.middleware.auth import get_current_user
from app.models.consent import Consent
from app.models.consent_version import ConsentVersion
from app.models.preference import Preference
from app.models.session import Session
from app.routers import consent_router, data_control_router
from tests.support import FakeAsyncSession, FakeResult, _entidad, cumple_el_where, make_user

ANTES = datetime(2026, 9, 1, 12, 0, tzinfo=UTC)
DESPUES = ANTES + timedelta(days=30)

# Cada estado: los consentimientos (versión, alcance, revocado), del más viejo al más
# nuevo; el `status` que da `get_consent_status`; y lo que el servidor tiene que hacer.
ESTADOS = [
    ("ninguno", [], "no_consent", "hard_delete"),
    ("solo_uso", [("activa", "solo_uso", False)], "ok", "hard_delete"),
    ("uso_mejora_anon", [("activa", "uso_mejora_anon", False)], "ok", "soft_hide"),
    ("uso_investigacion", [("activa", "uso_investigacion", False)], "ok", "soft_hide"),
    ("revocado", [("activa", "uso_investigacion", True)], "revoked", "hard_delete"),
    # El caso que el diálogo contaba al revés: sin `scope` en la respuesta, «se borran
    # para siempre», y el servidor conserva.
    ("version_nueva_con_estudio", [("vieja", "uso_investigacion", False)], "new_version_required", "soft_hide"),
    ("version_nueva_solo_uso", [("vieja", "solo_uso", False)], "new_version_required", "hard_delete"),
    (
        "v2_revocada_con_v1_estudio",
        [("vieja", "uso_investigacion", False), ("activa", "uso_investigacion", True)],
        "revoked",
        "soft_hide",
    ),
    (
        "v2_revocada_con_v1_solo_uso",
        [("vieja", "solo_uso", False), ("activa", "uso_investigacion", True)],
        "revoked",
        "hard_delete",
    ),
]


class _BaseConHistorial(FakeAsyncSession):
    """El doble de siempre, que además aplica el `DELETE` y el `UPDATE` de `sessions` y sirve la preferencia."""

    def __init__(self, *args, preferencia=None, **kwargs) -> None:
        super().__init__(*args, **kwargs)
        self.preferencia = preferencia

    async def execute(self, stmt):
        if isinstance(stmt, Delete) and stmt.table.name == "sessions":
            borradas = [s for s in self.sesiones if cumple_el_where(stmt.whereclause, s)]
            self.sesiones = [s for s in self.sesiones if s not in borradas]
            return SimpleNamespace(rowcount=len(borradas))
        if isinstance(stmt, Update) and stmt.table.name == "sessions":
            tocadas = [s for s in self.sesiones if cumple_el_where(stmt.whereclause, s)]
            for sesion in tocadas:
                sesion.hidden_at = DESPUES
            return SimpleNamespace(rowcount=len(tocadas))
        if "count(" in str(stmt).lower():
            return SimpleNamespace(scalar=lambda: 3)
        if _entidad(stmt) is Preference:
            return SimpleNamespace(scalar_one_or_none=lambda: self.preferencia)
        if _entidad(stmt) is Session:
            # `select(Session.id)`: el doble de siempre devolvería las filas enteras.
            return FakeResult([s.id for s in self.sesiones if cumple_el_where(stmt.whereclause, s)])
        return await super().execute(stmt)


def _sesion(usuario: uuid.UUID) -> Session:
    return Session(
        id=uuid.uuid4(),
        user_id=usuario,
        started_at=ANTES,
        ended_at=None,
        topic_hint=None,
        meta=None,
        checkin_opt_in=False,
        checkin_payload=None,
        checkin_completed_at=None,
        avatar_used=False,
        hidden_at=None,
    )


def _montar(consentimientos: list[tuple[str, str, bool]]) -> SimpleNamespace:
    alumno = make_user(role="student")
    activa = ConsentVersion(id=uuid.uuid4(), version="v3", title="t", body="b", status="active")
    vieja = ConsentVersion(id=uuid.uuid4(), version="v2", title="t", body="b", status="archived")
    versiones = {"activa": activa, "vieja": vieja}
    filas = [
        Consent(
            id=uuid.uuid4(),
            user_id=alumno.id,
            scope=alcance,
            accepted_at=ANTES + timedelta(days=indice),
            revoked_at=DESPUES if revocado else None,
            consent_version_id=versiones[version].id,
        )
        for indice, (version, alcance, revocado) in enumerate(consentimientos)
    ]
    suya, ajena = _sesion(alumno.id), _sesion(uuid.uuid4())
    db = _BaseConHistorial(
        consentimientos=filas,
        versiones=[activa, vieja],
        sesiones=[suya, ajena],
        preferencia=SimpleNamespace(save_history=True),
    )
    return SimpleNamespace(alumno=alumno, db=db, suya=suya, ajena=ajena)


def _app(h: SimpleNamespace) -> httpx.AsyncClient:
    app = FastAPI()
    app.include_router(consent_router.router, prefix="/api/v1")
    app.include_router(data_control_router.router, prefix="/api/v1")

    async def _db():
        yield h.db

    app.dependency_overrides[get_db] = _db
    app.dependency_overrides[get_current_user] = lambda: h.alumno
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")


@pytest.mark.parametrize(
    ("consentimientos", "estado_esperado", "comportamiento"),
    [fila[1:] for fila in ESTADOS],
    ids=[fila[0] for fila in ESTADOS],
)
async def test_lo_que_anuncia_es_lo_que_hace(consentimientos, estado_esperado, comportamiento):
    h = _montar(consentimientos)

    async with _app(h) as cliente:
        anuncio = (await cliente.get("/api/v1/users/me/consent-status")).json()
        resultado = (await cliente.post("/api/v1/users/me/history/toggle-off")).json()

    assert anuncio["status"] == estado_esperado, "la premisa falló: el estado no es el de este caso"
    assert anuncio["al_apagar_historial"] == comportamiento
    assert resultado["behavior"] == anuncio["al_apagar_historial"], (
        f"el diálogo anunció «{anuncio['al_apagar_historial']}» y el servidor hizo «{resultado['behavior']}»"
    )
    if comportamiento == "hard_delete":
        assert h.suya not in h.db.sesiones, "anunció un borrado y la conversación sigue ahí"
    else:
        assert h.suya in h.db.sesiones, "anunció que se conservan y la conversación se borró"
        assert h.suya.hidden_at is not None, "anunció que se ocultan y la conversación sigue a la vista"
    assert h.ajena in h.db.sesiones and h.ajena.hidden_at is None, "se tocó la conversación de otra persona"
    assert h.db.preferencia.save_history is False


async def test_el_alcance_solo_se_nombra_con_un_consentimiento_vigente():
    # `scope` no cambia de significado: es lo que nombra el diálogo, y solo con estado `ok`.
    async with _app(_montar([("activa", "uso_investigacion", False)])) as cliente:
        vigente = (await cliente.get("/api/v1/users/me/consent-status")).json()
    async with _app(_montar([("vieja", "uso_investigacion", False)])) as cliente:
        con_version_nueva = (await cliente.get("/api/v1/users/me/consent-status")).json()

    assert vigente["scope"] == "uso_investigacion"
    assert con_version_nueva["scope"] is None
    assert con_version_nueva["al_apagar_historial"] == "soft_hide"


async def test_la_ruta_que_corre_en_cada_peticion_no_lo_calcula():
    # `require_consent` llama a `ConsentService.get_consent_status` en cada petición:
    # esa no puede pagar otra consulta por algo que solo le interesa al diálogo.
    from app.repositories.consent_repository import ConsentRepository
    from app.repositories.consent_version_repository import ConsentVersionRepository
    from app.services.consent_service import ConsentService

    h = _montar([("activa", "solo_uso", False)])
    servicio = ConsentService(ConsentRepository(h.db), ConsentVersionRepository(h.db), db=h.db)

    estado = await servicio.get_consent_status(h.alumno.id)

    assert estado.al_apagar_historial is None
    assert all("consents.revoked_at IS NULL" not in str(s) for s in h.db.statements)
