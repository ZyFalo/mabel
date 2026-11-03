"""El saludo que falla en el proveedor llega como un fallo, no como «ya se dio» (tercera revisión, 2026-10-18).

Qué protege. `generar_saludo` atrapaba el `ValueError` del modelo y devolvía
`None`. Pero `None` es lo que el stream emite cuando no hay saludo que dar —la
conversación ya tiene mensajes o, sin historial, Mabel ya saludó—, y el cliente
lo lee así: `{"greeting": null}` termina la espera sin aviso. Los adaptadores
envuelven todo fallo del proveedor en un `ValueError`, y `MotorSinConfigurar`
también lo es: un saludo que fallaba porque el motor activo no estaba
configurado, o porque el proveedor se cayó, acababa en «ya se dio». El
estudiante no veía ni saludo ni aviso; en el modo voz, el micrófono esperaba a
ese saludo; y el servidor no dejaba rastro.

Ahora un saludo que falla en el proveedor:
- queda en el log, con su motivo;
- no se marca como dado (`saludo_generado_at`) ni se guarda, así que el
  siguiente intento lo genera;
- llega al cliente como el único evento del stream, bien formado: `{"error": …}`,
  con el aviso que debe leer el estudiante, o `null` si vale el de su pantalla
  («Mabel no pudo iniciar el saludo…»);
- con el motor activo sin configurar, el aviso es el mismo que da el chat para
  ese fallo, con su recordatorio del botón SOS: «escríbele un mensaje» sería
  falso, porque el mensaje fallaría igual.

Montaje sin base de datos: el `ChatService` real con los dobles de
`test_memoria_sin_historial.py`, y por HTTP una aplicación mínima con el router
que no se traga las excepciones (`raise_app_exceptions=True`): si el stream
reventara, la prueba lo vería.
"""

from __future__ import annotations

import logging

import httpx
import pytest

from app.core.config import settings
from app.core.limites import RECORDATORIO_DEL_SOS
from app.services.chat.avisos_del_turno import SaludoFallido
from app.services.llm import AdaptadorSinConfigurar
from app.services.llm.motores import MABEL_GEMMA4_V1
from tests.support import evento_del_saludo
from tests.test_cierre_del_turno import LlmFijo, LlmQueSeAtasca
from tests.test_comportamiento_del_modelo import ModeloQueLlegaAlTope
from tests.test_memoria_sin_historial import SALUDO, ModeloQueAnota, enviar, montar
from tests.test_saludo_con_latido import app_minima

# Lo que el adaptador de OpenAI lanza cuando el proveedor falla (`openai_adapter.py`).
FALLO_DEL_PROVEEDOR = "LLM_ERROR: 503 Service Unavailable"
AVISO_DE_CONFIGURACION = "Configuración del modelo no válida. Avisa al administrador."

HISTORIAL = pytest.mark.parametrize("save_history", [True, False], ids=["con historial", "sin historial"])


class ModeloQueFalla(ModeloQueAnota):
    """Falla como un proveedor, con un `ValueError`, tras soltar `antes` y solo las primeras `veces` llamadas."""

    def __init__(self, antes: list[str] | None = None, veces: int = 1) -> None:
        super().__init__([SALUDO])
        self.antes = list(antes or [])
        self.veces = veces

    async def generate_stream(self, messages, system_prompt, config=None, usage_sink=None):
        if len(self.llamadas) >= self.veces:
            async for trozo in super().generate_stream(messages, system_prompt, config, usage_sink):
                yield trozo
            return
        self.llamadas.append([dict(m) for m in messages])
        for trozo in self.antes:
            yield trozo
        raise ValueError(FALLO_DEL_PROVEEDOR)


@pytest.fixture
def motor_sin_configurar(monkeypatch) -> AdaptadorSinConfigurar:
    """El adaptador que construye la fábrica para el fine-tune sin `LLM_BASE_URL` (`MotorSinConfigurar`)."""
    monkeypatch.setattr(settings, "LLM_BASE_URL", "")
    return AdaptadorSinConfigurar(MABEL_GEMMA4_V1)


async def pedir_saludo(h) -> httpx.Response:
    transporte = httpx.ASGITransport(app=app_minima(h), raise_app_exceptions=True)
    async with httpx.AsyncClient(transport=transporte, base_url="http://prueba") as cliente:
        return await cliente.post(f"/sessions/{h.sesion.id}/greeting")


# --- El saludo que no llega: el modelo responde, pero no es un saludo --------------


class PrimeroNoSaluda(ModeloQueAnota):
    """La primera llamada la responde `otro`, que no da un saludo; las siguientes, `SALUDO`."""

    def __init__(self, otro) -> None:
        super().__init__([SALUDO])
        self.otro = otro

    async def generate_stream(self, messages, system_prompt, config=None, usage_sink=None):
        if self.llamadas:
            async for trozo in super().generate_stream(messages, system_prompt, config, usage_sink):
                yield trozo
            return
        self.llamadas.append([dict(m) for m in messages])
        async for trozo in self.otro.generate_stream(messages, system_prompt, config, usage_sink):
            yield trozo


NO_ES_UN_SALUDO = {
    "degenerado": (lambda: LlmQueSeAtasca(veces=40), "degeneracion"),
    "al-tope": (lambda: ModeloQueLlegaAlTope("Hola, qué bueno leerte. Cuéntame cómo llegas hoy."), "largo"),
    "al-tope-sin-texto": (lambda: ModeloQueLlegaAlTope("**"), "largo"),
    "vacio": (lambda: LlmFijo(""), "vacia"),
    "en-blanco": (lambda: LlmFijo(" \n\t "), "vacia"),
    "solo-marcas": (lambda: LlmFijo("**"), "vacia"),
}
CADA_SALUDO_QUE_NO_LLEGA = pytest.mark.parametrize("caso", list(NO_ES_UN_SALUDO))


class TestElSaludoQueNoLlega:
    """Cuarta revisión: un saludo degenerado, cortado por el tope o sin texto tampoco se
    ha dado. Devolvía `None`, y el stream emitía `{"greeting": null}`, que el cliente lee
    como «ya se dio»: ni saludo, ni aviso, y con la respuesta vacía ni siquiera un log.
    Va por el mismo camino que el fallo del proveedor."""

    @HISTORIAL
    @CADA_SALUDO_QUE_NO_LLEGA
    async def test_es_un_fallo_y_no_cuenta_como_dado(self, caso, save_history):
        h = montar(save_history=save_history, modelo=PrimeroNoSaluda(NO_ES_UN_SALUDO[caso][0]()))

        with pytest.raises(SaludoFallido) as fallo:
            await h.servicio.generate_greeting(h.sesion.id, h.sesion.user_id)

        assert fallo.value.aviso is None, f"vale el aviso de la pantalla, y trajo {fallo.value.aviso!r}"
        assert h.mensajes.creados == [], "se guardó un saludo que no llegó"
        assert "saludo_generado_at" not in (h.sesion.meta or {}), "un saludo que no llegó quedó marcado"

    @HISTORIAL
    @CADA_SALUDO_QUE_NO_LLEGA
    async def test_el_siguiente_intento_lo_genera(self, caso, save_history):
        h = montar(save_history=save_history, modelo=PrimeroNoSaluda(NO_ES_UN_SALUDO[caso][0]()))

        with pytest.raises(SaludoFallido):
            await h.servicio.generate_greeting(h.sesion.id, h.sesion.user_id)
        saludo = await h.servicio.generate_greeting(h.sesion.id, h.sesion.user_id)

        assert saludo is not None and saludo["content"] == SALUDO, "tras el fallo, el saludo no se volvió a intentar"

    @CADA_SALUDO_QUE_NO_LLEGA
    async def test_queda_en_el_log_con_su_motivo_y_sin_texto(self, caso, caplog):
        fabrica, motivo = NO_ES_UN_SALUDO[caso]
        h = montar(save_history=False, modelo=PrimeroNoSaluda(fabrica()))

        with caplog.at_level(logging.WARNING, logger="app.services.chat_service"):
            with pytest.raises(SaludoFallido):
                await h.servicio.generate_greeting(h.sesion.id, h.sesion.user_id)

        registros = [r.getMessage() for r in caplog.records if "Saludo sin generar" in r.getMessage()]
        assert registros, f"el saludo que no llegó no dejó rastro en el log: {caplog.text!r}"
        assert motivo in registros[0] and str(h.sesion.id) in registros[0], (
            f"el log no dice por qué no llegó el saludo ni de qué conversación: {registros[0]!r}"
        )
        assert "Hola" not in caplog.text, f"el log lleva texto del saludo: {caplog.text!r}"

    @HISTORIAL
    @CADA_SALUDO_QUE_NO_LLEGA
    async def test_por_http_llega_un_fallo_y_no_un_saludo_dado(self, caso, save_history):
        h = montar(save_history=save_history, modelo=PrimeroNoSaluda(NO_ES_UN_SALUDO[caso][0]()))

        primero = await pedir_saludo(h)
        segundo = await pedir_saludo(h)

        assert primero.status_code == 200, primero.text
        assert evento_del_saludo(primero.text) == {"error": None}, (
            f"un saludo que no llegó salió como «{primero.text.strip()}»: con "
            '`{"greeting": null}` el cliente lo da por dado y no avisa'
        )
        assert evento_del_saludo(segundo.text)["greeting"]["content"] == SALUDO

    @HISTORIAL
    async def test_una_recarga_tras_el_saludo_sigue_siendo_ya_se_dio(self, save_history):
        """Lo otro: si Mabel ya saludó, el evento sigue siendo `{"greeting": null}`, sin llamar al modelo."""
        h = montar(save_history=save_history, modelo=ModeloQueAnota([SALUDO]))

        primero = await pedir_saludo(h)
        if save_history:
            # El doble de mensajes no los devuelve: aquí, como la base, ya tiene el saludo.
            h.mensajes.list_by_session = _ya_tiene_un_mensaje
        segundo = await pedir_saludo(h)

        assert evento_del_saludo(primero.text)["greeting"]["content"] == SALUDO
        assert evento_del_saludo(segundo.text) == {"greeting": None}
        assert len(h.modelo.llamadas) == 1, "una recarga volvió a llamar al modelo"


async def _ya_tiene_un_mensaje(session_id):
    return [object()]


# --- En el servicio ------------------------------------------------------------


class TestEnElServicio:
    @HISTORIAL
    @pytest.mark.parametrize("antes", [[], ["Hola, qué "]], ids=["sin texto", "a mitad del saludo"])
    async def test_no_cuenta_como_saludo_dado(self, save_history, antes):
        h = montar(save_history=save_history, modelo=ModeloQueFalla(antes))

        with pytest.raises(SaludoFallido) as fallo:
            await h.servicio.generate_greeting(h.sesion.id, h.sesion.user_id)

        assert fallo.value.aviso is None, (
            f"un fallo cualquiera del proveedor trae su propio aviso ({fallo.value.aviso!r}): vale el de la pantalla"
        )
        assert h.mensajes.creados == [], "se guardó un saludo que el proveedor no llegó a dar"
        assert "saludo_generado_at" not in (h.sesion.meta or {}), "un saludo que el proveedor no dio quedó marcado"

    @HISTORIAL
    async def test_el_siguiente_intento_lo_genera(self, save_history):
        h = montar(save_history=save_history, modelo=ModeloQueFalla())

        with pytest.raises(SaludoFallido):
            await h.servicio.generate_greeting(h.sesion.id, h.sesion.user_id)
        saludo = await h.servicio.generate_greeting(h.sesion.id, h.sesion.user_id)

        assert saludo is not None and saludo["content"] == SALUDO, "tras el fallo, el saludo no se volvió a intentar"
        assert len(h.modelo.llamadas) == 2

    async def test_queda_en_el_log_con_su_motivo(self, caplog):
        h = montar(save_history=False, modelo=ModeloQueFalla())

        with caplog.at_level(logging.WARNING, logger="app.services.chat_service"):
            with pytest.raises(SaludoFallido):
                await h.servicio.generate_greeting(h.sesion.id, h.sesion.user_id)

        registros = [r for r in caplog.records if "Saludo sin generar" in r.getMessage()]
        assert registros, f"el fallo del saludo no dejó rastro en el log: {caplog.text!r}"
        mensaje = registros[0].getMessage()
        assert FALLO_DEL_PROVEEDOR in mensaje and str(h.sesion.id) in mensaje, (
            f"el log no dice por qué falló el saludo ni de qué conversación: {mensaje!r}"
        )

    async def test_con_el_motor_sin_configurar_el_aviso_es_el_del_chat(self, motor_sin_configurar):
        del_saludo = montar(save_history=False, modelo=motor_sin_configurar)
        del_chat = montar(save_history=False, modelo=motor_sin_configurar)

        with pytest.raises(SaludoFallido) as fallo:
            await del_saludo.servicio.generate_greeting(del_saludo.sesion.id, del_saludo.sesion.user_id)
        cierre = (await enviar(del_chat, "Hola"))[-1]

        assert cierre["error"].startswith(AVISO_DE_CONFIGURACION), f"la premisa falló: el chat cerró con {cierre!r}"
        assert fallo.value.aviso == cierre["error"], (
            f"con el motor sin configurar, el saludo dice «{fallo.value.aviso}» y el chat «{cierre['error']}»: "
            "tienen que decir lo mismo"
        )
        assert fallo.value.aviso.endswith(RECORDATORIO_DEL_SOS)


# --- Por HTTP -------------------------------------------------------------------


class TestPorHttp:
    @HISTORIAL
    async def test_llega_un_fallo_y_no_un_saludo_dado(self, save_history):
        h = montar(save_history=save_history, modelo=ModeloQueFalla())

        primero = await pedir_saludo(h)
        segundo = await pedir_saludo(h)

        assert primero.status_code == 200, primero.text
        assert primero.headers["content-type"].startswith("text/event-stream")
        assert primero.text.endswith("\n\n"), f"el stream del fallo no termina bien formado: {primero.text!r}"
        assert evento_del_saludo(primero.text) == {"error": None}, (
            f"un saludo que falló en el proveedor llegó como «{primero.text.strip()}»: con "
            '`{"greeting": null}` el cliente lo da por dado y no avisa'
        )
        assert evento_del_saludo(segundo.text)["greeting"]["content"] == SALUDO, (
            "tras el fallo, el siguiente intento no generó el saludo"
        )

    async def test_con_el_motor_sin_configurar_trae_el_aviso(self, motor_sin_configurar):
        h = montar(save_history=False, modelo=motor_sin_configurar)

        respuesta = await pedir_saludo(h)

        assert respuesta.status_code == 200, respuesta.text
        assert evento_del_saludo(respuesta.text) == {"error": f"{AVISO_DE_CONFIGURACION} {RECORDATORIO_DEL_SOS}"}
        assert "saludo_generado_at" not in (h.sesion.meta or {})

    async def test_un_valueerror_fuera_del_proveedor_tambien_cierra_con_un_fallo(self, monkeypatch, caplog):
        """La red de `_con_latido` emite el texto de los mensajes («No pude enviar tu mensaje…»), que el
        cliente enseñaría en un saludo: el stream del saludo tiene su propio evento de fallo."""
        h = montar(save_history=False)

        async def falla(*args, **kwargs):
            raise ValueError("algo que no es del proveedor")

        monkeypatch.setattr(h.servicio, "generar_saludo", falla)
        with caplog.at_level(logging.ERROR, logger="app.routers.session_router"):
            respuesta = await pedir_saludo(h)

        assert respuesta.status_code == 200, respuesta.text
        assert evento_del_saludo(respuesta.text) == {"error": None}
        assert "algo que no es del proveedor" in caplog.text, "el fallo inesperado del saludo no quedó en el log"
