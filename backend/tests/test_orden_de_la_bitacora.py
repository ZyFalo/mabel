"""El listado y el CSV de la bitácora tienen un orden total (PER2-03).

(Desde E-4, cambio `rendimiento`, el CSV recorre la bitácora por clave, en lotes de
500, y no con las páginas del listado; las dos últimas pruebas de este archivo
vigilan que su corte siga siendo el mismo en todos los lotes. El recorrido mismo, en
`test_exportaciones_sin_offset.py` y `tests/postgres/test_exportaciones_por_clave.py`.)

Qué protege. `list_with_filters` ordenaba solo por `created_at` y paginaba con
OFFSET. Las filas con la misma marca de tiempo —las de una acción en bloque,
porque `now()` en PostgreSQL es la hora de inicio de la transacción— no
tenían un orden estable entre páginas, y la exportación CSV, que recorre la
bitácora de 100 en 100, repetía unas y perdía otras. Reproducido el
2026-09-26 contra el Postgres local: 250 filas con la misma hora, recorridas
sin filtro, dieron 134 distintas, 116 repetidas y 116 ausentes.

Los dobles de sesión no ejecutan ORDER BY ni OFFSET, así que aquí no se
puede reproducir el defecto: se comprueba la sentencia, compilada con el
dialecto de PostgreSQL, con cada filtro del panel. La reproducción contra la
base local está anotada en `openspec/changes/archive/2026-09-27-privacidad-y-auditoria/tasks.md`.

La segunda causa del mismo síntoma, tras la revisión del 2026-09-26: las filas
que se escriben MIENTRAS se exporta. La exportación fija un corte al empezar
y lo usa en todos los lotes.
"""

from __future__ import annotations

import re
import uuid
from datetime import UTC, date, datetime
from types import SimpleNamespace
from typing import Any

import pytest
from sqlalchemy.dialects import postgresql

from app.core.config import settings
from app.repositories.audit_log_repository import LOTE_DE_EXPORTACION, AuditLogRepository
from app.routers.admin import audit_logs_router
from tests.support import FakeAsyncSession, make_user, peticion


class _Resultado:
    def scalars(self) -> _Resultado:
        return self

    def all(self) -> list:
        return []

    def scalar_one(self) -> int:
        return 0


class _Sesion:
    def __init__(self) -> None:
        self.sentencias: list[Any] = []

    async def execute(self, stmt: Any) -> _Resultado:
        self.sentencias.append(stmt)
        return _Resultado()


FILTROS = {
    "sin filtros": {},
    "por acción": {"action": "view_user"},
    "por rol": {"actor_role": "clinical_reviewer"},
    "por actor": {"actor_ids": [uuid.uuid4()]},
    "por fechas": {"from_date": datetime(2026, 9, 1, tzinfo=UTC), "to_date": datetime(2026, 9, 30, tzinfo=UTC)},
}


@pytest.mark.parametrize("filtros", FILTROS.values(), ids=FILTROS.keys())
async def test_el_listado_desempata_por_id(filtros):
    db = _Sesion()

    await AuditLogRepository(db).list_with_filters(page=2, page_size=100, **filtros)

    paginadas = [s for s in db.sentencias if getattr(s, "_order_by_clauses", ())]
    assert len(paginadas) == 1, "no se encontró la consulta paginada del listado"
    sql = str(paginadas[0].compile(dialect=postgresql.dialect()))
    orden = " ".join(re.search(r"ORDER BY (.+?) LIMIT", sql, re.S).group(1).split())
    assert orden == "audit_logs.created_at DESC, audit_logs.id DESC", (
        f"el listado ordena por «{orden}»: sin desempate, las filas con la misma hora "
        "se repiten o se pierden entre páginas"
    )


def _fila_de_bitacora() -> Any:
    return SimpleNamespace(
        id=uuid.uuid4(),
        actor_id=uuid.uuid4(),
        actor_role="admin",
        action="view_user",
        target_type="user",
        target_id=uuid.uuid4(),
        created_at=datetime.now(UTC),
        ip_address=None,
        detail=None,
    )


async def test_la_exportacion_no_ve_lo_que_se_escribe_mientras_tanto(monkeypatch):
    """El CSV recorre la bitácora con un corte fijo, el mismo en todos los lotes.

    Con OFFSET, cada fila escrita durante la exportación entraba arriba (orden
    DESC) y desplazaba las páginas siguientes: la última fila de una página
    salía repetida en la siguiente. Con el corte, lo escrito después de
    empezar no entra en ningún lote.
    """
    monkeypatch.setattr(settings, "EXPORT_PSEUDONYM_KEY", "clave-de-prueba")
    cortes: list[datetime | None] = []

    async def lotes(self, **filtros):
        cortes.append(filtros["to_date"])
        # Un lote completo y otro corto: la exportación pide el siguiente a partir del primero.
        return [_fila_de_bitacora() for _ in range(LOTE_DE_EXPORTACION if len(cortes) == 1 else 3)]

    monkeypatch.setattr(AuditLogRepository, "list_for_export_batch", lotes)
    antes = datetime.now(UTC)

    respuesta = await audit_logs_router.export_admin_logs_csv(
        request=peticion(),
        actor_id=None,
        actor_role=None,
        action=None,
        from_=None,
        to=None,
        current_user=make_user("admin"),
        db=FakeAsyncSession(),
    )
    filas = [fila async for fila in respuesta.body_iterator]

    assert len(filas) == 1 + LOTE_DE_EXPORTACION + 3, "la exportación no recorrió los dos lotes"
    assert len(cortes) == 2 and None not in cortes, f"algún lote se pidió sin corte: {cortes}"
    assert cortes[0] == cortes[1], "cada lote se pidió con un corte distinto"
    assert antes <= cortes[0] <= datetime.now(UTC)


async def test_el_corte_no_amplia_un_rango_pedido(monkeypatch):
    """Si se pidió «hasta» una fecha pasada, el corte no la cambia."""
    monkeypatch.setattr(settings, "EXPORT_PSEUDONYM_KEY", "clave-de-prueba")
    cortes: list[datetime | None] = []

    async def vacia(self, **filtros):
        cortes.append(filtros["to_date"])
        return []

    monkeypatch.setattr(AuditLogRepository, "list_for_export_batch", vacia)
    respuesta = await audit_logs_router.export_admin_logs_csv(
        request=peticion(),
        actor_id=None,
        actor_role=None,
        action=None,
        from_=None,
        to=date(2026, 9, 1),
        current_user=make_user("admin"),
        db=FakeAsyncSession(),
    )
    [fila async for fila in respuesta.body_iterator]

    assert cortes and cortes[0].date() == date(2026, 9, 1)
