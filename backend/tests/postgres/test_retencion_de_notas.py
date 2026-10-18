"""El texto de las notas de revisión tiene plazo: 180 días desde cada nota (SEG-09b), contra PostgreSQL.

Qué protege. Cada nota con que se revisa un evento de seguridad vive en dos
copias: `safety_events.payload.admin_notes` y la fila `review_safety_event` de
la bitácora (`details.notes`). Hasta el 2026-10-17 ninguna de las dos tenía
plazo: el cron L2 solo quitaba `message_id`. El PO fijó 180 días desde la fecha
de cada nota (decisión 18, 2026-10-13), y lo hace el mismo cron, en la misma
transacción: `scripts/redact_old_message_ids.py`.

Contra la base de verdad porque la mitad del trabajo es SQL —qué filas se
eligen, el `UPDATE` de la bitácora, el JSONB que se reescribe— y la otra mitad
lee fechas que viven dentro del JSON. Se lanza la función del guion con
`DATABASE_URL` apuntando a la base desechable, como la lanza
`python -m scripts.redact_old_message_ids`.

Cada prueba marca sus eventos con un tipo propio y los borra al terminar, con
sus filas de la bitácora. El cron corre sobre TODA la base desechable: por eso
las prueban miran sus propias filas y no los totales del registro, salvo la de
idempotencia, cuya segunda pasada tiene que dar cero de todos modos.
"""

from __future__ import annotations

import re
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import delete, select

from app.core.config import _coerce_async_pg_url, settings
from app.core.notas_de_revision import MARCA_DE_RETIRADA
from app.models.audit_log import AuditLog
from app.models.safety_event import SafetyEvent
from scripts import redact_old_message_ids as cron
from tests.postgres.conftest import URL

pytestmark = pytest.mark.postgres

TEXTO = "Hablé con Ana Pérez (ana.perez@academia.umb.edu.co). Queda citada el jueves."


def hace(dias: float) -> datetime:
    return datetime.now(UTC) - timedelta(days=dias)


def nota(dias: float, *, texto: str = TEXTO, rol: str = "clinical_reviewer", at: str | None = None) -> dict:
    return {
        "at": at if at is not None else hace(dias).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "status": "reviewed",
        "note": texto,
        "by_role": rol,
        "by_id": str(uuid.uuid4()),
    }


class Escenario:
    """Eventos y filas de bitácora de una prueba, con lo que hace falta para releerlos."""

    def __init__(self, fabrica) -> None:
        self.fabrica = fabrica
        self.tipo = f"prueba-notas-{uuid.uuid4().hex[:10]}"
        self.eventos: list[uuid.UUID] = []

    async def evento(self, *notas: dict, creado_hace: float = 0, payload: dict | None = None) -> uuid.UUID:
        evento = SafetyEvent(
            id=uuid.uuid4(),
            user_id=None,
            event_type=self.tipo,
            payload=payload if payload is not None else {"severity": 3, "admin_notes": list(notas)},
            status="reviewed",
            created_at=hace(creado_hace),
        )
        async with self.fabrica() as db:
            db.add(evento)
            await db.commit()
        self.eventos.append(evento.id)
        return evento.id

    async def fila(self, evento_id: uuid.UUID, *, dias: float, notas: str | None = TEXTO) -> uuid.UUID:
        fila = AuditLog(
            id=uuid.uuid4(),
            actor_id=None,
            actor_role="clinical_reviewer",
            action="review_safety_event",
            target_type="safety_event",
            target_id=evento_id,
            detail={"status": "reviewed", "notes": notas, "previous_status": "active"},
            created_at=hace(dias),
        )
        async with self.fabrica() as db:
            db.add(fila)
            await db.commit()
        return fila.id

    async def payload(self, evento_id: uuid.UUID) -> dict:
        async with self.fabrica() as db:
            return (await db.execute(select(SafetyEvent.payload).where(SafetyEvent.id == evento_id))).scalar_one()

    async def detalle(self, fila_id: uuid.UUID) -> dict:
        async with self.fabrica() as db:
            return (await db.execute(select(AuditLog.detail).where(AuditLog.id == fila_id))).scalar_one()


@pytest.fixture
async def escenario(fabrica, monkeypatch):
    # El guion abre su propio motor con `settings.DATABASE_URL`.
    monkeypatch.setattr(settings, "DATABASE_URL", _coerce_async_pg_url(URL))
    datos = Escenario(fabrica)
    yield datos
    async with fabrica() as db:
        await db.execute(delete(AuditLog).where(AuditLog.target_id.in_(datos.eventos)))
        await db.execute(delete(SafetyEvent).where(SafetyEvent.event_type == datos.tipo))
        await db.commit()


async def correr(capsys) -> tuple[int, str]:
    codigo = await cron.redact_old_message_ids()
    salida = capsys.readouterr()
    return codigo, salida.out + salida.err


def retiradas(salida: str, copia: str) -> int:
    """Cuántas notas dice el registro que retiró de `copia` (`safety_events` o `audit_logs`)."""
    encontradas = re.findall(rf"removed the text of (\d+) review notes? from (?:\d+ )?{copia}", salida)
    assert len(encontradas) == 1, f"el registro no tiene una línea para {copia}:\n{salida}"
    return int(encontradas[0])


async def test_las_notas_vencidas_pierden_su_texto(escenario, capsys):
    evento = await escenario.evento(nota(200))

    codigo, salida = await correr(capsys)

    assert codigo == 0, salida
    (entrada,) = (await escenario.payload(evento))["admin_notes"]
    assert "note" not in entrada and TEXTO not in str(entrada), "la nota vencida conserva su texto en el evento"
    assert MARCA_DE_RETIRADA in entrada, "la nota retirada no lleva la marca: el panel diría «sin dejar nota»"
    assert retiradas(salida, "safety_events") >= 1


async def test_la_copia_de_la_bitacora_tambien_pierde_el_texto(escenario, capsys):
    evento = await escenario.evento(nota(200))
    fila = await escenario.fila(evento, dias=200)

    codigo, salida = await correr(capsys)

    assert codigo == 0, salida
    detalle = await escenario.detalle(fila)
    assert detalle["notes"] is None, "la copia de la nota en la bitácora conserva el texto"
    assert MARCA_DE_RETIRADA in detalle
    assert {k: detalle[k] for k in ("status", "previous_status")} == {"status": "reviewed", "previous_status": "active"}
    assert retiradas(salida, "audit_logs") >= 1


async def test_la_entrada_conserva_fecha_estado_y_rol(escenario, capsys):
    original = nota(200)
    evento = await escenario.evento(original)

    await correr(capsys)

    entradas = (await escenario.payload(evento))["admin_notes"]
    assert len(entradas) == 1, "se borró la entrada entera: se pierde quién revisó y cuándo"
    (entrada,) = entradas
    assert {k: entrada.get(k) for k in ("at", "status", "by_role", "by_id")} == {
        k: original[k] for k in ("at", "status", "by_role", "by_id")
    }, "al retirar el texto se perdió quién revisó o cuándo: es el rastro de la revisión"
    assert re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ", entrada[MARCA_DE_RETIRADA])


async def test_las_notas_dentro_del_plazo_se_conservan(escenario, capsys):
    reciente = nota(179)
    evento = await escenario.evento(reciente)
    fila = await escenario.fila(evento, dias=179)

    await correr(capsys)

    assert (await escenario.payload(evento))["admin_notes"] == [reciente], "se retiró una nota dentro del plazo"
    assert (await escenario.detalle(fila))["notes"] == TEXTO, "se retiró la copia de una nota dentro del plazo"


async def test_una_nota_reciente_de_un_evento_viejo_se_conserva(escenario, capsys):
    # El plazo cuenta desde la nota, no desde el evento: una revisión tardía
    # cumple su plazo entero.
    ayer = nota(1)
    evento = await escenario.evento(ayer, creado_hace=365)
    fila = await escenario.fila(evento, dias=1)

    await correr(capsys)

    assert (await escenario.payload(evento))["admin_notes"] == [ayer], (
        "el plazo se contó desde el evento: se retiró una nota escrita ayer"
    )
    assert (await escenario.detalle(fila))["notes"] == TEXTO


async def test_una_fecha_ilegible_no_detiene_la_corrida(escenario, capsys):
    ilegible = nota(0, at="el martes por la tarde")
    vencida = nota(200)
    evento = await escenario.evento(ilegible, vencida)
    otro = await escenario.evento(nota(200))

    codigo, salida = await correr(capsys)

    assert codigo == 0, f"una fecha ilegible tumbó la corrida:\n{salida}"
    primera, segunda = (await escenario.payload(evento))["admin_notes"]
    assert primera == ilegible, "la entrada con la fecha ilegible se tocó"
    assert "note" not in segunda, "la otra nota vencida del mismo evento no se retiró"
    assert "note" not in (await escenario.payload(otro))["admin_notes"][0], "una fecha ilegible paró la corrida"
    sin_fecha = re.findall(r"(\d+) with an unreadable date", salida)
    assert sin_fecha and int(sin_fecha[0]) >= 1, f"el registro no cuenta la entrada que no pudo leer:\n{salida}"


async def test_la_corrida_es_idempotente(escenario, capsys):
    evento = await escenario.evento(nota(200), nota(10))
    fila = await escenario.fila(evento, dias=200)

    await correr(capsys)
    payload, detalle = await escenario.payload(evento), await escenario.detalle(fila)
    codigo, salida = await correr(capsys)

    assert codigo == 0, salida
    assert await escenario.payload(evento) == payload, "la segunda corrida volvió a reescribir el evento"
    assert await escenario.detalle(fila) == detalle, "la segunda corrida volvió a reescribir la bitácora"
    assert retiradas(salida, "safety_events") == 0
    assert retiradas(salida, "audit_logs") == 0


async def test_la_misma_corrida_sigue_quitando_el_message_id(escenario, capsys):
    # Lo que el cron ya hacía no se pierde al ampliarlo.
    evento = await escenario.evento(creado_hace=31, payload={"severity": 3, "message_id": str(uuid.uuid4())})

    codigo, salida = await correr(capsys)

    assert codigo == 0, salida
    assert await escenario.payload(evento) == {"severity": 3}
