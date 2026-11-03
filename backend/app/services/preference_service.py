"""Preferencias del estudiante: se guardan tal y como las eligió.

El 2026-09-17 se retiró de aquí la coerción de voz que, al recibir
`voice_enabled: false`, forzaba también a `false` los tres ajustes que
cuelgan del maestro (`voice_mode_enabled`, `tts_enabled`, `subtitles`).
Quien llegue ahora verá que se quitó una protección. No lo es, y conviene
entender por qué antes de volver a ponerla.

Lo que la coerción hacía de verdad era **destruir la elección del
estudiante**. Apagar «Voz de Mabel» borraba de la base el modo voz que
tenía configurado, así que al volver a encenderla no recuperaba nada: el
botón había desaparecido de la cabecera y `/session/:id/voice` lo
expulsaba. Medido en producción, sin aviso y sin que él hubiera tocado ese
ajuste. Un maestro que apaga debería silenciar lo que hay debajo, no
borrarlo.

Lo que la coerción protegía —que nadie hable en voz alta sin permiso—
sigue protegido, pero en quien consume la preferencia, que es donde
corresponde: el cliente decide si reproduce con
`voice_enabled !== false && tts_enabled === true`. Una preferencia
guardada es una intención, no un permiso en ejercicio; quien la ejecuta es
quien tiene que mirar el maestro. Resolverlo aquí obligaba a elegir entre
respetar la intención y respetar el permiso, y se eligió mal.

Consecuencia directa: `voice_enabled: false` junto a `tts_enabled: true`
es un estado válido y se guarda intacto. No es una incoherencia — dice
«tengo la lectura automática puesta y ahora mismo la voz apagada», que es
exactamente lo que el estudiante quiso decir.
"""

import uuid

from app.models.preference import Preference
from app.repositories.preference_repository import PreferenceRepository
from app.schemas.preferences import UpdatePreferencesRequest


class PreferenceService:
    def __init__(self, repo: PreferenceRepository) -> None:
        self.repo = repo

    async def get_preferences(self, user_id: uuid.UUID) -> Preference | None:
        return await self.repo.get_by_user_id(user_id)

    async def upsert_preferences(self, user_id: uuid.UUID, data: UpdatePreferencesRequest) -> Preference:
        """Crea las preferencias o cambia las que llegan, y lo confirma una sola vez.

        El repositorio solo hace `flush`; el commit es de aquí, con la sesión del
        repositorio, como `AuthService.register` (A-4, 2026-11-03: hasta esa fecha
        confirmaba el repositorio). Sin nada que cambiar no se escribe ni se
        confirma nada.
        """
        fields = {k: v for k, v in data.model_dump().items() if v is not None}

        existing = await self.repo.get_by_user_id(user_id)
        if existing:
            if not fields:
                return existing
            guardadas = await self.repo.update(existing, **fields)
        else:
            guardadas = await self.repo.create(user_id, **fields)
        await self.repo.db.commit()
        return guardadas
