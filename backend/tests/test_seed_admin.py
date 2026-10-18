"""La siembra del administrador no pisa la contraseña que se cambió desde el panel.

Qué protege. `scripts/seed_admin.py` corre en cada arranque del contenedor
(`Dockerfile`, antes de uvicorn). Hasta el 2026-09-26, si la cuenta ya existía
y su contraseña no coincidía con `ADMIN_PASSWORD` de Railway, la sobrescribía:
lo que el administrador cambiaba desde «Cambiar contraseña» o con el enlace
de recuperación duraba hasta el siguiente despliegue, y el cambio no dejaba
rastro en la bitácora. El PO decidió que la siembra solo cree la cuenta, y que
restablecer la contraseña exija pedirlo explícitamente
(`ADMIN_RESET_PASSWORD=1` durante un despliegue), con una fila en la bitácora.

Desde el 2026-10-17 (decisión 17c del PO, cambio `alcances-del-admin`),
crear o ascender a un administrador deja una fila `grant_admin` en la bitácora
y le avisa por correo a esa cuenta, y solo a ella. Una cuenta que ya era
administradora no escribe nada ni recibe nada: el guion corre en cada arranque.

Cómo lo mira. Por la entrada real del guion, `seed_admin()`, con las variables
de entorno de verdad. Solo se sustituye la fontanería de la base —el motor y la
fábrica de sesiones— por `FakeAsyncSession`, como el resto de la suite, que no
necesita base de datos, y el envío de correo, que se anota en vez de salir.
"""

from __future__ import annotations

import uuid
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta

import bcrypt
import jwt
import pytest
from fastapi import HTTPException
from fastapi.security import HTTPAuthorizationCredentials

from app.core.config import settings
from app.middleware.auth import JWT_ALGORITHM, get_current_user
from app.models.password_reset_token import PasswordResetToken
from scripts import seed_admin as guion
from tests.support import FakeAsyncSession, make_user

CORREO = "admin@umb.edu.co"
DE_RAILWAY = "ClaveDeRailway#2026"
DEL_PANEL = "LaQuePusoElPanel#7"


def _hash_rapido(clave: str) -> str:
    # Coste bajo para que la prueba no tarde: lo que se compara es qué clave
    # verifica, no el coste del hash.
    return bcrypt.hashpw(clave.encode(), bcrypt.gensalt(rounds=4)).decode()


def _verifica(clave: str, hashed: str) -> bool:
    return bcrypt.checkpw(clave.encode(), hashed.encode())


class _MotorFalso:
    async def dispose(self) -> None:
        return None


def _montar(monkeypatch: pytest.MonkeyPatch, sesion: FakeAsyncSession, **entorno: str) -> None:
    monkeypatch.setattr(guion, "create_async_engine", lambda *a, **k: _MotorFalso())

    @asynccontextmanager
    async def _abrir():
        yield sesion

    monkeypatch.setattr(guion, "async_sessionmaker", lambda *a, **k: _abrir)
    for clave in ("ADMIN_EMAIL", "ADMIN_PASSWORD", "ADMIN_DISPLAY_NAME", "ADMIN_RESET_PASSWORD"):
        monkeypatch.delenv(clave, raising=False)
    for clave, valor in entorno.items():
        monkeypatch.setenv(clave, valor)


class _Correo:
    """`EmailService` sin red: anota cada envío, y cuántos commits había entonces."""

    enviados: list[dict] = []
    sesion: FakeAsyncSession | None = None

    async def send(self, *, to, subject, html, text):
        commits = _Correo.sesion.commit_count if _Correo.sesion else None
        _Correo.enviados.append({"to": to, "subject": subject, "html": html, "text": text, "commits": commits})
        return "id-de-prueba"


@pytest.fixture(autouse=True)
def _sin_red(monkeypatch):
    _Correo.enviados = []
    _Correo.sesion = None
    monkeypatch.setattr(guion, "EmailService", _Correo)


def _admin_existente(**campos):
    admin = make_user("admin", user_id=uuid.uuid4(), email=CORREO, **campos)
    admin.hashed_password = _hash_rapido(DEL_PANEL)
    return admin


async def test_una_cuenta_que_ya_existe_conserva_la_contrasena_del_panel(monkeypatch, capsys):
    admin = _admin_existente()
    sesion = FakeAsyncSession(users=[admin])
    _montar(monkeypatch, sesion, ADMIN_EMAIL=CORREO, ADMIN_PASSWORD=DE_RAILWAY)

    assert await guion.seed_admin() == 0

    assert _verifica(DEL_PANEL, admin.hashed_password), (
        "el despliegue devolvió la contraseña del administrador a ADMIN_PASSWORD: se pierde la que "
        "cambió desde el panel"
    )
    assert sesion.commit_count == 0, "no había nada que escribir y se hizo commit"
    assert sesion.audit_rows == []
    salida = capsys.readouterr().out
    assert "ADMIN_RESET_PASSWORD" in salida, f"el registro no dice cómo restablecerla si hace falta: {salida!r}"


@pytest.mark.parametrize("valor", ["1", "true", "TRUE", " 1 "])
async def test_restablecer_exige_pedirlo_y_deja_rastro_en_la_bitacora(monkeypatch, capsys, valor):
    admin = _admin_existente()
    sesion = FakeAsyncSession(users=[admin])
    _montar(monkeypatch, sesion, ADMIN_EMAIL=CORREO, ADMIN_PASSWORD=DE_RAILWAY, ADMIN_RESET_PASSWORD=valor)

    assert await guion.seed_admin() == 0

    assert _verifica(DE_RAILWAY, admin.hashed_password), "se pidió restablecer y la contraseña no cambió"
    assert sesion.commit_count == 1
    assert len(sesion.audit_rows) == 1, f"el restablecimiento no dejó una fila en la bitácora: {sesion.audit_actions}"
    fila = sesion.audit_rows[0]
    assert fila.action == "password_changed"
    assert fila.actor_role == "system", "lo hizo el despliegue, no una persona"
    assert fila.actor_id is None
    assert (fila.target_type, fila.target_id) == ("user", admin.id)
    assert fila.detail == {"source": "seed_admin"}, f"la fila lleva más de lo necesario: {fila.detail!r}"
    assert "@" not in repr(fila.detail), "un correo en claro en la bitácora"
    assert "ADMIN_RESET_PASSWORD" in capsys.readouterr().out, "no recuerda quitar la variable tras el despliegue"


@pytest.mark.parametrize("valor", ["0", "false", "no", ""])
async def test_cualquier_otro_valor_no_restablece(monkeypatch, valor):
    admin = _admin_existente()
    sesion = FakeAsyncSession(users=[admin])
    _montar(monkeypatch, sesion, ADMIN_EMAIL=CORREO, ADMIN_PASSWORD=DE_RAILWAY, ADMIN_RESET_PASSWORD=valor)

    assert await guion.seed_admin() == 0

    assert _verifica(DEL_PANEL, admin.hashed_password), f"ADMIN_RESET_PASSWORD={valor!r} restableció la contraseña"
    assert sesion.audit_rows == []


async def test_restablecer_una_contrasena_que_ya_coincide_no_escribe_nada(monkeypatch):
    admin = _admin_existente()
    admin.hashed_password = _hash_rapido(DE_RAILWAY)
    sesion = FakeAsyncSession(users=[admin])
    _montar(monkeypatch, sesion, ADMIN_EMAIL=CORREO, ADMIN_PASSWORD=DE_RAILWAY, ADMIN_RESET_PASSWORD="1")

    assert await guion.seed_admin() == 0

    assert sesion.commit_count == 0
    assert sesion.audit_rows == [], "una fila en la bitácora por un cambio que no ocurrió"


@pytest.mark.parametrize("guardada, cambia", [(DEL_PANEL, True), (DE_RAILWAY, False)], ids=["otra", "la-misma"])
async def test_el_reinicio_cierra_las_sesiones_del_administrador(monkeypatch, guardada, cambia):
    """SEG-07: restablecer la contraseña en el despliegue es una escritura más
    de la contraseña, y cierra las sesiones como cambiarla desde el panel: sube
    la versión de sesión y anula los enlaces de recuperación pendientes. Con la
    misma contraseña no hay cambio, así que no cierra nada: si cerrara, cada
    despliegue con la variable puesta echaría al administrador."""
    monkeypatch.setattr(settings, "JWT_SECRET", "secreto-de-la-siembra-de-mas-de-32-bytes")
    admin = _admin_existente()
    admin.hashed_password = _hash_rapido(guardada)
    enlace = PasswordResetToken(
        id=uuid.uuid4(),
        user_id=admin.id,
        token_hash="hash-de-un-enlace-pendiente",
        expires_at=datetime.now(UTC) + timedelta(hours=1),
        used_at=None,
    )
    sesion = FakeAsyncSession(users=[admin], enlaces=[enlace])
    abierta = HTTPAuthorizationCredentials(
        scheme="Bearer",
        credentials=jwt.encode(
            {"sub": str(admin.id), "role": "admin", "ver": 0, "exp": datetime.now(UTC) + timedelta(hours=1)},
            settings.JWT_SECRET,
            algorithm=JWT_ALGORITHM,
        ),
    )
    assert await get_current_user(credentials=abierta, db=FakeAsyncSession(users=[admin])) is admin
    _montar(monkeypatch, sesion, ADMIN_EMAIL=CORREO, ADMIN_PASSWORD=DE_RAILWAY, ADMIN_RESET_PASSWORD="1")

    assert await guion.seed_admin() == 0

    if not cambia:
        assert admin.token_version == 0, "la contraseña no cambió y la versión de sesión subió"
        assert enlace.used_at is None
        assert await get_current_user(credentials=abierta, db=FakeAsyncSession(users=[admin])) is admin
        return
    assert _verifica(DE_RAILWAY, admin.hashed_password)
    assert admin.token_version == 1, "el reinicio cambió la contraseña sin subir la versión de sesión"
    assert enlace.used_at is not None, "el reinicio dejó vivo un enlace de recuperación pendiente"
    with pytest.raises(HTTPException) as cerrada:
        await get_current_user(credentials=abierta, db=FakeAsyncSession(users=[admin]))
    assert cerrada.value.status_code == 401, "la sesión de antes del reinicio sigue abierta"


async def test_sin_cuenta_la_crea_con_la_contrasena_de_railway(monkeypatch):
    sesion = FakeAsyncSession(users=[])
    _montar(monkeypatch, sesion, ADMIN_EMAIL=CORREO, ADMIN_PASSWORD=DE_RAILWAY)

    assert await guion.seed_admin() == 0

    creadas = [obj for obj in sesion.added if getattr(obj, "email", None) == CORREO]
    assert len(creadas) == 1, "la primera siembra no creó la cuenta"
    assert creadas[0].role == "admin"
    assert _verifica(DE_RAILWAY, creadas[0].hashed_password)
    assert sesion.commit_count == 1


async def test_una_cuenta_deshabilitada_no_se_toca_ni_pidiendo_restablecer(monkeypatch):
    from datetime import UTC, datetime

    admin = _admin_existente(disabled_at=datetime.now(UTC), disabled_reason="revocada")
    sesion = FakeAsyncSession(users=[admin])
    _montar(monkeypatch, sesion, ADMIN_EMAIL=CORREO, ADMIN_PASSWORD=DE_RAILWAY, ADMIN_RESET_PASSWORD="1")

    assert await guion.seed_admin() == 0

    assert _verifica(DEL_PANEL, admin.hashed_password), "se restableció la contraseña de una cuenta deshabilitada"
    assert sesion.commit_count == 0
    assert sesion.audit_rows == []


class TestAvisaYDejaFila:
    async def test_crear_deja_fila(self, monkeypatch):
        sesion = FakeAsyncSession(users=[])
        _Correo.sesion = sesion
        _montar(monkeypatch, sesion, ADMIN_EMAIL=CORREO, ADMIN_PASSWORD=DE_RAILWAY)

        assert await guion.seed_admin() == 0

        (creada,) = [obj for obj in sesion.added if getattr(obj, "email", None) == CORREO]
        assert sesion.audit_actions == ["grant_admin"], "crear un administrador no dejó su fila"
        fila = sesion.audit_rows[0]
        assert (fila.actor_id, fila.actor_role) == (None, "system")
        assert (fila.target_type, fila.target_id) == ("user", creada.id)
        assert fila.detail == {"source": "seed_admin", "previous_role": None, "new_account": True}
        assert sesion.commit_count == 1, "la cuenta y su fila no van en la misma transacción"

    async def test_crear_avisa_a_la_cuenta_despues_del_commit(self, monkeypatch):
        sesion = FakeAsyncSession(users=[])
        _Correo.sesion = sesion
        _montar(monkeypatch, sesion, ADMIN_EMAIL=CORREO, ADMIN_PASSWORD=DE_RAILWAY)

        await guion.seed_admin()

        (aviso,) = _Correo.enviados
        assert aviso["to"] == CORREO
        assert aviso["subject"] == "Se creó tu cuenta de administración en Mabel"
        assert aviso["commits"] == 1, "el aviso salió antes de guardar el cambio"
        assert DE_RAILWAY not in aviso["html"] + aviso["text"], "el correo lleva la contraseña"

    async def test_ascender_deja_fila(self, monkeypatch):
        estudiante = make_user("student", user_id=uuid.uuid4(), email=CORREO)
        estudiante.hashed_password = _hash_rapido(DEL_PANEL)
        sesion = FakeAsyncSession(users=[estudiante])
        _Correo.sesion = sesion
        _montar(monkeypatch, sesion, ADMIN_EMAIL=CORREO, ADMIN_PASSWORD=DE_RAILWAY)

        assert await guion.seed_admin() == 0

        assert estudiante.role == "admin"
        assert sesion.audit_actions == ["grant_admin"], "ascender a un administrador no dejó su fila"
        fila = sesion.audit_rows[0]
        assert (fila.actor_role, fila.target_id) == ("system", estudiante.id)
        assert fila.detail == {"source": "seed_admin", "previous_role": "student", "new_account": False}
        (aviso,) = _Correo.enviados
        assert (aviso["to"], aviso["subject"]) == (CORREO, "Tu cuenta de Mabel ahora es de administración")
        assert aviso["commits"] == 1

    async def test_una_cuenta_que_ya_era_administradora_no_recibe_nada(self, monkeypatch):
        sesion = FakeAsyncSession(users=[_admin_existente()])
        _Correo.sesion = sesion
        _montar(monkeypatch, sesion, ADMIN_EMAIL=CORREO, ADMIN_PASSWORD=DE_RAILWAY, ADMIN_RESET_PASSWORD="1")

        await guion.seed_admin()

        assert "grant_admin" not in sesion.audit_actions
        assert _Correo.enviados == [], "se avisó de un cambio de rol que no ocurrió"
