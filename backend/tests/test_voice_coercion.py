"""Con la voz apagada, nada de lo que cuelga de ella puede quedar encendido.

`tts_enabled` no es una preferencia estética: es permiso para hablar en voz
alta. `Chat.tsx` lo lee como `acc?.tts_enabled === true` y reproduce la
respuesta de Mabel sin que nadie se lo pida. Guardar «voz apagada» junto con
«lectura automática encendida» deja escrito un permiso que el estudiante no
dio, que es exactamente la regresión que el opt-in de 2026-05-23 vino a
evitar.

Esa coerción vivía solo en el navegador, dentro de la pantalla de Ajustes.
Se comprobó contra producción el 2026-09-15 mandando el par contradictorio
por la API: el servidor lo guardaba tal cual. Bastaba con escribir
preferencias por cualquier otro camino para dejar el permiso puesto.

Sin base de datos, como el resto de la suite: `PreferenceService` solo habla
con `PreferenceRepository`, y aquí se sustituye por un doble que recuerda lo
que le mandaron escribir.
"""

import uuid

import pytest

from app.schemas.preferences import UpdatePreferencesRequest
from app.services.preference_service import PreferenceService

pytestmark = pytest.mark.asyncio


class FakePreferenceRepository:
    """Doble de `PreferenceRepository`: guarda lo último que le pidieron."""

    def __init__(self, existing=None):
        self.existing = existing
        self.escrito: dict | None = None

    async def get_by_user_id(self, user_id):
        return self.existing

    async def update(self, existing, **fields):
        self.escrito = fields
        return existing

    async def create(self, user_id, **fields):
        self.escrito = fields
        return object()


@pytest.fixture
def repo():
    # Un objeto cualquiera basta como «fila existente»: el servicio solo la
    # pasa de vuelta al repositorio.
    return FakePreferenceRepository(existing=object())


@pytest.fixture
def service(repo):
    return PreferenceService(repo)


async def test_master_off_forces_every_sub_setting_off(service, repo):
    await service.upsert_preferences(
        uuid.uuid4(),
        UpdatePreferencesRequest(
            accessibility={
                "voice_enabled": False,
                "tts_enabled": True,
                "voice_mode_enabled": True,
                "subtitles": True,
            }
        ),
    )

    guardado = repo.escrito["accessibility"]
    assert guardado["voice_enabled"] is False
    assert guardado["tts_enabled"] is False, "quedó permiso para hablar en voz alta"
    assert guardado["voice_mode_enabled"] is False
    assert guardado["subtitles"] is False


async def test_master_on_respects_what_the_student_chose(service, repo):
    """El contrapunto: con la voz encendida no se toca nada.

    Sin esta prueba, «apagarlo todo siempre» pasaría la de arriba.
    """
    await service.upsert_preferences(
        uuid.uuid4(),
        UpdatePreferencesRequest(
            accessibility={
                "voice_enabled": True,
                "tts_enabled": True,
                "voice_mode_enabled": False,
                "subtitles": True,
            }
        ),
    )

    guardado = repo.escrito["accessibility"]
    assert guardado["tts_enabled"] is True
    assert guardado["voice_mode_enabled"] is False
    assert guardado["subtitles"] is True


async def test_unrelated_accessibility_keys_survive(service, repo):
    """La coerción toca los tres ajustes de voz y nada más."""
    await service.upsert_preferences(
        uuid.uuid4(),
        UpdatePreferencesRequest(
            accessibility={
                "voice_enabled": False,
                "tts_enabled": True,
                "high_contrast": True,
                "font_size": "large",
            }
        ),
    )

    guardado = repo.escrito["accessibility"]
    assert guardado["tts_enabled"] is False
    assert guardado["high_contrast"] is True
    assert guardado["font_size"] == "large"


async def test_absent_sub_settings_are_not_invented(service, repo):
    """Si el cliente no mandó un sub-ajuste, no se añade.

    Escribir `tts_enabled: False` en un payload que no lo traía pisaría un
    valor que el estudiante no está cambiando en esta petición.
    """
    await service.upsert_preferences(
        uuid.uuid4(),
        UpdatePreferencesRequest(accessibility={"voice_enabled": False}),
    )

    assert repo.escrito["accessibility"] == {"voice_enabled": False}


async def test_accessibility_without_the_master_is_left_alone(service, repo):
    """Sin `voice_enabled` en el payload no hay nada que coercer."""
    await service.upsert_preferences(
        uuid.uuid4(),
        UpdatePreferencesRequest(accessibility={"tts_enabled": True, "subtitles": True}),
    )

    assert repo.escrito["accessibility"] == {"tts_enabled": True, "subtitles": True}


async def test_other_preferences_are_untouched(service, repo):
    """Un payload sin `accessibility` no se rompe por el camino nuevo."""
    await service.upsert_preferences(
        uuid.uuid4(),
        UpdatePreferencesRequest(save_history=True, checkin_enabled=False),
    )

    assert repo.escrito["save_history"] is True
    assert "accessibility" not in repo.escrito
