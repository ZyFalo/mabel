"""El listado de usuarios hace las mismas consultas sea cual sea la página (E-4, cambio `rendimiento`).

Qué protege. `AdminUsersService.list_users` pedía, por cada usuario de la página,
su último consentimiento y su recuento de conversaciones: 3 + 2N consultas (203
con páginas de 100), y con el filtro de consentimiento, 2 + M + 2P. Con 30
estudiantes no se nota; con cientos, cada visita al panel de usuarios son cientos
de idas y vueltas a la base, en una conexión que el resto de las rutas también
necesita (el pool es de 5 + 10).

Cómo se mide. Se cuenta cuántas sentencias llegan a la sesión con 3 usuarios y
con 30, y tienen que ser las mismas. Los valores que salen (el estado de
consentimiento, los totales) no se miran aquí, porque este doble no ejecuta SQL:
los fija `tests/postgres/test_listado_de_usuarios_en_postgres.py`, contra una
base de verdad.

El doble responde según la tabla que lee la sentencia (la primera tras su
`FROM`): la versión activa del consentimiento, el recuento de usuarios, los
usuarios, y vacío para todo lo demás. Sin consentimientos, todos los usuarios
están en `no_consent`, y por eso el camino con filtro se prueba con ese estado.
"""

from __future__ import annotations

import re
import uuid
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from typing import Any

import pytest
from sqlalchemy.dialects import postgresql

from app.services.admin.users_service import AdminUsersService
from tests.support import make_user

# Lo que cuesta el listado, como mucho: 5 sin filtro de consentimiento (la versión
# activa, el recuento, la página, los últimos consentimientos de la página y sus
# conversaciones) y 4 con él (sin el recuento: la página se saca en Python).
CONSULTAS_DE_UNA_PAGINA = {"sin-filtro": 5, "con-filtro": 4}


class _Resultado:
    """Un resultado con las formas que lee el servicio, sobre filas dadas."""

    def __init__(self, filas: list[Any] | None = None, *, uno: Any = None) -> None:
        self._filas = list(filas or [])
        self._uno = uno

    def scalars(self) -> _Resultado:
        return self

    def all(self) -> list[Any]:
        return list(self._filas)

    def scalar_one(self) -> Any:
        return self._uno

    def scalar_one_or_none(self) -> Any:
        return self._filas[0] if self._filas else None

    def one(self) -> tuple[int, None]:
        return (0, None)


class _Sesion:
    """Una sesión que cuenta las sentencias y sirve usuarios, y nada más."""

    def __init__(self, usuarios: list[Any]) -> None:
        self.usuarios = usuarios
        self.sentencias: list[str] = []

    async def execute(self, stmt: Any) -> _Resultado:
        sql = str(stmt.compile(dialect=postgresql.dialect()))
        self.sentencias.append(sql)
        tabla = re.search(r"\bFROM (\w+)", sql).group(1)
        if tabla == "consent_versions":
            return _Resultado([SimpleNamespace(id=uuid.uuid4())])
        if tabla == "users":
            if sql.lstrip().upper().startswith("SELECT COUNT("):
                return _Resultado(uno=len(self.usuarios))
            return _Resultado(self.usuarios)
        # Consentimientos y conversaciones: ninguno, para todos.
        return _Resultado()


def _usuarios(cuantos: int) -> list[Any]:
    base = datetime(2026, 9, 1, tzinfo=UTC)
    usuarios = [make_user(email=f"estudiante{n}@academia.umb.edu.co") for n in range(cuantos)]
    for n, usuario in enumerate(usuarios):
        usuario.created_at = base + timedelta(hours=n)
    return usuarios


async def _sentencias(cuantos: int, consent_status: str | None) -> list[str]:
    sesion = _Sesion(_usuarios(cuantos))
    items, _total = await AdminUsersService(sesion).list_users(consent_status=consent_status, page=1, page_size=100)
    assert len(items) == cuantos, "el listado no devolvió a todos los usuarios sembrados"
    return sesion.sentencias


CAMINOS = {"sin-filtro": None, "con-filtro": "no_consent"}


@pytest.mark.parametrize("consent_status", CAMINOS.values(), ids=CAMINOS.keys())
async def test_el_listado_hace_las_mismas_consultas_con_3_que_con_30(consent_status):
    camino = "con-filtro" if consent_status else "sin-filtro"

    con_3 = await _sentencias(3, consent_status)
    con_30 = await _sentencias(30, consent_status)

    assert len(con_3) == len(con_30), (
        f"con 3 usuarios el listado ({camino}) hace {len(con_3)} consultas y con 30 hace {len(con_30)}: "
        "el número de consultas crece con el tamaño de la página"
    )
    assert len(con_30) <= CONSULTAS_DE_UNA_PAGINA[camino], (
        f"el listado ({camino}) hace {len(con_30)} consultas por página y debería hacer como mucho "
        f"{CONSULTAS_DE_UNA_PAGINA[camino]}:\n" + "\n---\n".join(" ".join(s.split())[:160] for s in con_30)
    )


async def test_una_pagina_vacia_no_pide_consentimientos_ni_conversaciones():
    # Sin usuarios no hay a quién pedirle nada: las consultas por lote no se
    # lanzan con una lista vacía (un `IN ()` que la base lee como «ninguno»,
    # pero que es una ida y vuelta de más).
    sesion = _Sesion([])

    items, total = await AdminUsersService(sesion).list_users(page=1, page_size=100)

    assert (items, total) == ([], 0)
    assert not [s for s in sesion.sentencias if "FROM consents" in s or "FROM sessions" in s], sesion.sentencias
