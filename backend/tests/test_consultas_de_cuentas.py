"""Las búsquedas de cuentas del panel, en `UserRepository`: la misma sentencia que antes (decisión 6).

Qué protege. Hasta el 2026-11-03 estas consultas se escribían a mano en
`AdminUsersService` (11) y en dos routers del panel (3); el cambio
`capas-y-transacciones` las llevó al repositorio sin tocar su SQL. Los dobles de
las pruebas del panel resuelven por los ids y los correos atados, así que una
búsqueda que dejara de filtrar podía pasar inadvertida: las acciones masivas
indexan por el id pedido, y cargar todas las cuentas no cambia lo que hacen (la
mutación M28 sobrevivía a sus pruebas). Aquí se fija cada sentencia contra la que
se escribía antes, y lo que devuelve.
"""

from __future__ import annotations

import uuid

import pytest
from sqlalchemy import func, select
from sqlalchemy.exc import MultipleResultsFound

from app.models.user import User
from app.repositories.user_repository import UserRepository
from tests.support import CapturingSession, FakeAsyncSession, FakeResult, make_user


class _ResultadoVacio(FakeResult):
    """Vacío, y recorrible como el `Result` de verdad (`get_emails_by_ids` lo recorre)."""

    def __iter__(self):
        return iter(self.all())


class _Captura(CapturingSession):
    """Guarda la sentencia y no devuelve filas."""

    async def execute(self, stmt):
        self.statement = stmt
        return _ResultadoVacio([])


def _igual(capturada, esperada) -> bool:
    """La misma sentencia: el mismo SQL y los mismos valores atados."""
    a, b = capturada.compile(), esperada.compile()
    return str(a) == str(b) and a.params == b.params


IDS = [uuid.uuid4(), uuid.uuid4()]
CORREO = "ana.perez@academia.umb.edu.co"

# Cada método y la sentencia que se escribía antes en el servicio o en el router.
_SENTENCIAS_DE_ANTES = {
    "get_by_ids": (lambda r: r.get_by_ids(IDS), select(User).where(User.id.in_(IDS))),
    "get_by_email_excluding": (
        lambda r: r.get_by_email_excluding(CORREO, IDS[0]),
        select(User).where(func.lower(User.email) == CORREO, User.id != IDS[0]),
    ),
    "list_by_email_lower": (
        lambda r: r.list_by_email_lower(CORREO),
        select(User).where(func.lower(User.email) == CORREO),
    ),
    "find_ids_by_email_fragment": (
        lambda r: r.find_ids_by_email_fragment("Ana"),
        # La de antes más `escape`: desde el hallazgo 5 de la revisión (2026-11-03) `%` y `_`
        # del texto tecleado son literales (`test_el_fragmento_tecleado_no_hace_de_comodin`).
        select(User.id).where(User.email.ilike("%ana%", escape="\\")),
    ),
    "get_emails_by_ids": (
        lambda r: r.get_emails_by_ids(set(IDS[:1])),
        select(User.id, User.email).where(User.id.in_(set(IDS[:1]))),
    ),
    "list_distinct_cohorts": (
        lambda r: r.list_distinct_cohorts(),
        select(User.cohort).where(User.cohort.is_not(None)).distinct().order_by(User.cohort),
    ),
}


@pytest.mark.parametrize("metodo", list(_SENTENCIAS_DE_ANTES))
async def test_cada_busqueda_es_la_sentencia_de_antes(metodo):
    llamar, esperada = _SENTENCIAS_DE_ANTES[metodo]
    sesion = _Captura()

    await llamar(UserRepository(sesion))

    assert sesion.statement is not None, f"«{metodo}» no consultó la base"
    assert _igual(sesion.statement, esperada), f"«{metodo}» cambió su sentencia:\n{sesion.statement}"


async def test_get_by_ids_devuelve_solo_las_cuentas_pedidas():
    a, b, c = make_user(), make_user(), make_user()

    encontradas = await UserRepository(FakeAsyncSession([a, b, c])).get_by_ids([a.id, b.id])

    assert {u.id for u in encontradas} == {a.id, b.id}, "trajo cuentas que nadie pidió"


async def test_el_correo_ocupado_no_cuenta_a_la_propia_cuenta():
    ana, otra = make_user(email=CORREO), make_user()
    repo = UserRepository(FakeAsyncSession([ana, otra]))

    assert await repo.get_by_email_excluding(CORREO, ana.id) is None
    assert await repo.get_by_email_excluding(CORREO, otra.id) is ana
    assert await repo.list_by_email_lower(CORREO) == [ana]


async def test_sin_ids_no_consulta_los_correos():
    sesion = CapturingSession()

    assert await UserRepository(sesion).get_emails_by_ids(set()) == {}
    assert sesion.statement is None


class _ResultadoComoElReal:
    """El `Result` de SQLAlchemy en lo que importa aquí: `scalar_one_or_none()` NO admite dos filas."""

    def __init__(self, filas):
        self._filas = list(filas)

    def scalars(self):
        return self

    def all(self):
        return list(self._filas)

    def first(self):
        return self._filas[0] if self._filas else None

    def scalar_one_or_none(self):
        if len(self._filas) > 1:
            raise MultipleResultsFound("Multiple rows were found when one or none was required")
        return self._filas[0] if self._filas else None


class _SesionConLasMismasFilas:
    """Una sesión que contesta siempre con las filas que se le dan, sea cual sea la sentencia."""

    def __init__(self, filas):
        self._filas = filas

    async def execute(self, stmt):
        return _ResultadoComoElReal(self._filas)


async def test_dos_cuentas_viejas_que_solo_difieren_en_mayusculas_no_revientan_la_busqueda():
    """Hallazgo 1 de la revisión de `capas-y-transacciones` (2026-11-03).

    `users.email` es único PERO sensible a mayúsculas, y lo guardado en producción no
    pasó por el validador que lo pone en minúsculas: dos cuentas viejas pueden diferir
    solo en ellas. `get_by_email_excluding` pedía una sola fila con `scalar_one_or_none()`,
    y con dos levantaba `MultipleResultsFound`: el panel respondía 500 en vez de
    `EMAIL_ALREADY_EXISTS`. Las dos búsquedas por correo tienen que decir lo mismo:
    hay otra cuenta con ese correo, sea una o sean varias.
    """
    con_mayusculas, en_minusculas = make_user(email="Ana.Perez@academia.umb.edu.co"), make_user(email=CORREO)
    repo = UserRepository(_SesionConLasMismasFilas([con_mayusculas, en_minusculas]))

    ocupada_por = await repo.get_by_email_excluding(CORREO, uuid.uuid4())

    assert ocupada_por in (con_mayusculas, en_minusculas), "con dos cuentas que coinciden, el correo está ocupado"
    assert await repo.list_by_email_lower(CORREO) == [con_mayusculas, en_minusculas]


@pytest.mark.parametrize(
    ("tecleado", "patron"),
    [
        ("Ana", "%ana%"),
        ("ana_perez", r"%ana\_perez%"),
        ("100%", r"%100\%%"),
        ("%", r"%\%%"),
        ("_", r"%\_%"),
        ("a\\b", r"%a\\b%"),
        ("a_%\\", r"%a\_\%\\%"),
    ],
)
async def test_el_fragmento_tecleado_no_hace_de_comodin(tecleado, patron):
    """Hallazgo 5 de la revisión (2026-11-03): `%` y `_` del texto del administrador son literales.

    El fragmento iba al `ILIKE` tal cual, así que `_` casaba con cualquier letra y
    `%` con cualquier cosa: el filtro «Actor» de la bitácora con un `%` resolvía a
    todas las cuentas. Se escapan con `\\` (también el propio `\\`) y la sentencia
    declara ese carácter con `escape`.
    """
    sesion = _Captura()

    await UserRepository(sesion).find_ids_by_email_fragment(tecleado)

    compilada = sesion.statement.compile()
    assert list(compilada.params.values()) == [patron]
    assert "ESCAPE" in str(compilada), "sin `escape`, el PostgreSQL no sabría qué carácter protege los comodines"


async def test_sin_ninguna_cuenta_el_correo_esta_libre():
    repo = UserRepository(_SesionConLasMismasFilas([]))

    assert await repo.get_by_email_excluding(CORREO, uuid.uuid4()) is None
    assert await repo.list_by_email_lower(CORREO) == []
