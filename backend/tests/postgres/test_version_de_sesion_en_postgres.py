"""Dos cambios de contraseña a la vez dejan versiones de sesión distintas, con filas de verdad.

Lo que la prueba sin base no puede ver (SEG-07, decisión D3 de
`openspec/changes/archive/2026-11-02-sesion-y-cabeceras`): que `UserRepository.update_password`
sube la versión en el mismo `UPDATE` que escribe el hash. Ese `UPDATE` toma el
cerrojo de la fila, así que el segundo cambio espera al primero y suma sobre la
versión que este dejó. Si la versión se leyera en Python y se escribiera
después, los dos cambios leerían la misma, escribirían la misma, y el token
nuevo del que pierde la carrera seguiría abriendo la sesión que el otro quiso
cerrar.
"""

from __future__ import annotations

import asyncio
import uuid
from datetime import UTC, datetime, timedelta

import jwt
import pytest
from fastapi import HTTPException
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy import delete, select, text

from app.core.config import settings
from app.middleware.auth import JWT_ALGORITHM, get_current_user
from app.models.user import User
from app.repositories.user_repository import UserRepository

pytestmark = pytest.mark.postgres

SECRETO = "secreto-de-la-version-de-sesion-de-mas-de-32-bytes"


def _credenciales(cuenta_id: uuid.UUID, version: int) -> HTTPAuthorizationCredentials:
    claims = {"sub": str(cuenta_id), "role": "student", "ver": version, "exp": datetime.now(UTC) + timedelta(hours=1)}
    return HTTPAuthorizationCredentials(
        scheme="Bearer", credentials=jwt.encode(claims, SECRETO, algorithm=JWT_ALGORITHM)
    )


async def _esperar_al_cerrojo(fabrica) -> None:
    """Hasta que una conexión de esta base espere un cerrojo: la segunda escritura.

    `pg_stat_activity` se fotografía una vez por transacción, así que cada
    vuelta cierra la suya para ver el estado del momento.
    """
    async with fabrica() as vigia:
        for _ in range(200):
            esperando = (
                await vigia.execute(
                    text(
                        "SELECT count(*) FROM pg_stat_activity "
                        "WHERE datname = current_database() AND wait_event_type = 'Lock'"
                    )
                )
            ).scalar_one()
            await vigia.rollback()
            if esperando:
                return
            await asyncio.sleep(0.025)
    pytest.fail("la segunda escritura no llegó a esperar el cerrojo de la fila")


async def test_dos_cambios_simultaneos_dejan_versiones_distintas(fabrica, monkeypatch):
    monkeypatch.setattr(settings, "JWT_SECRET", SECRETO)
    cuenta = User(
        id=uuid.uuid4(),
        email=f"prueba-{uuid.uuid4().hex[:10]}@academia.umb.edu.co",
        hashed_password="hash-inicial",
        role="student",
    )
    async with fabrica() as db:
        db.add(cuenta)
        await db.commit()

    try:
        async with fabrica() as primera, fabrica() as segunda:
            version_primera = await UserRepository(primera).update_password(cuenta.id, "hash-de-la-primera")
            # La primera tiene la fila sin confirmar: la segunda tiene que esperarla.
            tarea = asyncio.create_task(UserRepository(segunda).update_password(cuenta.id, "hash-de-la-segunda"))
            await _esperar_al_cerrojo(fabrica)
            assert not tarea.done(), "la segunda escritura no esperó a la primera"
            await primera.commit()
            version_segunda = await tarea
            await segunda.commit()

        async with fabrica() as db:
            final = (await db.execute(select(User.token_version).where(User.id == cuenta.id))).scalar_one()
            try:
                await get_current_user(credentials=_credenciales(cuenta.id, version_primera), db=db)
                rechazo_de_la_primera = None
            except HTTPException as rechazo:
                rechazo_de_la_primera = rechazo.status_code
            vigente = await get_current_user(credentials=_credenciales(cuenta.id, version_segunda), db=db)
    finally:
        async with fabrica() as db:
            await db.execute(delete(User).where(User.id == cuenta.id))
            await db.commit()

    assert {version_primera, version_segunda} == {1, 2}, (
        f"los dos cambios dejaron las versiones {version_primera} y {version_segunda}: "
        "el token del que perdió la carrera sigue valiendo"
    )
    assert final == 2
    assert rechazo_de_la_primera == 401, "el token emitido por el primer cambio sigue abriendo la sesión"
    assert vigente.id == cuenta.id
