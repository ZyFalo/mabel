"""«El último consentimiento» es uno solo, con desempate, en todas sus lecturas (tercera revisión, 2026-10-18).

Qué protege. El cambio `rendimiento` (⑮) hizo que el listado y la ficha del panel
eligieran el último consentimiento por `accepted_at DESC, id DESC`: dos
aceptaciones escritas en la misma transacción comparten `accepted_at`
(`CURRENT_TIMESTAMP` es la hora de inicio de la transacción), y sin desempate
cada consulta podía quedarse con una fila distinta. Pero las lecturas que de
verdad deciden siguieron ordenando solo por `accepted_at`: el acceso del
estudiante (`require_consent`, por `ConsentRepository.get_latest_by_user`), la
elegibilidad para la investigación, la exportación de sus datos y el borrado de
su historial. Con un empate, el panel enseñaba un estado, y el acceso y la tesis
usaban otro.

Ahora la regla vive en un solo sitio, `consent_repository.LATEST_CONSENT_ORDER`,
y la usan las cinco lecturas. Sin un empate no cambia nada: manda la
`accepted_at` más reciente.

Sin base de datos:
- cada lectura emite el orden de la regla (se captura y se compila su sentencia);
- ninguna otra parte del código ordena los consentimientos por su cuenta;
- con el doble de `tests/support.py`, que sirve `consents` y `consent_versions`
  con su `ORDER BY` y su `LIMIT`, `require_consent` deja pasar o no según la
  regla con dos consentimientos empatados, en los dos órdenes de inserción, y sin
  empate manda la fecha; y el borrado del historial lee el alcance del mismo.
Contra PostgreSQL, las cinco lecturas con dos consentimientos empatados:
`tests/postgres/test_consentimiento_empatado_en_postgres.py`.
"""

from __future__ import annotations

import ast
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from fastapi import HTTPException
from sqlalchemy.dialects import postgresql

from app.middleware.auth import require_consent
from app.models.consent import Consent
from app.models.consent_version import ConsentVersion
from app.repositories.consent_repository import ConsentRepository
from app.repositories.research_eligibility_repository import ResearchEligibilityRepository
from app.services.account_service import AccountService
from app.services.admin.users_service import AdminUsersService
from app.services.history_service import HistoryService
from tests.support import FakeAsyncSession, make_user

BACKEND = Path(__file__).resolve().parents[1]
# El único archivo que puede ordenar los consentimientos.
SITIO_DE_LA_REGLA = BACKEND / "app" / "repositories" / "consent_repository.py"
# Los modelos declaran el esquema, no leen: el índice `idx_consents_user_latest
# (user_id, accepted_at DESC)` de `app/models/consent.py` no elige nada.
MODELOS = BACKEND / "app" / "models"
ORDEN_DE_LA_REGLA = "consents.accepted_at DESC, consents.id DESC"

ACEPTADO = datetime(2026, 10, 1, 12, 0, tzinfo=UTC)
ID_MENOR = uuid.UUID("00000000-0000-4000-8000-000000000001")
ID_MAYOR = uuid.UUID("ffffffff-ffff-4fff-bfff-ffffffffffff")


# --- Cada lectura emite la regla -----------------------------------------------------


class _Resultado:
    """Lo que devuelve la sesión que anota: vacío, con las formas que piden las cinco lecturas."""

    def scalar_one_or_none(self) -> None:
        return None

    def scalars(self) -> _Resultado:
        return self

    def all(self) -> list:
        return []

    def first(self) -> None:
        return None

    def scalar(self) -> int:
        return 0


class _SesionQueAnota:
    """Anota cada sentencia y responde vacío: para ver qué SQL emite cada lectura."""

    def __init__(self) -> None:
        self.sentencias: list[Any] = []

    async def execute(self, sentencia: Any) -> _Resultado:
        self.sentencias.append(sentencia)
        return _Resultado()


class _Cuentas:
    async def get_by_id(self, user_id):
        return make_user(user_id=user_id)


def _sql(sentencia: Any) -> str:
    return " ".join(str(sentencia.compile(dialect=postgresql.dialect())).split())


async def _acceso(sesion, uid):
    await ConsentRepository(sesion).get_latest_by_user(uid)


async def _panel(sesion, uid):
    await AdminUsersService(sesion)._get_latest_consents(Consent.user_id == uid)


async def _elegibilidad(sesion, uid):
    await ResearchEligibilityRepository(sesion).eligible_user_ids()


async def _exportacion(sesion, uid):
    await AccountService(_Cuentas(), sesion).export_data(uid, "json")


async def _historial(sesion, uid):
    await HistoryService(sesion)._get_active_scope(uid)


LECTURAS = [
    pytest.param(_acceso, id="el acceso (require_consent)"),
    pytest.param(_panel, id="el listado y la ficha del panel"),
    pytest.param(_elegibilidad, id="la elegibilidad para la investigación"),
    pytest.param(_exportacion, id="la exportación de los datos"),
    pytest.param(_historial, id="el borrado del historial"),
]


@pytest.mark.parametrize("lectura", LECTURAS)
async def test_cada_lectura_ordena_con_la_regla(lectura):
    sesion = _SesionQueAnota()

    await lectura(sesion, uuid.uuid4())

    de_consentimientos = [_sql(s) for s in sesion.sentencias if "consents" in _sql(s)]
    assert de_consentimientos, "la lectura dejó de leer los consentimientos: la prueba no mediría nada"
    for sql in de_consentimientos:
        assert ORDEN_DE_LA_REGLA in sql, (
            f"esta lectura no elige «el último consentimiento» con la regla ({ORDEN_DE_LA_REGLA}): "
            f"con dos empatados, puede quedarse con otro que el panel\n{sql}"
        )


def _ordenaciones_de_consentimientos(ruta: Path) -> list[int]:
    """Las líneas donde el archivo ordena por `accepted_at` por su cuenta.

    Por el árbol de sintaxis: una llamada `….accepted_at.desc()` o `.asc()`, o un
    texto de SQL (que no sea un docstring) con `accepted_at DESC` o `ASC`.
    """
    arbol = ast.parse(ruta.read_text(encoding="utf-8"))
    docstrings = {
        id(nodo.body[0].value)
        for nodo in ast.walk(arbol)
        if isinstance(nodo, (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef))
        and nodo.body
        and isinstance(nodo.body[0], ast.Expr)
        and isinstance(nodo.body[0].value, ast.Constant)
    }
    lineas = []
    for nodo in ast.walk(arbol):
        if (
            isinstance(nodo, ast.Call)
            and isinstance(nodo.func, ast.Attribute)
            and nodo.func.attr in ("desc", "asc")
            and isinstance(nodo.func.value, ast.Attribute)
            and nodo.func.value.attr == "accepted_at"
        ):
            lineas.append(nodo.lineno)
        elif (
            isinstance(nodo, ast.Constant)
            and isinstance(nodo.value, str)
            and id(nodo) not in docstrings
            and any(f"accepted_at {sentido}" in nodo.value.lower() for sentido in ("desc", "asc"))
        ):
            lineas.append(nodo.lineno)
    return lineas


def test_la_regla_vive_en_un_solo_sitio():
    """Una lectura nueva que ordene por su cuenta volvería a abrir la puerta al desacuerdo."""
    fuera = {
        f"{ruta.relative_to(BACKEND)}:{linea}"
        for carpeta in ("app", "scripts")
        for ruta in sorted((BACKEND / carpeta).rglob("*.py"))
        if ruta != SITIO_DE_LA_REGLA and MODELOS not in ruta.parents
        for linea in _ordenaciones_de_consentimientos(ruta)
    }
    assert not fuera, (
        f"Estas líneas ordenan los consentimientos por su cuenta: {sorted(fuera)}. «El último consentimiento» se "
        "elige con `LATEST_CONSENT_ORDER` (`app/repositories/consent_repository.py`)."
    )
    assert _ordenaciones_de_consentimientos(SITIO_DE_LA_REGLA), "la regla dejó de estar en su sitio"


# --- La puerta, con el doble ----------------------------------------------------------


def _version(estado: str, nombre: str) -> ConsentVersion:
    return ConsentVersion(id=uuid.uuid4(), version=nombre, title="t", body="b", status=estado)


def _consentimiento(id_: uuid.UUID, usuario, version: ConsentVersion, aceptado: datetime, alcance: str) -> Consent:
    return Consent(
        id=id_,
        user_id=usuario.id,
        scope=alcance,
        accepted_at=aceptado,
        revoked_at=None,
        consent_version_id=version.id,
    )


async def _estado_en_la_puerta(estudiante, db) -> str:
    """`ok` si la puerta deja pasar; si no, el estado con el que la cierra."""
    try:
        await require_consent(current_user=estudiante, db=db)
    except HTTPException as error:
        assert error.status_code == 403
        return error.detail["consent_status"]
    return "ok"


EMPATE = pytest.mark.parametrize(
    ("id_de_la_vigente", "id_de_la_vieja", "esperado"),
    [(ID_MAYOR, ID_MENOR, "ok"), (ID_MENOR, ID_MAYOR, "new_version_required")],
    ids=["la vigente tiene el id mayor", "la vieja tiene el id mayor"],
)
INSERCION = pytest.mark.parametrize("vigente_primero", [True, False], ids=["vigente primero", "vieja primero"])


@EMPATE
@INSERCION
async def test_con_dos_empatados_la_puerta_sigue_la_regla(id_de_la_vigente, id_de_la_vieja, esperado, vigente_primero):
    estudiante = make_user()
    vigente, vieja = _version("active", "3.1"), _version("archived", "3.0")
    filas = [
        _consentimiento(id_de_la_vigente, estudiante, vigente, ACEPTADO, "uso_mejora_anon"),
        _consentimiento(id_de_la_vieja, estudiante, vieja, ACEPTADO, "solo_uso"),
    ]
    db = FakeAsyncSession(
        [estudiante], consentimientos=filas if vigente_primero else filas[::-1], versiones=[vigente, vieja]
    )

    estado = await _estado_en_la_puerta(estudiante, db)

    assert estado == esperado, (
        f"con dos consentimientos empatados manda el de `id` mayor, como en el panel: se esperaba «{esperado}» y "
        f"la puerta dice «{estado}»"
    )


@INSERCION
async def test_sin_empate_manda_la_fecha(vigente_primero):
    """La regla no cambia nada cuando no hay empate: el más reciente, aunque su `id` sea el menor."""
    estudiante = make_user()
    vigente, vieja = _version("active", "3.1"), _version("archived", "3.0")
    filas = [
        _consentimiento(ID_MENOR, estudiante, vigente, ACEPTADO + timedelta(microseconds=1), "uso_mejora_anon"),
        _consentimiento(ID_MAYOR, estudiante, vieja, ACEPTADO, "solo_uso"),
    ]
    db = FakeAsyncSession(
        [estudiante], consentimientos=filas if vigente_primero else filas[::-1], versiones=[vigente, vieja]
    )

    assert await _estado_en_la_puerta(estudiante, db) == "ok", "sin empate, el `id` le quitó la palabra a la fecha"


@EMPATE
@INSERCION
async def test_el_borrado_del_historial_lee_el_alcance_del_mismo(
    id_de_la_vigente, id_de_la_vieja, esperado, vigente_primero
):
    estudiante = make_user()
    vigente, vieja = _version("active", "3.1"), _version("archived", "3.0")
    filas = [
        _consentimiento(id_de_la_vigente, estudiante, vigente, ACEPTADO, "uso_mejora_anon"),
        _consentimiento(id_de_la_vieja, estudiante, vieja, ACEPTADO, "solo_uso"),
    ]
    db = FakeAsyncSession([estudiante], consentimientos=filas if vigente_primero else filas[::-1])

    alcance = await HistoryService(db)._get_active_scope(estudiante.id)

    assert alcance == ("uso_mejora_anon" if esperado == "ok" else "solo_uso"), (
        f"el borrado del historial lee el alcance «{alcance}» de otro consentimiento que la puerta"
    )
