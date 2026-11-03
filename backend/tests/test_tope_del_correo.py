"""El correo con el que alguien intenta entrar o recuperar su cuenta tiene tope.

Qué protege (PER3-01, auditoría del 2026-09-27). `LoginRequest` y
`ForgotPasswordRequest` aceptaban un correo de cualquier tamaño. El limitador
de intentos guarda ese correo como clave en la memoria del proceso, y la
bitácora anota cada intento fallido: alguien sin cuenta subía el proceso de
184 a 362 MB con ocho intentos de 20 MB, y esa memoria no volvía hasta
reiniciar. El backend corre con un solo proceso, así que era un riesgo de
caída al alcance de cualquiera.

El tope está en el validador de los dos esquemas (`correo_de_acceso`), con el
número de RFC 5321 que ya usaban el registro y el cambio de correo del panel.

Las peticiones atraviesan `app.main.app` entera: lo que importa no es que el
esquema rechace, sino que el correo no llegue ni al limitador ni a la bitácora.
"""

from __future__ import annotations

from collections.abc import Iterator

import httpx
import pytest

from app.core.database import get_db
from app.core.limites import FALLOS_DE_INICIO, RECUPERACIONES
from app.main import app
from app.routers import auth_router
from app.routers.auth_router import _get_auth_service
from app.schemas.auth import MAXIMO_DEL_CORREO, ForgotPasswordResponse
from app.services.auth_service import CredencialesInvalidas

DOMINIO = "@academia.umb.edu.co"


def correo_de(largo: int) -> str:
    """Un correo de exactamente `largo` caracteres."""
    return "a" * (largo - len(DOMINIO)) + DOMINIO


class _Servicio:
    """Sustituye a `AuthService`: nadie entra, y la recuperación responde lo de siempre."""

    def __init__(self) -> None:
        self.llamadas: list[str] = []

    async def login(self, email, password, remember_me):
        self.llamadas.append(email)
        raise CredencialesInvalidas(None)

    async def forgot_password(self, email, *, ip=None):
        self.llamadas.append(email)
        return ForgotPasswordResponse(message="ok")


class _Captura:
    def __init__(self) -> None:
        self.filas: list[dict] = []

    async def __call__(self, db, **kwargs) -> None:
        self.filas.append(kwargs)


class _BaseFalsa:
    async def commit(self) -> None:
        pass


@pytest.fixture
def montaje(monkeypatch) -> Iterator[tuple[_Servicio, _Captura]]:
    servicio, bitacora = _Servicio(), _Captura()
    monkeypatch.setattr(auth_router, "audit_log_action", bitacora)
    app.dependency_overrides[_get_auth_service] = lambda: servicio
    app.dependency_overrides[get_db] = lambda: _BaseFalsa()
    try:
        yield servicio, bitacora
    finally:
        app.dependency_overrides.pop(_get_auth_service, None)
        app.dependency_overrides.pop(get_db, None)


async def _enviar(ruta: str, cuerpo: dict) -> httpx.Response:
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as cliente:
        return await cliente.post(f"/api/v1/auth/{ruta}", json=cuerpo)


RUTAS = [
    ("login", lambda correo: {"email": correo, "password": "da-igual"}, FALLOS_DE_INICIO),
    ("forgot-password", lambda correo: {"email": correo}, RECUPERACIONES),
]


@pytest.mark.parametrize(("ruta", "cuerpo", "limite"), RUTAS, ids=["login", "forgot-password"])
async def test_un_correo_por_encima_del_tope_no_llega_a_ninguna_parte(montaje, ruta, cuerpo, limite):
    servicio, bitacora = montaje
    largo = correo_de(MAXIMO_DEL_CORREO + 1)

    respuesta = await _enviar(ruta, cuerpo(largo))

    assert respuesta.status_code == 422, f"{ruta} aceptó un correo de {len(largo)} caracteres"
    assert "El email es demasiado largo" in respuesta.text
    assert servicio.llamadas == [], "el correo llegó al servicio"
    assert limite._eventos == {}, "el correo quedó como clave en el limitador"
    assert bitacora.filas == [], "el intento dejó una fila en la bitácora"


@pytest.mark.parametrize(("ruta", "cuerpo", "limite"), RUTAS, ids=["login", "forgot-password"])
async def test_un_correo_de_cien_mil_caracteres_tampoco(montaje, ruta, cuerpo, limite):
    # El caso que midió la auditoría, a escala: lo que no puede pasar es que
    # el tamaño de lo que alguien envía se quede en la memoria del proceso.
    # 100 000 caracteres es lo más grande que cruza el tope al cuerpo de las
    # peticiones (128 KiB, D16 de `sesion-y-cabeceras`); lo que lo pasa ni llega
    # al validador (la prueba siguiente), así que esta sigue vigilando el del correo.
    servicio, bitacora = montaje

    respuesta = await _enviar(ruta, cuerpo(correo_de(100_000)))

    assert respuesta.status_code == 422
    assert servicio.llamadas == []
    assert limite._eventos == {}
    assert bitacora.filas == []


@pytest.mark.parametrize(("ruta", "cuerpo", "limite"), RUTAS, ids=["login", "forgot-password"])
async def test_un_correo_de_megas_se_corta_antes_de_leerse(montaje, ruta, cuerpo, limite):
    # Los ocho intentos de 20 MB de la auditoría, a escala: el tope al cuerpo los
    # rechaza con un 413 sin que FastAPI los lea entero ni los devuelva en un 422.
    servicio, bitacora = montaje

    respuesta = await _enviar(ruta, cuerpo(correo_de(2_000_000)))

    assert respuesta.status_code == 413
    assert len(respuesta.content) < 200, "la respuesta repite lo que se envió"
    assert servicio.llamadas == []
    assert limite._eventos == {}
    assert bitacora.filas == []


@pytest.mark.parametrize(("ruta", "cuerpo", "limite"), RUTAS, ids=["login", "forgot-password"])
async def test_en_el_tope_sigue_su_camino(montaje, ruta, cuerpo, limite):
    # La contraprueba: un tope que rechazara todo también pasaría las de arriba.
    servicio, _ = montaje
    justo = correo_de(MAXIMO_DEL_CORREO)

    respuesta = await _enviar(ruta, cuerpo(justo))

    assert respuesta.status_code != 422, respuesta.text
    assert servicio.llamadas == [justo]
    assert list(limite._eventos) == [justo], "el intento no se contó"


async def test_un_correo_corriente_con_espacios_alrededor_entra(montaje):
    # Lo que pasa al pegar: el tope no puede dejar fuera a nadie por un espacio.
    servicio, _ = montaje

    respuesta = await _enviar("login", {"email": "  Ana.Perez@academia.umb.edu.co ", "password": "da-igual"})

    assert respuesta.status_code != 422, respuesta.text
    assert servicio.llamadas == ["ana.perez@academia.umb.edu.co"]


async def test_el_tope_mide_lo_que_llega_y_no_lo_que_queda_al_recortar(montaje):
    # Un correo corto entre megas de espacios ocupa lo mismo en la petición. Se
    # rechaza sin recortarlo ni pasarlo a minúsculas, que serían dos copias más.
    servicio, _ = montaje
    relleno = " " * 50_000  # 100 000 entre los dos lados, bajo el tope al cuerpo (128 KiB)

    respuesta = await _enviar("login", {"email": relleno + correo_de(40) + relleno, "password": "da-igual"})

    assert respuesta.status_code == 422
    assert servicio.llamadas == []
