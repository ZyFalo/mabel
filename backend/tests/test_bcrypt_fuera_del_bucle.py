"""Comprobar o cifrar una contraseña no bloquea el servidor (E-2).

Qué protege. bcrypt con 12 rondas cuesta unos 170 ms de CPU (medido en la
máquina de desarrollo el 2026-09-26; la auditoría estima 300-500 ms en la vCPU
de Railway). Llamado tal cual desde una corrutina, ese tiempo es del único
event loop del servidor: nada más avanza mientras calcula. Treinta estudiantes
entrando a la vez en una clase son varios segundos con todas las
conversaciones abiertas congeladas. Por eso cada llamada va a un hilo con
`asyncio.to_thread`, y bcrypt suelta el GIL mientras calcula, así que el bucle
sigue atendiendo.

Cómo lo mira. Una corrutina cuenta pasos del event loop cada milisegundo, y
bcrypt se envuelve para anotar cuántos pasos dio esa corrutina mientras
calculaba. Si la llamada corre en el bucle, el recuento es exactamente cero: el
bucle no puede ejecutar nada hasta que bcrypt termine. En un hilo que suelta el
GIL son decenas. Se usa bcrypt de verdad y con el coste de producción a
propósito: si una versión dejara de soltar el GIL, `to_thread` no serviría de
nada, y esta prueba lo diría.

Los seis caminos que llaman a bcrypt: registrarse, iniciar sesión, restablecer
la contraseña, dar de alta a revisión clínica (que cifra una contraseña que nadie
conoce) y, al cambiarla, comprobar la actual y cifrar la nueva.
"""

from __future__ import annotations

import asyncio
import contextlib
import uuid
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import bcrypt
import pytest

from app.core.config import settings
from app.schemas.auth import ResetPasswordRequest
from app.services.account_service import AccountService
from app.services.admin.users_service import AdminUsersService
from app.services.auth_service import AuthService
from tests.support import FakeAsyncSession

CORREO = "ana.perez@academia.umb.edu.co"
CLAVE = "Clave-Actual-2026!"
NUEVA = "Clave-Nueva-2026!"


@pytest.fixture(scope="module")
def hash_de_la_clave() -> str:
    """El hash de `CLAVE` con el coste de producción.

    Comprobar un hash de 4 rondas tarda un milisegundo, y en tan poco tiempo
    la corrutina que cuenta podría no llegar a dar un paso aunque bcrypt
    corriera en un hilo: el coste real es lo que hace la medida inequívoca.
    """
    return bcrypt.hashpw(CLAVE.encode(), bcrypt.gensalt(rounds=12)).decode()


def _cuenta(hash_: str) -> SimpleNamespace:
    return SimpleNamespace(
        id=uuid.uuid4(),
        email=CORREO,
        display_name="Ana",
        role="student",
        created_at=datetime.now(UTC),
        deleted_at=None,
        disabled_at=None,
        hashed_password=hash_,
        token_version=0,
    )


async def registrarse(hash_: str) -> None:
    class Usuarios:
        db = FakeAsyncSession()

        async def get_by_email(self, email):
            return None

        async def create(self, email, hashed_password, display_name):
            return _cuenta(hashed_password)

    await AuthService(Usuarios(), password_reset_repo=None).register(CORREO, CLAVE, "Ana")


async def iniciar_sesion(hash_: str) -> None:
    class Usuarios:
        async def get_by_email(self, email):
            return _cuenta(hash_)

    respuesta = await AuthService(Usuarios(), password_reset_repo=None).login(CORREO, CLAVE)
    assert respuesta.access_token, "el inicio de sesión no llegó al final"


async def restablecer(hash_: str) -> None:
    enlace = SimpleNamespace(id=uuid.uuid4(), user_id=uuid.uuid4(), expires_at=datetime.now(UTC) + timedelta(hours=1))

    class Enlaces:
        async def get_by_token_hash(self, token_hash):
            return enlace

        async def mark_used(self, token_id):
            return None

        async def anular_los_abiertos(self, user_id):
            return None

    class Usuarios:
        async def update_password(self, user_id, hashed_password):
            return 1  # la versión de sesión nueva

        async def get_by_id(self, user_id):
            return _cuenta(hash_)

    await AuthService(Usuarios(), Enlaces()).reset_password(ResetPasswordRequest(token="enlace", new_password=NUEVA))


async def cambiar_la_clave(hash_: str) -> None:
    class Usuarios:
        async def update_password(self, user_id, hashed_password):
            return 1  # la versión de sesión nueva

    await AccountService(Usuarios(), db=FakeAsyncSession()).change_password(_cuenta(hash_), CLAVE, NUEVA)


async def dar_de_alta(hash_: str) -> None:
    await AdminUsersService(FakeAsyncSession()).create_clinical_reviewer(
        email="laura.gomez@umb.edu.co",
        display_name="Laura",
        reason="Psicóloga de Bienestar asignada al piloto",
        admin_id=uuid.uuid4(),
    )


CAMINOS = [
    pytest.param(registrarse, "hashpw", id="registro"),
    pytest.param(iniciar_sesion, "checkpw", id="inicio-de-sesion"),
    pytest.param(restablecer, "hashpw", id="restablecer"),
    pytest.param(cambiar_la_clave, "checkpw", id="cambio-comprobar-la-actual"),
    pytest.param(cambiar_la_clave, "hashpw", id="cambio-cifrar-la-nueva"),
    pytest.param(dar_de_alta, "hashpw", id="alta-de-revision-clinica"),
]


@pytest.mark.parametrize(("recorrer", "funcion"), CAMINOS)
async def test_otra_corrutina_avanza_mientras_se_calcula_el_hash(
    recorrer, funcion, hash_de_la_clave, monkeypatch, request
):
    camino = request.node.callspec.id
    # El inicio de sesión firma un JWT: con un secreto propio, la prueba no
    # depende del `.env` de quien la corre.
    monkeypatch.setattr(settings, "JWT_SECRET", "secreto-de-prueba-con-mas-de-32-bytes")
    pasos = 0

    async def contar() -> None:
        nonlocal pasos
        while True:
            await asyncio.sleep(0.001)
            pasos += 1

    # Cuántos pasos dio la corrutina mientras bcrypt calculaba, en cada llamada.
    avance: list[int] = []
    original = getattr(bcrypt, funcion)

    def medida(*args, **kwargs):
        antes = pasos
        resultado = original(*args, **kwargs)
        avance.append(pasos - antes)
        return resultado

    monkeypatch.setattr(bcrypt, funcion, medida)
    contador = asyncio.create_task(contar())
    try:
        await recorrer(hash_de_la_clave)
    finally:
        contador.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await contador

    assert avance, f"«{camino}» no llegó a llamar a bcrypt.{funcion}: la prueba no midió nada"
    assert min(avance) > 0, (
        f"«{camino}»: bcrypt.{funcion} corrió en el event loop y ninguna otra corrutina avanzó mientras "
        "calculaba; con él, todas las peticiones del servidor esperan a que termine"
    )
