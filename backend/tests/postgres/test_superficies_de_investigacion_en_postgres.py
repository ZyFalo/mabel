"""Quien no consintió no cambia ninguna superficie de investigación, con filas de verdad (A-2b, decisión 4).

La pieza sin base (`tests/test_superficies_de_investigacion.py`) comprueba que cada
sentencia lleva el filtro. Esta ejecuta las consultas: sobre una base con un
estudiante elegible y tres personas que no lo son (`siembra_de_investigacion.py`:
`solo_uso`, una que bajó a `solo_uso` y una revisora clínica con consentimiento),
cada superficie de investigación tiene que dar lo mismo con ellas y sin ellas. Y al
revés, lo que pasa ahora (el Resumen operativo y toda la pestaña Seguridad, decisión
33) tiene que bajar justo en lo que aportaban: filtrar de más es tan grave como
filtrar de menos.

Cada prueba trabaja en una copia de una plantilla sembrada una vez por módulo
(`CREATE DATABASE … TEMPLATE`), con el reloj de las métricas y la clave de
seudónimos fijos.
"""

from __future__ import annotations

import asyncio
import uuid

import pytest
from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.config import _coerce_async_pg_url, settings
from app.models.base import Base
from tests.postgres.conftest import URL
from tests.postgres.siembra_de_investigacion import (
    CLAVE_DE_SEUDONIMOS,
    GRUPO,
    GRUPOS,
    SUPERFICIES_DE_INVESTIGACION,
    borrar_a_los_no_elegibles,
    cifras_operativas,
    con_reloj_fijo,
    id_de,
    sembrar,
    superficie,
)

pytestmark = pytest.mark.postgres


def _url_de(base: str) -> str:
    return make_url(_coerce_async_pg_url(URL)).set(database=base).render_as_string(hide_password=False)


async def _orden_de_servicio(sql: str) -> None:
    """`CREATE DATABASE` y `DROP DATABASE`, que no pueden ir en una transacción."""
    gestor = create_async_engine(_coerce_async_pg_url(URL), isolation_level="AUTOCOMMIT")
    try:
        async with gestor.connect() as conexion:
            await conexion.execute(text(sql))
    finally:
        await gestor.dispose()


async def _preparar_la_plantilla(nombre: str) -> None:
    await _orden_de_servicio(f'CREATE DATABASE "{nombre}"')
    motor = create_async_engine(_url_de(nombre))
    try:
        async with motor.begin() as conexion:
            await conexion.run_sync(Base.metadata.create_all)
        async with async_sessionmaker(motor, expire_on_commit=False)() as db:
            await sembrar(db)
    finally:
        await motor.dispose()


@pytest.fixture(scope="module")
def plantilla():
    nombre = f"prueba_superficies_plantilla_{uuid.uuid4().hex[:10]}"
    asyncio.run(_preparar_la_plantilla(nombre))
    try:
        yield nombre
    finally:
        asyncio.run(_orden_de_servicio(f'DROP DATABASE IF EXISTS "{nombre}" WITH (FORCE)'))


@pytest.fixture
async def base(plantilla, monkeypatch):
    """Una copia sembrada de la plantilla, con el reloj de las métricas y la clave fijos."""
    con_reloj_fijo(monkeypatch.setattr)
    monkeypatch.setattr(settings, "EXPORT_PSEUDONYM_KEY", CLAVE_DE_SEUDONIMOS)
    nombre = f"prueba_superficies_{uuid.uuid4().hex[:12]}"
    await _orden_de_servicio(f'CREATE DATABASE "{nombre}" TEMPLATE "{plantilla}"')
    motor = create_async_engine(_url_de(nombre))
    try:
        yield async_sessionmaker(motor, expire_on_commit=False)
    finally:
        await motor.dispose()
        await _orden_de_servicio(f'DROP DATABASE IF EXISTS "{nombre}" WITH (FORCE)')


async def _calcular(base, nombre: str, cohort: str | None):
    async with base() as db:
        return await superficie(db, nombre, cohort)


@pytest.mark.parametrize("cohort", GRUPOS, ids=["sin grupo", "con grupo"])
@pytest.mark.parametrize("nombre", SUPERFICIES_DE_INVESTIGACION)
async def test_quien_no_consintio_no_cambia_ninguna_superficie(base, nombre, cohort):
    con_todos = await _calcular(base, nombre, cohort)
    async with base() as db:
        await borrar_a_los_no_elegibles(db)
    sin_ellos = await _calcular(base, nombre, cohort)

    assert con_todos == sin_ellos, (
        f"«{nombre}» cambia al quitar a quien no consintió: sus datos estaban entrando en la tesis\n"
        f"con todos:  {con_todos}\nsin ellos:  {sin_ellos}"
    )

    # La contraprueba: la superficie no está vacía por un filtro que lo deja todo
    # fuera. Quitar a la persona elegible sí la cambia.
    async with base() as db:
        await db.execute(text("DELETE FROM users WHERE id = :id"), {"id": id_de("E")})
        await db.commit()
    assert await _calcular(base, nombre, cohort) != con_todos, (
        f"«{nombre}» no cambia ni al quitar a la persona elegible: la prueba no prueba nada"
    )


async def test_las_cifras_operativas_cuentan_a_todos(base):
    async with base() as db:
        antes = await cifras_operativas(db)
    async with base() as db:
        await borrar_a_los_no_elegibles(db)
    async with base() as db:
        despues = await cifras_operativas(db)

    r0, r1 = antes["resumen"], despues["resumen"]
    # N, B y R aportan una cuenta, un alta de la semana, una conversación de hoy, un
    # evento de riesgo de hoy (activo), un aviso de hace tres días y un reporte cada una.
    for cifra, aportan in [
        ("total_users", 3),
        ("users_new_this_week", 3),
        ("sessions_today", 3),
        ("safety_events_today", 3),
        ("safety_events_active", 3),
        ("reports_pending", 3),
    ]:
        assert r0[cifra] - r1[cifra] == aportan, f"«{cifra}» pasó de {r0[cifra]} a {r1[cifra]}, no bajó en {aportan}"
    assert r0["latency_avg_ms"] == 4600 and r1["latency_avg_ms"] == 2350, "la latencia media no cuenta a todos"
    assert r0["safety_events_by_type_30d"] == [
        {"event_type": "risk_detected", "count": 5},
        {"event_type": "redirect_shown", "count": 4},
    ]
    assert r1["safety_events_by_type_30d"] == [
        {"event_type": "risk_detected", "count": 2},
        {"event_type": "redirect_shown", "count": 1},
    ]
    assert sum(d["count"] for d in r0["guardrails_activations_14d"]) == 5
    assert sum(d["count"] for d in r1["guardrails_activations_14d"]) == 2
    assert len(r0["last_5_safety_events"]) == 5 and len(r1["last_5_safety_events"]) == 3

    s0, s1 = antes["seguridad"], despues["seguridad"]
    assert sum(d["count"] for d in s0["safety_events_per_day"]) == 9
    assert sum(d["count"] for d in s1["safety_events_per_day"]) == 3
    assert (s0["infraction_rate"], s1["infraction_rate"]) == (62.5, 100.0)
    assert {k["keyword"] for k in s0["top_keywords"]} == {"clave-e", "clave-n", "clave-b", "clave-r"}
    assert {k["keyword"] for k in s1["top_keywords"]} == {"clave-e"}
    # El CSV de Seguridad: la cabecera y una fila por evento.
    assert (len(antes["csv-seguridad"]), len(despues["csv-seguridad"])) == (10, 4)


async def test_la_siembra_es_la_que_dice(base):
    """La premisa: solo E entra en la tesis (sus dos conversaciones son las únicas del CSV de Uso), y el grupo
    las tiene a las cuatro."""
    from app.core.anonimizacion import INVESTIGACION, seudonimo
    from tests.postgres.siembra_de_investigacion import _id

    filas = await _calcular(base, "csv-uso", None)
    async with base() as db:
        grupo = (await db.execute(text("SELECT count(*) FROM users WHERE cohort = :g"), {"g": GRUPO})).scalar_one()

    conversaciones = {fila[1] for fila in filas[1:]}
    esperadas = {seudonimo(_id(f"sesion-{cual}-E"), ambito=INVESTIGACION) for cual in ("hoy", "antes")}
    assert conversaciones == esperadas
    assert grupo == 4
