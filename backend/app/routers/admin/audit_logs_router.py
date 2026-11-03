"""Admin Audit Logs router — Capability 5 (admin-config-audit).

Endpoints:
- GET /api/v1/admin/logs
- GET /api/v1/admin/logs/export.csv

Append-only by design — no PATCH or DELETE.

Privacy/audit rules:
- Actor emails are masked to `{first_char}***@{domain}` (D-04) in the API.
- `details` y `target_id` pasan por `fila_para_el_administrador` (R-1,
  2026-09-22): sin a quién miró la revisión clínica y sin correos en claro.
- CSV anonymizes `actor_id` and `target_id` (D-08). Desde el 2026-09-21 con
  HMAC y clave del despliegue: el `sha256(value)[:16]` anterior era
  precalculable. Ver `app/core/anonimizacion.py`. Y desde el 2026-09-22 en
  su propio espacio (`BITACORA`) y con el destino de las fichas del revisor
  como «oculto», igual que el listado (R-1).
- The CSV export action is itself audited (`action="export_data"`,
  `details.resource="logs"`).
- `from` y `to` son días de Bogotá, en el listado y en el CSV
  (`app/core/fechas.py`). Hasta el 2026-10-17 se cortaban en UTC, a las
  19:00 de aquí.

Evolucion 007: `admin_id` filter renamed to `actor_id`; new optional
`actor_role` filter (`admin|student|system`) exposed so the panel can scope
to either admin activity or student-originated events.

Migration 014: `clinical_reviewer` joins that filter vocabulary. It is the
role whose trail matters most (`view_student_identity`), so leaving it out
of the Literal returned 422 on exactly the query that answers "who looked
up which student's identity".
"""

from __future__ import annotations

import csv
import io
import uuid
from datetime import UTC, date, datetime

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.anonimizacion import BITACORA, exigir_clave, seudonimo
from app.core.database import get_db
from app.core.enmascarado import mask_email
from app.core.fechas import fin_del_dia_en_bogota, inicio_del_dia_en_bogota
from app.middleware.auth import require_admin
from app.models.user import User
from app.repositories.audit_log_repository import LOTE_DE_EXPORTACION, AuditLogRepository
from app.schemas.admin import AuditLogItem, PaginatedResponse
from app.schemas.vocabularios import RolDeActor
from app.services.admin.bitacora_para_el_administrador import (
    destino_para_el_administrador,
    fila_para_el_administrador,
)
from app.services.audit_service import audit_log_action

router = APIRouter(prefix="/admin/logs", tags=["admin"])

# Cuántas cuentas, como mucho, guarda por nombre la fila que audita una
# exportación filtrada por «Actor». Por encima solo queda el número.
_CUENTAS_EN_EL_REGISTRO = 10

# Filter vocabulary — the `chk_audit_logs_actor_role` CHECK in
# models/audit_log.py, declared once in `schemas/vocabularios.py` (ARQ2-05) and
# compared with the CHECK by `tests/test_vocabularios.py`. A role that the DB
# accepts but this filter rejects is a role whose rows exist and cannot be
# queried from the panel.
ActorRole = RolDeActor


def _client_ip(request: Request) -> str | None:
    if request.client is None:
        return None
    return request.client.host


def _mask_email(email: str | None) -> str | None:
    """El correo del actor, enmascarado (D-04); `None` si no hay correo.

    La regla vive en `app/core/enmascarado.py`. Aquí solo se adapta el
    contrato: la pantalla pinta «—» cuando no hay correo, y `mask_email`
    devolvería `***@***`.
    """
    if not email or "@" not in email:
        return None
    return mask_email(email)


async def _resolve_actor_filter(db: AsyncSession, raw: str | None) -> list[uuid.UUID] | None:
    """Traducir lo que se teclea en «Actor» a una lista de ids.

    El campo del panel se anuncia como «admin@umb o uuid», pero hasta el
    2026-09-14 el parámetro estaba tipado `uuid.UUID`: teclear un correo —o
    la primera letra de uno— daba 422, y el frontend metía ese error (un
    array de objetos de Pydantic) en un nodo de texto de React, tumbando la
    aplicación entera a blanco. El campo prometía algo que el backend no
    sabía hacer.

    Ahora se acepta lo que la persona va a escribir de verdad: un correo o
    un fragmento. Quien tenga el UUID a mano (nadie en bienestar, pero sí
    quien depura) sigue pudiendo pegarlo.

    Devuelve `None` cuando no hay filtro, y una lista —posiblemente vacía—
    cuando sí lo hay. La lista vacía importa: significa «nadie encaja», y
    sin ella una búsqueda sin resultados devolvía la bitácora completa.
    """
    if raw is None or not raw.strip():
        return None
    value = raw.strip()
    try:
        return [uuid.UUID(value)]
    except ValueError:
        pass
    result = await db.execute(select(User.id).where(User.email.ilike(f"%{value.lower()}%")))
    return [row[0] for row in result.all()]


async def _resolve_actor_emails(db: AsyncSession, actor_ids: set[uuid.UUID]) -> dict[uuid.UUID, str]:
    """Batch lookup actor emails for masking (single query, no N+1)."""
    if not actor_ids:
        return {}
    result = await db.execute(select(User.id, User.email).where(User.id.in_(actor_ids)))
    return {row.id: row.email for row in result}


@router.get("", response_model=PaginatedResponse[AuditLogItem])
async def list_admin_logs(
    actor_id: str | None = Query(default=None),
    actor_role: ActorRole | None = Query(default=None),
    action: str | None = Query(default=None),
    from_: date | None = Query(default=None, alias="from"),
    to: date | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> PaginatedResponse[AuditLogItem]:
    repo = AuditLogRepository(db)
    items, total = await repo.list_with_filters(
        actor_ids=await _resolve_actor_filter(db, actor_id),
        actor_role=actor_role,
        action=action,
        # El día de Bogotá, el que se ve en la tabla (ver `app/core/fechas.py`).
        from_date=inicio_del_dia_en_bogota(from_),
        to_date=fin_del_dia_en_bogota(to),
        page=page,
        page_size=page_size,
    )

    # Batch-resolve actor emails for masking (single SELECT).
    actor_ids = {row.actor_id for row in items if row.actor_id is not None}
    email_map = await _resolve_actor_emails(db, actor_ids)

    out: list[AuditLogItem] = []
    for row in items:
        email = email_map.get(row.actor_id) if row.actor_id else None
        visible = fila_para_el_administrador(
            actor_role=row.actor_role,
            actor_id=row.actor_id,
            target_type=row.target_type,
            target_id=row.target_id,
            detail=row.detail,
        )
        out.append(
            AuditLogItem(
                id=row.id,
                actor_id=row.actor_id,
                actor_role=row.actor_role,
                actor_email_masked=_mask_email(email),
                action=row.action,
                target_type=row.target_type,
                target_id=str(visible.target_id) if visible.target_id else None,
                target_hidden=visible.target_hidden,
                details=visible.details,
                ip=row.ip_address,
                created_at=row.created_at,
            )
        )
    return PaginatedResponse[AuditLogItem](items=out, total=total, page=page, page_size=page_size)


@router.get("/export.csv")
async def export_admin_logs_csv(
    request: Request,
    actor_id: str | None = Query(default=None),
    actor_role: ActorRole | None = Query(default=None),
    action: str | None = Query(default=None),
    from_: date | None = Query(default=None, alias="from"),
    to: date | None = Query(default=None),
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    # Audit the export action BEFORE streaming so it persists even if the
    # client disconnects mid-stream.
    #
    # El filtro por actor se resuelve UNA vez, antes de empezar a emitir:
    # hacerlo dentro del bucle repetiría la consulta por cada página, y
    # peor, un cambio de datos a media exportación daría páginas con
    # criterios distintos.
    actor_filter = await _resolve_actor_filter(db, actor_id)

    # La clave, ANTES de escribir la fila de auditoría. Al revés quedaría
    # registrada una exportación que nunca llegó a producirse.
    exigir_clave()

    await audit_log_action(
        db,
        actor_id=current_user.id,
        actor_role="admin",
        action="export_data",
        target_type="audit_logs",
        target_id=None,
        details={
            "resource": "logs",
            "filters": {
                # Lo tecleado en «Actor» NO se guarda: casi siempre es un
                # correo, o un trozo de uno, y quedaba en claro en la bitácora
                # (R-1, 2026-09-22). Se guarda a cuántas cuentas resolvió
                # (`None` = sin filtro; `0` = no encajó nadie) y, si son pocas,
                # cuáles: con una letra encajan casi todas, y la lista entera
                # acabaría en una sola fila.
                "actor_count": len(actor_filter) if actor_filter is not None else None,
                "actor_ids": [str(i) for i in actor_filter]
                if actor_filter is not None and len(actor_filter) <= _CUENTAS_EN_EL_REGISTRO
                else None,
                "actor_role": actor_role,
                "action": action,
                "from": from_.isoformat() if from_ else None,
                "to": to.isoformat() if to else None,
            },
        },
        ip=_client_ip(request),
    )
    await db.commit()

    repo = AuditLogRepository(db)
    # El día de Bogotá, como el listado.
    from_dt = inicio_del_dia_en_bogota(from_)
    to_dt = fin_del_dia_en_bogota(to)
    # Un corte fijo al empezar (PER2-03): la bitácora sigue recibiendo filas
    # mientras se exporta, y con OFFSET cada fila nueva, que entra arriba en
    # orden DESC, desplazaba las páginas siguientes y repetía una fila en cada
    # frontera. Con el corte, lo que se escribe después de empezar no entra. Y
    # desde E-4 (cambio `rendimiento`) el recorrido es por clave, así que
    # ninguna fila se repite. Solo se escapa una transacción que empezó antes
    # del corte y confirma durante la exportación, si su clave ya quedó atrás.
    corte = datetime.now(UTC)
    to_dt = corte if to_dt is None else min(to_dt, corte)

    async def row_generator():
        # Header row.
        header_buf = io.StringIO()
        csv.writer(header_buf).writerow(
            [
                "id",
                "actor_id_hash",
                "actor_role",
                "action",
                "target_type",
                "target_id_hash",
                "created_at",
                "ip",
            ]
        )
        yield header_buf.getvalue()

        # Por clave y en lotes de `LOTE_DE_EXPORTACION` (E-4, cambio
        # `rendimiento`): cada lote parte de la clave `(created_at, id)` de la
        # última fila del anterior. Antes se pedían páginas de 100 con OFFSET y
        # un recuento por página (42 s con 100 000 filas; así, 2,6 s), y antes
        # de eso una sola, que entregaba los 100 registros más recientes y se
        # quedaba tan ancha, sin avisar, aunque hubiera miles: en una bitácora
        # que es la evidencia de cumplimiento del piloto, un archivo truncado
        # en silencio es peor que no tener archivo. Se sabe que no hay más
        # cuando un lote viene corto.
        siguiente = None
        while True:
            items = await repo.list_for_export_batch(
                actor_ids=actor_filter,
                actor_role=actor_role,
                action=action,
                from_date=from_dt,
                to_date=to_dt,
                after=siguiente,
                batch_size=LOTE_DE_EXPORTACION,
            )
            # La conexión se suelta ANTES de emitir el lote: la transacción que
            # abrió la lectura seguiría abierta mientras el navegador descarga,
            # y una descarga lenta tendría ocupada una conexión del pool (5 + 10)
            # todo ese rato. Las filas siguen legibles (`expire_on_commit=False`
            # en `core/database.py`).
            await db.commit()
            for row in items:
                # El mismo destino que ve el listado (R-1): la ficha que abre
                # la revisión clínica sale como «oculto». Y los seudónimos, en
                # el espacio propio de la bitácora: este CSV lleva el `id` en
                # claro, y cruzarlo con el listado da seudónimo ↔ UUID.
                destino, oculto = destino_para_el_administrador(
                    actor_role=row.actor_role,
                    actor_id=row.actor_id,
                    target_type=row.target_type,
                    target_id=row.target_id,
                )
                buf = io.StringIO()
                csv.writer(buf).writerow(
                    [
                        str(row.id),
                        seudonimo(row.actor_id, ambito=BITACORA),
                        row.actor_role,
                        row.action,
                        row.target_type or "",
                        "oculto" if oculto else seudonimo(destino, ambito=BITACORA),
                        row.created_at.isoformat(),
                        row.ip_address or "",
                    ]
                )
                yield buf.getvalue()
            if len(items) < LOTE_DE_EXPORTACION:
                break
            siguiente = (items[-1].created_at, items[-1].id)

    return StreamingResponse(
        row_generator(),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="audit_logs.csv"'},
    )
