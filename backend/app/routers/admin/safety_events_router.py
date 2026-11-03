"""Admin Safety Events router — Capability 3 (admin-reports-safety).

Endpoints:
- GET    /api/v1/admin/safety-events
- GET    /api/v1/admin/safety-events/pending-count
- PATCH  /api/v1/admin/safety-events/{event_id}
- GET    /api/v1/admin/safety-events/export.csv

Cola de triaje y ficha del evento: `admin` y `clinical_reviewer`.
Exportación a CSV: solo `admin`.
NEVER returns message content (D-03). La identidad del estudiante viaja
únicamente cuando quien consulta es `clinical_reviewer` (decisión del PO,
2026-09-13) y cada lectura queda en `audit_logs`.
"""

from __future__ import annotations

import csv
import io
import uuid
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.anonimizacion import exigir_clave
from app.core.database import get_db
from app.middleware.auth import require_admin, require_admin_or_reviewer
from app.models.user import User
from app.schemas.admin import (
    PaginatedResponse,
    PendingCountResponse,
    SafetyEventAdminItem,
    SafetyEventStatusUpdate,
)
from app.schemas.vocabularios import EstadoDeEvento
from app.services.admin.safety_events_service import AdminSafetyEventsService

router = APIRouter(prefix="/admin/safety-events", tags=["admin"])


def _client_ip(request: Request) -> str | None:
    if request.client is None:
        return None
    return request.client.host


def _reveals_identity(current_user: User) -> bool:
    """Only the clinical reviewer gets to see who the student is.

    El administrador técnico opera el sistema; no atiende a nadie. Darle la
    identidad "porque es admin" convertiría un privilegio clínico en un
    efecto secundario del acceso operativo, que es exactamente lo que el PO
    descartó al crear un rol aparte en vez de un flag sobre `admin`.
    """
    return current_user.role == "clinical_reviewer"


@router.get("", response_model=PaginatedResponse[SafetyEventAdminItem])
async def list_admin_safety_events(
    request: Request,
    event_type: str | None = Query(default=None),
    severity: int | None = Query(default=None, ge=1, le=5),
    status_filter: EstadoDeEvento | None = Query(default=None, alias="status"),
    from_: date | None = Query(default=None, alias="from"),
    to: date | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    current_user: User = Depends(require_admin_or_reviewer),
    db: AsyncSession = Depends(get_db),
) -> PaginatedResponse[SafetyEventAdminItem]:
    service = AdminSafetyEventsService(db)
    items, total = await service.list_events(
        event_type=event_type,
        severity=severity,
        status=status_filter,
        from_date=from_,
        to_date=to,
        page=page,
        page_size=page_size,
        reveal_identity=_reveals_identity(current_user),
        actor_id=current_user.id,
        actor_role=current_user.role,
        ip=_client_ip(request),
    )
    return PaginatedResponse[SafetyEventAdminItem](
        items=items,
        total=total,
        page=page,
        page_size=page_size,
    )


@router.get("/pending-count", response_model=PendingCountResponse)
async def safety_events_pending_count(
    current_user: User = Depends(require_admin_or_reviewer),
    db: AsyncSession = Depends(get_db),
) -> dict[str, int]:
    """Count events still in `active`, with no other filter.

    Alimenta el contador del menú lateral. Existe como endpoint propio
    porque el revisor clínico NO entra a `/admin/dashboard` — el panel de
    métricas es del administrador técnico — y sin esto se quedaría sin la
    única señal de que hay algo esperando. Declarado antes de la ruta con
    parámetro para que FastAPI resuelva primero el segmento literal y no
    intente leer "pending-count" como uuid (lo que daría 422).
    """
    service = AdminSafetyEventsService(db)
    return {"count": await service.count_pending()}


@router.get("/export.csv")
async def export_safety_events_csv(
    request: Request,
    event_type: str | None = Query(default=None),
    severity: int | None = Query(default=None, ge=1, le=5),
    status_filter: EstadoDeEvento | None = Query(default=None, alias="status"),
    from_: date | None = Query(default=None, alias="from"),
    to: date | None = Query(default=None),
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Export the anonymized CSV. Deliberately admin-only.

    No se abre al revisor clínico, y no por descuido: el CSV es el artefacto
    anonimizado para la tesis. Desde el 2026-10-13 no lleva ni un seudónimo de
    la persona, ni la hora del evento (cambio `eventos-sin-llaves`). A quien
    atiende a un estudiante no le sirve de nada — no puede contactar a nadie
    con él —, y la alternativa (un CSV con identidades reales) es justo el
    archivo que no quieres que salga del sistema: una vez descargado ya no hay
    control de acceso, ni bitácora, ni retención. La identidad se consulta en
    la ficha del evento, que sí deja rastro.
    """
    service = AdminSafetyEventsService(db)

    # Antes de abrir el flujo: sin clave, un 500 limpio en vez de un CSV que
    # se corta a media descarga bajo un HTTP 200. Ver `exigir_clave`.
    exigir_clave()

    async def row_generator():
        async for row in service.export_csv_rows(
            event_type=event_type,
            severity=severity,
            status=status_filter,
            from_date=from_,
            to_date=to,
            admin_id=current_user.id,
            ip=_client_ip(request),
        ):
            buf = io.StringIO()
            csv.writer(buf).writerow(row)
            yield buf.getvalue()

    return StreamingResponse(
        row_generator(),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="safety_events.csv"'},
    )


@router.patch("/{event_id}", response_model=SafetyEventAdminItem)
async def patch_admin_safety_event(
    event_id: uuid.UUID,
    body: SafetyEventStatusUpdate,
    request: Request,
    current_user: User = Depends(require_admin_or_reviewer),
    db: AsyncSession = Depends(get_db),
) -> SafetyEventAdminItem:
    service = AdminSafetyEventsService(db)
    try:
        return await service.update_event_status(
            event_id=event_id,
            new_status=body.status,
            notes=body.notes,
            admin_id=current_user.id,
            # El rol real, no "admin" fijo: una nota de bienestar y una nota
            # del administrador técnico no se leen igual.
            actor_role=current_user.role,
            reveal_identity=_reveals_identity(current_user),
            ip=_client_ip(request),
        )
    except ValueError as e:
        msg = str(e)
        if msg == "SAFETY_EVENT_NOT_FOUND":
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Evento de seguridad no encontrado",
            )
        if msg == "INVALID_TRANSITION":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Transición de estado inválida",
            )
        raise
