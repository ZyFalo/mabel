import uuid
from collections.abc import Callable

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.config import settings
from app.core.database import get_db
from app.models.user import User
from app.repositories.consent_repository import ConsentRepository
from app.repositories.consent_version_repository import ConsentVersionRepository
from app.repositories.user_repository import UserRepository
from app.services.consent_service import ConsentService

bearer_scheme = HTTPBearer(auto_error=False)

JWT_ALGORITHM = "HS256"


async def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db=Depends(get_db),
) -> User:
    if not credentials:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="No autenticado")

    try:
        payload = jwt.decode(credentials.credentials, settings.JWT_SECRET, algorithms=[JWT_ALGORITHM])
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token expirado")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token invalido")

    user_id = payload.get("sub")
    if not user_id:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token invalido")

    repo = UserRepository(db)
    user = await repo.get_by_id(uuid.UUID(user_id))

    if not user or user.deleted_at is not None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token invalido")

    # Cuentas deshabilitadas via panel admin (disabled_at != NULL) NO
    # deben poder consumir endpoints autenticados — sus tokens viejos
    # sobreviven hasta expirar (no hay revocación en MVP), así que el
    # gate va aquí en el middleware. Antes solo se chequeaba en login,
    # dejando ventana para que un disabled siguiera consumiendo recursos
    # (incluyendo /llm/health que despierta Modal y cuesta dinero).
    if user.disabled_at is not None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Cuenta deshabilitada",
        )

    return user


def require_role(role: str) -> Callable:
    async def role_dependency(current_user: User = Depends(get_current_user)) -> User:
        if current_user.role != role:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Acceso denegado")
        return current_user

    return role_dependency


ADMIN_ROLE = "admin"


def is_admin(user: User) -> bool:
    """La definición de «administrador» de `require_admin`, para decidirlo
    fuera de una dependencia.

    A-9 (decisión del PO del 2026-09-26): `/llm/health` sigue abierta a los
    estudiantes, que la usan para despertar el modelo, así que no puede llevar
    `require_admin`; pero decide con esta misma definición si enseña el motor,
    en vez de comparar con una copia del literal. Si la guarda cambia, el
    filtro cambia con ella (`tests/test_llm_provider_hidden.py`).
    """
    return user.role == ADMIN_ROLE


require_admin = require_role(ADMIN_ROLE)


def require_roles(*roles: str) -> Callable:
    """Variante multi-rol de `require_role`.

    Existe aparte y no como generalización de `require_role` porque esa
    tiene decenas de puntos de llamada en los routers; tocarla para admitir
    varargs sería un refactor de superficie amplia a cambio de nada. Aquí el
    caso real es uno: endpoints que sirven tanto al administrador técnico
    como al revisor clínico, cada uno viendo una porción distinta de la
    misma respuesta (la identidad del estudiante solo la rellena el rol
    clínico — ver `SafetyEventStudent` en `schemas/admin.py`).
    """
    allowed = frozenset(roles)

    async def role_dependency(current_user: User = Depends(get_current_user)) -> User:
        if current_user.role not in allowed:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Acceso denegado")
        return current_user

    return role_dependency


require_admin_or_reviewer = require_roles("admin", "clinical_reviewer")


async def require_consent(
    current_user: User = Depends(get_current_user),
    db=Depends(get_db),
) -> User:
    # Las cuentas de personal (admin y revisor clínico) no pasan por el
    # flujo de consentimiento: ese consentimiento es el del estudiante que
    # entrega datos de salud mental, y el personal no entrega ninguno. El
    # caso que obliga a nombrar aquí al revisor es el de una cuenta de
    # estudiante promovida a revisor: conserva sus consentimientos viejos,
    # pero si su versión queda obsoleta o la revocó, sin esta línea quedaría
    # rebotada a /consent-required para siempre y sin manera de salir —
    # aceptar el consentimiento del estudiante ya no le corresponde.
    if current_user.role in ("admin", "clinical_reviewer"):
        return current_user

    consent_repo = ConsentRepository(db)
    version_repo = ConsentVersionRepository(db)
    # `db` is now required by ConsentService — passed even though this
    # middleware only reads (get_consent_status), so the type contract is
    # honored uniformly across callers.
    service = ConsentService(consent_repo, version_repo, db=db)

    status_response = await service.get_consent_status(current_user.id)

    if status_response.status != "ok":
        raise HTTPException(
            status_code=403,
            detail={
                "message": "Consentimiento requerido",
                "consent_status": status_response.status,
            },
        )

    return current_user
