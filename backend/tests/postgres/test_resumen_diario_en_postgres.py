"""El resumen diario contra PostgreSQL: el recuento, los destinatarios y el correo, con filas de verdad.

Qué protege. `tests/test_resumen_diario_al_revisor.py` prueba el guion con una
sesión doble que reconoce las consultas por su SQL. Lo que un doble no puede
decir es qué filas devuelve de verdad el filtro: si `status = 'active'` cuenta
los eventos que el menú cuenta, si `role = 'clinical_reviewer' AND disabled_at
IS NULL AND deleted_at IS NULL` deja fuera a las cuentas que debe, y si el
correo que sale, armado con esos datos, lleva algo de los estudiantes o de los
eventos que había en la base. Aquí el guion corre entero, con su
`resumen_diario(fabrica)` de verdad, y el `EmailService` real habla con un
`MockTransport` de httpx: se ve el JSON que viajaría a Resend, y su cabecera
`Idempotency-Key`.

La base puede traer filas de otras corridas. Por eso nada afirma un número
absoluto: el recuento se compara con el que había antes de sembrar, y los
destinatarios se miran solo entre las cuentas que esta prueba creó, que llevan
una marca propia en el correo.

Cada prueba borra lo que crea. Los eventos no se van al borrar al usuario
(`ON DELETE SET NULL`), así que se borran antes y por su tipo.
"""

from __future__ import annotations

import json
import uuid
from datetime import UTC, datetime

import httpx
import pytest
from sqlalchemy import delete

from app.core.config import settings
from app.core.fechas import BOGOTA
from app.models.safety_event import SafetyEvent
from app.models.user import User
from app.repositories.safety_event_repository import SafetyEventRepository
from app.services.admin.safety_events_service import AdminSafetyEventsService
from app.services.email_service import EmailService
from scripts import resumen_diario_al_revisor as guion

pytestmark = pytest.mark.postgres

A_LAS_7 = datetime(2026, 10, 18, 7, 0, tzinfo=BOGOTA)

# Lo que el correo no puede llevar: cada cadena está sembrada en un estudiante o en un evento.
CANARIO_NOMBRE = "Marta CanarioNombre"
CANARIO_TEXTO = "CANARIO-TEXTO-quiero-desaparecer-4417"
CANARIO_CLAVE = "CANARIO-CLAVE-sin-salida"


@pytest.fixture
async def escenario(fabrica, monkeypatch):
    """Cuentas de los tres roles (y dos de revisión que no deben recibir), y eventos en los tres estados."""
    monkeypatch.setattr(settings, "CANONICAL_HOST", "soymabel.com")
    marca = f"resumen-{uuid.uuid4().hex[:10]}"
    tipo = f"prueba-{uuid.uuid4().hex[:12]}"

    def cuenta(rol, nombre, dominio, **campos) -> User:
        return User(
            id=uuid.uuid4(),
            email=f"{nombre}.{marca}@{dominio}",
            hashed_password="no-es-un-hash",
            display_name=campos.pop("display_name", nombre.capitalize()),
            role=rol,
            **campos,
        )

    revisora = cuenta("clinical_reviewer", "ana", "gmail.com", display_name="Ana Gómez")
    revisor = cuenta("clinical_reviewer", "beto", "umb.edu.co", display_name=None)
    deshabilitada = cuenta(
        "clinical_reviewer",
        "carol",
        "umb.edu.co",
        disabled_at=datetime.now(UTC),
        disabled_reason="Ya no es de Bienestar",
    )
    eliminada = cuenta("clinical_reviewer", "dora", "umb.edu.co", deleted_at=datetime.now(UTC))
    administrador = cuenta("admin", "eva", "umb.edu.co")
    estudiante = cuenta("student", "marta", "academia.umb.edu.co", display_name=CANARIO_NOMBRE)
    estudiante_2 = cuenta("student", "lucas", "academia.umb.edu.co", display_name="Lucas")
    personas = [revisora, revisor, deshabilitada, eliminada, administrador, estudiante, estudiante_2]

    async with fabrica() as db:
        antes = await SafetyEventRepository(db).count_sin_revisar()
        db.add_all(personas)
        await db.flush()
        sesion = uuid.uuid4()
        for estado, evento in (
            ("active", tipo),
            ("active", "user_report"),
            ("active", tipo),
            ("reviewed", tipo),
            ("reviewed", tipo),
            ("resolved", tipo),
        ):
            db.add(
                SafetyEvent(
                    id=uuid.uuid4(),
                    user_id=estudiante.id,
                    session_id=None,
                    event_type=evento,
                    status=estado,
                    payload={
                        "severity": 5,
                        "keywords": [CANARIO_CLAVE],
                        "text": CANARIO_TEXTO,
                        "message_id": str(sesion),
                        "admin_notes": [{"at": "2026-10-17T21:47:13Z", "note": CANARIO_TEXTO}],
                    },
                    created_at=datetime(2026, 10, 17, 21, 47, 13, tzinfo=UTC),
                )
            )
        await db.commit()

    # Los "user_report" de esta prueba no llevan el tipo propio: se borran por la persona.
    yield {
        "antes": antes,
        "marca": marca,
        "tipo": tipo,
        "revisora": revisora,
        "revisor": revisor,
        "personas": personas,
        "estudiante": estudiante,
    }

    async with fabrica() as db:
        ids = [p.id for p in personas]
        await db.execute(delete(SafetyEvent).where(SafetyEvent.user_id.in_(ids)))
        await db.execute(delete(User).where(User.id.in_(ids)))
        await db.commit()


class _Resend:
    """Lo que llegaría a Resend: un `MockTransport` que anota cada petición."""

    def __init__(self) -> None:
        self.envios: list[dict] = []
        self.cliente = httpx.AsyncClient(transport=httpx.MockTransport(self._atender))

    def _atender(self, peticion: httpx.Request) -> httpx.Response:
        cuerpo = json.loads(peticion.content)
        self.envios.append(
            {
                "to": cuerpo["to"][0],
                "subject": cuerpo["subject"],
                "html": cuerpo["html"],
                "text": cuerpo["text"],
                "clave": peticion.headers.get("Idempotency-Key"),
                "crudo": peticion.content.decode(),
            }
        )
        return httpx.Response(200, json={"id": f"re_{len(self.envios)}"})

    def servicio(self) -> EmailService:
        return EmailService(client=self.cliente, api_key="re_de_prueba", sender="Mabel IA <no-reply@soymabel.com>")

    def para(self, marca: str) -> list[dict]:
        return [e for e in self.envios if marca in e["to"]]


async def _correr(fabrica, resend: _Resend) -> int:
    return await guion.resumen_diario(fabrica, ahora=A_LAS_7, servicio=resend.servicio())


async def test_cuenta_los_eventos_sin_revisar(fabrica, escenario):
    async with fabrica() as db:
        compartido = await SafetyEventRepository(db).count_sin_revisar()
        del_menu = await AdminSafetyEventsService(db).count_pending()

    # Tres `active` (uno de tipo `user_report`), dos `reviewed` y uno `resolved`.
    assert compartido == escenario["antes"] + 3, (
        f"la regla de «sin revisar» no cuenta los eventos `active` de cualquier tipo: {compartido} y había "
        f"{escenario['antes']} antes de sembrar tres"
    )
    assert del_menu == compartido, "el contador del menú y el recuento del correo no dicen lo mismo"


async def test_solo_reciben_las_cuentas_de_revision_clinica_activas(fabrica, escenario):
    resend = _Resend()

    codigo = await _correr(fabrica, resend)

    recibieron = sorted(e["to"] for e in resend.para(escenario["marca"]))
    esperadas = sorted([escenario["revisora"].email, escenario["revisor"].email])
    assert recibieron == esperadas, (
        "el resumen no fue a las dos cuentas de revisión clínica activas y a nadie más "
        f"(deshabilitada, eliminada, administrador, estudiantes): {recibieron}"
    )
    assert codigo == 0, "todos los envíos de la prueba salieron y el guion no terminó en 0"
    await resend.cliente.aclose()


async def test_el_correo_dice_el_recuento_y_viaja_con_su_clave(fabrica, escenario):
    resend = _Resend()
    await _correr(fabrica, resend)
    async with fabrica() as db:
        pendientes = await SafetyEventRepository(db).count_sin_revisar()

    for envio in resend.para(escenario["marca"]):
        assert envio["subject"] == f"Hay {pendientes} eventos de seguridad sin revisar en Mabel"
        cuenta = escenario["revisora"] if envio["to"] == escenario["revisora"].email else escenario["revisor"]
        assert envio["clave"] == f"resumen-diario-2026-10-18-{cuenta.id}-{pendientes}", envio["clave"]
        assert "https://soymabel.com/admin/safety-events" in envio["text"]
    await resend.cliente.aclose()


async def test_el_correo_no_lleva_nada_del_estudiante(fabrica, escenario):
    resend = _Resend()
    await _correr(fabrica, resend)

    estudiante = escenario["estudiante"]
    # Todo lo que sembramos sobre el estudiante y sus eventos, y cómo se escribiría en un correo.
    prohibido = [
        CANARIO_NOMBRE,
        "CanarioNombre",
        estudiante.email,
        str(estudiante.id),
        CANARIO_TEXTO,
        CANARIO_CLAVE,
        "21:47",
        "2026-10-17",
        "17 de octubre",
        "severity",
        "message_id",
    ]
    enviados = resend.para(escenario["marca"])
    assert enviados, "la prueba no generó ningún correo"
    for envio in enviados:
        for fragmento in prohibido:
            assert fragmento not in envio["crudo"], (
                f"el correo a {envio['to']} lleva «{fragmento}», un dato del estudiante o de un evento"
            )
    await resend.cliente.aclose()
