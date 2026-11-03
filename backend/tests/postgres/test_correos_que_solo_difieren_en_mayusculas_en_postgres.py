"""Dos cuentas viejas cuyo correo solo difiere en mayúsculas no tumban el panel (hallazgo 1 de la revisión de ⑩).

`users.email` tiene `UNIQUE`, pero comparado tal cual: `Ana.Perez@…` y `ana.perez@…` son
dos filas válidas. El registro de hoy pone el correo en minúsculas, pero lo que ya había
en producción no pasó por ese validador. Cambiar el correo de una tercera cuenta a ese
valor buscaba «otra cuenta con ese correo» sin distinguir mayúsculas y pedía UNA fila:
con dos, SQLAlchemy levantaba `MultipleResultsFound` y el administrador recibía un 500 en
vez de `EMAIL_ALREADY_EXISTS`. Un doble no puede decir cuántas filas devuelve la base de
verdad; esto sí.
"""

from __future__ import annotations

import uuid

import pytest
from sqlalchemy import delete

from app.models.audit_log import AuditLog
from app.models.user import User
from app.repositories.user_repository import UserRepository
from app.services.admin.users_service import AdminUsersService

pytestmark = pytest.mark.postgres


@pytest.fixture
async def cuentas(fabrica):
    """Dos cuentas viejas con el mismo correo salvo por las mayúsculas, una tercera distinta y un administrador."""
    marca = uuid.uuid4().hex[:10]
    correo = f"prueba.{marca}@academia.umb.edu.co"
    ids = {nombre: uuid.uuid4() for nombre in ("con_mayusculas", "en_minusculas", "tercera", "admin")}
    async with fabrica() as db:
        db.add_all(
            [
                User(
                    id=ids["con_mayusculas"],
                    email=f"Prueba.{marca}@academia.umb.edu.co",
                    hashed_password="x",
                    display_name="Ana",
                    role="student",
                ),
                User(id=ids["en_minusculas"], email=correo, hashed_password="x", display_name="Ana", role="student"),
                User(
                    id=ids["tercera"],
                    email=f"otra.{marca}@academia.umb.edu.co",
                    hashed_password="x",
                    display_name="Otra",
                    role="student",
                ),
                User(
                    id=ids["admin"],
                    email=f"admin.{marca}@soymabel.com",
                    hashed_password="x",
                    display_name="Admin",
                    role="admin",
                ),
            ]
        )
        await db.commit()
    yield correo, ids
    async with fabrica() as db:
        await db.execute(delete(AuditLog).where(AuditLog.actor_id.in_(ids.values())))
        await db.execute(delete(User).where(User.id.in_(ids.values())))
        await db.commit()


async def test_el_correo_ocupado_por_dos_cuentas_no_revienta(fabrica, cuentas):
    correo, ids = cuentas
    async with fabrica() as db:
        repo = UserRepository(db)

        ocupada_por = await repo.get_by_email_excluding(correo, ids["tercera"])
        todas = await repo.list_by_email_lower(correo)

    assert ocupada_por is not None and ocupada_por.id in (ids["con_mayusculas"], ids["en_minusculas"])
    assert {u.id for u in todas} == {ids["con_mayusculas"], ids["en_minusculas"]}


async def test_cambiar_el_correo_a_uno_ocupado_dos_veces_dice_que_ya_existe(fabrica, cuentas):
    correo, ids = cuentas
    async with fabrica() as db:
        with pytest.raises(ValueError, match="EMAIL_ALREADY_EXISTS"):
            await AdminUsersService(db).change_user_email(
                ids["tercera"], correo, "prueba de correos repetidos", ids["admin"]
            )
