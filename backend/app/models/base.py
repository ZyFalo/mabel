import uuid

from sqlalchemy import text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class UUIDMixin:
    """La clave primaria UUID que pone la base (`gen_random_uuid()`), declarada una sola vez.

    La heredan los once modelos con clave UUID desde el 2026-11-03 (cambio
    `archivos-grandes`); hasta entonces cada uno la escribía a mano y este mixin no lo
    usaba nadie. `sort_order=-1` la deja la primera de las columnas, como estaba: sin
    él, SQLAlchemy pone las columnas de un mixin detrás de las de la clase. Quedan fuera
    `preferences` (su clave es `user_id`) y `system_config` (clave de texto).
    `tests/test_clave_primaria_uuid.py` fija la definición y el orden de las columnas.
    """

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
        sort_order=-1,
    )
