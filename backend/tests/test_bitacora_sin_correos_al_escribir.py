"""Lo que se escribe en la bitácora ya no lleva el correo en claro (R-1, D-04).

El registro, el login fallido y la recuperación de contraseña escribían el
correo tal cual en `audit_logs.detail`, y de ahí llegaba íntegro al
administrador. Desde el 2026-09-22 se escribe ya enmascarado. El login
fallido guarda además la cuenta intentada como destino, que es lo que permite
limpiar esa fila si la cuenta se borra (ver `test_bitacora_tras_eliminar_cuenta`).
La cuenta la dice el propio servicio, en `CredencialesInvalidas`: el router la
buscaba por su cuenta, con una segunda consulta.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app.routers import auth_router, exportacion_csv
from app.routers.admin import audit_logs_router
from app.schemas.auth import ForgotPasswordRequest, LoginRequest
from app.services import auth_service as modulo_auth
from app.services.auth_service import AuthService, CredencialesInvalidas
from tests.support import peticion

CORREO = "ana.perez@academia.umb.edu.co"
ENMASCARADO = "a***@academia.umb.edu.co"


class Captura:
    """Sustituye a `audit_log_action` y guarda con qué se la llamó."""

    def __init__(self) -> None:
        self.filas: list[dict] = []

    async def __call__(self, db, **kwargs) -> None:
        self.filas.append(kwargs)


class BaseFalsa:
    async def commit(self) -> None:
        pass

    async def refresh(self, _objeto) -> None:
        pass


class TestLoginFallido:
    @staticmethod
    def servicio(cuenta):
        # Sin `user_repo` a propósito: si el router volviera a buscar la
        # cuenta por su lado, esta prueba caería con AttributeError.
        class Servicio:
            async def login(self, email, password, remember_me):
                raise CredencialesInvalidas(cuenta.id if cuenta else None)

        return Servicio()

    async def test_escribe_el_correo_enmascarado_y_la_cuenta_intentada(self, monkeypatch):
        captura = Captura()
        monkeypatch.setattr(auth_router, "audit_log_action", captura)
        cuenta = SimpleNamespace(id=uuid.uuid4())

        with pytest.raises(HTTPException):
            await auth_router.login(
                body=LoginRequest(email=CORREO, password="no-es-esta"),
                request=peticion(),
                service=self.servicio(cuenta),
                db=BaseFalsa(),
            )

        (fila,) = captura.filas
        assert fila["details"] == {"email_masked": ENMASCARADO}
        assert fila["target_id"] == cuenta.id
        assert CORREO not in repr(fila)

    async def test_una_cuenta_que_no_existe_no_tiene_destino(self, monkeypatch):
        captura = Captura()
        monkeypatch.setattr(auth_router, "audit_log_action", captura)

        with pytest.raises(HTTPException):
            await auth_router.login(
                body=LoginRequest(email=CORREO, password="no-es-esta"),
                request=peticion(),
                service=self.servicio(None),
                db=BaseFalsa(),
            )

        (fila,) = captura.filas
        assert fila["target_id"] is None
        assert fila["details"] == {"email_masked": ENMASCARADO}


class TestElCorreoSeNormaliza:
    """El login y la recuperación buscan el correo como lo guarda el registro."""

    def test_sin_mayusculas_ni_espacios(self):
        # Un teclado de móvil que pone mayúscula inicial dejaba el intento
        # sin cuenta que anotar, y su IP sobrevivía al borrado.
        assert LoginRequest(email=" Ana.Perez@Academia.UMB.edu.co ", password="x").email == CORREO
        assert ForgotPasswordRequest(email="ANA.PEREZ@academia.umb.edu.co").email == CORREO

    def test_no_exige_el_dominio_institucional(self):
        # El personal puede tener otro, y un 422 en el login delataría qué
        # correos admite el sistema.
        assert LoginRequest(email="Admin@UMB.edu.co", password="x").email == "admin@umb.edu.co"


class TestCuentaDeshabilitada:
    async def test_responde_403_sin_anotar_un_login_fallido(self, monkeypatch):
        captura = Captura()
        monkeypatch.setattr(auth_router, "audit_log_action", captura)

        class Servicio:
            async def login(self, email, password, remember_me):
                raise ValueError("DISABLED:Fin del estudio")

        with pytest.raises(HTTPException) as fallo:
            await auth_router.login(
                body=LoginRequest(email=CORREO, password="no-es-esta"),
                request=peticion(),
                service=Servicio(),
                db=BaseFalsa(),
            )

        assert fallo.value.status_code == 403
        assert "Fin del estudio" in fallo.value.detail
        assert captura.filas == []


class TestLoQueDiceElServicio:
    """`AuthService.login` dice a qué cuenta se intentó entrar."""

    @staticmethod
    def servicio(cuenta, monkeypatch):
        class Repo:
            db = BaseFalsa()

            async def get_by_email(self, email):
                return cuenta if cuenta and email == cuenta.email else None

        # bcrypt no pinta nada aquí: la contraseña siempre es incorrecta.
        monkeypatch.setattr(AuthService, "verify_password", staticmethod(lambda *_: False))
        return AuthService(Repo(), password_reset_repo=None)

    async def test_contrasena_incorrecta_lleva_la_cuenta(self, monkeypatch):
        cuenta = SimpleNamespace(id=uuid.uuid4(), email=CORREO, deleted_at=None, disabled_at=None, hashed_password="x")

        with pytest.raises(CredencialesInvalidas) as fallo:
            await self.servicio(cuenta, monkeypatch).login(CORREO, "no-es-esta")

        assert fallo.value.cuenta_id == cuenta.id
        # Sigue siendo el ValueError de siempre para quien ya lo capturaba.
        assert isinstance(fallo.value, ValueError)
        assert str(fallo.value) == "INVALID_CREDENTIALS"

    async def test_un_correo_sin_cuenta_no_lleva_ninguna(self, monkeypatch):
        with pytest.raises(CredencialesInvalidas) as fallo:
            await self.servicio(None, monkeypatch).login(CORREO, "no-es-esta")

        assert fallo.value.cuenta_id is None


class TestRecuperacion:
    async def test_escribe_el_correo_enmascarado(self, monkeypatch):
        # La fila la escribe el servicio, junto al token y antes de enviar el correo
        # (hallazgo 3 de la revisión de `capas-y-transacciones`, 2026-11-03); hasta
        # entonces la escribía el router, con el rol de la cuenta que le devolvía el servicio.
        captura = Captura()
        monkeypatch.setattr(modulo_auth, "audit_log_action", captura)
        cuenta = SimpleNamespace(
            id=uuid.uuid4(), email=CORREO, role="student", deleted_at=None, disabled_at=None, display_name="Ana"
        )

        class RepoDeCuentas:
            async def get_by_email(self, email):
                return cuenta

        class RepoDeEnlaces:
            db = BaseFalsa()

            async def create(self, user_id, token_hash, expires_at):
                return None

        await AuthService(RepoDeCuentas(), RepoDeEnlaces()).forgot_password(CORREO)

        (fila,) = captura.filas
        assert fila["details"] == {"email_masked": ENMASCARADO}
        assert fila["actor_role"] == "student"


class TestExportacionDeLaBitacora:
    """El filtro «Actor» guardaba lo tecleado: casi siempre, un correo."""

    @staticmethod
    async def exportar(monkeypatch, *, tecleado, resuelve_a):
        captura = Captura()
        monkeypatch.setattr(audit_logs_router, "audit_log_action", captura)
        monkeypatch.setattr(exportacion_csv, "exigir_clave", lambda: None)

        async def resolver(db, raw):
            return resuelve_a

        monkeypatch.setattr(audit_logs_router, "_resolve_actor_filter", resolver)
        await audit_logs_router.export_admin_logs_csv(
            request=peticion(),
            actor_id=tecleado,
            actor_role=None,
            action=None,
            from_=None,
            to=None,
            current_user=SimpleNamespace(id=uuid.uuid4()),
            db=BaseFalsa(),
        )
        (fila,) = captura.filas
        return fila

    async def test_guarda_las_cuentas_a_las_que_resolvio_no_lo_tecleado(self, monkeypatch):
        cuenta = uuid.uuid4()
        fila = await self.exportar(monkeypatch, tecleado=CORREO, resuelve_a=[cuenta])

        assert CORREO not in repr(fila), "lo tecleado en «Actor» llegó a la bitácora"
        filtros = fila["details"]["filters"]
        assert (filtros["actor_count"], filtros["actor_ids"]) == (1, [str(cuenta)])

    async def test_distingue_sin_filtro_de_nadie_encaja(self, monkeypatch):
        sin_filtro = await self.exportar(monkeypatch, tecleado=None, resuelve_a=None)
        nadie = await self.exportar(monkeypatch, tecleado="zzz", resuelve_a=[])

        assert (sin_filtro["details"]["filters"]["actor_count"], sin_filtro["details"]["filters"]["actor_ids"]) == (
            None,
            None,
        )
        assert (nadie["details"]["filters"]["actor_count"], nadie["details"]["filters"]["actor_ids"]) == (0, [])

    async def test_con_muchas_cuentas_solo_queda_el_numero(self, monkeypatch):
        # Con una letra en «Actor» encajan casi todas: la lista entera
        # acabaría en una sola fila de la bitácora.
        muchas = [uuid.uuid4() for _ in range(audit_logs_router._CUENTAS_EN_EL_REGISTRO + 1)]
        fila = await self.exportar(monkeypatch, tecleado="a", resuelve_a=muchas)

        filtros = fila["details"]["filters"]
        assert filtros["actor_count"] == len(muchas)
        assert filtros["actor_ids"] is None


class TestRegistro:
    async def test_escribe_el_correo_enmascarado(self, monkeypatch):
        captura = Captura()
        monkeypatch.setattr(modulo_auth, "audit_log_action", captura)
        # bcrypt con 12 rondas no aporta nada aquí y cuesta un cuarto de segundo.
        monkeypatch.setattr(AuthService, "hash_password", staticmethod(lambda _clave: "hash"))
        creada = SimpleNamespace(
            id=uuid.uuid4(),
            email=CORREO,
            display_name="Ana",
            role="student",
            created_at=datetime.now(UTC),
        )

        class Repo:
            db = BaseFalsa()

            async def get_by_email(self, email):
                return None

            async def create(self, email, hashed_password, display_name):
                return creada

        await AuthService(Repo(), password_reset_repo=None).register(CORREO, "una-clave-larga-123", "Ana")

        (fila,) = captura.filas
        assert fila["details"] == {"email_masked": ENMASCARADO}
