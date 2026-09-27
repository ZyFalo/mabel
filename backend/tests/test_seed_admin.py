"""La siembra del administrador no pisa la contraseña que se cambió desde el panel.

Qué protege. `scripts/seed_admin.py` corre en cada arranque del contenedor
(`Dockerfile`, antes de uvicorn). Hasta el 2026-09-26, si la cuenta ya existía
y su contraseña no coincidía con `ADMIN_PASSWORD` de Railway, la sobrescribía:
lo que el administrador cambiaba desde «Cambiar contraseña» o con el enlace
de recuperación duraba hasta el siguiente despliegue, y el cambio no dejaba
rastro en la bitácora. El PO decidió que la siembra solo cree la cuenta, y que
restablecer la contraseña exija pedirlo explícitamente
(`ADMIN_RESET_PASSWORD=1` durante un despliegue), con una fila en la bitácora.

Cómo lo mira. Por la entrada real del guion, `seed_admin()`, con las variables
de entorno de verdad. Solo se sustituye la fontanería de la base —el motor y la
fábrica de sesiones— por `FakeAsyncSession`, como el resto de la suite, que no
necesita base de datos.
"""

from __future__ import annotations

import uuid
from contextlib import asynccontextmanager

import bcrypt
import pytest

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
