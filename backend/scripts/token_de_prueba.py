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

A dónde conecta DE VERDAD la URL (revisión de `ci-completo`, H1, 2026-11-02):
asyncpg toma `host`, `port` y `database` de la query string, y lo que traiga ahí
pisa lo que diga el resto de la URL. `…@localhost/mabel_test?database=mabel_ia`
parece una base local y desechable y conecta a `mabel_ia`; con `?host=<remoto>`,
a una base remota. Por eso las guardas no leen la URL con `urlsplit`: rechazan
cualquier URL con esos parámetros y, además, miran los argumentos que el dialecto
de SQLAlchemy le da a asyncpg (`destino_de_la_conexion`). La misma función la usa
la siembra de las e2e (`sembrar_e2e.py`).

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

from sqlalchemy import select
from sqlalchemy.engine import make_url

from app.core.config import _coerce_async_pg_url, settings
from app.core.database import async_session
from app.models.user import User
from app.schemas.vocabularios import ROLES_DEL_PERSONAL
from app.services.auth_service import AuthService

# Las cuentas de personal, las únicas para las que se firma un token sin contraseña.
ROLES = tuple(sorted(ROLES_DEL_PERSONAL))
HOSTS_LOCALES = frozenset({"localhost", "127.0.0.1", "::1"})
# Lo que, puesto en la query de la URL, cambia a dónde conecta asyncpg (`host`, `port`, `database` y
# `dsn`, que los trae todos) o lo que `libpq` entiende por lo mismo (`hostaddr`, `dbname`, `service`).
# Se compara sin distinguir mayúsculas. Una URL con cualquiera de ellos se rechaza entera.
PARAMETROS_QUE_CAMBIAN_EL_DESTINO = frozenset({"host", "hostaddr", "port", "database", "dbname", "service", "dsn"})


def exigir_entorno_sin_dominio_publico(dominio: str) -> None:
    """Aborta si el entorno está configurado para servir un dominio público."""
    if dominio:
        raise SystemExit(
            f"token_de_prueba no trabaja en un entorno que sirve un dominio público (CANONICAL_HOST={dominio!r})."
        )


def destino_de_la_conexion(url: str) -> tuple[list[str], str]:
    """Los hosts y la base a los que conectaría de verdad `DATABASE_URL`, no los que la URL aparenta.

    Dos filtros. El primero rechaza una URL con parámetros que cambian el destino (los de
    `PARAMETROS_QUE_CAMBIAN_EL_DESTINO`), aunque apunten al mismo sitio. El segundo pasa la URL por
    el dialecto de SQLAlchemy y lee lo que éste le entregaría a asyncpg: es ahí donde la query
    pisa al host y a la base de la URL. Nunca dice la URL (lleva la contraseña), solo los nombres.
    """
    analizada = make_url(_coerce_async_pg_url(url))
    pisados = sorted(c for c in analizada.query if c.lower() in PARAMETROS_QUE_CAMBIAN_EL_DESTINO)
    if pisados:
        raise SystemExit(
            f"DATABASE_URL trae parámetros que cambian a dónde se conecta ({', '.join(pisados)}) y pisan al host "
            "o a la base de la URL: quítalos y deja el host y la base en el propio camino de la URL."
        )
    _, argumentos = analizada.get_dialect()().create_connect_args(analizada)
    host = argumentos.get("host")
    crudos = host if isinstance(host, list) else [host]
    hosts = [h.strip() for crudo in crudos if crudo for h in str(crudo).split(",")]
    return hosts, str(argumentos.get("database") or "")


def exigir_base_local(url: str) -> None:
    """Aborta si la base no está en esta máquina (la que de verdad usará la conexión, no la que dice la URL)."""
    hosts, _ = destino_de_la_conexion(url)
    ajenos = [h for h in hosts if h not in HOSTS_LOCALES]
    if not hosts or ajenos:
        donde = ", ".join(ajenos) if ajenos else "ningún host (asyncpg tomaría PGHOST o el socket local)"
        raise SystemExit(f"token_de_prueba solo trabaja contra una base local, y DATABASE_URL apunta a «{donde}».")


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
