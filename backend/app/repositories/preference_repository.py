import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.preference import Preference


class PreferenceRepository:
    """Lee y escribe las preferencias. Ningún método confirma (D-12, desde el 2026-11-03).

    Confirma quien orquesta la escritura: `PreferenceService.upsert_preferences`, y
    `HistoryService` cuando el control de datos cambia `save_history` junto a su
    acción y su fila de bitácora. Hasta esa fecha `create` y `update` confirmaban
    por su cuenta, y el control de datos tenía que mutar la preferencia a mano
    para no partir su transacción en dos (A-4 de `capas-y-transacciones`).
    """

    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def get_by_user_id(self, user_id: uuid.UUID) -> Preference | None:
        result = await self.db.execute(select(Preference).where(Preference.user_id == user_id))
        return result.scalar_one_or_none()

    async def create(self, user_id: uuid.UUID, **kwargs: object) -> Preference:
        preference = Preference(user_id=user_id, **kwargs)
        self.db.add(preference)
        await self.db.flush()
        await self.db.refresh(preference)
        return preference

    async def update(self, preference: Preference, **kwargs: object) -> Preference:
        for key, value in kwargs.items():
            setattr(preference, key, value)
        await self.db.flush()
        await self.db.refresh(preference)
        return preference
