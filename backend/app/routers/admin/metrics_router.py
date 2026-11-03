"""Admin Metrics router — Capability 4 (admin-metrics).

Endpoints:
- GET /api/v1/admin/dashboard
- GET /api/v1/admin/metrics/usage
- GET /api/v1/admin/metrics/wellbeing
- GET /api/v1/admin/metrics/technical
- GET /api/v1/admin/metrics/safety
- GET /api/v1/admin/metrics/export.csv?tab=...

Bienestar no tiene CSV y su pestaña trae solo la Satisfacción: el panel no lee
el check-in (cambio `alcances-del-admin`, decisión 35 del PO). Ver el
docstring de `services/admin/metrics_service.py`.

No hay pestaña «Estudio» (ni `GET /admin/metrics/study` ni `tab=study` en el
CSV): los cuestionarios del estudio se hacen y se analizan fuera de la
aplicación (cambio `retiro-del-estudio`, decisión 63 del PO).

All endpoints require admin role (D-13). NEVER returns messages.content (D-03).
CSV exports anonymize id-like columns con HMAC y clave del despliegue (D-08;
antes SHA-256 a secas, que era precalculable) y emit an
`export_data` audit log (per spec).
"""

from __future__ import annotations

import csv
import io
from datetime import date
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.anonimizacion import exigir_clave
from app.core.database import get_db
from app.middleware.auth import require_admin
from app.models.user import User
from app.schemas.metricas import (
    MetricasDeBienestar,
    MetricasDeSeguridad,
    MetricasDeUso,
    MetricasTecnicas,
    ResumenDelPanel,
)
from app.services.admin.metrics_service import AdminMetricsService
from app.services.audit_service import audit_log_action

router = APIRouter(tags=["admin"])


def _client_ip(request: Request) -> str | None:
    if request.client is None:
        return None
    return request.client.host


# R2-1 (auditoría del 2026-09-24; decisión del PO del 2026-09-25). El grupo es
# texto libre que el administrador asigna de uno en uno: con un grupo de una
# persona, la pestaña Seguridad y su CSV decían qué expresiones de riesgo
# disparó ese estudiante y qué días. Se rechaza con un 400 en vez de ignorarlo:
# una URL guardada con el grupo recibiría datos globales creyendo que eran del
# grupo. El panel ya no lo envía; este mensaje lo verá, como mucho, una versión
# vieja en la caché del navegador o quien llame a la API a mano.
SAFETY_WITHOUT_COHORT_DETAIL = (
    "Seguridad no se filtra por grupo: con un grupo pequeño, sus cifras dirían qué "
    "estudiante tuvo cada evento. Recarga la página o pide los datos sin grupo."
)


def _reject_cohort_for_safety(cohort: str | None) -> None:
    if cohort is not None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=SAFETY_WITHOUT_COHORT_DETAIL)


def _cohort(cohort: str | None) -> str | None:
    """`?cohort=` vacío, o solo espacios, es «sin grupo», no el grupo "".

    FastAPI lo entrega como "" y no como None. Sin esto, Seguridad respondía
    400 sin que hubiera grupo, el Resumen ocultaba sus cifras de seguridad, y
    las demás pestañas filtraban por un grupo vacío que no tiene a nadie.
    """
    return cohort if cohort is not None and cohort.strip() else None


_COHORT_SAFETY_REJECTED = Query(
    default=None,
    description="No se admite: Seguridad no se filtra por grupo (R2-1). Si se envía, la respuesta es 400.",
    deprecated=True,
)
_SAFETY_400 = {400: {"description": "Se pidió con `cohort`: Seguridad no se filtra por grupo (R2-1)."}}


# El contrato de cada respuesta va en la ruta (T-2, `contratos-en-las-fronteras`): el
# servicio sigue devolviendo diccionarios, y los modelos de `schemas/metricas.py` los
# dejan pasar tal cual, en el mismo orden y con los mismos tipos. El Resumen es la única
# con una clave que puede faltar (`safety_hidden_for_cohort`, R2-1): por eso
# `response_model_exclude_unset`, y nunca `exclude_none`, que quitaría las cinco cifras
# de seguridad nulas que lleva con grupo.
@router.get("/admin/dashboard", response_model=ResumenDelPanel, response_model_exclude_unset=True)
async def get_dashboard(
    cohort: str | None = Query(
        default=None,
        description=(
            "Grupo. Con él, las cinco cifras de seguridad llegan nulas y `safety_hidden_for_cohort` es true (R2-1)."
        ),
    ),
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    service = AdminMetricsService(db)
    return await service.dashboard_kpis(cohort=_cohort(cohort))


@router.get("/admin/metrics/usage", response_model=MetricasDeUso)
async def get_metrics_usage(
    from_date: date | None = Query(default=None, alias="from"),
    to_date: date | None = Query(default=None, alias="to"),
    cohort: str | None = Query(default=None),
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    service = AdminMetricsService(db)
    return await service.metrics_usage(from_date, to_date, cohort=_cohort(cohort))


@router.get("/admin/metrics/wellbeing", response_model=MetricasDeBienestar)
async def get_metrics_wellbeing(
    from_date: date | None = Query(default=None, alias="from"),
    to_date: date | None = Query(default=None, alias="to"),
    cohort: str | None = Query(default=None),
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    service = AdminMetricsService(db)
    return await service.metrics_wellbeing(from_date, to_date, cohort=_cohort(cohort))


@router.get("/admin/metrics/technical", response_model=MetricasTecnicas)
async def get_metrics_technical(
    from_date: date | None = Query(default=None, alias="from"),
    to_date: date | None = Query(default=None, alias="to"),
    cohort: str | None = Query(default=None),
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    service = AdminMetricsService(db)
    return await service.metrics_technical(from_date, to_date, cohort=_cohort(cohort))


@router.get("/admin/metrics/safety", response_model=MetricasDeSeguridad, responses=_SAFETY_400)
async def get_metrics_safety(
    from_date: date | None = Query(default=None, alias="from"),
    to_date: date | None = Query(default=None, alias="to"),
    # Se declara para poder rechazarlo: si no, FastAPI lo ignoraría en silencio.
    cohort: str | None = _COHORT_SAFETY_REJECTED,
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    _reject_cohort_for_safety(_cohort(cohort))
    service = AdminMetricsService(db)
    return await service.metrics_safety(from_date, to_date)


@router.get("/admin/metrics/export.csv", responses=_SAFETY_400)
async def export_metrics_csv(
    request: Request,
    # Sin `wellbeing`: su CSV era una fila por check-in (`alcances-del-admin`). Sin
    # `study`: la pestaña «Estudio» se retiró (`retiro-del-estudio`). Las dos dan 422.
    tab: Literal["usage", "technical", "safety"] = Query(...),
    from_date: date | None = Query(default=None, alias="from"),
    to_date: date | None = Query(default=None, alias="to"),
    cohort: str | None = Query(default=None, description="Grupo. No se admite con `tab=safety` (400, R2-1)."),
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    service = AdminMetricsService(db)
    cohort = _cohort(cohort)

    # Seguridad no se exporta por grupo (R2-1). Antes de la clave y de la fila
    # `export_data`: no se exporta nada, así que no hay nada que registrar.
    if tab == "safety":
        _reject_cohort_for_safety(cohort)

    # La clave de seudonimización, ANTES de nada. Si falta, esto lanza y el
    # cliente recibe un 500 limpio. Comprobarlo dentro del generador —donde
    # está la llamada real— llegaría tarde: las cabeceras ya irían enviadas y
    # la fila de auditoría comprometida, así que el resultado sería un CSV
    # truncado con HTTP 200 y una bitácora diciendo que la exportación salió
    # bien. Un fichero a medias que parece bueno es peor que un error.
    exigir_clave()

    # Audit log BEFORE streaming (so it persists even if client disconnects mid-stream).
    await audit_log_action(
        db,
        actor_id=current_user.id,
        actor_role="admin",
        action="export_data",
        target_type="metrics",
        target_id=None,
        details={
            "tab": tab,
            "from": from_date.isoformat() if from_date else None,
            "to": to_date.isoformat() if to_date else None,
            "cohort": cohort,
        },
        ip=_client_ip(request),
    )
    await db.commit()

    async def row_generator():
        async for row in service.export_csv(tab=tab, from_date=from_date, to_date=to_date, cohort=cohort):
            buf = io.StringIO()
            csv.writer(buf).writerow(row)
            yield buf.getvalue()

    return StreamingResponse(
        row_generator(),
        media_type="text/csv",
        headers={
            "Content-Disposition": f'attachment; filename="metrics_{tab}.csv"',
        },
    )
