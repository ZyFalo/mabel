import uuid

from app.models.preference import Preference
from app.repositories.preference_repository import PreferenceRepository
from app.schemas.preferences import UpdatePreferencesRequest

# Ajustes de voz que dependen del maestro `voice_enabled`.
_SUB_AJUSTES_DE_VOZ = ("voice_mode_enabled", "tts_enabled", "subtitles")


def _coercer_voz(accessibility: dict) -> dict:
    """Con la voz apagada, apaga lo que cuelga de ella.

    `tts_enabled` es permiso para hablar en voz alta: `Chat.tsx` lo lee como
    `acc?.tts_enabled === true` y reproduce la respuesta sin que nadie se lo
    pida. Guardar «voz apagada» junto con «lectura automática encendida»
    deja escrito un permiso que el estudiante no dio — es la regresión que
    el opt-in de 2026-05-23 vino a evitar.

    Hasta el 2026-09-15 esta coerción solo existía en el navegador, dentro
    de la pantalla de Ajustes. Bastaba con escribir preferencias por
    cualquier otro camino para dejar el estado incoherente; se comprobó
    contra producción mandando el par contradictorio, y el servidor lo
    guardaba tal cual. Ahora el permiso se decide donde se guarda.

    Corrige en lugar de rechazar a propósito: el cliente que manda esa
    combinación no está atacando, está desactualizado, y la respuesta
    correcta es guardar lo seguro, no romperle la pantalla al estudiante.
    """
    if accessibility.get("voice_enabled") is False:
        return {**accessibility, **{k: False for k in _SUB_AJUSTES_DE_VOZ if k in accessibility}}
    return accessibility


class PreferenceService:
    def __init__(self, repo: PreferenceRepository) -> None:
        self.repo = repo

    async def get_preferences(self, user_id: uuid.UUID) -> Preference | None:
        return await self.repo.get_by_user_id(user_id)

    async def upsert_preferences(
        self, user_id: uuid.UUID, data: UpdatePreferencesRequest
    ) -> Preference:
        fields = {k: v for k, v in data.model_dump().items() if v is not None}
        if isinstance(fields.get("accessibility"), dict):
            fields["accessibility"] = _coercer_voz(fields["accessibility"])

        existing = await self.repo.get_by_user_id(user_id)
        if existing:
            if fields:
                return await self.repo.update(existing, **fields)
            return existing

        return await self.repo.create(user_id, **fields)
