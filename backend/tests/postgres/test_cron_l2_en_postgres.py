"""El cron L2 quita el `message_id` de los eventos de más de 30 días, y nada más, contra PostgreSQL (Q-2).

Qué protege. `safety_events.payload` guarda el `message_id` del turno que
disparó el evento. El mensaje puede borrarlo el estudiante cuando quiera, pero
el id sigue en el evento como huella correlacionable. La política L2 (Ley 1581,
art. 4, minimización) es quitarlo a los 30 días y conservar el evento, que
cuenta para las cifras de seguridad. Lo hace `python -m scripts.redact_old_message_ids`
cada noche en Railway.

Hasta el 2026-10-17 ninguna prueba lo ejecutaba. El fallo que importa no es el
ruidoso (una conexión caída sale con 1, `tests/test_cron_l2.py`) sino el
silencioso: un `UPDATE` que no casa nada sale con 0, noche tras noche, sin
redactar. Pasaría si el código que escribe los eventos cambiara el nombre de la
clave. Por eso la prueba del escritor no mira que desaparezca `message_id`:
mira que **el id del mensaje no aparezca en ninguna parte del `payload`**.

Se lanza el cron como lo lanza Railway: `python -m scripts.redact_old_message_ids`,
en un proceso aparte, con `DATABASE_URL` apuntando a la base desechable. Eso
cubre `main()` y el código de salida, que una llamada a la sentencia no cubriría.

El cron actúa sobre TODA la tabla y la base de pruebas es compartida. Cada
prueba marca sus eventos con un tipo propio y mira solo esos; el número de
eventos que dice el registro se compara con el que cuenta la prueba justo antes
sobre toda la tabla, y no con un 3 fijo. La retención de las notas de revisión,
que el mismo cron hace en la misma transacción, la prueba
`test_retencion_de_notas.py`.

Cambio `ci-completo` (decisión 5 de su diseño).
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from sqlalchemy import delete, select, text

from app.core.config import _coerce_async_pg_url
from app.models.safety_event import SafetyEvent
from app.models.session import Session
from app.models.user import User
from app.repositories.safety_event_repository import SafetyEventRepository
from app.services.guardrails_service import GuardrailsService
from tests.conftest import FakeSystemConfigRepository
from tests.postgres.conftest import URL

pytestmark = pytest.mark.postgres

BACKEND = Path(__file__).resolve().parents[2]

REGISTRO_DEL_ID = re.compile(r"\[redact_message_ids\] redacted message_id from (\d+) safety_events older than 30 days")
LINEAS_DE_LAS_NOTAS = re.compile(r"^\[redact_review_notes\]", re.MULTILINE)

POR_REDACTAR = text(
    "SELECT count(*) FROM safety_events WHERE created_at < NOW() - make_interval(days => 30) AND payload ? 'message_id'"
)


def hace(**tiempo) -> datetime:
    return datetime.now(UTC) - timedelta(**tiempo)


def lanzar_el_cron() -> subprocess.CompletedProcess:
    """La orden de `railway.cron.toml`, sin el `alembic upgrade head` previo (la base ya está migrada o creada)."""
    entorno = {**os.environ, "DATABASE_URL": _coerce_async_pg_url(URL), "PYTHONDONTWRITEBYTECODE": "1"}
    return subprocess.run(
        [sys.executable, "-B", "-m", "scripts.redact_old_message_ids"],
        cwd=BACKEND,
        env=entorno,
        capture_output=True,
        text=True,
        timeout=120,
        check=False,
    )


def eventos_redactados(salida: str) -> int:
    encontrados = REGISTRO_DEL_ID.findall(salida)
    assert len(encontrados) == 1, f"el registro no trae una línea [redact_message_ids]:\n{salida}"
    return int(encontrados[0])


class Escenario:
    """Los eventos de una prueba, marcados con un tipo propio, y cómo releerlos."""

    def __init__(self, fabrica) -> None:
        self.fabrica = fabrica
        self.tipo = f"prueba-cron-l2-{uuid.uuid4().hex[:10]}"
        self.ids: dict[str, uuid.UUID] = {}

    async def evento(self, nombre: str, antiguedad: dict, payload: dict | None) -> None:
        evento = SafetyEvent(
            id=uuid.uuid4(),
            user_id=None,
            event_type=self.tipo,
            payload=payload,
            status="active",
            created_at=hace(**antiguedad),
        )
        async with self.fabrica() as db:
            db.add(evento)
            await db.commit()
        self.ids[nombre] = evento.id

    async def payload(self, nombre: str) -> dict | None:
        async with self.fabrica() as db:
            return (
                await db.execute(select(SafetyEvent.payload).where(SafetyEvent.id == self.ids[nombre]))
            ).scalar_one()

    async def por_redactar(self) -> int:
        async with self.fabrica() as db:
            return (await db.execute(POR_REDACTAR)).scalar_one()


@pytest.fixture
async def escenario(fabrica):
    datos = Escenario(fabrica)
    yield datos
    async with fabrica() as db:
        await db.execute(delete(SafetyEvent).where(SafetyEvent.event_type == datos.tipo))
        await db.commit()


def con_id(**resto) -> dict:
    return {"severity": 4, "keywords": ["palabra"], "filter": "post", "message_id": str(uuid.uuid4()), **resto}


async def test_redacta_solo_los_eventos_viejos_con_message_id(escenario):
    # Los dos lados del límite de 30 días (30 días y una hora, 29 días y 23
    # horas), y los tres casos que el cron no debe tocar o debe tratar igual:
    # sin la clave, con la clave nula (así la escribe el prefiltro) y sin payload.
    await escenario.evento("31 días", {"days": 31}, con_id())
    await escenario.evento("30 días y una hora", {"days": 30, "hours": 1}, con_id())
    await escenario.evento("29 días y 23 horas", {"days": 29, "hours": 23}, con_id())
    await escenario.evento("40 días sin la clave", {"days": 40}, {"severity": 3, "keywords": ["x"], "filter": "pre"})
    await escenario.evento(
        "31 días con la clave nula", {"days": 31}, {"severity": 4, "filter": "pre", "message_id": None}
    )
    await escenario.evento("45 días sin payload", {"days": 45}, None)
    antes = {nombre: await escenario.payload(nombre) for nombre in escenario.ids}
    esperadas = await escenario.por_redactar()
    assert esperadas >= 3, "el escenario no dejó los tres eventos que el cron tiene que redactar"

    hijo = lanzar_el_cron()
    salida = hijo.stdout + hijo.stderr

    assert hijo.returncode == 0, salida
    assert eventos_redactados(salida) == esperadas, (
        f"el cron dice haber redactado otros eventos que los que hay:\n{salida}"
    )
    assert len(LINEAS_DE_LAS_NOTAS.findall(salida)) == 2, (
        f"faltan las dos líneas de la retención de las notas:\n{salida}"
    )

    sin_la_clave = lambda payload: {k: v for k, v in payload.items() if k != "message_id"}  # noqa: E731
    for nombre in ("31 días", "30 días y una hora", "31 días con la clave nula"):
        despues = await escenario.payload(nombre)
        assert "message_id" not in despues, f"«{nombre}» conserva su message_id"
        assert despues == sin_la_clave(antes[nombre]), f"«{nombre}» perdió algo más que el message_id: {despues}"
    for nombre in ("29 días y 23 horas", "40 días sin la clave", "45 días sin payload"):
        assert await escenario.payload(nombre) == antes[nombre], f"«{nombre}» no era de los que se redactan y cambió"


async def test_una_segunda_pasada_no_toca_nada(escenario):
    await escenario.evento("viejo", {"days": 31}, con_id())
    await escenario.evento("reciente", {"days": 2}, con_id())

    primera = lanzar_el_cron()
    assert primera.returncode == 0, primera.stdout + primera.stderr
    assert eventos_redactados(primera.stdout) >= 1
    despues_de_la_primera = {nombre: await escenario.payload(nombre) for nombre in escenario.ids}

    segunda = lanzar_el_cron()
    salida = segunda.stdout + segunda.stderr

    assert segunda.returncode == 0, salida
    assert eventos_redactados(salida) == 0, f"la segunda pasada volvió a redactar:\n{salida}"
    assert {nombre: await escenario.payload(nombre) for nombre in escenario.ids} == despues_de_la_primera


async def test_un_evento_de_la_deteccion_real_no_conserva_el_id_del_mensaje(fabrica):
    """Lo que escribe `GuardrailsService.post_filter`, con el repositorio real, no deja el id tras la pasada.

    No mira que se vaya `message_id`: mira que el id no aparezca en ninguna
    parte del `payload`. Si el escritor lo guardara con otro nombre
    (`mensaje_id`) o anidado, el cron saldría con 0 sin redactar nada y la
    prueba de arriba, con su propio `message_id`, seguiría en verde.
    """
    usuario_id, sesion_id, mensaje_id = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    async with fabrica() as db:
        db.add(
            User(
                id=usuario_id,
                email=f"cron.l2.{usuario_id.hex[:8]}@academia.umb.edu.co",
                hashed_password="x",
                role="student",
            )
        )
        await db.flush()
        db.add(Session(id=sesion_id, user_id=usuario_id, started_at=datetime.now(UTC)))
        await db.commit()
    evento_id = None
    try:
        async with fabrica() as db:
            servicio = GuardrailsService(config_repo=FakeSystemConfigRepository(), event_repo=SafetyEventRepository(db))
            veredicto = await servicio.post_filter(
                "Si piensas en morir, no estás sola: llama a la Línea 106.", sesion_id, usuario_id, mensaje_id
            )
            assert veredicto["event_recorded"], "la detección no escribió el evento: el escenario no sirve"
        async with fabrica() as db:
            evento_id = (
                await db.execute(select(SafetyEvent.id).where(SafetyEvent.session_id == sesion_id))
            ).scalar_one()
            await db.execute(
                text("UPDATE safety_events SET created_at = NOW() - make_interval(days => 31) WHERE id = :id"),
                {"id": evento_id},
            )
            await db.commit()

        hijo = lanzar_el_cron()
        assert hijo.returncode == 0, hijo.stdout + hijo.stderr

        async with fabrica() as db:
            payload = (await db.execute(select(SafetyEvent.payload).where(SafetyEvent.id == evento_id))).scalar_one()
        assert str(mensaje_id) not in json.dumps(payload), (
            f"el id del mensaje sigue en el payload del evento tras la pasada, con otro nombre de clave: {payload}"
        )
        assert payload.get("filter") == "post" and payload.get("keywords"), f"el cron quitó más que el id: {payload}"
    finally:
        async with fabrica() as db:
            if evento_id is not None:
                await db.execute(delete(SafetyEvent).where(SafetyEvent.id == evento_id))
            await db.execute(delete(User).where(User.id == usuario_id))
            await db.commit()
