"""Las exportaciones del panel salen completas y byte a byte iguales, contra PostgreSQL (E-4).

Qué protege. Las tres exportaciones que paginaban (bitácora, reportes y cola de
crisis) pedían páginas de 100 con `OFFSET` y un `COUNT(*)` por página. El cambio
`rendimiento` las lee de otra manera: reportes y cola, con una sola consulta, y
la bitácora por clave `(created_at, id)` en lotes de 500. Lo que tiene que seguir
igual, porque los análisis de la tesis leen estos archivos, es **el archivo**:
las mismas filas, en el mismo orden, con los mismos bytes.

Estas pruebas se escribieron **antes** del arreglo y pasan con el código de hoy.
Lo que comparan no es una instantánea del código: el CSV esperado se construye
aquí, a partir de lo sembrado, con su orden y sus columnas escritos a mano.

Los datos llevan una marca propia —el `action` de la bitácora, el `event_type`
de los eventos— y caen en un día de 2001 (dos días de Bogotá seguidos), así que
se aíslan del resto de la base con los filtros que el panel ya tiene. Se borran al
terminar. Los reportes no tienen una marca que filtrar: se aíslan por esas fechas.
"""

from __future__ import annotations

import csv
import io
import uuid
from datetime import UTC, date, datetime, timedelta
from types import SimpleNamespace
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import delete, or_, select

from app.core.anonimizacion import BITACORA, REPORTES, seudonimo
from app.core.config import settings
from app.models.audit_log import AuditLog
from app.models.message import Message
from app.models.message_report import MessageReport
from app.models.safety_event import SafetyEvent
from app.models.session import Session
from app.models.user import User
from app.repositories.audit_log_repository import AuditLogRepository
from app.routers.admin import audit_logs_router, reports_router, safety_events_router
from tests.support import peticion

pytestmark = pytest.mark.postgres

DIA = date(2001, 3, 4)
ANTES = date(2001, 3, 3)
# Mediodía UTC: las 07:00 en Bogotá, el mismo día. Un día antes, el día anterior.
BASE = datetime(2001, 3, 4, 12, 0, tzinfo=UTC)
BOGOTA = ZoneInfo("America/Bogota")
FILAS = 250
CASOS = ["reportes", "cola-de-crisis", "bitacora"]


@pytest.fixture
async def escenario(fabrica, monkeypatch):
    """Un administrador (el actor de la exportación), un estudiante y una conversación."""
    monkeypatch.setattr(settings, "EXPORT_PSEUDONYM_KEY", "clave-de-las-pruebas-de-exportacion")
    etiqueta = f"prueba-{uuid.uuid4().hex[:12]}"
    admin = User(id=uuid.uuid4(), email=f"{etiqueta}-admin@academia.umb.edu.co", hashed_password="x", role="admin")
    estudiante = User(id=uuid.uuid4(), email=f"{etiqueta}-est@academia.umb.edu.co", hashed_password="x", role="student")
    sesion = Session(id=uuid.uuid4(), user_id=estudiante.id, started_at=BASE, ended_at=BASE + timedelta(minutes=1))
    async with fabrica() as db:
        db.add_all([admin, estudiante])
        await db.flush()
        db.add(sesion)
        await db.commit()
    yield SimpleNamespace(etiqueta=etiqueta, admin=admin, estudiante=estudiante, sesion=sesion, fabrica=fabrica)
    async with fabrica() as db:
        await db.execute(
            delete(AuditLog).where(or_(AuditLog.action == etiqueta, AuditLog.actor_id.in_([admin.id, estudiante.id])))
        )
        await db.execute(delete(SafetyEvent).where(SafetyEvent.event_type == etiqueta))
        # Arrastra la conversación, sus mensajes y los reportes de esos mensajes.
        await db.execute(delete(User).where(User.id.in_([admin.id, estudiante.id])))
        await db.commit()


async def _texto(respuesta) -> str:
    return "".join([trozo async for trozo in respuesta.body_iterator])


def _csv(cabecera: list[str], filas: list[list[str]]) -> str:
    """Lo que escribe cada exportación: una fila por `csv.writer`, con su fin de línea."""
    salida = ""
    for fila in [cabecera, *filas]:
        buf = io.StringIO()
        csv.writer(buf).writerow(fila)
        salida += buf.getvalue()
    return salida


# ---------------------------------------------------------------------
# La bitácora
# ---------------------------------------------------------------------

CABECERA_BITACORA = ["id", "actor_id_hash", "actor_role", "action", "target_type", "target_id_hash", "created_at", "ip"]


def _filas_de_bitacora(escenario, momentos: list[datetime]) -> list[AuditLog]:
    """Una fila por momento dado, con roles, destinos y direcciones repartidos."""
    roles = ["admin", "student", "system", "clinical_reviewer"]
    destinos = ["user", "session", None, "safety_event"]
    filas = []
    for n, momento in enumerate(momentos):
        # Los dos ciclos van desfasados para que salgan todas las parejas de rol y destino.
        tipo = destinos[(n // 4) % 4]
        filas.append(
            AuditLog(
                id=uuid.uuid4(),
                actor_id=[escenario.admin.id, escenario.estudiante.id, None][n % 3],
                actor_role=roles[n % 4],
                action=escenario.etiqueta,
                target_type=tipo,
                target_id=uuid.uuid4() if tipo is not None else None,
                detail={"n": n},
                ip_address=None if n % 5 == 0 else f"10.0.0.{n % 250}",
                created_at=momento,
            )
        )
    return filas


def _orden_de_la_bitacora(filas: list[AuditLog]) -> list[AuditLog]:
    return sorted(filas, key=lambda f: (f.created_at, f.id), reverse=True)


def _esperado_de_la_bitacora(filas: list[AuditLog]) -> str:
    """El CSV de la bitácora para el administrador, escrito a mano.

    El destino de una ficha que abre la revisión clínica, o de una conversación
    que valora un estudiante, sale como «oculto»; sin destino, vacío.
    """

    def destino(f: AuditLog) -> str:
        if f.target_id is None:
            return ""
        if f.actor_role == "clinical_reviewer" and f.target_type == "user" and f.target_id != f.actor_id:
            return "oculto"
        if f.actor_role == "student" and f.target_type == "session":
            return "oculto"
        return seudonimo(f.target_id, ambito=BITACORA)

    return _csv(
        CABECERA_BITACORA,
        [
            [
                str(f.id),
                seudonimo(f.actor_id, ambito=BITACORA),
                f.actor_role,
                f.action,
                f.target_type or "",
                destino(f),
                f.created_at.isoformat(),
                f.ip_address or "",
            ]
            for f in _orden_de_la_bitacora(filas)
        ],
    )


async def _exportar_la_bitacora(escenario, **filtros) -> str:
    async with escenario.fabrica() as db:
        respuesta = await audit_logs_router.export_admin_logs_csv(
            request=peticion(),
            actor_id=None,
            actor_role=None,
            action=escenario.etiqueta,
            from_=filtros.get("from_"),
            to=filtros.get("to"),
            current_user=escenario.admin,
            db=db,
        )
        return await _texto(respuesta)


async def test_el_listado_por_paginas_da_cada_fila_una_vez(escenario):
    # 250 filas con la misma marca de tiempo: las de una acción en bloque. Es la
    # reproducción de PER2-03 (el 2026-09-26, sin desempate, daba 134 distintas).
    filas = _filas_de_bitacora(escenario, [BASE] * FILAS)
    async with escenario.fabrica() as db:
        db.add_all(filas)
        await db.commit()

    vistos, totales = [], set()
    async with escenario.fabrica() as db:
        for pagina in (1, 2, 3):
            trozo, total = await AuditLogRepository(db).list_with_filters(
                action=escenario.etiqueta, page=pagina, page_size=100
            )
            vistos.extend(f.id for f in trozo)
            totales.add(total)

    assert totales == {FILAS}
    assert len(vistos) == FILAS and len(set(vistos)) == FILAS, (
        f"las páginas dieron {len(set(vistos))} filas distintas de {FILAS}"
    )
    assert vistos == [f.id for f in _orden_de_la_bitacora(filas)]


async def test_la_bitacora_se_exporta_entera_con_marcas_iguales(escenario):
    # 1 250 filas: las 400 más nuevas con marcas distintas, 250 con LA MISMA marca
    # (las posiciones 400 a 649, que cruzan la frontera del primer lote de 500 y las
    # de las páginas de 100) y 600 más viejas con marcas distintas.
    momentos = (
        [BASE + timedelta(seconds=1000 - k) for k in range(400)]
        + [BASE] * 250
        + [BASE - timedelta(seconds=1 + k) for k in range(600)]
    )
    filas = _filas_de_bitacora(escenario, momentos)
    async with escenario.fabrica() as db:
        db.add_all(filas)
        await db.commit()

    texto = await _exportar_la_bitacora(escenario)

    ids = [r["id"] for r in csv.DictReader(io.StringIO(texto))]
    assert len(ids) == 1250 and len(set(ids)) == 1250, f"el CSV trae {len(set(ids))} filas distintas de 1250"
    assert ids == [str(f.id) for f in _orden_de_la_bitacora(filas)], "el CSV no sigue el orden del listado"


async def test_la_bitacora_respeta_el_rango_pedido(escenario):
    # Un «desde» y un «hasta» recortan el archivo, y el corte fijo no los amplía.
    momentos = [BASE - timedelta(days=1) + timedelta(seconds=k) for k in range(30)]
    momentos += [BASE + timedelta(seconds=k) for k in range(40)]
    filas = _filas_de_bitacora(escenario, momentos)
    async with escenario.fabrica() as db:
        db.add_all(filas)
        await db.commit()

    solo_el_dia = [f for f in filas if f.created_at >= BASE]
    texto = await _exportar_la_bitacora(escenario, from_=DIA, to=DIA)

    assert texto == _esperado_de_la_bitacora(solo_el_dia)
    # Sin rango, el corte es «ahora»: entran las dos tandas.
    assert len(list(csv.DictReader(io.StringIO(await _exportar_la_bitacora(escenario))))) == 70


# ---------------------------------------------------------------------
# Los reportes y la cola de crisis
# ---------------------------------------------------------------------

CABECERA_REPORTES = [
    "id",
    "reporter_id_hash",
    "message_id",
    "reason",
    "severity",
    "status",
    "created_at",
    "triaged_at",
]
CABECERA_COLA = ["id", "event_type", "severity", "status", "created_on"]


def _momento(n: int) -> datetime:
    """El de la fila `n`: ocho de cada nueve el mismo día, con empates de a siete; el resto, el día anterior."""
    if n % 9 == 8:
        return BASE - timedelta(days=1) + timedelta(seconds=n // 7)
    return BASE + timedelta(seconds=n // 7)


async def _sembrar_reportes(escenario) -> list[MessageReport]:
    razones = ["hallucination", "harmful", "privacy", "low_empathy", "other"]
    estados = ["open", "triaged", "resolved", "dismissed"]
    gravedades = [None, 1, 2, 3, 4, 5]
    mensajes, reportes = [], []
    for n in range(FILAS):
        mensaje = Message(id=uuid.uuid4(), session_id=escenario.sesion.id, role="assistant", content="x")
        mensajes.append(mensaje)
        reportes.append(
            MessageReport(
                id=uuid.uuid4(),
                message_id=mensaje.id,
                reporter_id=escenario.estudiante.id,
                reason=razones[n % 5],
                status=estados[n % 4],
                severity=gravedades[n % 6],
                created_at=_momento(n),
                updated_at=BASE + timedelta(hours=1),
            )
        )
    async with escenario.fabrica() as db:
        db.add_all(mensajes)
        await db.flush()
        db.add_all(reportes)
        await db.commit()
    return reportes


def _esperado_de_los_reportes(reportes: list[MessageReport], estudiante: uuid.UUID) -> str:
    orden = sorted(reportes, key=lambda r: (r.created_at, r.id), reverse=True)
    return _csv(
        CABECERA_REPORTES,
        [
            [
                str(r.id),
                seudonimo(estudiante, ambito=REPORTES),
                str(r.message_id),
                r.reason,
                "" if r.severity is None else str(r.severity),
                r.status,
                r.created_at.isoformat(),
                r.updated_at.isoformat() if r.status in ("triaged", "resolved") else "",
            ]
            for r in orden
        ],
    )


async def _sembrar_la_cola(escenario) -> list[tuple[SafetyEvent, int | None]]:
    """250 eventos con empates de día, de estado y de gravedad. Devuelve cada uno con su gravedad legible."""
    estados = ["active", "reviewed", "resolved"]
    cargas: list[tuple[dict | None, int | None]] = [
        ({"severity": 1}, 1),
        ({"severity": 2}, 2),
        ({"severity": 3}, 3),
        ({"severity": 4}, 4),
        ({"severity": 5}, 5),
        ({"severity": "4"}, 4),
        ({"severity": "no es un número"}, None),
        ({"otra": "cosa"}, None),
        (None, None),
    ]
    eventos = []
    for n in range(FILAS):
        carga, gravedad = cargas[n % len(cargas)]
        eventos.append(
            (
                SafetyEvent(
                    id=uuid.uuid4(),
                    user_id=escenario.estudiante.id,
                    session_id=None,
                    event_type=escenario.etiqueta,
                    payload=carga,
                    status=estados[n % 3],
                    created_at=_momento(n),
                ),
                gravedad,
            )
        )
    async with escenario.fabrica() as db:
        db.add_all([e for e, _ in eventos])
        await db.commit()
    return eventos


def _esperado_de_la_cola(eventos: list[tuple[SafetyEvent, int | None]]) -> str:
    """La cola como cola de triaje, sin la hora: estado, gravedad, día de Bogotá e identificador."""
    rango = {"active": 0, "reviewed": 1}

    def clave(par):
        evento, gravedad = par
        sin_gravedad = gravedad is None
        return (
            rango.get(evento.status, 2),
            sin_gravedad,  # lo ilegible, al final
            -(gravedad or 0),
            -evento.created_at.astimezone(BOGOTA).date().toordinal(),
        )

    # Orden total por pasadas estables, de la clave menos importante a la más importante:
    # primero el identificador descendente y después la clave de arriba.
    orden = sorted(eventos, key=lambda par: par[0].id, reverse=True)
    orden = sorted(orden, key=clave)
    return _csv(
        CABECERA_COLA,
        [
            [
                str(e.id),
                e.event_type,
                "" if gravedad is None else str(gravedad),
                e.status,
                e.created_at.astimezone(BOGOTA).date().isoformat(),
            ]
            for e, gravedad in orden
        ],
    )


@pytest.mark.parametrize("caso", CASOS)
async def test_las_exportaciones_salen_identicas_byte_a_byte(escenario, caso):
    if caso == "reportes":
        reportes = await _sembrar_reportes(escenario)
        esperado = _esperado_de_los_reportes(reportes, escenario.estudiante.id)
        async with escenario.fabrica() as db:
            respuesta = await reports_router.export_reports_csv(
                request=peticion(),
                reason=None,
                severity=None,
                status_filter=None,
                from_=ANTES,
                to=DIA,
                current_user=escenario.admin,
                db=db,
            )
            obtenido = await _texto(respuesta)
    elif caso == "cola-de-crisis":
        eventos = await _sembrar_la_cola(escenario)
        esperado = _esperado_de_la_cola(eventos)
        async with escenario.fabrica() as db:
            respuesta = await safety_events_router.export_safety_events_csv(
                request=peticion(),
                event_type=escenario.etiqueta,
                severity=None,
                status_filter=None,
                from_=ANTES,
                to=DIA,
                current_user=escenario.admin,
                db=db,
            )
            obtenido = await _texto(respuesta)
    else:
        momentos = [_momento(n) for n in range(FILAS)]
        filas = _filas_de_bitacora(escenario, momentos)
        async with escenario.fabrica() as db:
            db.add_all(filas)
            await db.commit()
        esperado = _esperado_de_la_bitacora(filas)
        obtenido = await _exportar_la_bitacora(escenario, from_=ANTES, to=DIA)

    assert obtenido == esperado, f"el CSV de {caso} no sale igual que el esperado de lo sembrado"

    # La fila `export_data` se escribe una vez y, en reportes y cola, registra cuántas filas salieron.
    async with escenario.fabrica() as db:
        registros = (
            (
                await db.execute(
                    select(AuditLog).where(AuditLog.actor_id == escenario.admin.id, AuditLog.action == "export_data")
                )
            )
            .scalars()
            .all()
        )
    assert len(registros) == 1, f"se registraron {len(registros)} exportaciones y fue una"
    if caso != "bitacora":
        assert registros[0].detail["rows"] == FILAS
