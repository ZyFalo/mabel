"""Ninguna exportación del panel usa OFFSET ni cuenta filas por página (E-4, cambio `rendimiento`).

Qué protege. Reportes, cola de crisis y bitácora recorrían la tabla de 100 en 100
con `OFFSET` y ejecutaban un `COUNT(*)` por página que la exportación descartaba.
Medido en PostgreSQL 18.1 con 50 000 filas, la bitácora tardaba 9,1 s y la cola de
crisis 48,5 s (por su orden de triaje). Leídas en una sola consulta, 0,05 y 0,18 s.

- **Reportes y cola de crisis** se leen con una sola consulta (`list_for_export`),
  con los mismos filtros y el mismo orden que su listado. Ya reunían todas las
  filas en memoria antes de escribir su fila `export_data` (lleva `rows`), así que
  la memoria es la misma que antes.
- **La bitácora** se recorre por clave `(created_at, id)`, en lotes de 500, desde un
  corte fijo. No se lee entera en una consulta porque es la tabla que más crece.

Los dobles de sesión no ejecutan SQL, así que aquí se mira la sentencia, compilada
con el dialecto de PostgreSQL, como en `test_orden_de_la_bitacora.py`. Que el archivo
sea el mismo de siempre, byte a byte, y que no se pierda ni se repita ninguna fila
lo prueba `tests/postgres/test_exportaciones_por_clave.py`.
"""

from __future__ import annotations

import csv
import io
import re
import uuid
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from typing import Any

import pytest
from sqlalchemy.dialects import postgresql

from app.core.config import settings
from app.repositories.audit_log_repository import AuditLogRepository
from app.repositories.message_report_repository import MessageReportRepository
from app.repositories.safety_event_repository import SafetyEventRepository
from app.routers.admin import audit_logs_router
from app.services.admin import reports_service, safety_events_service
from app.services.admin.reports_service import AdminReportsService
from app.services.admin.safety_events_service import AdminSafetyEventsService
from tests.support import FakeAsyncSession, FakeResult, make_user, peticion

LOTE = 500


def _sql(stmt: Any) -> str:
    return str(stmt.compile(dialect=postgresql.dialect()))


def _orden(sql: str) -> str:
    """El ORDER BY de una sentencia compilada, con los parámetros sin numerar.

    `status_1` y `status_2` son el mismo parámetro: el número depende de cuántos
    filtros lleva la consulta antes que él.
    """
    encontrado = re.search(r"ORDER BY (.+?)(?: LIMIT| OFFSET|$)", sql, re.S)
    texto = " ".join(encontrado.group(1).split()) if encontrado else ""
    return re.sub(r"%\(\w+?_\d+\)s", "%(p)s", texto)


class _Resultado:
    def scalars(self) -> _Resultado:
        return self

    def all(self) -> list:
        return []

    def scalar_one(self) -> int:
        return 0


class _Sesion:
    """Una sesión que anota las sentencias y no devuelve ninguna fila."""

    def __init__(self) -> None:
        self.sentencias: list[Any] = []

    async def execute(self, stmt: Any) -> _Resultado:
        self.sentencias.append(stmt)
        return _Resultado()

    async def commit(self) -> None:
        pass


async def _sin_auditoria(db, **_):
    return None


# ---------------------------------------------------------------------
# Reportes y cola de crisis: una sola consulta
# ---------------------------------------------------------------------

FILTROS = {
    "reportes": {
        "sin filtros": {},
        "con todos": {"reason": "harmful", "severity": 3, "status": "open"},
    },
    "cola-de-crisis": {
        "sin filtros": {},
        "con todos": {"event_type": "risk_detected", "severity": 3, "status": "active"},
    },
}
CASOS = [
    pytest.param(exportacion, filtros, id=f"{exportacion}-{nombre}")
    for exportacion, por_nombre in FILTROS.items()
    for nombre, filtros in por_nombre.items()
]


def _lecturas(sesion: _Sesion, tabla: str) -> list[str]:
    """Las sentencias que leen filas de `tabla` (no sus recuentos)."""
    sqls = [_sql(s) for s in sesion.sentencias]
    return [s for s in sqls if f"FROM {tabla}" in s and "count(" not in s.lower()]


async def _exportar(exportacion: str, sesion: _Sesion, filtros: dict) -> None:
    if exportacion == "reportes":
        servicio = AdminReportsService(sesion)
        pedido = {"reason": None, "severity": None, "status": None, **filtros}
    else:
        servicio = AdminSafetyEventsService(sesion)
        pedido = {"event_type": None, "severity": None, "status": None, **filtros}
    _ = [fila async for fila in servicio.export_csv_rows(from_date=None, to_date=None, admin_id=uuid.uuid4(), **pedido)]


@pytest.mark.parametrize(("exportacion", "filtros"), CASOS)
async def test_reportes_y_cola_leen_en_una_sola_consulta(monkeypatch, exportacion, filtros):
    monkeypatch.setattr(reports_service, "audit_log_action", _sin_auditoria)
    monkeypatch.setattr(safety_events_service, "audit_log_action", _sin_auditoria)
    sesion = _Sesion()

    await _exportar(exportacion, sesion, filtros)

    tabla = "message_reports" if exportacion == "reportes" else "safety_events"
    lecturas = _lecturas(sesion, tabla)
    assert not [s for s in lecturas if "OFFSET" in s], f"la exportación de {exportacion} vuelve a usar OFFSET"
    assert not [s for s in sesion.sentencias if "count(" in _sql(s).lower()], (
        f"la exportación de {exportacion} cuenta filas por página"
    )
    assert len(lecturas) == 1, (
        f"la exportación de {exportacion} lee con {len(lecturas)} sentencias y debería leer con una"
    )

    # Con el mismo orden que su listado (la cola, el del administrador: sin la hora).
    listado = _Sesion()
    if exportacion == "reportes":
        await MessageReportRepository(listado).list_with_filters(page=1, page_size=20)
    else:
        await SafetyEventRepository(listado).list_with_filters(page=1, page_size=20, sin_hora=True)
    del_listado = [_orden(_sql(s)) for s in listado.sentencias if getattr(s, "_order_by_clauses", ())]
    assert [_orden(lecturas[0])] == del_listado, "el orden de la exportación no es el de su listado"


# ---------------------------------------------------------------------
# El listado y la exportación filtran igual
# ---------------------------------------------------------------------


def _donde(sql: str) -> str:
    """El WHERE de una sentencia compilada, con los parámetros sin numerar."""
    encontrado = re.search(r"\bWHERE (.+?)(?:\s+ORDER BY|$)", sql, re.S)
    assert encontrado, f"la sentencia no tiene WHERE:\n{sql}"
    return re.sub(r"%\(\w+?_\d+\)s", "%(p)s", " ".join(encontrado.group(1).split()))


async def _donde_de(lector, tabla: str, **filtros) -> str:
    sesion = _Sesion()
    await lector(sesion, **filtros)
    lecturas = [_sql(s) for s in sesion.sentencias if f"FROM {tabla}" in _sql(s) and "count(" not in _sql(s).lower()]
    assert len(lecturas) == 1, lecturas
    return _donde(lecturas[0])


FILTROS_COMPLETOS = {
    "bitacora": (
        "audit_logs",
        ["audit_logs.actor_id IN", "audit_logs.actor_role =", "audit_logs.action =", "created_at >=", "created_at <="],
    ),
    "reportes": (
        "message_reports",
        ["message_reports.reason =", "message_reports.severity =", "message_reports.status =", "created_at >=", "<="],
    ),
    "cola-de-crisis": (
        "safety_events",
        ["safety_events.event_type =", "safety_events.status =", "payload", "created_at >=", "created_at <="],
    ),
}


@pytest.mark.parametrize("exportacion", FILTROS_COMPLETOS)
async def test_la_exportacion_filtra_como_el_listado(exportacion):
    """Con todos los filtros puestos, el WHERE de la exportación es el del listado.

    El filtro y el orden se comparten en una función del repositorio justo para
    esto: que el archivo que se descarga con unos filtros no sea otro que lo que
    se veía en pantalla con ellos. Aquí se comprueba además que cada filtro está.
    """
    tabla, fragmentos = FILTROS_COMPLETOS[exportacion]
    dia = datetime(2026, 9, 1, tzinfo=UTC)
    if exportacion == "bitacora":
        filtros = {
            "actor_ids": [uuid.uuid4()],
            "actor_role": "admin",
            "action": "view_user",
            "from_date": dia,
            "to_date": dia + timedelta(days=1),
        }

        async def listado(s, **f):
            await AuditLogRepository(s).list_with_filters(page=1, page_size=20, **f)

        async def exportacion_(s, **f):
            await AuditLogRepository(s).list_for_export_batch(**f)

    elif exportacion == "reportes":
        filtros = {
            "reason": "harmful",
            "severity": 3,
            "status": "open",
            "from_date": dia.date(),
            "to_date": dia.date(),
        }

        async def listado(s, **f):
            await MessageReportRepository(s).list_with_filters(page=1, page_size=20, **f)

        async def exportacion_(s, **f):
            await MessageReportRepository(s).list_for_export(**f)

    else:
        filtros = {
            "event_type": "risk_detected",
            "severity": 3,
            "status": "active",
            "from_date": dia.date(),
            "to_date": dia.date(),
        }

        async def listado(s, **f):
            await SafetyEventRepository(s).list_with_filters(page=1, page_size=20, sin_hora=True, **f)

        async def exportacion_(s, **f):
            await SafetyEventRepository(s).list_for_export(sin_hora=True, **f)

    del_listado = await _donde_de(listado, tabla, **filtros)
    de_la_exportacion = await _donde_de(exportacion_, tabla, **filtros)

    assert de_la_exportacion == del_listado, (
        f"la exportación de {exportacion} no filtra como su listado:\n  listado:     {del_listado}\n"
        f"  exportación: {de_la_exportacion}"
    )
    for fragmento in fragmentos:
        assert fragmento in de_la_exportacion, f"falta el filtro «{fragmento}» en la exportación de {exportacion}"


# ---------------------------------------------------------------------
# La bitácora: por clave, en lotes de 500
# ---------------------------------------------------------------------


def _fila_de_bitacora(n: int, momento: datetime) -> Any:
    return SimpleNamespace(
        id=uuid.UUID(int=n + 1),
        actor_id=uuid.uuid4(),
        actor_role="admin",
        action="view_user",
        target_type="user",
        target_id=uuid.uuid4(),
        created_at=momento,
        ip_address=None,
        detail=None,
    )


class _Contado:
    """El resultado de un `count(*)`, para quien todavía lo pida."""

    def scalar_one(self) -> int:
        return 0


class SesionDeLotes(FakeAsyncSession):
    """Sirve la bitácora por lotes que se le dan, en el orden de las lecturas.

    Anota cada lectura de `audit_logs` (la sentencia compilada y sus parámetros)
    y mantiene `transaccion_abierta` como la sesión de verdad: una lectura la
    abre y un `commit()` la cierra.
    """

    def __init__(self, lotes: list[list[Any]]) -> None:
        super().__init__()
        self.lotes = list(lotes)
        self.lecturas: list[tuple[str, dict]] = []
        self.recuentos = 0

    async def execute(self, stmt: Any):
        if "FROM audit_logs" in str(stmt) and "count(" in str(stmt).lower():
            self.recuentos += 1
            self.transaccion_abierta = True
            return _Contado()
        if "FROM audit_logs" in str(stmt) and getattr(stmt, "_order_by_clauses", ()):
            compilada = stmt.compile(dialect=postgresql.dialect())
            self.lecturas.append((str(compilada), dict(compilada.params)))
            self.statements.append(stmt)
            self.transaccion_abierta = True
            return FakeResult(self.lotes.pop(0) if self.lotes else [])
        return await super().execute(stmt)


def _lotes_de(filas: list[Any]) -> list[list[Any]]:
    return [filas[i : i + LOTE] for i in range(0, len(filas), LOTE)] or [[]]


async def exportar_la_bitacora(db, **filtros) -> list[str]:
    respuesta = await audit_logs_router.export_admin_logs_csv(
        request=peticion(),
        actor_id=None,
        actor_role=None,
        action=filtros.get("action"),
        from_=None,
        to=filtros.get("to"),
        current_user=make_user("admin"),
        db=db,
    )
    return [trozo async for trozo in respuesta.body_iterator]


@pytest.fixture(autouse=True)
def _con_clave(monkeypatch):
    monkeypatch.setattr(settings, "EXPORT_PSEUDONYM_KEY", "clave-de-pruebas-no-real")


async def test_la_bitacora_se_exporta_por_clave():
    base = datetime(2026, 9, 1, tzinfo=UTC)
    # 1 010 filas en el orden del listado (la más nueva primero): dos lotes de 500 y uno de 10.
    filas = [_fila_de_bitacora(n, base - timedelta(seconds=n // 3)) for n in range(1010)]
    db = SesionDeLotes(_lotes_de(filas))

    trozos = await exportar_la_bitacora(db)

    for sql, _parametros in db.lecturas:
        assert "OFFSET" not in sql, "la exportación de la bitácora vuelve a usar OFFSET"
    assert db.recuentos == 0, "la exportación de la bitácora cuenta filas"
    assert len(db.lecturas) == 3, f"la bitácora se leyó con {len(db.lecturas)} sentencias y eran tres lotes"
    for sql, _parametros in db.lecturas:
        assert _orden(sql) == "audit_logs.created_at DESC, audit_logs.id DESC"
        assert LOTE in _parametros.values(), f"el lote no pide {LOTE} filas: {_parametros}"

    # El primer lote parte del principio; cada uno de los siguientes, de la clave de la última
    # fila del anterior: la hora y el identificador, los dos.
    primero, segundo, tercero = db.lecturas
    assert not re.search(r"audit_logs\.created_at, audit_logs\.id\)\s*<", primero[0]), primero[0]
    for (sql, parametros), anterior in ((segundo, filas[LOTE - 1]), (tercero, filas[2 * LOTE - 1])):
        assert re.search(r"\(audit_logs\.created_at, audit_logs\.id\)\s*<", sql), (
            f"el lote no arranca de la clave (created_at, id) de la última fila del anterior:\n{sql}"
        )
        assert anterior.created_at in parametros.values() and anterior.id in parametros.values(), (
            f"la clave del lote siguiente no es la de la última fila del anterior (¿sin el id?): {parametros}"
        )

    # Y el archivo trae las 1 010 filas, tras su cabecera.
    cuerpo = list(csv.reader(io.StringIO("".join(trozos))))
    assert len(cuerpo) == 1 + 1010
    assert [fila[0] for fila in cuerpo[1:]] == [str(f.id) for f in filas]


async def test_la_bitacora_con_justo_un_lote_pide_el_siguiente_y_acaba():
    # Con exactamente 500 filas no se sabe si hay más: el siguiente lote sale vacío y se acaba.
    base = datetime(2026, 9, 1, tzinfo=UTC)
    filas = [_fila_de_bitacora(n, base - timedelta(seconds=n)) for n in range(LOTE)]
    db = SesionDeLotes([filas, []])

    trozos = await exportar_la_bitacora(db)

    assert len(db.lecturas) == 2
    assert len(list(csv.reader(io.StringIO("".join(trozos))))) == 1 + LOTE


async def test_la_bitacora_vacia_sale_con_su_cabecera():
    db = SesionDeLotes([[]])

    trozos = await exportar_la_bitacora(db)

    assert len(db.lecturas) == 1
    (cabecera,) = list(csv.reader(io.StringIO("".join(trozos))))
    assert cabecera[0] == "id" and "created_at" in cabecera


async def test_el_corte_es_el_mismo_en_todos_los_lotes():
    # Lo escrito mientras se exporta no entra, y un «hasta» pasado no se amplía.
    base = datetime(2026, 9, 1, tzinfo=UTC)
    filas = [_fila_de_bitacora(n, base - timedelta(seconds=n)) for n in range(LOTE + 5)]
    db = SesionDeLotes(_lotes_de(filas))
    antes = datetime.now(UTC)

    await exportar_la_bitacora(db)

    cortes = [
        next(v for v in p.values() if isinstance(v, datetime) and v >= antes - timedelta(seconds=1))
        for _sql_, p in db.lecturas
    ]
    assert len(cortes) == 2 and cortes[0] == cortes[1], f"cada lote se pidió con un corte distinto: {cortes}"
    assert antes <= cortes[0] <= datetime.now(UTC)


async def test_la_clave_del_repositorio_lleva_el_identificador():
    # La sentencia del lote, aislada: con `after`, el predicado compara la tupla entera.
    sesion = _Sesion()
    clave = (datetime(2026, 9, 1, tzinfo=UTC), uuid.UUID(int=7))

    await AuditLogRepository(sesion).list_for_export_batch(after=clave, batch_size=LOTE)

    (stmt,) = sesion.sentencias
    compilada = stmt.compile(dialect=postgresql.dialect())
    assert clave[0] in compilada.params.values() and clave[1] in compilada.params.values()
