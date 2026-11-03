import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.config import settings
from app.core.database import get_db
from app.models.user import User
from app.repositories.consent_repository import ConsentRepository
from app.repositories.consent_version_repository import ConsentVersionRepository
from app.repositories.user_repository import UserRepository
from app.schemas.vocabularios import ROLES_DEL_PERSONAL
from app.services.consent_service import ConsentService

bearer_scheme = HTTPBearer(auto_error=False)

JWT_ALGORITHM = "HS256"


async def _authenticate(credentials: HTTPAuthorizationCredentials | None, db) -> tuple[User, dict]:
    """Valida el token de la petición y devuelve la cuenta y el payload. Una sola lectura.

    Es el único sitio que decodifica el token y decide si la sesión vale: lo
    usan `get_current_user` y `get_current_session`. Si cada una lo leyera por
    su lado, serían dos validaciones que pueden divergir el día que cambie
    cómo se valida (revisión del 2026-10-17; lo vigila
    `tests/test_sesiones_revocables.py::test_el_token_se_decodifica_una_sola_vez`).
    """
    if not credentials:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="No autenticado")

    try:
        payload = jwt.decode(credentials.credentials, settings.JWT_SECRET, algorithms=[JWT_ALGORITHM])
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token expirado")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token inválido")

    user_id = payload.get("sub")
    if not user_id:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token inválido")

    # Versión de sesión (SEG-07, migración 015): cambiar o restablecer la
    # contraseña la sube, y todo token firmado antes deja de valer. Un token
    # sin `ver` es de antes del despliegue y vale como 0, así que desplegar no
    # expulsa a nadie; tras el primer cambio de la cuenta, ya no vale. Solo un
    # entero es una versión: `True`, `1.0` o `"1"` se parecen a 1 en Python y
    # no los firma la aplicación. Se compara con la fila que se carga aquí
    # abajo, sin otra consulta.
    version = payload.get("ver", 0)
    if type(version) is not int:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token inválido")

    repo = UserRepository(db)
    user = await repo.get_by_id(uuid.UUID(user_id))

    if not user or user.deleted_at is not None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token inválido")

    # Antes que la cuenta deshabilitada: una sesión cerrada por un cambio de
    # contraseña ya no es de nadie, y se contesta como tal.
    if version != user.token_version:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token inválido")

    # Cuentas deshabilitadas via panel admin (disabled_at != NULL) NO
    # deben poder consumir endpoints autenticados — sus tokens viejos
    # sobreviven hasta expirar (deshabilitar no sube la versión de sesión:
    # este corte ya actúa en cada petición), así que el gate va aquí en el
    # middleware. Antes solo se chequeaba en login,
    # dejando ventana para que un disabled siguiera consumiendo recursos
    # (incluyendo /llm/health que despierta Modal y cuesta dinero).
    if user.disabled_at is not None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Cuenta deshabilitada",
        )

    return user, payload


async def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db=Depends(get_db),
) -> User:
    user, _ = await _authenticate(credentials, db)
    return user


@dataclass(frozen=True)
class CurrentSession:
    """La cuenta de la petición y cuándo vence el token con que llegó."""

    user: User
    expires_at: datetime | None


async def get_current_session(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db=Depends(get_db),
) -> CurrentSession:
    """Hermana de `get_current_user` para quien necesita además el vencimiento.

    La usa `PUT /auth/change-password`: el token nuevo que devuelve vence
    cuando vencía el anterior, ni antes ni después (D4 de
    `openspec/changes/archive/2026-11-02-sesion-y-cabeceras`). `get_current_user` no cambia de
    firma, porque la usan decenas de rutas. Las dos pasan por `_authenticate`:
    las mismas comprobaciones —firma, vigencia, cuenta, versión, deshabilitada—
    y una sola lectura del token, de la que sale también el vencimiento.
    """
    user, payload = await _authenticate(credentials, db)
    exp = payload.get("exp")
    return CurrentSession(user=user, expires_at=None if exp is None else datetime.fromtimestamp(int(exp), UTC))


def require_role(role: str) -> Callable:
    async def role_dependency(current_user: User = Depends(get_current_user)) -> User:
        if current_user.role != role:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Acceso denegado")
        return current_user

    return role_dependency


ADMIN_ROLE = "admin"
# El rol de revisión clínica (D-29), el único que ve la identidad del estudiante
# detrás de un evento.
REVIEWER_ROLE = "clinical_reviewer"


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


# Nombra sus dos roles a propósito, en vez de leer `ROLES_DEL_PERSONAL`: es una lista
# de acceso a la cola de crisis y a la ficha del estudiante, y un rol de personal nuevo
# no debería entrar ahí sin que alguien lo decida (D-29). Si se añade uno,
# `tests/test_vocabulario_de_roles.py` falla hasta decidirlo.
require_admin_or_reviewer = require_roles(ADMIN_ROLE, REVIEWER_ROLE)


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
    if current_user.role in ROLES_DEL_PERSONAL:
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
