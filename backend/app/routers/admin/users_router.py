"""Admin Users router — Capability 2 (admin-users).

Endpoints:
- GET    /api/v1/admin/users
- GET    /api/v1/admin/users/cohorts
- GET    /api/v1/admin/users/{user_id}
- PATCH  /api/v1/admin/users/{user_id}/disable
- PATCH  /api/v1/admin/users/{user_id}/enable
- PATCH  /api/v1/admin/users/{user_id}/role
- PATCH  /api/v1/admin/users/{user_id}/cohort
- PATCH  /api/v1/admin/users/{user_id}/email
- POST   /api/v1/admin/users/clinical-reviewers

Todos requieren rol admin (`require_admin`), con una excepción:
`GET /{user_id}` acepta además `clinical_reviewer`, porque es la ficha a la
que llega desde un evento de seguridad para saber a quién tiene enfrente.

Cada cambio de rol se le avisa por correo a la cuenta afectada, y solo a ella
(decisión 17c del PO, cambio `alcances-del-admin`): conceder o retirar el rol
clínico, y el alta de revisión clínica. Los avisos salen después del commit.
"""

from __future__ import annotations

import logging
import uuid
from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.middleware.auth import require_admin, require_admin_or_reviewer
from app.models.user import User
from app.schemas.admin import (
    BulkCohortRequest,
    BulkCohortResponse,
    BulkUserActionRequest,
    BulkUserActionResponse,
    ChangeUserEmailRequest,
    ChangeUserRoleRequest,
    CreateClinicalReviewerRequest,
    CreateClinicalReviewerResponse,
    DisableUserRequest,
    PaginatedResponse,
    SetCohortRequest,
    UserAdminDetail,
    UserAdminListItem,
)
from app.services.admin.users_service import HORAS_DEL_ENLACE_DE_ALTA, AdminUsersService
from app.services.auth_service import enlace_de_contrasena
from app.services.email_service import EmailService
from app.services.email_templates import (
    alta_de_revision_clinica,
    aviso_de_cambio_de_correo,
    aviso_de_cambio_de_rol,
)

router = APIRouter(prefix="/admin/users", tags=["admin"])
log = logging.getLogger(__name__)


async def _avisar(para: str, correo: tuple[str, str, str], que: str) -> bool:
    """Manda un aviso y deja el resultado en el log. Nunca levanta.

    Siempre después del commit y fuera de la transacción: una llamada de red
    la alargaría, y un rebote no puede deshacer un cambio ya validado.
    `EmailService.send` devuelve el id o None; aquí solo se registra.
    """
    asunto, html, texto = correo
    enviado = await EmailService().send(to=para, subject=asunto, html=html, text=texto)
    log.info("%s: %s", que, "enviado" if enviado else "no enviado")
    return bool(enviado)


def _client_ip(request: Request) -> str | None:
    if request.client is None:
        return None
    return request.client.host


@router.get("", response_model=PaginatedResponse[UserAdminListItem])
async def list_admin_users(
    q: str | None = Query(default=None),
    status_filter: Literal["active", "disabled"] | None = Query(default=None, alias="status"),
    consent_status: Literal["ok", "no_consent", "revoked", "new_version_required"]
    | None = Query(default=None),
    created_from: date | None = Query(default=None),
    created_to: date | None = Query(default=None),
    cohort: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> PaginatedResponse[UserAdminListItem]:
    service = AdminUsersService(db)
    items, total = await service.list_users(
        q=q,
        status=status_filter,
        consent_status=consent_status,
        created_from=created_from,
        created_to=created_to,
        cohort=cohort,
        page=page,
        page_size=page_size,
    )
    return PaginatedResponse[UserAdminListItem](
        items=items,
        total=total,
        page=page,
        page_size=page_size,
    )


@router.get("/cohorts", response_model=list[str])
async def list_distinct_cohorts(
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> list[str]:
    """Return the distinct non-null cohort values currently assigned to users.

    Backs the admin Métricas page cohort filter, which used to be a free-text
    input and is now a select. Declared BEFORE `/{user_id}` so FastAPI's
    path-resolution order matches the literal segment first instead of
    treating "cohorts" as a uuid (which would 422).
    """
    stmt = (
        select(User.cohort)
        .where(User.cohort.is_not(None))
        .distinct()
        .order_by(User.cohort)
    )
    result = await db.execute(stmt)
    return [c for (c,) in result.all() if c]


@router.post("/bulk-action", response_model=BulkUserActionResponse)
async def bulk_user_action(
    body: BulkUserActionRequest,
    request: Request,
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> BulkUserActionResponse:
    """Apply disable/enable/delete to a batch of users atomically.

    Declared BEFORE the `/{user_id}` parameterized routes so FastAPI matches
    the literal `bulk-action` segment first (same pattern as `/cohort/bulk`).
    Per-action invariants (admin protection, must-disable-before-delete)
    are enforced in :class:`AdminUsersService.bulk_action` and surfaced
    back through the structured skip lists in
    :class:`BulkUserActionResponse`.
    """
    service = AdminUsersService(db)
    result = await service.bulk_action(
        user_ids=body.user_ids,
        action=body.action,
        reason=body.reason,
        admin_id=current_user.id,
        ip=_client_ip(request),
    )
    return BulkUserActionResponse(**result)


@router.get("/{user_id}", response_model=UserAdminDetail)
async def get_admin_user_detail(
    user_id: uuid.UUID,
    request: Request,
    current_user: User = Depends(require_admin_or_reviewer),
    db: AsyncSession = Depends(get_db),
) -> UserAdminDetail:
    """Full user card. Abierta al revisor clínico además del admin.

    Es el destino del enlace que sale de un evento de seguridad: sin esta
    ficha, el revisor ve «ideación suicida, severidad 5» y no puede llegar
    a la persona. Para ese rol la respuesta incluye `email` sin enmascarar;
    para el administrador técnico sigue llegando solo `email_masked`. El
    servicio deja la lectura en `audit_logs` con el rol real de quien
    consulta.
    """
    service = AdminUsersService(db)
    detail = await service.get_user_detail(
        user_id=user_id,
        admin_id=current_user.id,
        actor_role=current_user.role,
        ip=_client_ip(request),
    )
    if detail is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Usuario no encontrado"
        )
    return detail


@router.delete("/{user_id}", status_code=status.HTTP_200_OK)
async def delete_admin_user(
    user_id: uuid.UUID,
    request: Request,
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Hard-delete a previously disabled user.

    Gated on `disabled_at IS NOT NULL` (409 USER_NOT_DISABLED): the admin UI
    surfaces a two-step "Deshabilitar -> Eliminar" flow and this endpoint
    refuses to short-circuit it. Admin accounts are protected (403).
    """
    service = AdminUsersService(db)
    try:
        await service.delete_user(
            user_id=user_id,
            admin_id=current_user.id,
            ip=_client_ip(request),
        )
    except ValueError as e:
        msg = str(e)
        if msg == "USER_NOT_FOUND":
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Usuario no encontrado"
            )
        if msg == "CANNOT_DELETE_ADMIN":
            # El código conserva el nombre por compatibilidad, pero desde
            # fase 3 cubre también al revisor clínico (ver `_STAFF_ROLES`).
            # El texto que ve la persona sí nombra la categoría real: decir
            # "administrador" al intentar borrar una cuenta de bienestar
            # haría pensar que el sistema se equivocó de cuenta.
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="No se puede eliminar una cuenta de personal",
            )
        if msg == "USER_NOT_DISABLED":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="El usuario debe estar deshabilitado antes de eliminarlo",
            )
        raise

    return {"status": "deleted", "user_id": str(user_id)}


@router.patch("/{user_id}/disable")
async def disable_admin_user(
    user_id: uuid.UUID,
    body: DisableUserRequest,
    request: Request,
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    service = AdminUsersService(db)
    try:
        await service.disable_user(
            user_id=user_id,
            reason=body.reason,
            admin_id=current_user.id,
            ip=_client_ip(request),
        )
    except ValueError as e:
        msg = str(e)
        if msg == "USER_NOT_FOUND":
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Usuario no encontrado"
            )
        if msg == "CANNOT_DISABLE_ADMIN":
            # Ver la nota equivalente en el endpoint de eliminación.
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="No se puede deshabilitar una cuenta de personal",
            )
        if msg == "ALREADY_DISABLED":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="El usuario ya está deshabilitado",
            )
        raise

    return {"status": "disabled", "user_id": str(user_id)}


@router.patch("/{user_id}/enable")
async def enable_admin_user(
    user_id: uuid.UUID,
    request: Request,
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Re-enable a previously disabled user. Reverses /disable."""
    service = AdminUsersService(db)
    try:
        await service.enable_user(
            user_id=user_id,
            admin_id=current_user.id,
            ip=_client_ip(request),
        )
    except ValueError as e:
        msg = str(e)
        if msg == "USER_NOT_FOUND":
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Usuario no encontrado"
            )
        if msg == "ALREADY_ENABLED":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="El usuario ya está activo",
            )
        raise

    return {"status": "enabled", "user_id": str(user_id)}


@router.patch("/{user_id}/role", response_model=UserAdminDetail)
async def change_admin_user_role(
    user_id: uuid.UUID,
    body: ChangeUserRoleRequest,
    request: Request,
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> UserAdminDetail:
    """Grant or revoke `clinical_reviewer`. Admin-only (fase 3).

    Reparte el único privilegio que deja ver la identidad de un estudiante
    en crisis, así que lo concede el administrador y nunca el propio
    revisor. `reason` es obligatorio (min. 10 caracteres, validado en el
    esquema) y queda en la bitácora junto al rol anterior.

    Devuelve la ficha completa ya actualizada para que el panel lateral de
    `/admin/users` se refresque en sitio sin una segunda petición.

    Después del commit le avisa por correo a la cuenta, y solo a ella, sin el
    motivo (decisión 17c del PO).
    """
    service = AdminUsersService(db)
    try:
        user = await service.change_user_role(
            user_id=user_id,
            new_role=body.role,
            reason=body.reason,
            admin_id=current_user.id,
            ip=_client_ip(request),
        )
    except ValueError as e:
        msg = str(e)
        if msg == "USER_NOT_FOUND":
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Usuario no encontrado"
            )
        if msg == "CANNOT_CHANGE_OWN_ROLE":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="No puedes cambiar tu propio rol",
            )
        if msg == "CANNOT_CHANGE_ADMIN_ROLE":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="No se puede cambiar el rol de un administrador",
            )
        if msg == "USER_DISABLED":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="No se puede cambiar el rol de una cuenta deshabilitada",
            )
        if msg == "ROLE_UNCHANGED":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="El usuario ya tiene ese rol",
            )
        raise

    await _avisar(
        user.email,
        aviso_de_cambio_de_rol(
            nombre=user.display_name,
            cambio="revision_concedida" if body.role == "clinical_reviewer" else "revision_retirada",
        ),
        que=f"aviso de cambio de rol para usuario {user_id}",
    )

    # Reutiliza `get_user_detail` en lugar de armar la ficha a mano: una
    # sola definición de lo que es la ficha de un usuario. Escribe su propia
    # fila `view_user` en la bitácora, lo cual es honesto — el administrador
    # acaba de ver la ficha — aunque sume una fila al cambiar un rol.
    detail = await service.get_user_detail(
        user_id=user_id,
        admin_id=current_user.id,
        actor_role=current_user.role,
        ip=_client_ip(request),
    )
    if detail is None:
        # Inalcanzable en la práctica: `change_user_role` ya validó que
        # existe y acaba de hacer commit. Se trata igual que un 404 en vez
        # de devolver `null` contra un `response_model` que no lo admite.
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Usuario no encontrado"
        )
    return detail


@router.post(
    "/clinical-reviewers",
    response_model=CreateClinicalReviewerResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_clinical_reviewer(
    body: CreateClinicalReviewerRequest,
    request: Request,
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> CreateClinicalReviewerResponse:
    """Da de alta una cuenta de revisión clínica. Admin-only (decisión 36, 2026-10-17).

    El registro solo admite el dominio institucional de los estudiantes, y el
    correo de la persona de Bienestar puede ser de otro. La cuenta nace con el
    rol y sin una contraseña que nadie conozca, y a la persona le llega un
    enlace para elegir la suya. Ver `AdminUsersService.create_clinical_reviewer`.

    No devuelve la ficha: el panel la abre con `?user=<id>`, y esa lectura deja
    su propio `view_user`. Sí dice si salió el correo, porque sin él la persona
    tiene que usar «¿Olvidaste tu contraseña?».
    """
    service = AdminUsersService(db)
    try:
        user, crudo = await service.create_clinical_reviewer(
            email=body.email,
            display_name=body.display_name,
            reason=body.reason,
            admin_id=current_user.id,
            ip=_client_ip(request),
        )
    except ValueError as e:
        if str(e) == "EMAIL_ALREADY_EXISTS":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Ya hay una cuenta con ese correo. Si es la persona de Bienestar, dale el rol desde su ficha.",
            )
        raise

    enviado = await _avisar(
        user.email,
        alta_de_revision_clinica(
            nombre=user.display_name,
            enlace=enlace_de_contrasena(crudo),
            caduca_en_horas=HORAS_DEL_ENLACE_DE_ALTA,
        ),
        que=f"alta de revisión clínica para usuario {user.id}",
    )
    return CreateClinicalReviewerResponse(id=user.id, invitation_sent=enviado)


@router.patch("/{user_id}/email", response_model=UserAdminDetail)
async def change_admin_user_email(
    user_id: uuid.UUID,
    body: ChangeUserEmailRequest,
    request: Request,
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> UserAdminDetail:
    """Corrige el correo de una cuenta. Admin-only (2026-09-19).

    Existe para que esto deje de hacerse con SQL a mano. Hasta hoy cada
    corrección era una sentencia escrita para la ocasión: sin validación,
    sin comprobar duplicados y sin más rastro que el que se añadiera
    aparte.

    `reason` es obligatorio (min. 10 caracteres) y queda en la bitácora
    junto a los dos correos **enmascarados**: `audit_logs` sobrevive al
    borrado de la cuenta, así que ahí no se guarda una dirección legible.
    """
    service = AdminUsersService(db)
    try:
        _, anterior = await service.change_user_email(
            user_id=user_id,
            nuevo_email=body.email,
            reason=body.reason,
            admin_id=current_user.id,
            ip=_client_ip(request),
        )
    except ValueError as e:
        msg = str(e)
        if msg == "USER_NOT_FOUND":
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Usuario no encontrado"
            )
        if msg == "CANNOT_CHANGE_EMAIL_ON_STAFF":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="No se puede cambiar el correo de una cuenta de personal",
            )
        if msg == "EMAIL_UNCHANGED":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="La cuenta ya usa ese correo",
            )
        if msg == "EMAIL_ALREADY_EXISTS":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Ese correo ya pertenece a otra cuenta",
            )
        raise

    # Los avisos van DESPUÉS del commit y por separado, nunca dentro de la
    # transacción: un rebote del buzón antiguo —que es lo normal, porque el
    # motivo habitual del cambio es que ya no funciona— no puede tumbar un
    # cambio ya validado.
    for destinatario, para in ((body.email, "nuevo"), (anterior, "anterior")):
        await _avisar(
            destinatario,
            aviso_de_cambio_de_correo(
                nombre=None,
                correo_nuevo=body.email,
                correo_anterior=anterior,
                para=para,
            ),
            que=f"aviso de cambio de correo ({para}) para usuario {user_id}",
        )

    detail = await service.get_user_detail(
        user_id=user_id,
        admin_id=current_user.id,
        actor_role=current_user.role,
        ip=_client_ip(request),
    )
    if detail is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Usuario no encontrado"
        )
    return detail


@router.patch("/cohort/bulk", response_model=BulkCohortResponse)
async def bulk_set_cohort(
    body: BulkCohortRequest,
    request: Request,
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> BulkCohortResponse:
    """Assign or clear the same cohort for multiple users in one transaction.

    Declared BEFORE `/{user_id}/cohort` so the literal `/cohort/bulk` path
    resolves first instead of being parsed as `user_id='cohort'`. Backs the
    multi-select bulk-action bar in /admin/users.
    """
    service = AdminUsersService(db)
    result = await service.set_cohort_bulk(
        user_ids=body.user_ids,
        cohort=body.cohort,
        admin_id=current_user.id,
        ip=_client_ip(request),
    )
    return BulkCohortResponse(**result)


@router.patch("/{user_id}/cohort")
async def set_user_cohort(
    user_id: uuid.UUID,
    body: SetCohortRequest,
    request: Request,
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Assign or clear a user's research cohort. Admin-only (Fase 8.1)."""
    service = AdminUsersService(db)
    try:
        user = await service.set_cohort(
            user_id=user_id,
            cohort=body.cohort,
            admin_id=current_user.id,
            ip=_client_ip(request),
        )
    except ValueError as e:
        if str(e) == "USER_NOT_FOUND":
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Usuario no encontrado"
            )
        if str(e) == "CANNOT_SET_COHORT_ON_STAFF":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="No se puede asignar un grupo a una cuenta de personal",
            )
        raise

    return {"id": str(user.id), "cohort": user.cohort}
