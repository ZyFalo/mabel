"""Los listados paginados del panel tienen un orden total.

El mismo defecto que PER2-03 encontró en la bitácora, visto por la revisión
del 2026-09-26 en otros dos listados: reportes y usuarios ordenaban solo por
`created_at` y paginaban con OFFSET, así que dos filas con la misma marca de
tiempo podían salir en las dos páginas o en ninguna. La cola de crisis ya
desempataba por `id` (`safety_event_repository`).

Como en `test_orden_de_la_bitacora.py`, los dobles no ejecutan el orden: se
compila la sentencia con el dialecto de PostgreSQL y se lee su ORDER BY.
"""

from __future__ import annotations

import re
from typing import Any

import pytest
from sqlalchemy.dialects import postgresql

from app.repositories.message_report_repository import MessageReportRepository
from app.services.admin.users_service import AdminUsersService


class _Resultado:
    def scalars(self) -> _Resultado:
        return self

    def all(self) -> list:
        return []

    def scalar_one(self) -> int:
        return 0

    def scalar_one_or_none(self) -> None:
        return None


class _Sesion:
    def __init__(self) -> None:
        self.sentencias: list[Any] = []

    async def execute(self, stmt: Any) -> _Resultado:
        self.sentencias.append(stmt)
        return _Resultado()


def _ordenes(sesion: _Sesion, tabla: str) -> list[str]:
    ordenes = []
    for stmt in sesion.sentencias:
        sql = str(stmt.compile(dialect=postgresql.dialect()))
        encontrado = re.search(r"ORDER BY (.+?)(?: LIMIT| OFFSET|$)", sql, re.S)
        if encontrado and f"FROM {tabla}" in sql:
            ordenes.append(" ".join(encontrado.group(1).split()))
    return ordenes


async def test_los_reportes_desempatan_por_id():
    db = _Sesion()
    await MessageReportRepository(db).list_with_filters(page=2, page_size=20)

    assert _ordenes(db, "message_reports") == ["message_reports.created_at DESC, message_reports.id DESC"]


@pytest.mark.parametrize("consent_status", [None, "ok"], ids=["paginado en SQL", "paginado en Python"])
async def test_los_usuarios_desempatan_por_id(consent_status):
    db = _Sesion()
    await AdminUsersService(db).list_users(consent_status=consent_status, page=2, page_size=20)

    assert "users.created_at DESC, users.id DESC" in _ordenes(db, "users"), _ordenes(db, "users")
