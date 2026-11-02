"""El script de tokens para los e2e del panel solo trabaja en local.

`scripts/token_de_prueba.py` firma tokens de ADMINISTRADOR sin contraseña.
Es aceptable porque se niega a trabajar fuera de un entorno local: una base
que no está en esta máquina, o un entorno que sirve un dominio público. Esas
dos guardas son lo que hay que vigilar aquí. No son una frontera de
seguridad —quien tiene el `JWT_SECRET` ya puede firmar lo que quiera—, sino
una red contra descuidos.
"""

from contextlib import asynccontextmanager

import jwt
import pytest
from fastapi.security import HTTPAuthorizationCredentials

from app.core.config import settings
from app.middleware.auth import JWT_ALGORITHM, get_current_user
from scripts import token_de_prueba
from scripts.token_de_prueba import exigir_base_local, exigir_entorno_sin_dominio_publico, main
from tests.support import FakeAsyncSession, make_user


@pytest.mark.parametrize(
    "url",
    [
        "postgresql+asyncpg://mabel:clave@localhost:5432/mabel_ia",
        "postgresql+asyncpg://mabel:clave@127.0.0.1/mabel_ia",
        "postgresql://mabel@[::1]:5432/mabel_ia",
    ],
)
def test_acepta_una_base_local(url):
    exigir_base_local(url)  # no lanza


@pytest.mark.parametrize(
    "url",
    [
        "postgresql+asyncpg://postgres:x@containers-us-west-1.railway.app:6543/railway",
        "postgresql://mabel:x@db.soymabel.com/mabel",
        # Un host que EMPIEZA por «localhost» no es localhost.
        "postgresql://mabel:x@localhost.atacante.com/mabel",
    ],
)
def test_se_niega_fuera_de_la_maquina(url):
    with pytest.raises(SystemExit, match="solo trabaja contra una base local"):
        exigir_base_local(url)


# --- La URL dice una cosa y la conexión hace otra (revisión de `ci-completo`, H1) ----------
#
# asyncpg toma `host`, `port` y `database` de la query string, y lo que traiga ahí PISA lo que diga
# el resto de la URL: `…@localhost/mabel_test?database=mabel_ia` se ve como una base local y
# desechable y conecta a `mabel_ia`; con `?host=<remoto>&port=6543`, a una base remota. Las guardas
# miraban la URL (`urlsplit`, `make_url().database`) y las tres pasaban.

FORMAS_QUE_CAMBIAN_EL_DESTINO = [
    "database=mabel_ia",
    "dbname=mabel_ia",
    "host=db.railway.internal",
    "host=db.railway.internal&port=6543",
    "hostaddr=10.0.0.5",
    "port=6543",
    "service=produccion",
    "dsn=postgresql://mabel:x@db.railway.internal/railway",
    # Mayúsculas y un host que sí es local: ni uno ni otro cambia nada, la presencia basta.
    "DATABASE=mabel_ia",
    "Host=db.railway.internal",
    "host=localhost",
]


@pytest.mark.parametrize("parametros", FORMAS_QUE_CAMBIAN_EL_DESTINO)
def test_se_niega_si_la_url_trae_parametros_que_cambian_el_destino(parametros):
    url = f"postgresql+asyncpg://mabel:clave@localhost:5432/mabel_test?{parametros}"

    with pytest.raises(SystemExit, match="cambian a dónde se conecta") as negativa:
        exigir_base_local(url)

    # Dice qué parámetro sobra, nunca la URL: lleva la contraseña.
    assert "clave" not in str(negativa.value)


@pytest.mark.parametrize("parametros", ["ssl=disable", "statement_cache_size=0", "application_name=pruebas"])
def test_acepta_parametros_que_no_cambian_el_destino(parametros):
    exigir_base_local(f"postgresql+asyncpg://mabel:clave@localhost:5432/mabel_test?{parametros}")  # no lanza


def test_el_destino_es_el_que_el_dialecto_le_dara_a_la_conexion(monkeypatch):
    """Aunque la lista de parámetros no viera uno, el destino se lee de lo que usará la conexión.

    Con la lista vacía, `?host=` y `?database=` pasan la primera comprobación; la segunda
    (los argumentos que el dialecto de SQLAlchemy le da a asyncpg) los ve igual, porque es
    ahí donde la query pisa a la URL.
    """
    monkeypatch.setattr(token_de_prueba, "PARAMETROS_QUE_CAMBIAN_EL_DESTINO", frozenset())

    assert token_de_prueba.destino_de_la_conexion(
        "postgresql+asyncpg://m:x@localhost/mabel_test?database=mabel_ia"
    ) == (
        ["localhost"],
        "mabel_ia",
    )
    with pytest.raises(SystemExit, match="solo trabaja contra una base local"):
        exigir_base_local("postgresql+asyncpg://m:x@localhost/mabel_test?host=db.railway.internal&port=6543")
    # Dos hosts en la URL: basta uno que no sea de esta máquina.
    with pytest.raises(SystemExit, match="solo trabaja contra una base local"):
        exigir_base_local("postgresql+asyncpg://m:x@localhost,db.railway.internal/mabel_test")


def test_sin_host_tampoco_vale():
    """Sin host, asyncpg toma `PGHOST` o el socket de esta máquina: no se sabe a dónde iría."""
    with pytest.raises(SystemExit, match="solo trabaja contra una base local"):
        exigir_base_local("postgresql+asyncpg:///mabel_test")


@pytest.mark.parametrize("argv", [[], ["student"], ["admin", "sobra"]])
def test_solo_acepta_roles_de_personal(argv):
    # Un token de estudiante no se fabrica aquí: esas pruebas entran por el
    # inicio de sesión normal.
    with pytest.raises(SystemExit, match="Uso:"):
        main(argv)


def test_un_entorno_sin_dominio_publico_pasa():
    exigir_entorno_sin_dominio_publico("")  # no lanza


def test_se_niega_si_el_entorno_sirve_un_dominio_publico():
    # El túnel: una base de producción que escucha en localhost pasa la
    # comprobación del host. Lo que la delata es la configuración del entorno.
    with pytest.raises(SystemExit, match="dominio público"):
        exigir_entorno_sin_dominio_publico("soymabel.com")


# `main()` tiene que LLAMAR a las dos guardas: probarlas sueltas no basta,
# porque quitar una llamada de `main()` pasaba la suite en verde (SEG2-03 de
# la auditoría del 2026-09-24). Si una guarda falta, `main()` llegaría a
# fabricar el token; aquí eso se convierte en un fallo con nombre.


@pytest.fixture
def sin_emitir(monkeypatch):
    async def no_debe_emitirse(rol):
        raise AssertionError("se llegó a emitir un token")

    monkeypatch.setattr(token_de_prueba, "_token_para", no_debe_emitirse)


def test_main_se_niega_con_dominio_publico(monkeypatch, sin_emitir):
    monkeypatch.setattr(settings, "DATABASE_URL", "postgresql+asyncpg://mabel:x@localhost:5433/mabel_ia")
    monkeypatch.setattr(settings, "CANONICAL_HOST", "soymabel.com")

    with pytest.raises(SystemExit, match="dominio público"):
        main(["admin"])


def test_main_se_niega_con_base_remota(monkeypatch, sin_emitir):
    monkeypatch.setattr(settings, "DATABASE_URL", "postgresql+asyncpg://postgres:x@db.railway.internal:5432/railway")
    monkeypatch.setattr(settings, "CANONICAL_HOST", "")

    with pytest.raises(SystemExit, match="solo trabaja contra una base local"):
        main(["admin"])


@pytest.mark.parametrize("parametros", ["host=db.railway.internal&port=6543", "database=mabel_ia"])
def test_main_se_niega_si_la_url_cambia_el_destino_por_un_parametro(monkeypatch, sin_emitir, parametros):
    """`main()` pasa por la misma comprobación: una URL «local» que conecta a otro sitio no firma un token."""
    monkeypatch.setattr(settings, "DATABASE_URL", f"postgresql+asyncpg://mabel:x@localhost:5432/mabel_ia?{parametros}")
    monkeypatch.setattr(settings, "CANONICAL_HOST", "")

    with pytest.raises(SystemExit, match="cambian a dónde se conecta"):
        main(["admin"])


async def test_el_token_lleva_la_version_de_la_cuenta(monkeypatch):
    """SEG-07: el middleware rechaza un token cuya versión no es la de la cuenta.
    Si este script la omitiera, las e2e del panel se quedarían fuera en cuanto
    la cuenta local de un rol hubiera cambiado su contraseña una vez."""
    monkeypatch.setattr(settings, "JWT_SECRET", "secreto-del-token-de-prueba-de-mas-de-32-bytes")
    cuenta = make_user("admin", token_version=2)

    @asynccontextmanager
    async def abrir():
        yield FakeAsyncSession(users=[cuenta])

    monkeypatch.setattr(token_de_prueba, "async_session", abrir)

    token = await token_de_prueba._token_para("admin")

    assert jwt.decode(token, settings.JWT_SECRET, algorithms=[JWT_ALGORITHM])["ver"] == 2
    credenciales = HTTPAuthorizationCredentials(scheme="Bearer", credentials=token)
    assert await get_current_user(credentials=credenciales, db=FakeAsyncSession(users=[cuenta])) is cuenta
