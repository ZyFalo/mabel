"""El cambio de contraseña sirve al personal, y equivocarse en él no cierra la sesión.

Qué protege. Desde el 2026-10-13 el panel de administración ofrece «Cambiar
contraseña» en el pie del menú, con el mismo diálogo de los Ajustes del
estudiante. Ese botón no tiene endpoint propio: llama a
`PUT /auth/change-password`. Tres cosas tienen que seguir siendo verdad para
que funcione, y ninguna la vigilaba nada:

1. **La ruta admite a cualquier cuenta con sesión.** Si alguien le colgara una
   guarda de rol —en la firma, en el decorador, en el router o al incluirlo—,
   el estudiante no notaría nada y al administrador y al revisor clínico les
   quedaría un diálogo que responde 403. Su única salida volvería a ser el
   enlace por correo —la cuenta sembrada puede no tener un buzón real— o un
   despliegue con `ADMIN_RESET_PASSWORD`.
2. **La bitácora dice quién la cambió, con su rol real.**
3. **Una contraseña actual incorrecta no responde 401.** El cliente trata el
   401 de cualquier ruta con sesión como sesión caducada: borra el token y abre
   el aviso de «tu sesión caducó». Hasta ese día la ruta respondía 401 a la
   contraseña mal escrita, así que un error de dedo sacaba a la persona de la
   aplicación; le pasaba ya al estudiante en Ajustes. Estaba anotado desde el
   2026-09-27 en `openspec/changes/archive/2026-11-02-sesion-y-cabeceras` (decisión D6), para
   después del estudio; se adelantó porque el botón del panel llevaba al
   personal al mismo diálogo. La regla general va en la última prueba: fuera
   del inicio de sesión, solo el middleware responde 401.

Las peticiones atraviesan `app.main.app` entera: una guarda puesta en
cualquier nivel recibe la cuenta de la prueba y decide como en producción.
"""

from __future__ import annotations

import ast
import io
import tokenize
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
import jwt
import pytest

from app.core.config import settings
from app.core.database import get_db
from app.main import app
from app.middleware.auth import JWT_ALGORITHM, CurrentSession, get_current_session
from app.models.password_reset_token import PasswordResetToken
from app.models.user import User
from app.routers import auth_router
from app.services.auth_service import AuthService, nuevo_token_de_contrasena
from tests.support import FakeAsyncSession, make_user

APP = Path(__file__).resolve().parents[1] / "app"

# Valores de prueba: la nueva cumple las reglas de `ChangePasswordRequest`.
CUERPO = {"current_password": "la-actual", "new_password": "Otra-Clave-123!"}


class _Cuenta:
    """Sustituye a `AccountService`. `error` decide qué pasa con la contraseña actual."""

    error: str | None = None

    def __init__(self, repo, db) -> None:
        pass

    async def change_password(self, user, current_password, new_password) -> int:
        if _Cuenta.error:
            raise ValueError(_Cuenta.error)
        return 1  # la versión de sesión nueva (SEG-07)


class _Captura:
    """Sustituye a `audit_log_action` y guarda con qué se la llamó."""

    def __init__(self) -> None:
        self.filas: list[dict] = []

    async def __call__(self, db, **kwargs) -> None:
        self.filas.append(kwargs)


class _BaseFalsa:
    async def commit(self) -> None:
        pass


@pytest.fixture
def bitacora(monkeypatch) -> Iterator[_Captura]:
    """La aplicación entera, con la cuenta y la bitácora de la prueba; la deja como estaba."""
    captura = _Captura()
    _Cuenta.error = None
    monkeypatch.setattr(settings, "JWT_SECRET", "secreto-del-cambio-del-personal-de-mas-de-32-bytes")
    monkeypatch.setattr(auth_router, "AccountService", _Cuenta)
    monkeypatch.setattr(auth_router, "UserRepository", lambda db: None)
    monkeypatch.setattr(auth_router, "audit_log_action", captura)
    app.dependency_overrides[get_db] = lambda: _BaseFalsa()
    try:
        yield captura
    finally:
        app.dependency_overrides.pop(get_db, None)
        app.dependency_overrides.pop(get_current_session, None)
        _Cuenta.error = None


async def _cambiar(cuenta: User) -> httpx.Response:
    # La ruta lee la sesión con `get_current_session` (SEG-07): la cuenta y el
    # vencimiento del token, que el token nuevo conserva.
    app.dependency_overrides[get_current_session] = lambda: CurrentSession(user=cuenta, expires_at=None)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as cliente:
        return await cliente.put("/api/v1/auth/change-password", json=CUERPO)


@pytest.mark.parametrize("rol", ["admin", "clinical_reviewer", "student"])
async def test_cualquier_cuenta_con_sesion_cambia_su_contrasena_y_queda_con_su_rol(bitacora, rol):
    cuenta = make_user(role=rol)

    respuesta = await _cambiar(cuenta)

    assert respuesta.status_code == 200, f"«{rol}» no pudo cambiar su contraseña: {respuesta.text}"
    cuerpo = respuesta.json()
    assert cuerpo["message"] == "Contraseña actualizada exitosamente"
    # Y sigue dentro con su rol: el token nuevo es de esta cuenta.
    claims = jwt.decode(cuerpo["access_token"], settings.JWT_SECRET, algorithms=[JWT_ALGORITHM])
    assert (claims["sub"], claims["role"]) == (str(cuenta.id), rol)
    (fila,) = bitacora.filas
    assert fila["action"] == "password_changed"
    assert fila["actor_role"] == rol
    assert fila["actor_id"] == cuenta.id
    assert fila["target_id"] == cuenta.id


@pytest.fixture
def recuperacion(monkeypatch):
    """La aplicación entera, con los servicios de verdad sobre una `FakeAsyncSession`.

    Devuelve con qué montar la base: la cuenta, si la hay, y sus enlaces.
    """
    monkeypatch.setattr(AuthService, "hash_password", staticmethod(lambda clave: "hash-de-prueba"))

    def montar(cuenta: User | None, enlaces: list[PasswordResetToken] | None = None) -> FakeAsyncSession:
        db = FakeAsyncSession(users=[cuenta] if cuenta else [], enlaces=enlaces)
        app.dependency_overrides[get_db] = lambda: db
        return db

    try:
        yield montar
    finally:
        app.dependency_overrides.pop(get_db, None)


async def _publica(ruta: str, cuerpo: dict) -> httpx.Response:
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as cliente:
        return await cliente.post(f"/api/v1{ruta}", json=cuerpo)


@pytest.mark.parametrize("rol", ["admin", "clinical_reviewer", "student"])
async def test_pedir_un_enlace_queda_con_el_rol_de_la_cuenta(recuperacion, rol):
    # Trasladado de A3b (`alcances-del-admin`, 2026-10-17): estas filas se
    # escribían como `student` para cualquiera, y la primera acción de una
    # cuenta de revisión clínica dada de alta, elegir su contraseña, quedaba
    # en la bitácora como de un estudiante.
    cuenta = make_user(role=rol)
    db = recuperacion(cuenta)

    respuesta = await _publica("/auth/forgot-password", {"email": cuenta.email})

    assert respuesta.status_code == 200
    (fila,) = db.audit_rows
    assert fila.action == "password_reset_requested"
    assert (fila.actor_id, fila.target_id) == (cuenta.id, cuenta.id)
    assert fila.actor_role == rol, f"la petición de enlace de «{rol}» quedó en la bitácora como «{fila.actor_role}»"


@pytest.mark.parametrize("rol", ["admin", "clinical_reviewer", "student"])
async def test_restablecer_queda_con_el_rol_de_la_cuenta(recuperacion, rol):
    cuenta = make_user(role=rol)
    crudo, token_hash = nuevo_token_de_contrasena()
    enlace = PasswordResetToken(
        id=uuid.uuid4(),
        user_id=cuenta.id,
        token_hash=token_hash,
        expires_at=datetime.now(UTC) + timedelta(hours=1),
        used_at=None,
    )
    db = recuperacion(cuenta, [enlace])

    respuesta = await _publica("/auth/reset-password", {"token": crudo, "new_password": "Otra-Clave-123!"})

    assert respuesta.status_code == 200, respuesta.text
    (fila,) = db.audit_rows
    assert fila.action == "password_reset_completed"
    assert (fila.actor_id, fila.target_id) == (cuenta.id, cuenta.id)
    assert fila.actor_role == rol, f"el restablecimiento de «{rol}» quedó en la bitácora como «{fila.actor_role}»"


async def test_un_correo_sin_cuenta_no_deja_fila(recuperacion):
    # Como hasta ahora: sin cuenta no hay de quién escribir, y la respuesta es
    # la misma exista el correo o no.
    db = recuperacion(None)

    respuesta = await _publica("/auth/forgot-password", {"email": "nadie.sin.cuenta@academia.umb.edu.co"})

    assert respuesta.status_code == 200
    assert db.audit_rows == []


@pytest.mark.parametrize("rol", ["admin", "clinical_reviewer", "student"])
async def test_la_contrasena_actual_incorrecta_no_parece_una_sesion_caducada(bitacora, rol):
    _Cuenta.error = "WRONG_PASSWORD"

    respuesta = await _cambiar(make_user(role=rol))

    assert respuesta.status_code == 403, "con 401 el cliente borra el token y abre «tu sesión caducó»"
    assert respuesta.json() == {"detail": "Contraseña actual incorrecta"}
    assert bitacora.filas == []


# Cómo se escribe un 401 en Python: la constante de Starlette o FastAPI, la de
# `http.HTTPStatus` y el número.
_NOMBRES_DEL_401 = {"HTTP_401_UNAUTHORIZED", "UNAUTHORIZED"}


def _sitios_que_nombran_el_401() -> set[tuple[str, str]]:
    """`(archivo, función)` de cada sitio de `app/` cuyo CÓDIGO nombra el 401.

    Se leen las fichas del código y no su texto, para que no cuenten los
    comentarios ni las cadenas, que hablan del 401 con toda razón. Y no se
    recorre el árbol buscando una forma concreta de escribirlo: una constante
    importada suelta (`from starlette.status import HTTP_401_UNAUTHORIZED`),
    `HTTPStatus.UNAUTHORIZED` o un 401 fuera de una función pasarían sin verse.
    Una función empieza en su primer decorador: el 401 de un
    `@router.get(..., responses={401: ...})` es de esa ruta, no del módulo. Lo
    que esté fuera de toda función sale como `<módulo>`.
    """
    sitios: set[tuple[str, str]] = set()
    for archivo in sorted(APP.rglob("*.py")):
        fuente = archivo.read_text(encoding="utf-8")
        funciones = [
            (
                min([nodo.lineno, *(decorador.lineno for decorador in nodo.decorator_list)]),
                nodo.end_lineno or nodo.lineno,
                nodo.name,
            )
            for nodo in ast.walk(ast.parse(fuente))
            if isinstance(nodo, ast.FunctionDef | ast.AsyncFunctionDef)
        ]
        for ficha in tokenize.generate_tokens(io.StringIO(fuente).readline):
            es_la_constante = ficha.type == tokenize.NAME and ficha.string in _NOMBRES_DEL_401
            es_el_numero = ficha.type == tokenize.NUMBER and ficha.string == "401"
            if not (es_la_constante or es_el_numero):
                continue
            linea = ficha.start[0]
            # La función más interna que contiene la línea.
            dentro = [(fin - inicio, nombre) for inicio, fin, nombre in funciones if inicio <= linea <= fin]
            sitios.add((archivo.relative_to(APP).as_posix(), min(dentro)[1] if dentro else "<módulo>"))
    return sitios


def test_fuera_del_inicio_de_sesion_solo_el_middleware_responde_401():
    """El cliente (`frontend/src/api/client.ts`) da por caducada la sesión ante
    cualquier 401 que no venga de sus rutas sin sesión, `/auth/login` entre
    ellas. Un 401 «de negocio» en otra ruta saca a la persona de la aplicación.
    Quien necesite rechazar una petición con sesión válida tiene el 400, el
    403, el 409 o el 422.

    La prueba ve dónde se NOMBRA el 401, no si se responde. Si cae por uno
    que no sale hacia el cliente —el que solo se documenta en un
    `responses={401: ...}`, o el de un servicio externo que el código compara
    (`if r.status_code == 401`)—, se añade aquí su función: es un caso
    legítimo, y no hay que volver a comparar textos para esquivarla. La lista
    es corta a propósito, para que cada 401 nuevo pase por esta pregunta.

    Del middleware, el 401 lo nombra `_authenticate` (2026-10-17), el ayudante
    por el que pasan `get_current_user` y `get_current_session`: una sola
    validación del token para las dos dependencias."""
    assert _sitios_que_nombran_el_401() == {
        ("middleware/auth.py", "_authenticate"),
        ("routers/auth_router.py", "login"),
    }
