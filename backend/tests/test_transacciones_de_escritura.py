"""Guardar las preferencias se confirma una sola vez, en el servicio (A-4, `capas-y-transacciones`).

Qué protege. Hasta el 2026-11-03 `PreferenceRepository.create` y `.update`
confirmaban por su cuenta, contra D-12: el servicio no tenía sesión propia, y
cualquier escritura que se añadiera a la misma petición (una fila de bitácora,
la preferencia `save_history` del control de datos) quedaba partida en dos
transacciones. Ahora el repositorio solo hace `flush`, y confirma
`PreferenceService.upsert_preferences`, con la sesión de su repositorio, como
`AuthService.register`.

El doble del repositorio hace lo que el de verdad (escribir y `flush`, nunca
`commit`), así que la prueba cae si el servicio deja de confirmar. Que el
repositorio de verdad no confirme lo vigila `test_capas.py`, y que lo guardado
se lee de vuelta, `tests/postgres/test_transacciones_en_postgres.py`.
"""

from __future__ import annotations

import uuid

import pytest

from app.models.preference import Preference
from app.schemas.preferences import UpdatePreferencesRequest
from app.services.preference_service import PreferenceService


class _Sesion:
    def __init__(self) -> None:
        self.orden: list[str] = []

    async def commit(self) -> None:
        self.orden.append("commit")


class _Preferencias:
    """El repositorio sin commit: escribe, hace `flush` y devuelve la fila."""

    def __init__(self, existente: Preference | None) -> None:
        self.db = _Sesion()
        self.fila = existente

    async def get_by_user_id(self, user_id: uuid.UUID) -> Preference | None:
        return self.fila

    async def create(self, user_id: uuid.UUID, **campos) -> Preference:
        self.fila = Preference(user_id=user_id, **campos)
        self.db.orden.append("crear")
        return self.fila

    async def update(self, fila: Preference, **campos) -> Preference:
        for campo, valor in campos.items():
            setattr(fila, campo, valor)
        self.db.orden.append("actualizar")
        return fila


@pytest.mark.parametrize("caso", ["crear", "actualizar"])
async def test_guardar_preferencias_confirma_una_vez(caso):
    usuario = uuid.uuid4()
    existente = Preference(user_id=usuario, save_history=False) if caso == "actualizar" else None
    repo = _Preferencias(existente)

    guardada = await PreferenceService(repo).upsert_preferences(
        usuario, UpdatePreferencesRequest(save_history=True, preferred_chat_mode="avatar")
    )

    assert repo.db.orden == [caso, "commit"], f"el orden fue {repo.db.orden}: se confirma una vez, tras escribir"
    assert guardada.save_history is True
    assert guardada.preferred_chat_mode == "avatar"


async def test_sin_cambios_no_confirma_nada():
    """Un cuerpo vacío sobre preferencias que ya existen no escribe, así que no hay nada que confirmar."""
    usuario = uuid.uuid4()
    existente = Preference(user_id=usuario, save_history=True)
    repo = _Preferencias(existente)

    guardada = await PreferenceService(repo).upsert_preferences(usuario, UpdatePreferencesRequest())

    assert guardada is existente
    assert repo.db.orden == []
