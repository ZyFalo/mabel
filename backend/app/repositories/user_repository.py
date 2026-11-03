import uuid

from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.user import User


class UserRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def get_by_id(self, user_id: uuid.UUID) -> User | None:
        result = await self.db.execute(select(User).where(User.id == user_id))
        return result.scalar_one_or_none()

    async def get_by_email(self, email: str) -> User | None:
        result = await self.db.execute(select(User).where(User.email == email))
        return result.scalar_one_or_none()

    # Las búsquedas del panel (cambio `capas-y-transacciones`, decisión 6,
    # 2026-11-03). Hasta esa fecha se escribían a mano en `AdminUsersService` y
    # en dos routers del panel; las sentencias son las mismas que entonces.

    async def get_by_ids(self, user_ids: list[uuid.UUID]) -> list[User]:
        """Las cuentas de esos ids, las que existan, en el orden en que las dé la base."""
        result = await self.db.execute(select(User).where(User.id.in_(user_ids)))
        return list(result.scalars().all())

    async def get_by_email_excluding(self, email_lower: str, user_id: uuid.UUID) -> User | None:
        """Otra cuenta con ese correo (en minúsculas), sin contar `user_id`: el correo ya está ocupado.

        Con `first()` y no con `scalar_one_or_none()`: `users.email` es único pero
        sensible a mayúsculas, y lo guardado antes del validador que lo pone en
        minúsculas puede tener dos cuentas que solo difieren en ellas. Con dos,
        `scalar_one_or_none()` levantaba `MultipleResultsFound` y el panel
        respondía 500 en vez de `EMAIL_ALREADY_EXISTS` (hallazgo 1 de la revisión
        de `capas-y-transacciones`, 2026-11-03). Quien llama solo necesita saber
        si hay alguna, y `list_by_email_lower` dice lo mismo con todas.
        """
        result = await self.db.execute(select(User).where(func.lower(User.email) == email_lower, User.id != user_id))
        return result.scalars().first()

    async def list_by_email_lower(self, email_lower: str) -> list[User]:
        """Las cuentas con ese correo, sin distinguir mayúsculas: para dar de alta una que no lo repita.

        Una o varias: dos cuentas viejas que solo difieren en mayúsculas cuentan igual
        que una (`get_by_email_excluding` lo trata del mismo modo).
        """
        result = await self.db.execute(select(User).where(func.lower(User.email) == email_lower))
        return list(result.scalars().all())

    async def find_ids_by_email_fragment(self, texto: str) -> list[uuid.UUID]:
        """Los ids de las cuentas cuyo correo contiene ese texto, sin distinguir mayúsculas.

        El texto lo teclea el administrador y se busca tal cual: `%` y `_` son
        signos del correo y no comodines del `ILIKE` (con `%` el filtro «Actor» de
        la bitácora resolvía a todas las cuentas, y con `_` casaba cualquier letra).
        Se escapan con `\\`, y el propio `\\` también (hallazgo 5 de la revisión de
        código de `capas-y-transacciones`, 2026-11-03).
        """
        literal = texto.lower().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        result = await self.db.execute(select(User.id).where(User.email.ilike(f"%{literal}%", escape="\\")))
        return [row[0] for row in result.all()]

    async def get_emails_by_ids(self, user_ids: set[uuid.UUID]) -> dict[uuid.UUID, str]:
        """El correo de cada id, en una sola consulta (sin N+1)."""
        if not user_ids:
            return {}
        result = await self.db.execute(select(User.id, User.email).where(User.id.in_(user_ids)))
        return {row.id: row.email for row in result}

    async def list_distinct_cohorts(self) -> list[str]:
        """Los grupos asignados, sin repetir y en orden: los que ofrece el filtro de Métricas."""
        result = await self.db.execute(
            select(User.cohort).where(User.cohort.is_not(None)).distinct().order_by(User.cohort)
        )
        return [c for (c,) in result.all() if c]

    async def create(self, email: str, hashed_password: str, display_name: str) -> User:
        """Insert a new user. Does NOT commit (per D-12).

        The caller (`AuthService.register`) bundles this with the matching
        `audit_log_action(action='user_register')` and commits both
        atomically, so a failure in the audit write rolls back the user
        creation too.
        """
        user = User(email=email, hashed_password=hashed_password, display_name=display_name)
        self.db.add(user)
        await self.db.flush()
        await self.db.refresh(user)
        return user

    async def update_password(self, user_id: uuid.UUID, hashed_password: str) -> int | None:
        """Escribe el hash y sube la versión de sesión. Devuelve la versión nueva, o `None` sin cuenta.

        Es el único sitio que cambia la contraseña de una cuenta que ya existe
        (`tests/test_sesiones_revocables.py` lo vigila): cambiarla desde
        Ajustes, restablecerla con un enlace y el reinicio de `seed_admin`.
        Subir la versión cierra todas las sesiones abiertas (SEG-07,
        migración 015): el middleware rechaza el token que lleva otra.

        Un solo `UPDATE` que suma en la base, y no leer, sumar y escribir en
        Python: el `UPDATE` toma el cerrojo de la fila, así que dos cambios a
        la vez se ponen en cola y cada uno deja una versión distinta. Leyendo
        en Python, los dos leerían la misma y el token nuevo del que pierde la
        carrera seguiría valiendo (`tests/postgres/test_version_de_sesion_en_postgres.py`).

        NO commit aquí (D-12): quien llama emite el `audit_log_action` y hace
        el commit, para que el hash, la versión y la bitácora queden en la
        misma transacción. Una cuenta ya cargada en la sesión queda con el hash
        y la versión nuevos, sin otra consulta.
        """
        result = await self.db.execute(
            update(User)
            .where(User.id == user_id)
            .values(hashed_password=hashed_password, token_version=User.token_version + 1)
            .returning(User.token_version)
        )
        return result.scalar_one_or_none()

    async def delete(self, user_id: uuid.UUID) -> bool:
        """Borra la cuenta. Sin commit (D-12, desde el 2026-11-03).

        `AccountService.delete_account` confirma después, en la misma
        transacción que la fila `user_delete` y la limpieza de la bitácora.
        Hasta esa fecha confirmaba aquí, y el borrado de la propia cuenta solo
        era atómico por ese commit escondido (A-4 de `capas-y-transacciones`).
        """
        result = await self.db.execute(delete(User).where(User.id == user_id))
        return result.rowcount > 0
