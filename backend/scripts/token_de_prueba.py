"""Un token de sesión de personal para las pruebas end-to-end del panel.

Por qué existe
--------------
Las pruebas del estudiante entran por `POST /auth/login` con una cuenta de
pruebas cuya contraseña está escrita en el propio repositorio. Para el
personal eso obligaría a guardar en el código la contraseña de un
ADMINISTRADOR, y no se hace. En su lugar, este script firma un token con el
`JWT_SECRET` del entorno para la primera cuenta activa del rol pedido. Quien
puede ejecutarlo ya tiene ese secreto, así que no concede nada que no se
tuviera.

Usa `AuthService.create_jwt`, el mismo que emite los tokens del inicio de
sesión: si el formato del token cambia, estas pruebas lo siguen solas.

Solo en un entorno LOCAL, con dos comprobaciones:

- `DATABASE_URL` tiene que apuntar a esta máquina.
- `CANONICAL_HOST` tiene que estar vacío. Un entorno configurado para
  servir un dominio público es producción, aunque su base llegue por un
  túnel que escucha en `localhost`: la primera comprobación sola no lo
  distingue, y la revisión del 2026-09-22 lo señaló.

Es una red contra DESCUIDOS, no una frontera de seguridad: quien tiene el
`JWT_SECRET` de un entorno ya puede firmar cualquier token para él, con o
sin este script.

Uso:   python -m scripts.token_de_prueba admin|clinical_reviewer
Sale:  una línea JSON, {"token": "…"}

Lo llama `frontend/e2e/apoyo-panel.ts`.
"""

from __future__ import annotations

import asyncio
import json
import sys
from urllib.parse import urlsplit

from sqlalchemy import select

from app.core.config import settings
from app.core.database import async_session
from app.models.user import User
from app.services.auth_service import AuthService

ROLES = ("admin", "clinical_reviewer")
HOSTS_LOCALES = frozenset({"localhost", "127.0.0.1", "::1"})


def exigir_entorno_sin_dominio_publico(dominio: str) -> None:
    """Aborta si el entorno está configurado para servir un dominio público."""
    if dominio:
        raise SystemExit(
            f"token_de_prueba no trabaja en un entorno que sirve un dominio público (CANONICAL_HOST={dominio!r})."
        )


def exigir_base_local(url: str) -> None:
    """Aborta si la base no está en esta máquina."""
    host = urlsplit(url).hostname
    if host not in HOSTS_LOCALES:
        raise SystemExit(f"token_de_prueba solo trabaja contra una base local, y DATABASE_URL apunta a «{host}».")


async def _token_para(rol: str) -> str:
    async with async_session() as sesion:
        usuario = (
            await sesion.execute(
                select(User).where(User.role == rol, User.disabled_at.is_(None)).order_by(User.created_at).limit(1)
            )
        ).scalar_one_or_none()
    if usuario is None:
        raise SystemExit(f"No hay ninguna cuenta activa con rol «{rol}» en la base local.")
    # Con la versión de sesión de la cuenta (SEG-07): el middleware rechaza
    # cualquier otra, y la cuenta local pudo haber cambiado su contraseña.
    return AuthService.create_jwt(usuario.id, usuario.role, version=usuario.token_version)


def main(argv: list[str]) -> None:
    if len(argv) != 1 or argv[0] not in ROLES:
        raise SystemExit(f"Uso: python -m scripts.token_de_prueba {'|'.join(ROLES)}")
    exigir_base_local(settings.DATABASE_URL)
    exigir_entorno_sin_dominio_publico(settings.CANONICAL_HOST)
    print(json.dumps({"token": asyncio.run(_token_para(argv[0]))}))


if __name__ == "__main__":
    main(sys.argv[1:])
