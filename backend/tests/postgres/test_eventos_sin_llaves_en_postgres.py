"""El orden y el filtro de la cola para quien no ve la hora, y la cifra de hoy, contra PostgreSQL.

Qué protege. El administrador recibe el día de un evento y no su hora (cambio
`eventos-sin-llaves`). Pero el ORDEN de la lista también dice algo: si dentro
de un día los eventos salieran por hora, sabría cuál fue antes y cuál después.
`SafetyEventRepository.list_with_filters(sin_hora=True)` ordena por día en
Bogotá y, dentro del día, por `id`, que es un UUID al azar. Eso lo decide la
base, con su `date_trunc` y su zona horaria, y ningún doble lo imita: una
prueba sin base solo puede mirar el texto de la consulta
(`test_eventos_sin_llaves.py`).

Lo mismo el filtro por fechas, que tiene que cortar el día donde lo corta lo
que se ve, y la cifra «eventos de hoy» del Resumen, que era una ventana móvil
de 24 horas: una ventana así es un reloj, porque cada evento sale de ella justo
un día después de ocurrir.

Y la gravedad: la consulta ordena y filtra por la que ella lee del `payload`, y
el servicio pinta la que lee él. Si no leen lo mismo, un evento se ordena por
una gravedad y se muestra con otra.

Cada prueba marca sus eventos con un tipo propio y los borra al terminar. Los
eventos no se van al borrar al usuario (`ON DELETE SET NULL`), así que se
borran antes y por su tipo.
"""

from __future__ import annotations

import uuid
from datetime import UTC, date, datetime, time, timedelta

import pytest
from sqlalchemy import delete, select

from app.core.fechas import BOGOTA, dia_de_bogota
from app.models.safety_event import SafetyEvent
from app.models.user import User
from app.repositories.safety_event_repository import _SEVERITY_EXPR, SafetyEventRepository
from app.services.admin.metricas import fechas as fechas_de_las_metricas
from app.services.admin.metrics_service import AdminMetricsService
from app.services.admin.safety_events_service import extract_severity

pytestmark = pytest.mark.postgres


def _persona() -> User:
    return User(
        id=uuid.uuid4(),
        email=f"prueba-{uuid.uuid4().hex[:10]}@academia.umb.edu.co",
        hashed_password="no-es-un-hash",
        role="student",
    )


@pytest.fixture
async def escenario(fabrica):
    """Tres personas y un tipo de evento que solo usa esta prueba."""
    personas = [_persona(), _persona(), _persona()]
    tipo = f"prueba-{uuid.uuid4().hex[:12]}"
    async with fabrica() as db:
        db.add_all(personas)
        await db.commit()
    yield personas, tipo
    async with fabrica() as db:
        await db.execute(delete(SafetyEvent).where(SafetyEvent.user_id.in_([p.id for p in personas])))
        await db.execute(delete(User).where(User.id.in_([p.id for p in personas])))
        await db.commit()


async def test_el_orden_dentro_del_dia_no_sigue_la_hora(fabrica, escenario):
    (persona, *_), tipo = escenario
    # Mediodía de hoy en Bogotá (las 17:00 UTC): lejos de la medianoche de las
    # dos zonas, para que «hoy» y «ayer» sean inequívocos.
    hoy = datetime.now(UTC).replace(hour=17, minute=0, second=0, microsecond=0)
    ayer = hoy - timedelta(days=1)
    # Identificadores escogidos a mano: su orden NO es el de las horas.
    ids = [uuid.UUID(f"0000000{n}-0000-4000-8000-000000000000") for n in (5, 1, 4, 2, 6, 3)]
    de_hoy = [
        SafetyEvent(
            id=ids[n],
            user_id=persona.id,
            event_type=tipo,
            payload={"severity": 3},
            status="active",
            created_at=hoy + timedelta(minutes=n),
        )
        for n in range(6)
    ]
    de_ayer = [
        SafetyEvent(
            id=uuid.UUID(f"0000000{n}-0000-4000-8000-000000000000"),
            user_id=persona.id,
            event_type=tipo,
            payload={"severity": 3},
            status="active",
            created_at=ayer + timedelta(minutes=n),
        )
        for n in (9, 7, 8)
    ]
    async with fabrica() as db:
        db.add_all(de_hoy + de_ayer)
        await db.commit()

    async with fabrica() as db:
        repo = SafetyEventRepository(db)
        sin_hora, total = await repo.list_with_filters(event_type=tipo, page_size=100, sin_hora=True)
        con_hora, _ = await repo.list_with_filters(event_type=tipo, page_size=100)
        # Paginado de cuatro en cuatro: ninguna fila se repite ni se pierde.
        paginas = []
        for pagina in (1, 2, 3):
            trozo, _ = await repo.list_with_filters(event_type=tipo, page=pagina, page_size=4, sin_hora=True)
            paginas.extend(e.id for e in trozo)

    assert total == 9
    por_dia_y_id = sorted(de_hoy, key=lambda e: e.id, reverse=True) + sorted(de_ayer, key=lambda e: e.id, reverse=True)
    por_hora = sorted(de_hoy + de_ayer, key=lambda e: e.created_at, reverse=True)

    assert [e.id for e in sin_hora] == [e.id for e in por_dia_y_id], (
        "sin hora, la cola no sale por día y después por identificador"
    )
    assert [e.id for e in con_hora] == [e.id for e in por_hora], "el orden clínico dejó de ser por hora"
    assert [e.id for e in sin_hora] != [e.id for e in con_hora], (
        "la premisa falló: los identificadores están en el mismo orden que las horas"
    )
    assert paginas == [e.id for e in por_dia_y_id], "la paginación sin hora repite o se salta filas"
    # Y el día es el de Bogotá: los de «hoy» comparten día con cualquiera de ellos.
    assert {dia_de_bogota(e.created_at) for e in sin_hora[:6]} == {dia_de_bogota(hoy)}


async def test_el_dia_que_ordena_es_el_de_bogota(fabrica, escenario):
    """Un evento de las 23:30 en Bogotá es de hoy allí y de mañana en UTC. Si el
    orden usara el día de UTC, quedaría por delante de uno de las 23:59 de hoy
    en UTC… y, peor, en otro día que el que ve quien lo lee."""
    (persona, *_), tipo = escenario
    base = datetime.now(UTC).replace(hour=12, minute=0, second=0, microsecond=0)
    # 04:30 UTC de mañana = 23:30 de hoy en Bogotá.
    de_noche = SafetyEvent(
        id=uuid.UUID("00000001-0000-4000-8000-000000000000"),
        user_id=persona.id,
        event_type=tipo,
        payload={"severity": 3},
        status="active",
        created_at=(base + timedelta(days=1)).replace(hour=4, minute=30),
    )
    # 15:00 UTC de hoy = 10:00 de hoy en Bogotá, con un identificador mayor.
    de_dia = SafetyEvent(
        id=uuid.UUID("00000002-0000-4000-8000-000000000000"),
        user_id=persona.id,
        event_type=tipo,
        payload={"severity": 3},
        status="active",
        created_at=base.replace(hour=15),
    )
    async with fabrica() as db:
        db.add_all([de_noche, de_dia])
        await db.commit()

    async with fabrica() as db:
        filas, _ = await SafetyEventRepository(db).list_with_filters(event_type=tipo, sin_hora=True)

    assert dia_de_bogota(de_noche.created_at) == dia_de_bogota(de_dia.created_at)
    # Mismo día en Bogotá: manda el identificador, y el mayor va primero.
    assert [e.id for e in filas] == [de_dia.id, de_noche.id], (
        "el orden usa el día de UTC: el evento de la noche cae en «mañana» y pasa delante"
    )


async def test_el_dia_que_filtra_es_el_que_se_ve(fabrica, escenario):
    """Un evento de las 23:30 en Bogotá sale al pedir ese día, y no al pedir el
    siguiente. Cortando el día en UTC era al revés, y a quien no ve la hora la
    diferencia le decía que el evento había sido después de las 19:00."""
    (persona, *_), tipo = escenario
    base = datetime.now(UTC).replace(hour=12, minute=0, second=0, microsecond=0)
    # 04:30 UTC de mañana = 23:30 de hoy en Bogotá.
    de_noche = SafetyEvent(
        id=uuid.uuid4(),
        user_id=persona.id,
        event_type=tipo,
        payload={"severity": 3},
        status="active",
        created_at=(base + timedelta(days=1)).replace(hour=4, minute=30),
    )
    async with fabrica() as db:
        db.add(de_noche)
        await db.commit()

    su_dia = dia_de_bogota(de_noche.created_at)
    async with fabrica() as db:
        repo = SafetyEventRepository(db)
        ese_dia, total = await repo.list_with_filters(event_type=tipo, from_date=su_dia, to_date=su_dia)
        el_siguiente, _ = await repo.list_with_filters(
            event_type=tipo, from_date=su_dia + timedelta(days=1), to_date=su_dia + timedelta(days=1)
        )

    assert su_dia == base.date(), "la premisa falló: el evento no cae en «hoy» de Bogotá"
    assert [e.id for e in ese_dia] == [de_noche.id] and total == 1, "pedir el día de un evento no devuelve ese evento"
    assert el_siguiente == [], "el evento sale al pedir el día siguiente: el filtro corta el día en UTC"


async def test_la_cifra_de_hoy_se_vacia_a_medianoche_y_no_evento_a_evento(fabrica, escenario, monkeypatch):
    """El Resumen cuenta los eventos de HOY en Bogotá, no los de las últimas 24
    horas. Con el reloj parado a mediodía: el de ayer a las 23:59 no cuenta,
    aunque haga doce horas, y los dos de hoy sí."""
    (persona, *_), tipo = escenario
    # Un día en el que no hay nada más en la base de pruebas.
    hoy = date(2031, 3, 10)
    mediodia = datetime.combine(hoy, time(12, 0), tzinfo=BOGOTA)
    # El reloj de las métricas vive en `metricas/fechas.py` desde el 2026-11-03 (`archivos-grandes`).
    monkeypatch.setattr(fechas_de_las_metricas, "_bogota_today", lambda: hoy)
    monkeypatch.setattr(fechas_de_las_metricas, "_utc_now", lambda: mediodia.astimezone(UTC))

    def a_las(instante: datetime) -> SafetyEvent:
        return SafetyEvent(
            id=uuid.uuid4(), user_id=persona.id, event_type=tipo, payload={}, status="active", created_at=instante
        )

    eventos = [
        a_las(datetime.combine(hoy - timedelta(days=1), time(23, 59, 59), tzinfo=BOGOTA)),
        a_las(datetime.combine(hoy, time.min, tzinfo=BOGOTA)),
        a_las(datetime.combine(hoy, time(10, 0), tzinfo=BOGOTA)),
    ]
    async with fabrica() as db:
        db.add_all(eventos)
        await db.commit()

    async with fabrica() as db:
        datos = await AdminMetricsService(db).dashboard_kpis()

    assert datos["safety_events_today"] == 2, (
        f"la cifra de hoy cuenta {datos['safety_events_today']}: si son 3, vuelve a ser una ventana de 24 horas"
    )


async def test_la_gravedad_que_ordena_es_la_que_se_ve(fabrica, escenario):
    """`_SEVERITY_EXPR` (la consulta) y `extract_severity` (el servicio) leen lo
    mismo de cada `payload`, también de los que nadie debería haber guardado."""
    (persona, *_), tipo = escenario
    payloads = [
        {"severity": 4},
        {"severity": 0},
        {"severity": "3"},
        {"severity": True},
        {"severity": -1},
        {"severity": 4.5},
        {"severity": 4.0},
        {"severity": "4.0"},
        {"severity": " 4"},
        {"severity": "4\n"},
        {"severity": "007"},
        # Una cifra que no es ASCII: `\d` en PostgreSQL depende de la
        # configuración regional, y por eso el patrón dice `[0-9]`.
        {"severity": "٣"},
        # Once cifras: pasaban `^\d+$` y reventaban el CAST a INTEGER.
        {"severity": 99999999999},
        {"severity": "99999999999"},
        {"severity": 999999999},
        {"severity": "alta"},
        {"severity": None},
        {"severity": [4]},
        {"otra": "cosa"},
        {},
    ]
    eventos = [
        SafetyEvent(id=uuid.uuid4(), user_id=persona.id, event_type=tipo, payload=payload, status="active")
        for payload in payloads
    ]
    async with fabrica() as db:
        db.add_all(eventos)
        await db.commit()

    # El `payload` se trae de la base en la misma consulta: el servicio lee lo
    # que vuelve de JSONB, no lo que esta prueba tiene en memoria.
    async with fabrica() as db:
        filas = (
            await db.execute(select(SafetyEvent.payload, _SEVERITY_EXPR).where(SafetyEvent.event_type == tipo))
        ).all()

    assert len(filas) == len(payloads)
    distintos = {
        str(guardado): (segun_la_consulta, extract_severity(guardado))
        for guardado, segun_la_consulta in filas
        if segun_la_consulta != extract_severity(guardado)
    }
    assert not distintos, f"la consulta y el servicio leen gravedades distintas (consulta, servicio): {distintos}"
    assert sorted(g for _, g in filas if g is not None) == [0, 3, 4, 7, 999999999], "la premisa falló"
