"""Crear una versión de consentimiento con un número repetido responde 409, no 500.

Qué protege. `POST /admin/consent-versions` crea un borrador. `consent_versions.version` es UNIQUE, y
la ruta no comprobaba nada antes de escribir: con un número que ya existe (porque el administrador
lo repite, o porque pulsa «Crear borrador» dos veces), el `flush` levantaba un `IntegrityError` que
nadie recogía y el cliente recibía un 500 «Internal Server Error» sin una palabra de explicación. La
red de respuestas de referencia (`tests/postgres/oro/`) lo tenía fijado tal cual, «aunque esté mal»,
hasta este cambio.

Ahora el servicio traduce el `IntegrityError` al centinela `VERSION_ALREADY_EXISTS` (deshaciendo el
`flush` fallido, como hace el alta de revisión clínica con el correo repetido) y la ruta lo responde
con un 409 que nombra la versión. La base es la que decide si el número está repetido, no una
consulta previa: dos altas a la vez con el mismo número pasan las dos una consulta, y solo la
restricción UNIQUE las separa.

El 409 no escribe nada: ni la fila de bitácora ni un `commit`. Con PostgreSQL de verdad lo prueba la
respuesta de referencia `POST_admin.consent-versions.json`, caso «versión repetida».
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

import httpx
import pytest
from fastapi import FastAPI, HTTPException
from sqlalchemy.exc import IntegrityError

from app.core.database import get_db
from app.middleware.auth import require_admin
from app.models.consent_version import ConsentVersion
from app.routers.admin import config_router
from app.schemas.admin import ConsentVersionCreate
from app.services.admin.config_service import AdminConfigService
from tests.support import FakeAsyncSession, make_user, peticion

VERSION = "1.0"
MENSAJE = "Ya existe una versión de consentimiento con el número «1.0». Elige otro número."


def repetida() -> IntegrityError:
    """Lo que levanta PostgreSQL al violar `consent_versions_version_key`."""
    return IntegrityError(
        "INSERT INTO consent_versions",
        {},
        Exception('duplicate key value violates unique constraint "consent_versions_version_key"'),
    )


class SesionDeVersiones(FakeAsyncSession):
    """`FakeAsyncSession` cuyo `flush` puede fallar como falla la base ante un número repetido."""

    def __init__(self, *, fallo_al_escribir: Exception | None = None) -> None:
        super().__init__()
        self.fallo_al_escribir = fallo_al_escribir
        self.deshechas = 0

    async def flush(self) -> None:
        if self.fallo_al_escribir is not None and any(isinstance(o, ConsentVersion) for o in self.added):
            raise self.fallo_al_escribir
        await super().flush()

    async def rollback(self) -> None:
        self.deshechas += 1
        await super().rollback()

    async def refresh(self, obj) -> None:
        # La base rellena el id y la fecha al insertar; el doble los pone al releer.
        if isinstance(obj, ConsentVersion):
            obj.id = obj.id or uuid.uuid4()
            obj.created_at = obj.created_at or datetime.now(UTC)
        await super().refresh(obj)


def cuerpo(version: str = VERSION) -> ConsentVersionCreate:
    return ConsentVersionCreate(version=version, title="Consentimiento", body="Texto del consentimiento.")


class TestElServicio:
    async def test_un_numero_repetido_se_traduce_a_su_centinela_y_deshace_lo_escrito(self):
        sesion = SesionDeVersiones(fallo_al_escribir=repetida())

        with pytest.raises(ValueError) as error:
            await AdminConfigService(sesion).create_consent_version(
                VERSION, "Consentimiento", "Texto del consentimiento."
            )

        assert str(error.value) == "VERSION_ALREADY_EXISTS"
        assert sesion.deshechas == 1

    async def test_otro_fallo_de_la_base_no_se_disfraza_de_numero_repetido(self):
        sesion = SesionDeVersiones(fallo_al_escribir=RuntimeError("la base se cayó"))

        with pytest.raises(RuntimeError):
            await AdminConfigService(sesion).create_consent_version(
                VERSION, "Consentimiento", "Texto del consentimiento."
            )

        assert sesion.deshechas == 0

    async def test_un_numero_nuevo_se_crea_como_borrador(self):
        sesion = SesionDeVersiones()

        fila = await AdminConfigService(sesion).create_consent_version(
            "3.0", "Consentimiento", "Texto del consentimiento."
        )

        assert (fila.version, fila.status) == ("3.0", "draft")
        assert sesion.added == [fila]
        assert sesion.deshechas == 0


class TestLaRuta:
    async def test_un_numero_repetido_responde_409_con_la_version_en_el_mensaje(self):
        sesion = SesionDeVersiones(fallo_al_escribir=repetida())

        with pytest.raises(HTTPException) as respuesta:
            await config_router.create_admin_consent_version(
                body=cuerpo(), request=peticion(), current_user=make_user("admin"), db=sesion
            )

        assert (respuesta.value.status_code, respuesta.value.detail) == (409, MENSAJE)

    async def test_el_409_no_escribe_bitacora_ni_confirma(self):
        sesion = SesionDeVersiones(fallo_al_escribir=repetida())

        with pytest.raises(HTTPException):
            await config_router.create_admin_consent_version(
                body=cuerpo(), request=peticion(), current_user=make_user("admin"), db=sesion
            )

        assert sesion.audit_rows == []
        assert sesion.commit_count == 0

    async def test_el_mensaje_nombra_la_version_que_se_repitio(self):
        sesion = SesionDeVersiones(fallo_al_escribir=repetida())

        with pytest.raises(HTTPException) as respuesta:
            await config_router.create_admin_consent_version(
                body=cuerpo("v7.2"), request=peticion(), current_user=make_user("admin"), db=sesion
            )

        assert (
            respuesta.value.detail == "Ya existe una versión de consentimiento con el número «v7.2». Elige otro número."
        )

    async def test_otro_fallo_del_servicio_no_se_disfraza_de_numero_repetido(self, monkeypatch):
        async def falla(self, version, title, body):
            raise ValueError("OTRA_COSA")

        monkeypatch.setattr(AdminConfigService, "create_consent_version", falla)

        with pytest.raises(ValueError, match="OTRA_COSA"):
            await config_router.create_admin_consent_version(
                body=cuerpo(), request=peticion(), current_user=make_user("admin"), db=SesionDeVersiones()
            )

    async def test_un_numero_nuevo_sigue_respondiendo_201_con_su_bitacora(self):
        sesion = SesionDeVersiones()

        item = await config_router.create_admin_consent_version(
            body=cuerpo("3.0"), request=peticion(), current_user=make_user("admin"), db=sesion
        )

        assert (item.version, item.status) == ("3.0", "draft")
        assert sesion.audit_actions == ["change_config"]
        assert sesion.commit_count == 1


async def test_por_http_el_numero_repetido_es_un_409_y_no_un_500():
    sesion = SesionDeVersiones(fallo_al_escribir=repetida())
    app = FastAPI()
    app.include_router(config_router.router, prefix="/api/v1")
    app.dependency_overrides[require_admin] = lambda: make_user("admin")
    app.dependency_overrides[get_db] = lambda: sesion
    # Sin `raise_app_exceptions=False` el cliente re-lanzaría el error que revienta dentro de la app
    # y no se vería el 500 que vería el navegador.
    transporte = httpx.ASGITransport(app=app, raise_app_exceptions=False)

    async with httpx.AsyncClient(transport=transporte, base_url="http://test") as cliente:
        respuesta = await cliente.post(
            "/api/v1/admin/consent-versions",
            json={"version": VERSION, "title": "Repetida", "body": "Texto de una versión repetida."},
        )

    assert respuesta.status_code == 409
    assert respuesta.json() == {"detail": MENSAJE}
