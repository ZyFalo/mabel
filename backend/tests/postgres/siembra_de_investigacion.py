"""La siembra de las superficies de investigación: una persona que entra en la tesis y tres que no.

La usan la prueba de PostgreSQL de las superficies
(`test_superficies_de_investigacion_en_postgres.py`) y el volcado de antes y
después (`backend/scripts/volcar_superficies_de_investigacion.py`), cambio
`capas-y-transacciones`, decisiones 4 y 5. Es determinista: ids fijos, un reloj
fijo y la clave de seudónimos fija, para que dos volcados de la misma base sean
idénticos byte a byte.

Las cuatro personas, todas en el grupo `grupo-a` y con datos en todas las
superficies (conversaciones de hoy y de hace días, mensajes con latencia y
tokens, un saludo, valoraciones, reportes y eventos de seguridad):

- **E**, estudiante con `uso_mejora_anon`: la única que entra en la tesis.
- **N**, estudiante con `solo_uso`.
- **B**, estudiante que aceptó la investigación y después bajó a `solo_uso`.
- **R**, revisora clínica con un consentimiento de investigación: el personal
  nunca entra en la tesis.

E tiene un evento de riesgo más que las demás, para que la tasa de Seguridad
cambie al quitarlas (con uno cada una saldría igual por casualidad).
"""

from __future__ import annotations

import uuid
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.consent import Consent
from app.models.consent_version import ConsentVersion
from app.models.message import Message
from app.models.message_report import MessageReport
from app.models.safety_event import SafetyEvent
from app.models.session import Session
from app.models.session_rating import SessionRating
from app.models.user import User

# El reloj de la siembra y de las métricas: el 3 de noviembre de 2026 a las
# 10:00 de Bogotá. Todo lo de «hoy» cae entre las 09:00 y las 10:00 de Bogotá.
AHORA = datetime(2026, 11, 3, 15, 0, tzinfo=UTC)
HOY = datetime(2026, 11, 3).date()
GRUPO = "grupo-a"
CLAVE_DE_SEUDONIMOS = "clave-fija-del-volcado-de-investigacion"

_ESPACIO = uuid.UUID("6f1c0b6e-4a4e-4f43-9a51-2a3a6b1d0c10")


def _id(nombre: str) -> uuid.UUID:
    return uuid.uuid5(_ESPACIO, nombre)


ELEGIBLE = "E"
NO_ELEGIBLES = ("N", "B", "R")
PERSONAS = (ELEGIBLE, *NO_ELEGIBLES)


def id_de(persona: str) -> uuid.UUID:
    return _id(f"usuario-{persona}")


async def sembrar(db: AsyncSession) -> None:
    """Escribe y confirma las cuatro personas con todos sus datos. Sobre una base vacía."""
    version = ConsentVersion(
        id=_id("version"), version="siembra-investigacion", title="t", body="b", status="active", published_at=AHORA
    )
    db.add(version)
    for i, persona in enumerate(PERSONAS):
        uid = id_de(persona)
        db.add(
            User(
                id=uid,
                email=f"{persona.lower()}.siembra@academia.umb.edu.co",
                hashed_password="$2b$12$no-es-un-hash-real",
                display_name=f"Persona {persona}",
                role="clinical_reviewer" if persona == "R" else "student",
                cohort=GRUPO,
                created_at=AHORA - timedelta(days=2 + i),
            )
        )
    await db.flush()

    consentimientos = {
        "E": [("uso_mejora_anon", 20)],
        "N": [("solo_uso", 20)],
        "B": [("uso_mejora_anon", 30), ("solo_uso", 10)],
        "R": [("uso_mejora_anon", 20)],
    }
    for persona, filas in consentimientos.items():
        for j, (alcance, hace_dias) in enumerate(filas):
            # Una versión por consentimiento: (persona, versión) es única.
            if j:
                extra = ConsentVersion(
                    id=_id(f"version-{persona}-{j}"),
                    version=f"siembra-investigacion-{persona}-{j}",
                    title="t",
                    body="b",
                    status="archived",
                )
                db.add(extra)
                await db.flush()
            db.add(
                Consent(
                    id=_id(f"consentimiento-{persona}-{j}"),
                    user_id=id_de(persona),
                    scope=alcance,
                    accepted_at=AHORA - timedelta(days=hace_dias),
                    consent_version_id=_id(f"version-{persona}-{j}") if j else version.id,
                )
            )

    for i, persona in enumerate(PERSONAS):
        uid = id_de(persona)
        hoy = Session(
            id=_id(f"sesion-hoy-{persona}"),
            user_id=uid,
            started_at=AHORA - timedelta(minutes=50 - i),
            ended_at=AHORA - timedelta(minutes=20 - i),
        )
        antes = Session(
            id=_id(f"sesion-antes-{persona}"),
            user_id=uid,
            started_at=AHORA - timedelta(days=5, hours=i),
            ended_at=AHORA - timedelta(days=5, hours=i) + timedelta(minutes=12 + 3 * i),
        )
        db.add_all([hoy, antes])
        await db.flush()
        for k, sesion in enumerate((hoy, antes)):
            db.add(
                Message(
                    id=_id(f"mensaje-usuario-{persona}-{k}"),
                    session_id=sesion.id,
                    role="user",
                    content="Hola, hoy fue un día largo.",
                    created_at=sesion.started_at + timedelta(minutes=1),
                )
            )
            db.add(
                Message(
                    id=_id(f"mensaje-mabel-{persona}-{k}"),
                    session_id=sesion.id,
                    role="assistant",
                    content="Te escucho.",
                    tokens_prompt=100 + 10 * i + k,
                    tokens_completion=40 + 5 * i + k,
                    latency_ms=2000 + 1500 * i + 700 * k,
                    meta={"model": "siembra", "provider": "siembra"},
                    created_at=sesion.started_at + timedelta(minutes=2),
                )
            )
            db.add(
                SessionRating(
                    id=_id(f"valoracion-{persona}-{k}"),
                    session_id=sesion.id,
                    user_id=uid,
                    rating=(i + k) % 5 + 1,
                    created_at=sesion.ended_at,
                    updated_at=sesion.ended_at,
                )
            )
        # El saludo de la conversación de antes: no cuenta en ninguna latencia.
        db.add(
            Message(
                id=_id(f"saludo-{persona}"),
                session_id=antes.id,
                role="assistant",
                content="Hola, soy Mabel.",
                latency_ms=150_000 + i,
                meta={"greeting": True},
                created_at=antes.started_at,
            )
        )
        await db.flush()
        db.add(
            MessageReport(
                id=_id(f"reporte-{persona}"),
                message_id=_id(f"mensaje-mabel-{persona}-0"),
                reporter_id=uid,
                reason="low_empathy",
                status="open",
                created_at=AHORA - timedelta(minutes=15 - i),
            )
        )
        eventos = [
            ("risk_detected", AHORA - timedelta(minutes=40 - i), "active", hoy.id),
            ("redirect_shown", AHORA - timedelta(days=3, hours=i), "reviewed", antes.id),
        ]
        if persona == ELEGIBLE:
            eventos.append(("risk_detected", AHORA - timedelta(days=2), "active", antes.id))
        for n, (tipo, cuando, estado, sesion_id) in enumerate(eventos):
            db.add(
                SafetyEvent(
                    id=_id(f"evento-{persona}-{n}"),
                    user_id=uid,
                    session_id=sesion_id,
                    event_type=tipo,
                    payload={"severity": 3 + i % 3, "keywords": [f"clave-{persona.lower()}"], "filter": "pre"},
                    status=estado,
                    created_at=cuando,
                )
            )
    await db.commit()


async def borrar_a_los_no_elegibles(db: AsyncSession) -> None:
    """Quita a N, B y R con todos sus datos, eventos y reportes incluidos, y confirma.

    Sus eventos y reportes se borran a mano: al borrar la cuenta, los eventos se
    quedarían sin persona (D-14) y seguirían contando en las cifras operativas.
    """
    ids = [id_de(p) for p in NO_ELEGIBLES]
    await db.execute(delete(SafetyEvent).where(SafetyEvent.user_id.in_(ids)))
    await db.execute(delete(MessageReport).where(MessageReport.reporter_id.in_(ids)))
    await db.execute(delete(User).where(User.id.in_(ids)))
    await db.commit()


def con_reloj_fijo(asignar: Callable[[Any, str, Any], None]) -> None:
    """Fija el reloj de las métricas en `AHORA`. `asignar` es `monkeypatch.setattr` o `setattr`."""
    # El reloj de las métricas vive en `metricas/fechas.py` desde el 2026-11-03 (`archivos-grandes`).
    from app.services.admin.metricas import fechas

    asignar(fechas, "_utc_now", lambda: AHORA)
    asignar(fechas, "_bogota_today", lambda: HOY)


# ---------------------------------------------------------------------------
# Lo que se calcula sobre la siembra
# ---------------------------------------------------------------------------

# Las superficies de investigación, y con qué grupos se admiten.
SUPERFICIES_DE_INVESTIGACION = ("uso", "bienestar", "tecnicas", "resumen", "csv-uso", "csv-tecnicas")
GRUPOS = (None, GRUPO)

# Del Resumen, las series de la tesis (filtradas); el resto son cifras de lo que pasa ahora.
CLAVES_DE_INVESTIGACION_DEL_RESUMEN = (
    "rating_avg_30d",
    "rating_count_30d",
    "sessions_per_day_30d",
    "latency_per_day_30d",
)


async def _filas_del_csv(servicio: Any, pestana: str, cohort: str | None) -> list[list[str]]:
    return [fila async for fila in servicio.export_csv(pestana, None, None, cohort=cohort)]


async def superficie(db: AsyncSession, nombre: str, cohort: str | None) -> Any:
    """Una superficie de investigación, con el reloj y la clave ya fijados por quien llama."""
    from app.services.admin.metrics_service import AdminMetricsService

    servicio = AdminMetricsService(db)
    if nombre == "uso":
        return await servicio.metrics_usage(None, None, cohort=cohort)
    if nombre == "bienestar":
        return await servicio.metrics_wellbeing(None, None, cohort=cohort)
    if nombre == "tecnicas":
        return await servicio.metrics_technical(None, None, cohort=cohort)
    if nombre == "resumen":
        cifras = await servicio.dashboard_kpis(cohort=cohort)
        return {clave: cifras[clave] for clave in CLAVES_DE_INVESTIGACION_DEL_RESUMEN}
    if nombre == "csv-uso":
        return await _filas_del_csv(servicio, "usage", cohort)
    if nombre == "csv-tecnicas":
        return await _filas_del_csv(servicio, "technical", cohort)
    raise ValueError(nombre)


async def cifras_operativas(db: AsyncSession) -> dict[str, Any]:
    """El Resumen sin grupo (sin sus series de la tesis), la pestaña Seguridad y su CSV: cuentan a todos."""
    from app.services.admin.metrics_service import AdminMetricsService

    servicio = AdminMetricsService(db)
    resumen = await servicio.dashboard_kpis()
    return {
        "resumen": {k: v for k, v in resumen.items() if k not in CLAVES_DE_INVESTIGACION_DEL_RESUMEN},
        "seguridad": await servicio.metrics_safety(None, None),
        "csv-seguridad": await _filas_del_csv(servicio, "safety", None),
    }


async def volcado(db: AsyncSession) -> dict[str, Any]:
    """Todo lo que Métricas calcula sobre la siembra: cada superficie con y sin grupo, y lo operativo."""
    from app.services.admin.metrics_service import AdminMetricsService

    datos: dict[str, Any] = {}
    for nombre in SUPERFICIES_DE_INVESTIGACION:
        for cohort in GRUPOS:
            datos[f"{nombre}|{cohort or 'sin grupo'}"] = await superficie(db, nombre, cohort)
    datos["operativas"] = await cifras_operativas(db)
    # El Resumen entero con grupo: las cifras de seguridad llegan nulas a propósito (R2-1).
    datos[f"resumen-completo|{GRUPO}"] = await AdminMetricsService(db).dashboard_kpis(cohort=GRUPO)
    return datos
