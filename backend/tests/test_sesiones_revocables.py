"""Cambiar o restablecer la contraseña cierra las demás sesiones (SEG-07).

Qué protege. El JWT no tiene estado y vale 24 horas, o 7 días con
«recordarme». Hasta el 2026-10-17 nada lo revocaba: quien cambiaba su
contraseña porque se la habían robado dejaba abierta la sesión del ladrón, y
restablecerla por correo tampoco la cerraba. Desde la migración 015 cada
cuenta tiene una versión de sesión (`users.token_version`), el token la firma
en el claim `ver` y el middleware rechaza con 401 el que no coincide. Toda
escritura de la contraseña la sube en el mismo `UPDATE` que el hash
(`UserRepository.update_password`), y anula los enlaces de recuperación
pendientes. Decisiones D1 a D5 de `openspec/changes/archive/2026-11-02-sesion-y-cabeceras`.

Cómo lo mira. Por la aplicación entera (`app.main.app`), con el middleware,
las rutas, los servicios y los repositorios de verdad sobre una
`FakeAsyncSession`, que aplica los `UPDATE` como la base. Los tokens se firman
aquí a mano, con el claim que haga falta o sin él, para no depender de cómo
los firma el código que se prueba. La carrera de dos cambios simultáneos no la
imita ningún doble: está en `tests/postgres/test_version_de_sesion_en_postgres.py`.
"""

from __future__ import annotations

import ast
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace

import bcrypt
import httpx
import jwt
import pytest
from fastapi import HTTPException
from fastapi.security import HTTPAuthorizationCredentials

from app.core.config import settings
from app.core.database import get_db
from app.main import app
from app.middleware.auth import JWT_ALGORITHM, get_current_session, get_current_user
from app.models.password_reset_token import PasswordResetToken
from app.services.auth_service import AuthService, nuevo_token_de_contrasena
from tests.support import FakeAsyncSession, make_user

SECRETO = "secreto-de-las-sesiones-revocables-de-mas-de-32-bytes"
# Valores de prueba: cumplen las reglas de `ChangePasswordRequest`.
ACTUAL = "Actual-de-prueba-1!"
NUEVA = "Nueva-de-prueba-2!"
OTRA = "Otra-de-prueba-3!"

BACKEND = Path(__file__).resolve().parents[1]


def _hash_rapido(clave: str) -> str:
    # Coste bajo para que la prueba no tarde: lo que se mira es qué sesiones
    # siguen abiertas, no el coste del hash.
    return bcrypt.hashpw(clave.encode(), bcrypt.gensalt(rounds=4)).decode()


_SIN_VERSION = object()


def _token(cuenta, *, ver=_SIN_VERSION, exp: int | None = None) -> str:
    """Un token como los que firma la aplicación, con el `ver` que se pida o sin él."""
    claims = {
        "sub": str(cuenta.id),
        "role": cuenta.role,
        "exp": exp if exp is not None else int((datetime.now(UTC) + timedelta(hours=1)).timestamp()),
    }
    if ver is not _SIN_VERSION:
        claims["ver"] = ver
    return jwt.encode(claims, SECRETO, algorithm=JWT_ALGORITHM)


def _claims(token: str) -> dict:
    return jwt.decode(token, SECRETO, algorithms=[JWT_ALGORITHM])


# ---------------------------------------------------------------------------
# 1. El middleware compara la versión (D1 y D2)
# ---------------------------------------------------------------------------


@pytest.fixture
def secreto(monkeypatch):
    monkeypatch.setattr(settings, "JWT_SECRET", SECRETO)


async def _autenticar(token: str, cuenta, db: FakeAsyncSession | None = None):
    credenciales = HTTPAuthorizationCredentials(scheme="Bearer", credentials=token)
    return await get_current_user(credentials=credenciales, db=db or FakeAsyncSession(users=[cuenta]))


async def _rechazo(token: str, cuenta) -> HTTPException:
    with pytest.raises(HTTPException) as fallo:
        await _autenticar(token, cuenta)
    return fallo.value


async def test_un_token_con_la_version_de_la_cuenta_pasa(secreto):
    cuenta = make_user("student", token_version=3)

    assert await _autenticar(_token(cuenta, ver=3), cuenta) is cuenta


async def test_un_token_de_una_version_anterior_es_401(secreto):
    cuenta = make_user("student", token_version=1)

    rechazo = await _rechazo(_token(cuenta, ver=0), cuenta)

    assert rechazo.status_code == 401, "un token de antes del cambio de contraseña sigue abriendo la sesión"
    assert rechazo.detail == "Token inválido"


async def test_una_version_posterior_tampoco_vale(secreto):
    # Solo coincide la vigente: una versión que la cuenta no tiene no la ha
    # firmado la aplicación para ella. Pasaría, por ejemplo, tras bajar y
    # volver a subir la migración, que deja todas las cuentas en 0.
    cuenta = make_user("student", token_version=1)

    assert (await _rechazo(_token(cuenta, ver=2), cuenta)).status_code == 401


async def test_un_token_sin_version_vale_mientras_la_cuenta_siga_en_cero(secreto):
    # D2: los tokens emitidos antes del despliegue no llevan `ver`. Si no
    # valieran, desplegar expulsaría a todo el mundo.
    cuenta = make_user("student", token_version=0)

    assert await _autenticar(_token(cuenta), cuenta) is cuenta


async def test_un_token_sin_version_no_vale_tras_un_cambio(secreto):
    cuenta = make_user("student", token_version=1)

    rechazo = await _rechazo(_token(cuenta), cuenta)

    assert rechazo.status_code == 401, (
        "un token sin `ver` se da siempre por bueno: las sesiones de antes del despliegue no se cierran nunca"
    )


@pytest.mark.parametrize("ver", ["1", None, 1.0, True, [1]], ids=["texto", "nulo", "decimal", "booleano", "lista"])
async def test_una_version_que_no_es_un_entero_es_401(secreto, ver):
    # Con la cuenta en 1, cada uno de estos «se parece» a 1 en Python
    # (`True == 1`, `1.0 == 1`, `int("1") == 1`): solo un entero es una versión.
    cuenta = make_user("student", token_version=1)

    rechazo = await _rechazo(_token(cuenta, ver=ver), cuenta)

    assert (rechazo.status_code, rechazo.detail) == (401, "Token inválido")


async def test_la_comparacion_no_anade_consultas(secreto):
    # D1: la versión se lee de la fila que el middleware ya carga por clave
    # primaria. Una consulta más por petición la pagaría cada petición.
    cuenta = make_user("student", token_version=2)
    db = FakeAsyncSession(users=[cuenta])

    await _autenticar(_token(cuenta, ver=2), cuenta, db)

    assert len(db.statements) == 1, f"el middleware lanza {len(db.statements)} consultas"


@pytest.mark.parametrize("dependencia", [get_current_user, get_current_session], ids=["cuenta", "sesion"])
async def test_el_token_se_decodifica_una_sola_vez(secreto, monkeypatch, dependencia):
    # Las dos dependencias validan el token por el mismo camino, una sola vez,
    # y `get_current_session` saca el vencimiento de esa misma lectura. Si
    # volviera a decodificarlo por su cuenta, serían dos validaciones que
    # pueden divergir el día que cambie cómo se valida el token.
    cuenta = make_user("student", token_version=1)
    lecturas: list[dict | None] = []
    decodificar = jwt.decode

    def contar(*args, **kwargs):
        lecturas.append(kwargs.get("options"))
        return decodificar(*args, **kwargs)

    monkeypatch.setattr(jwt, "decode", contar)
    credenciales = HTTPAuthorizationCredentials(scheme="Bearer", credentials=_token(cuenta, ver=1))

    await dependencia(credentials=credenciales, db=FakeAsyncSession(users=[cuenta]))

    assert len(lecturas) == 1, f"el token se decodifica {len(lecturas)} veces: {lecturas}"


# ---------------------------------------------------------------------------
# 2. Cambiar y restablecer, por la aplicación entera (D3, D4 y D5)
# ---------------------------------------------------------------------------


@pytest.fixture
def base(monkeypatch):
    """La aplicación entera sobre una `FakeAsyncSession` con una cuenta; la deja como estaba."""
    monkeypatch.setattr(settings, "JWT_SECRET", SECRETO)
    monkeypatch.setattr(AuthService, "hash_password", staticmethod(_hash_rapido))
    cuenta = make_user("student")
    cuenta.hashed_password = _hash_rapido(ACTUAL)
    # Lo pone la base al insertar; `GET /users/me` y el inicio de sesión lo devuelven.
    cuenta.created_at = datetime.now(UTC)
    db = FakeAsyncSession(users=[cuenta])
    app.dependency_overrides[get_db] = lambda: db
    try:
        yield SimpleNamespace(cuenta=cuenta, db=db)
    finally:
        app.dependency_overrides.pop(get_db, None)


async def _pedir(metodo: str, ruta: str, token: str | None = None, **kwargs) -> httpx.Response:
    cabeceras = {"Authorization": f"Bearer {token}"} if token else {}
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as cliente:
        return await cliente.request(metodo, f"/api/v1{ruta}", headers=cabeceras, **kwargs)


async def _cambiar(token: str) -> httpx.Response:
    return await _pedir("PUT", "/auth/change-password", token, json={"current_password": ACTUAL, "new_password": NUEVA})


async def _restablecer(crudo: str, clave: str = NUEVA) -> httpx.Response:
    return await _pedir("POST", "/auth/reset-password", json={"token": crudo, "new_password": clave})


def _enlace(base, *, horas: int = 1) -> str:
    """Un enlace de recuperación vigente de la cuenta; devuelve el token que viaja en él."""
    crudo, token_hash = nuevo_token_de_contrasena()
    base.db.enlaces.append(
        PasswordResetToken(
            id=uuid.uuid4(),
            user_id=base.cuenta.id,
            token_hash=token_hash,
            expires_at=datetime.now(UTC) + timedelta(hours=horas),
            used_at=None,
        )
    )
    return crudo


async def _abre(token: str) -> int:
    return (await _pedir("GET", "/users/me", token)).status_code


async def test_cambiar_la_contrasena_cierra_las_demas_sesiones(base):
    del_otro_dispositivo = _token(base.cuenta, ver=0)
    de_antes_del_despliegue = _token(base.cuenta)
    de_este = _token(base.cuenta, ver=0)
    assert await _abre(del_otro_dispositivo) == 200

    respuesta = await _cambiar(de_este)

    assert respuesta.status_code == 200, respuesta.text
    assert await _abre(del_otro_dispositivo) == 401, "la sesión del otro dispositivo sigue abierta tras el cambio"
    assert await _abre(de_antes_del_despliegue) == 401, "una sesión sin `ver` sobrevive al cambio"
    assert await _abre(de_este) == 401, "el token con el que se pidió el cambio sigue valiendo"


async def test_el_dispositivo_que_cambia_recibe_un_token_nuevo(base):
    respuesta = await _cambiar(_token(base.cuenta, ver=0))

    cuerpo = respuesta.json()
    nuevo = cuerpo.get("access_token")
    assert nuevo, f"el cambio no devolvió un token: el dispositivo que lo pidió se queda fuera ({cuerpo})"
    assert cuerpo.get("token_type") == "bearer"
    assert _claims(nuevo)["ver"] == base.cuenta.token_version == 1, (
        "el token nuevo lleva una versión que no es la vigente"
    )
    assert await _abre(nuevo) == 200, "el token nuevo no pasa el middleware"


@pytest.mark.parametrize(
    "vigencia",
    [timedelta(days=7), timedelta(hours=24), timedelta(minutes=5)],
    ids=["recordarme", "sin-recordarme", "a-punto-de-caducar"],
)
async def test_el_token_nuevo_conserva_el_vencimiento(base, vigencia):
    # D4: ni alarga una sesión que iba a caducar, ni acorta la de quien entró
    # con «recordarme».
    exp = int((datetime.now(UTC) + vigencia).timestamp())

    respuesta = await _cambiar(_token(base.cuenta, ver=0, exp=exp))

    assert _claims(respuesta.json()["access_token"])["exp"] == exp, "el token nuevo no vence cuando vencía el anterior"


async def test_restablecer_la_contrasena_cierra_todas_las_sesiones(base):
    sesiones = [_token(base.cuenta, ver=0), _token(base.cuenta)]

    respuesta = await _restablecer(_enlace(base))

    assert respuesta.status_code == 200, respuesta.text
    assert "access_token" not in respuesta.json(), "restablecer no emite token: quien restablece entra después"
    for token in sesiones:
        assert await _abre(token) == 401, "una sesión de antes sigue abierta tras restablecer la contraseña"


async def test_restablecer_anula_los_demas_enlaces(base):
    usado, otro = _enlace(base), _enlace(base)

    assert (await _restablecer(usado)).status_code == 200

    validacion = (await _pedir("GET", f"/auth/reset-password/{otro}")).json()
    assert validacion["valid"] is False, "el otro enlace de la cuenta sigue abriendo la pantalla de la contraseña"
    assert (await _restablecer(otro, OTRA)).status_code == 400, "el otro enlace sigue cambiando la contraseña"


async def test_cambiar_anula_los_enlaces_pendientes(base):
    # Un enlace pedido antes del cambio —quizá por quien tenía la contraseña—
    # no puede deshacerlo una hora después.
    pendiente = _enlace(base)

    assert (await _cambiar(_token(base.cuenta, ver=0))).status_code == 200

    validacion = (await _pedir("GET", f"/auth/reset-password/{pendiente}")).json()
    assert validacion["valid"] is False, "un enlace pedido antes del cambio sigue abriendo la pantalla de la contraseña"
    assert (await _restablecer(pendiente, OTRA)).status_code == 400, "un enlace de antes del cambio sigue sirviendo"


async def test_tras_cambiarla_entrar_firma_la_version_vigente(base):
    await _cambiar(_token(base.cuenta, ver=0))

    entrada = await _pedir("POST", "/auth/login", json={"email": base.cuenta.email, "password": NUEVA})

    assert entrada.status_code == 200, entrada.text
    token = entrada.json()["access_token"]
    assert _claims(token)["ver"] == 1, "el inicio de sesión firma una versión que no es la de la cuenta"
    assert await _abre(token) == 200, "tras cambiar la contraseña, entrar con la nueva no da una sesión que valga"


# ---------------------------------------------------------------------------
# 3. Ninguna escritura de la contraseña se salta la versión (D3)
# ---------------------------------------------------------------------------

# Las escrituras del hash de una cuenta que YA existe. Crear una cuenta con su
# hash —`User(hashed_password=…)` o un `….create(hashed_password=…)`— no cierra
# sesiones porque no las hay. Todo lo demás pasa por aquí.
ESCRITURAS_CONOCIDAS = {("app/repositories/user_repository.py", "update_password")}


def _es_creacion(llamada: ast.Call) -> bool:
    funcion = llamada.func
    nombre = funcion.id if isinstance(funcion, ast.Name) else funcion.attr if isinstance(funcion, ast.Attribute) else ""
    return nombre in {"User", "create"}


def _nombra_el_hash(nodo: ast.AST) -> bool:
    return (isinstance(nodo, ast.Attribute) and nodo.attr == "hashed_password") or (
        isinstance(nodo, ast.Constant) and nodo.value == "hashed_password"
    )


def _destinos(nodo: ast.AST) -> list[ast.AST]:
    if isinstance(nodo, ast.Tuple | ast.List):
        return [d for elemento in nodo.elts for d in _destinos(elemento)]
    return [nodo]


def _escrituras_del_hash() -> dict[tuple[str, str], list[ast.AST]]:
    """`(archivo, función) → nodos` de cada sitio de `app/` y `scripts/` que escribe el hash.

    Cuenta como escritura: asignarlo a un atributo (`x.hashed_password = …`,
    también con `setattr`), pasarlo por nombre a algo que no crea la cuenta
    (`update(User).values(hashed_password=…)`) o usarlo de clave de un
    diccionario (`.values({User.hashed_password: …})`).
    """
    sitios: dict[tuple[str, str], list[ast.AST]] = {}
    for carpeta in ("app", "scripts"):
        for archivo in sorted((BACKEND / carpeta).rglob("*.py")):
            arbol = ast.parse(archivo.read_text(encoding="utf-8"))
            funciones = [
                (nodo.lineno, nodo.end_lineno or nodo.lineno, nodo.name)
                for nodo in ast.walk(arbol)
                if isinstance(nodo, ast.FunctionDef | ast.AsyncFunctionDef)
            ]
            for nodo in ast.walk(arbol):
                escribe = False
                if isinstance(nodo, ast.Assign | ast.AugAssign | ast.AnnAssign):
                    blancos = nodo.targets if isinstance(nodo, ast.Assign) else [nodo.target]
                    escribe = any(_nombra_el_hash(d) for blanco in blancos for d in _destinos(blanco))
                elif isinstance(nodo, ast.Call):
                    if isinstance(nodo.func, ast.Name) and nodo.func.id == "setattr" and len(nodo.args) > 1:
                        escribe = _nombra_el_hash(nodo.args[1])
                    elif not _es_creacion(nodo):
                        escribe = any(k.arg == "hashed_password" for k in nodo.keywords)
                elif isinstance(nodo, ast.Dict):
                    escribe = any(clave is not None and _nombra_el_hash(clave) for clave in nodo.keys)
                if not escribe:
                    continue
                dentro = [(fin - inicio, nombre) for inicio, fin, nombre in funciones if inicio <= nodo.lineno <= fin]
                sitio = (archivo.relative_to(BACKEND).as_posix(), min(dentro)[1] if dentro else "<módulo>")
                sitios.setdefault(sitio, []).append(nodo)
    return sitios


def test_toda_escritura_de_la_contrasena_sube_la_version():
    sitios = _escrituras_del_hash()

    desconocidas = {
        f"{archivo}:{nodo.lineno} ({funcion})"
        for (archivo, funcion), nodos in sitios.items()
        if (archivo, funcion) not in ESCRITURAS_CONOCIDAS
        for nodo in nodos
    }
    assert not desconocidas, (
        "se escribe la contraseña fuera de `UserRepository.update_password`, sin subir la versión de sesión: "
        f"{sorted(desconocidas)}. Llama a `update_password`, que cierra las demás sesiones."
    )
    assert set(sitios) == ESCRITURAS_CONOCIDAS, f"la escritura conocida ya no está donde se espera: {set(sitios)}"
    # Y esa escritura sube la versión en la misma sentencia (D3): dos
    # sentencias dejarían una ventana con el hash nuevo y la versión vieja.
    (llamada,) = sitios[next(iter(ESCRITURAS_CONOCIDAS))]
    assert {k.arg for k in llamada.keywords} >= {"hashed_password", "token_version"}, (
        "`update_password` escribe el hash sin subir `token_version` en el mismo UPDATE"
    )
