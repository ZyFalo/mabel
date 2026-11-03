"""Apagar la voz silencia; no borra lo que el estudiante había elegido.

Hasta el 2026-09-17 el servidor hacía lo contrario: al recibir
`voice_enabled: false` forzaba a `false` los tres ajustes que cuelgan del
maestro (`voice_mode_enabled`, `tts_enabled`, `subtitles`). Este mismo
archivo afirmaba que eso era correcto.

Lo que se midió en producción: el estudiante apaga «Voz de Mabel» y, al
volver a encenderla, ha perdido el modo voz. El botón ya no está en la
cabecera y `/session/:id/voice` lo expulsa. Nunca tocó ese ajuste y nadie
le avisó — su configuración se borró por usar el interruptor de al lado.

La protección que motivó aquella coerción —que nadie hable en voz alta sin
permiso— no desaparece: se resuelve en quien consume la preferencia, que
es quien de verdad puede decidirlo. El cliente reproduce solo con
`voice_enabled !== false && tts_enabled === true`, así que el maestro
apagado sigue silenciando la voz aunque debajo quede un `tts_enabled:
true` guardado. Una preferencia es una intención; el permiso lo evalúa
quien la ejecuta.

Por eso aquí se comprueba justo lo contrario que antes: que el par
«contradictorio» se guarda intacto, y que apagar y encender el maestro
devuelve exactamente lo que había.

Sin base de datos, como el resto de la suite: `PreferenceService` solo
habla con `PreferenceRepository`, y aquí se sustituye por un doble que
recuerda lo que le mandaron escribir.
"""

import uuid
from types import SimpleNamespace

import pytest

from app.schemas.preferences import UpdatePreferencesRequest
from app.services.preference_service import PreferenceService

pytestmark = pytest.mark.asyncio


async def _sin_nada() -> None:
    return None


class FakePreferenceRepository:
    """Doble de `PreferenceRepository`: guarda lo último que le pidieron.

    `estado` acumula lo escrito entre llamadas, para poder representar una
    fila que sobrevive a varias peticiones — es lo que hace falta para
    probar el ciclo apagar/encender.
    """

    def __init__(self, existing=None):
        self.existing = existing
        self.escrito: dict | None = None
        self.estado: dict = {}
        # Desde el 2026-11-03 el repositorio no confirma: lo hace el servicio,
        # con la sesión del repositorio (A-4 de `capas-y-transacciones`).
        self.db = SimpleNamespace(commit=_sin_nada)

    async def get_by_user_id(self, user_id):
        return self.existing

    async def update(self, existing, **fields):
        self.escrito = fields
        if isinstance(fields.get("accessibility"), dict):
            self.estado.update(fields["accessibility"])
        return existing

    async def create(self, user_id, **fields):
        self.escrito = fields
        if isinstance(fields.get("accessibility"), dict):
            self.estado.update(fields["accessibility"])
        return object()


@pytest.fixture
def repo():
    # Un objeto cualquiera basta como «fila existente»: el servicio solo la
    # pasa de vuelta al repositorio.
    return FakePreferenceRepository(existing=object())


@pytest.fixture
def service(repo):
    return PreferenceService(repo)


async def test_el_par_contradictorio_se_guarda_intacto(service, repo):
    """`voice_enabled: false` + `tts_enabled: true` se escribe tal cual.

    Es el caso que la coerción destruía. No es un estado incoherente: dice
    «tengo la lectura automática puesta y ahora mismo la voz apagada». Que
    no se hable en voz alta lo garantiza el cliente al leer el maestro, no
    el borrado del ajuste de debajo.
    """
    await service.upsert_preferences(
        uuid.uuid4(),
        UpdatePreferencesRequest(
            accessibility={
                "voice_enabled": False,
                "tts_enabled": True,
                "voice_mode_enabled": True,
            }
        ),
    )

    guardado = repo.escrito["accessibility"]
    assert guardado["voice_enabled"] is False
    assert guardado["tts_enabled"] is True, "se volvió a borrar la elección del estudiante"
    assert guardado["voice_mode_enabled"] is True


async def test_apagar_y_encender_el_maestro_devuelve_lo_que_habia(service, repo):
    """El caso que reportó el PO, escrito como ocurrió.

    El estudiante tenía el modo voz y la lectura puestos. Apaga «Voz de
    Mabel», la vuelve a encender, y lo que había tiene que seguir ahí. Con
    la coerción puesta volvía con los ajustes en `false` y el botón de voz
    desaparecido de la cabecera.
    """
    user_id = uuid.uuid4()
    elegido = {
        "voice_enabled": True,
        "tts_enabled": True,
        "voice_mode_enabled": True,
    }

    # 1. Lo que el estudiante había configurado.
    await service.upsert_preferences(user_id, UpdatePreferencesRequest(accessibility=elegido))

    # 2. Apaga el maestro — y solo el maestro.
    await service.upsert_preferences(user_id, UpdatePreferencesRequest(accessibility={"voice_enabled": False}))
    assert repo.estado["tts_enabled"] is True, "apagar el maestro borró lo que colgaba de él"
    assert repo.estado["voice_mode_enabled"] is True

    # 3. Lo vuelve a encender: recupera exactamente lo de antes.
    await service.upsert_preferences(user_id, UpdatePreferencesRequest(accessibility={"voice_enabled": True}))
    assert repo.estado == elegido


async def test_el_maestro_encendido_respeta_lo_que_el_estudiante_eligio(service, repo):
    """Contrapunto: con la voz encendida tampoco se toca nada.

    Sin esta prueba, «no tocar nunca nada» y «apagarlo todo siempre» serían
    indistinguibles en la de arriba.
    """
    await service.upsert_preferences(
        uuid.uuid4(),
        UpdatePreferencesRequest(
            accessibility={
                "voice_enabled": True,
                "tts_enabled": True,
                "voice_mode_enabled": False,
            }
        ),
    )

    guardado = repo.escrito["accessibility"]
    assert guardado["tts_enabled"] is True
    assert guardado["voice_mode_enabled"] is False


async def test_los_ajustes_ajenos_a_la_voz_siguen_pasando_intactos(service, repo):
    """El servicio no reinterpreta ninguna clave de `accessibility`.

    Hasta el 2026-10-17 el ejemplo era `font_size`, que se retiró con la
    decisión 25 y el esquema ya no deja pasar (`test_preferencias_retiradas.py`).
    """
    await service.upsert_preferences(
        uuid.uuid4(),
        UpdatePreferencesRequest(
            accessibility={
                "voice_enabled": False,
                "tts_enabled": True,
                "otra_preferencia": True,
                "tema": "claro",
            }
        ),
    )

    guardado = repo.escrito["accessibility"]
    assert guardado["tts_enabled"] is True
    assert guardado["otra_preferencia"] is True
    assert guardado["tema"] == "claro"


async def test_no_se_inventan_claves_que_el_cliente_no_mando(service, repo):
    """Un payload con solo el maestro escribe solo el maestro.

    Añadir `tts_enabled: False` a una petición que no lo traía pisaría un
    valor que el estudiante no está cambiando — que es, en una sola línea,
    el defecto que se corrigió.
    """
    await service.upsert_preferences(
        uuid.uuid4(),
        UpdatePreferencesRequest(accessibility={"voice_enabled": False}),
    )

    assert repo.escrito["accessibility"] == {"voice_enabled": False}


async def test_accessibility_sin_el_maestro_se_guarda_tal_cual(service, repo):
    await service.upsert_preferences(
        uuid.uuid4(),
        UpdatePreferencesRequest(accessibility={"tts_enabled": True, "voice_mode_enabled": False}),
    )

    assert repo.escrito["accessibility"] == {"tts_enabled": True, "voice_mode_enabled": False}


async def test_las_demas_preferencias_no_se_ven_afectadas(service, repo):
    """Un payload sin `accessibility` sigue funcionando igual."""
    await service.upsert_preferences(
        uuid.uuid4(),
        UpdatePreferencesRequest(save_history=True, checkin_enabled=False),
    )

    assert repo.escrito["save_history"] is True
    assert "accessibility" not in repo.escrito
