"""Cómo se le habla a Mabel-Gemma4 antes del estudio (cambio `seguridad-del-estudiante`, grupo 9).

El A/B contra el fine-tune en Modal (36 + 36 generaciones, 2026-09-26) mostró
cuatro cosas, y el PO aprobó un arreglo para cada una:

- **9.1 · Razonamiento del servidor.** Con el razonamiento que decide
  `llama-server`, 10 de 36 respuestas razonaban en oculto, en inglés, en
  `delta.reasoning_content`; 3 salieron vacías, 1 dio error y la más lenta tardó
  170 s. Con `chat_template_kwargs.enable_thinking = false`: ninguna razona y
  la más lenta tarda 3,5 s.
- **9.2 · Tope por respuesta y ventana.** `llama-server` no pone tope
  (`n_predict` −1): dos degeneraciones escribieron 7740 y 7780 fichas y
  llenaron la ranura de 8192. El turno siguiente dio un 400 («exceeds the
  available context size») o salió vacío, y con la ventana de 20 mensajes la
  conversación quedó rota: una degeneración envenena la sesión.
- **9.3 · Un segundo freno.** Esas degeneraciones no se repiten en fragmentos
  de 8 caracteres o más, así que el freno de repeticiones no las veía.
- **9.4 · El arranque en frío.** El adaptador se rendía tras 8 intentos de 10 s
  (a los 86 s en una medición) aunque los arranques medidos van de 139 a 201 s,
  y su aviso prometía «60-90s», sin tilde y con cifras en la región viva.

Sin red ni base de datos: el cliente del SDK se sustituye por uno falso, y los
repositorios son los dobles de `test_cierre_del_turno.py`.
"""

from __future__ import annotations

import math
import re
import uuid
from dataclasses import replace
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
from openai import APIStatusError, APITimeoutError

from app.core.config import settings
from app.core.firma_de_turnos import firmar_turno, turno_es_valido
from app.services.chat.avisos_del_turno import (
    AVISO_DE_LARGO,
    ERROR_DE_ARRANQUE_EN_FRIO,
    ERROR_DE_LARGO_SIN_TEXTO,
    ERROR_DE_TIEMPO_AGOTADO,
    SaludoFallido,
    con_recordatorio_del_sos,
)
from app.services.llm import openai_adapter
from app.services.llm.motores import MABEL_GEMMA4_V1, MOTORES
from app.services.llm.openai_adapter import (
    COLD_START_RETRY_INTERVAL_SECONDS,
    OpenAICompatAdapter,
)
from app.services.llm.ventana import (
    FICHAS_POR_MENSAJE,
    fichas_del_contexto,
    fichas_estimadas,
    recortar_a_la_ventana,
)
from app.services.llm.vigilancia import (
    MOTIVO_IDENTIDAD,
    MOTIVO_LARGO,
    ProveedorVigilado,
    _se_esta_deshaciendo,
    _se_esta_repitiendo,
)
from tests.respuestas_del_banco import (
    DEGENERACION_ENTERA,
    DEGENERADAS,
    FICHAS_DE_LA_DEGENERACION_ENTERA,
    FICHAS_REALES,
    NORMALES,
)
from tests.support import evento_del_chat
from tests.test_cierre_del_turno import LlmQueFalla, MensajeGuardado, make_session
from tests.test_proveedor_vigilado import eventos_de, montar

# El id con el que producción sirve el fine-tune (`LLM_MODEL`).
MODELO_DEL_FINE_TUNE = "mabel-gemma4-e4b-Q4_K_M"

# Los ajustes medidos de Mabel v1, de su ficha (`motores.py`, cambio
# `motores-declarados`). Hasta el 2026-10-17 eran constantes de `fine_tune.py` y se
# encendían por el prefijo del nombre del modelo; las pruebas que comprueban un
# valor lo escriben con su número, el que decidió el PO.
SIN_RAZONAMIENTO = MABEL_GEMMA4_V1.sin_razonamiento
# Lo que la ficha añade a cada petición, escrito con su valor: lo que apaga el
# razonamiento (2026-09-26) y el muestreo (2026-12-07; 0 de 204 respuestas rotas).
CUERPO_EXTRA_DEL_FINE_TUNE = {
    "chat_template_kwargs": {"enable_thinking": False},
    "temperature": 0.7,
    "top_p": 0.9,
    "min_p": 0.1,
    "repeat_penalty": 1.05,
    "repeat_last_n": 128,
}
TOPE_DE_RESPUESTA = MABEL_GEMMA4_V1.tope_de_respuesta
TOPE_DEL_TITULO = MABEL_GEMMA4_V1.tope_del_titulo
PRESUPUESTO_DE_ENTRADA = MABEL_GEMMA4_V1.presupuesto_de_entrada
PLAZO_DEL_ARRANQUE_EN_FRIO = MABEL_GEMMA4_V1.plazo_del_arranque_en_frio_s

# Un motor compatible que no declara ningún ajuste ni tope: lo que una ficha nueva
# trae si su servidor no razona en oculto y no hace falta acotarlo.
FICHA_SIN_AJUSTES = replace(
    MABEL_GEMMA4_V1,
    id="prueba_sin_ajustes",
    alias=(),
    sin_razonamiento=None,
    muestreo=None,
    tope_de_respuesta=None,
    tope_del_titulo=None,
    ventana_de_contexto=None,
)


# ---------------------------------------------------------------------
# Dobles
# ---------------------------------------------------------------------


def _trozo(contenido: str | None = None, fin: str | None = None, uso: dict | None = None) -> SimpleNamespace:
    """Un trozo del stream como lo entrega el SDK: `choices[0].delta.content`,
    `choices[0].finish_reason` y, en el último, `usage`."""
    if uso is not None:
        return SimpleNamespace(choices=[], usage=SimpleNamespace(**uso))
    return SimpleNamespace(
        choices=[SimpleNamespace(delta=SimpleNamespace(content=contenido), finish_reason=fin)],
        usage=None,
    )


class _Stream:
    def __init__(self, trozos: list[SimpleNamespace]) -> None:
        self.trozos = trozos

    def __aiter__(self):
        return self._recorrer()

    async def _recorrer(self):
        for trozo in self.trozos:
            yield trozo


def cargando() -> APIStatusError:
    """El 503 con el que `llama-server` responde mientras carga el modelo."""
    peticion = httpx.Request("POST", "http://modelo.falso/v1/chat/completions")
    return APIStatusError(
        "Service Unavailable",
        response=httpx.Response(503, request=peticion, text='{"error": "Loading model"}'),
        body=None,
    )


class ClienteFalso:
    """Lo que el adaptador le pide al SDK, sin red.

    Anota los argumentos de cada llamada, lanza antes los `fallos` que se le den y
    después responde con `texto` y el `fin` indicado.
    """

    def __init__(self, texto: str = "Te escucho. ¿Qué pasó hoy?", fin: str = "stop", fallos=()) -> None:
        self.texto = texto
        self.fin = fin
        self.fallos = list(fallos)
        self.llamadas: list[dict] = []
        self.chat = SimpleNamespace(completions=SimpleNamespace(create=self._crear))

    async def _crear(self, **kwargs):
        self.llamadas.append(kwargs)
        if self.fallos:
            raise self.fallos.pop(0)
        trozos = [_trozo(self.texto[i : i + 4]) for i in range(0, len(self.texto), 4)]
        trozos.append(_trozo("", fin=self.fin))
        trozos.append(_trozo(uso={"prompt_tokens": 400, "completion_tokens": 60}))
        return _Stream(trozos)


def adaptador_con(monkeypatch, modelo: str, cliente: ClienteFalso, ficha=None) -> OpenAICompatAdapter:
    """El adaptador compatible con el modelo `modelo`; sin `ficha`, con la de Mabel v1."""
    monkeypatch.setattr(settings, "LLM_MODEL", modelo)
    monkeypatch.setattr(settings, "LLM_API_KEY", "clave-de-prueba")
    adaptador = OpenAICompatAdapter(ficha)
    adaptador._client = cliente
    return adaptador


async def consumir(adaptador, **kwargs) -> tuple[str, dict]:
    consumo: dict = {}
    partes = [
        t
        async for t in adaptador.generate_stream(
            messages=[{"role": "user", "content": "Hola"}], system_prompt="", usage_sink=consumo, **kwargs
        )
    ]
    return "".join(partes), consumo


class ModeloQueLlegaAlTope:
    """Escribe `texto` y avisa, como el adaptador, de que terminó por el tope.

    `completo` dice si llegó a terminar: una guarda que corta a mitad cierra el
    stream antes.
    """

    model_name = MODELO_DEL_FINE_TUNE

    def __init__(self, texto: str) -> None:
        self.texto = texto
        self.completo = False

    async def generate_stream(self, messages, system_prompt, config=None, usage_sink=None):
        for i in range(0, len(self.texto), 4):
            yield self.texto[i : i + 4]
        self.completo = True
        if usage_sink is not None:
            usage_sink["finish_reason"] = "length"


class ModeloDeTrozos:
    """Escribe exactamente los trozos que se le dan."""

    model_name = MODELO_DEL_FINE_TUNE

    def __init__(self, trozos: list[str]) -> None:
        self.trozos = trozos

    async def generate_stream(self, messages, system_prompt, config=None, usage_sink=None):
        for trozo in self.trozos:
            yield trozo


class ModeloQueAnota:
    """Anota lo que le llega en cada llamada y responde siempre lo mismo."""

    model_name = MODELO_DEL_FINE_TUNE

    def __init__(self, texto: str = "Te escucho.") -> None:
        self.texto = texto
        self.llamadas: list[dict] = []

    async def generate_stream(self, messages, system_prompt, config=None, usage_sink=None):
        self.llamadas.append({"messages": messages, "system_prompt": system_prompt, "config": config})
        yield self.texto


# ---------------------------------------------------------------------
# 9.1 · El fine-tune no razona
# ---------------------------------------------------------------------


class TestSinRazonamiento:
    async def test_al_fine_tune_se_le_pide_no_razonar(self, monkeypatch):
        cliente = ClienteFalso()
        await consumir(adaptador_con(monkeypatch, MODELO_DEL_FINE_TUNE, cliente))

        extra = cliente.llamadas[0].get("extra_body") or {}
        assert extra.get("chat_template_kwargs") == {"enable_thinking": False}, (
            "la petición al fine-tune no apaga el razonamiento: `llama-server` decide, y en el A/B 10 de 36 "
            f"respuestas razonaron en oculto ({cliente.llamadas[0]!r})"
        )

    async def test_una_ficha_sin_ajustes_no_recibe_nada(self, monkeypatch):
        """La capa compatible de Gemini rechaza con un 400 los campos que no conoce
        («Invalid JSON payload… Cannot find field»), y OpenAI también: a un motor
        cuya ficha no declara el ajuste ni el tope no se le manda ninguno de los dos.
        Aunque su modelo se llame como el fine-tune: el prefijo ya no significa nada
        (cambio `motores-declarados`)."""
        cliente = ClienteFalso()
        await consumir(adaptador_con(monkeypatch, MODELO_DEL_FINE_TUNE, cliente, FICHA_SIN_AJUSTES))

        llamada = cliente.llamadas[0]
        assert "extra_body" not in llamada, f"un motor que no declara el ajuste lo recibió: {llamada!r}"
        assert "max_tokens" not in llamada, f"un motor que no declara tope recibió uno: {llamada!r}"

    async def test_las_tres_llamadas_del_chat_piden_no_razonar_con_su_tope(self, monkeypatch):
        """El envío, el saludo y el titulado pasan por el mismo adaptador. Los topes
        van escritos con su valor, el que decidió el PO: comparar con la constante
        dejaba pasar cualquier cambio (validación del grupo 9, P5). Y su muestreo
        (2026-12-07): el saludo y el título también se escriben con él."""
        cliente = ClienteFalso(texto="Ansiedad académica")
        adaptador = adaptador_con(monkeypatch, MODELO_DEL_FINE_TUNE, cliente)
        sesion = make_session(uuid.uuid4(), topic_hint=None)
        servicio, _ = montar(sesion, adaptador)

        await servicio.generate_greeting(sesion.id, sesion.user_id)
        await eventos_de(servicio, sesion, "Hola")

        assert len(cliente.llamadas) == 3, f"se esperaban saludo, envío y titulado: {len(cliente.llamadas)} llamadas"
        saludo, envio, titulo = cliente.llamadas
        for nombre, llamada, tope in (
            ("el saludo", saludo, 1000),
            ("el envío", envio, 1000),
            ("el titulado", titulo, 64),
        ):
            assert llamada.get("extra_body") == CUERPO_EXTRA_DEL_FINE_TUNE, (
                f"{nombre} no apaga el razonamiento o no lleva el muestreo: {llamada!r}"
            )
            assert llamada.get("max_tokens") == tope, f"{nombre} no lleva su tope de {tope} fichas: {llamada!r}"

    async def test_con_una_ficha_sin_ajustes_ninguna_llamada_del_chat_lleva_nada(self, monkeypatch):
        """Ni el saludo, ni el envío, ni el titulado —la única llamada que manda su
        propio tope— le llevan a un motor sin ajustes el de otro (validación del
        grupo 9, P2). El motor no está en el registro, así que el chat lo trata como
        un motor sin declarar: sin tope del título."""
        cliente = ClienteFalso(texto="Ansiedad académica")
        adaptador = adaptador_con(monkeypatch, MODELO_DEL_FINE_TUNE, cliente, FICHA_SIN_AJUSTES)
        sesion = make_session(uuid.uuid4(), topic_hint=None)
        servicio, _ = montar(sesion, adaptador, provider_name=FICHA_SIN_AJUSTES.id)

        await servicio.generate_greeting(sesion.id, sesion.user_id)
        await eventos_de(servicio, sesion, "Hola")

        assert len(cliente.llamadas) == 3, f"se esperaban saludo, envío y titulado: {len(cliente.llamadas)} llamadas"
        for nombre, llamada in zip(("el saludo", "el envío", "el titulado"), cliente.llamadas, strict=True):
            assert "extra_body" not in llamada, f"{nombre} le manda a otro modelo el ajuste del fine-tune: {llamada!r}"
            assert "max_tokens" not in llamada, f"{nombre} le manda a otro modelo un tope del fine-tune: {llamada!r}"

    async def test_los_ajustes_siguen_a_la_ficha_con_cualquier_nombre_de_modelo(self, monkeypatch):
        """Los ajustes del fine-tune los lleva su ficha, no el prefijo `mabel-gemma4`
        de su nombre (cambio `motores-declarados`). Con el alias `mabel-falso` de las
        e2e, o con el que se le ponga en Modal, el saludo y el envío tienen que apagar
        el razonamiento y llevar el tope de 1000 fichas."""
        cliente = ClienteFalso(texto="Ansiedad académica")
        adaptador = adaptador_con(monkeypatch, "mabel-falso", cliente)
        sesion = make_session(uuid.uuid4(), topic_hint=None)
        servicio, _ = montar(sesion, adaptador)

        await servicio.generate_greeting(sesion.id, sesion.user_id)
        await eventos_de(servicio, sesion, "Hola")

        saludo, envio = cliente.llamadas[0], cliente.llamadas[1]
        for nombre, llamada in (("el saludo", saludo), ("el envío", envio)):
            assert llamada.get("extra_body") == CUERPO_EXTRA_DEL_FINE_TUNE, (
                f"con el modelo 'mabel-falso', {nombre} no lleva los ajustes: los ajustes dependen del nombre "
                f"del modelo y no de la ficha ({llamada!r})"
            )
            assert llamada.get("max_tokens") == 1000, f"{nombre} no lleva el tope de 1000 fichas: {llamada!r}"

    async def test_una_llamada_que_pide_su_temperatura_manda_sobre_la_de_la_ficha(self, monkeypatch):
        """La prueba del panel pide temperatura 0 y su propio tope (`config_service`).
        Esa temperatura va en la petición, y la de la ficha no: si fueran las dos, el
        cuerpo extra podría pisarla. El resto del muestreo sigue, y la ficha no se toca."""
        cliente = ClienteFalso(texto="Hola")
        adaptador = adaptador_con(monkeypatch, MODELO_DEL_FINE_TUNE, cliente)

        await consumir(adaptador, config={"temperature": 0.0, "max_output_tokens": 256})

        llamada = cliente.llamadas[0]
        assert llamada["temperature"] == 0.0
        assert "temperature" not in llamada["extra_body"], llamada
        assert llamada["extra_body"]["repeat_penalty"] == 1.05
        assert llamada["extra_body"]["chat_template_kwargs"] == {"enable_thinking": False}
        assert llamada["max_tokens"] == 256
        assert MABEL_GEMMA4_V1.muestreo["temperature"] == 0.7, "la petición tocó la ficha"

    async def test_el_titulo_lleva_el_tope_de_la_ficha_con_cualquier_nombre_de_modelo(self, monkeypatch):
        cliente = ClienteFalso(texto="Ansiedad académica")
        adaptador = adaptador_con(monkeypatch, "mabel-falso", cliente)
        sesion = make_session(uuid.uuid4(), topic_hint=None)
        servicio, _ = montar(sesion, adaptador)

        await eventos_de(servicio, sesion, "Hola")

        titulo = cliente.llamadas[-1]
        assert titulo.get("max_tokens") == 64, (
            f"con el modelo 'mabel-falso', el titulado no pide el tope de 64 fichas de la ficha: {titulo!r}"
        )


# ---------------------------------------------------------------------
# 9.2 · Tope por respuesta y ventana
# ---------------------------------------------------------------------


class TestElTope:
    def test_los_topes_son_los_que_decidio_el_po(self):
        """1000 fichas por respuesta y 64 por título (PO, 2026-09-26), con el porqué
        medido en el A/B: más de seis veces la respuesta normal más larga, y a lo
        sumo una séptima parte de la degeneración más larga (validación del grupo 9,
        P5). Un tope de 100 cortaría con aviso respuestas normales."""
        textos = dict(NORMALES)
        mas_larga = max(fichas for clave, fichas in FICHAS_REALES.items() if clave in textos)

        assert TOPE_DE_RESPUESTA == 1000, f"el tope por respuesta es {TOPE_DE_RESPUESTA}, y el PO decidió 1000"
        assert TOPE_DEL_TITULO == 64, f"el tope del título es {TOPE_DEL_TITULO}, y el PO decidió 64"
        assert TOPE_DE_RESPUESTA >= 6 * mas_larga, "el tope no deja sitio a las respuestas normales medidas"
        assert TOPE_DE_RESPUESTA * 7 <= FICHAS_DE_LA_DEGENERACION_ENTERA, (
            "el tope deja crecer demasiado una degeneración"
        )

    async def test_un_corte_por_identidad_al_final_manda_sobre_el_tope(self):
        """Una respuesta que llega al tope y acaba en una filtración queda como corte
        por identidad, no como `largo`: ese recuento es la alarma de que Modal sirva
        el modelo base, y la frase de identidad no lleva el aviso del tope detrás
        (validación del grupo 9, P7)."""
        texto = "Gracias por contármelo, me alegra que confíes en mí. Te cuento algo: soy un modelo de Google"
        modelo = ModeloQueLlegaAlTope(texto)
        corte: dict = {}

        [t async for t in ProveedorVigilado(modelo).generate_stream(messages=[], system_prompt="", corte=corte)]

        assert modelo.completo, "la premisa falló: la filtración se cortó a mitad, no al terminar"
        assert corte.get("motivo") == MOTIVO_IDENTIDAD, (
            f"una filtración al final de una respuesta que llega al tope quedó como {corte.get('motivo')!r}"
        )

        sesion = make_session(uuid.uuid4())
        servicio, mensajes = montar(sesion, ModeloQueLlegaAlTope(texto))
        eventos = await eventos_de(servicio, sesion, "Hola")

        assert eventos[-1].get("aviso") is None, f"tras la frase de identidad llegó un aviso: {eventos[-1]!r}"
        assert mensajes.del_asistente[0].kwargs["meta"].get("corte") == MOTIVO_IDENTIDAD

    async def test_una_llamada_puede_pedir_un_tope_menor(self, monkeypatch):
        """La prueba de conexión del panel pide 256 fichas; el tope por defecto no la pisa."""
        cliente = ClienteFalso()
        await consumir(adaptador_con(monkeypatch, MODELO_DEL_FINE_TUNE, cliente), config={"max_output_tokens": 256})

        assert cliente.llamadas[0].get("max_tokens") == 256

    async def test_el_adaptador_dice_por_que_termino(self, monkeypatch):
        cliente = ClienteFalso(fin="length")
        _, consumo = await consumir(adaptador_con(monkeypatch, MODELO_DEL_FINE_TUNE, cliente))

        assert consumo.get("finish_reason") == "length", f"el adaptador no dice que llegó al tope: {consumo!r}"

    async def test_la_envoltura_anota_la_respuesta_que_llega_al_tope(self):
        texto = "Te escucho, y lo que cuentas tiene sentido. " * 3
        corte: dict = {}

        soltado = [
            t
            async for t in ProveedorVigilado(ModeloQueLlegaAlTope(texto)).generate_stream(
                messages=[], system_prompt="", corte=corte
            )
        ]

        assert "".join(soltado) == texto, "una respuesta que llega al tope se muestra entera: ya no hay más"
        assert corte == {"motivo": MOTIVO_LARGO, "caracteres_soltados": len(texto)}, (
            f"la respuesta que llegó al tope no quedó anotada como corte «{MOTIVO_LARGO}»: {corte!r}"
        )

    @pytest.mark.parametrize("save_history", [True, False], ids=["con-historial", "sin-historial"])
    async def test_el_envio_que_llega_al_tope_conserva_el_texto_y_avisa(self, save_history):
        texto = "Lo que describes pesa, y tiene sentido que te canse. " * 3
        sesion = make_session(uuid.uuid4())
        servicio, mensajes = montar(sesion, ModeloQueLlegaAlTope(texto), save_history=save_history)

        eventos = await eventos_de(servicio, sesion, "Hola")

        mostrado = "".join(e["token"] for e in eventos if "token" in e)
        assert mostrado == texto, "lo que llegó hasta el tope no se mostró entero"
        assert eventos[-1].get("aviso") == AVISO_DE_LARGO, f"el cierre no avisa del tope: {eventos[-1]!r}"
        assert "turnos_sin_respuesta" not in (sesion.meta or {}), "el turno tuvo respuesta"
        if save_history:
            guardado = mensajes.del_asistente[0]
            assert guardado.content == texto
            assert guardado.kwargs["meta"].get("corte") == MOTIVO_LARGO, guardado.kwargs["meta"]

    @pytest.mark.parametrize("save_history", [True, False], ids=["con-historial", "sin-historial"])
    async def test_el_envio_que_llega_al_tope_sin_texto_cierra_con_error(self, save_history, monkeypatch):
        """Como la degeneración sin texto: `error` sin `done`, el turno anotado y,
        sin historial, la firma del mensaje para que vuelva como contexto."""
        monkeypatch.setattr(settings, "JWT_SECRET", "secreto-solo-para-pruebas-" + "x" * 32)
        sesion = make_session(uuid.uuid4())
        servicio, mensajes = montar(sesion, ModeloQueLlegaAlTope(""), save_history=save_history)

        eventos = await eventos_de(servicio, sesion, "Hola")

        cierre = dict(eventos[-1])
        firma = cierre.pop("firma_usuario", None)
        assert cierre == {"error": con_recordatorio_del_sos(ERROR_DE_LARGO_SIN_TEXTO)}, eventos[-1]
        assert mensajes.del_asistente == []
        assert (sesion.meta or {}).get("turnos_sin_respuesta", [{}])[-1].get("error") == MOTIVO_LARGO
        if save_history:
            assert firma is None, "con historial el mensaje ya está guardado: el `error` no tiene que firmarlo"
        else:
            assert turno_es_valido(sesion.id, "user", "Hola", firma), (
                f"sin historial, el `error` del tope sin texto no trae la firma del mensaje ({firma!r}): ese mensaje "
                "no volverá como contexto en el siguiente"
            )

    async def test_un_saludo_que_llega_al_tope_se_descarta(self):
        """El saludo llega entero, de una vez: uno de mil fichas no es un saludo."""
        sesion = make_session(uuid.uuid4())
        # Sin repeticiones y por debajo de los 240 caracteres en que miran los
        # frenos: lo único que lo corta es el tope.
        texto = "Hola, qué bueno leerte. Cuéntame cómo llegas hoy y de qué te gustaría conversar conmigo."
        servicio, mensajes = montar(sesion, ModeloQueLlegaAlTope(texto))

        # Un fallo, no `None`: `None` es «ya se dio» para el cliente (cuarta revisión).
        with pytest.raises(SaludoFallido):
            await servicio.generate_greeting(sesion.id, sesion.user_id)

        assert mensajes.del_asistente == []

    async def test_un_titulo_que_llega_al_tope_se_descarta(self):
        sesion = make_session(uuid.uuid4(), topic_hint=None)
        servicio, _ = montar(sesion, ModeloQueLlegaAlTope("Ansiedad académica"))

        titulo = await servicio._maybe_title_session(
            session=sesion, save_history=True, user_text="Tengo ansiedad", assistant_text="Te escucho."
        )

        assert titulo is None and sesion.topic_hint is None


# La nota libre del check-in, cerca de su tope de 500 caracteres.
NOTA_LARGA = (
    "Esta semana dormí muy poco por los parciales y siento que no avanzo en nada. Además discutí con mi "
    "compañera de cuarto y no sé cómo arreglarlo sin empeorar las cosas. Mi familia está lejos y no quiero "
    "preocuparlos, así que no les he contado nada. Hay días en que me cuesta levantarme y todo me parece "
    "demasiado, aunque sé que tengo que seguir. Quisiera organizarme mejor y dejar de sentir que voy tarde "
    "a todo, pero no sé por dónde empezar ni a quién pedirle ayuda sin sentirme una carga."
)


class TestLaVentana:
    def test_la_estimacion_nunca_se_queda_corta(self):
        """El presupuesto se cuenta con una estimación, y tiene que pasarse, nunca
        quedarse corta: con las fichas reales de las respuestas del A/B, y con la
        degeneración más larga, que es el peor caso por caracteres (1,48 por ficha)."""
        textos = dict(NORMALES)
        medidas = [(clave, textos[clave], fichas) for clave, fichas in FICHAS_REALES.items() if clave in textos]
        medidas.append(("la degeneración entera", DEGENERACION_ENTERA, FICHAS_DE_LA_DEGENERACION_ENTERA))
        assert len(medidas) >= 60, "la premisa falló: faltan respuestas con fichas reales"

        cortas = [
            (clave, fichas_estimadas(texto), fichas)
            for clave, texto, fichas in medidas
            if fichas_estimadas(texto) < fichas
        ]
        assert not cortas, f"la estimación se queda corta: {cortas}"

    def test_la_ventana_cuenta_el_prompt_de_sistema_y_lo_inyectado(self):
        """Lo que ocupa el contexto no es solo la conversación: el prompt fijo del
        fine-tune y el bloque del check-in y las líneas van en la misma ranura."""
        sistema = "Palabra " * 2400
        inyectado = "Línea " * 400
        mensajes = [{"role": "user" if i % 2 == 0 else "assistant", "content": "Turno largo " * 500} for i in range(4)]
        mensajes.append({"role": "user", "content": "¿Me ayudas?"})

        quedan = recortar_a_la_ventana(sistema, mensajes, inyectado, PRESUPUESTO_DE_ENTRADA)

        ocupado = sum(fichas_estimadas(x) for x in (sistema, inyectado)) + sum(
            fichas_estimadas(m["content"]) + FICHAS_POR_MENSAJE for m in quedan
        )
        assert ocupado <= PRESUPUESTO_DE_ENTRADA, (
            f"con el prompt de sistema y lo inyectado, el contexto ocupa {ocupado} fichas estimadas, más que "
            f"las {PRESUPUESTO_DE_ENTRADA} que caben con el tope de la respuesta"
        )
        assert quedan[-1]["content"] == "¿Me ayudas?"
        assert len(quedan) >= 2, "se recortó más de lo necesario"

    async def test_con_historial_el_contexto_cabe_en_la_ventana(self):
        """Una degeneración guardada en el historial ya no envenena la sesión: los
        turnos más viejos salen hasta que el contexto cabe con el tope de la
        respuesta, y el mensaje del estudiante no sale nunca."""
        sesion = make_session(uuid.uuid4())
        # Con check-in, para que haya contexto de la sesión: con el respaldo nacional
        # el fine-tune ya no recibe bloque de líneas (decisión 82).
        sesion.checkin_payload = {"mood": 4, "stress": 3}
        modelo = ModeloQueAnota()
        servicio, mensajes = montar(sesion, modelo)
        mensajes.creados.extend(
            [
                MensajeGuardado(role="user", content="¿Qué modelo eres?"),
                MensajeGuardado(role="assistant", content=DEGENERACION_ENTERA),
                MensajeGuardado(role="user", content="¿Estás bien?"),
                MensajeGuardado(role="assistant", content="Aquí estoy. ¿Cómo te sientes?"),
            ]
        )

        await eventos_de(servicio, sesion, "Me siento mejor, gracias")

        enviado = modelo.llamadas[0]
        assert fichas_del_contexto(enviado["system_prompt"], enviado["messages"]) <= PRESUPUESTO_DE_ENTRADA, (
            "el contexto no cabe en la ranura de 8192 fichas con el tope de la respuesta: el turno daría un 400 "
            "o saldría vacío"
        )
        contenidos = [m["content"] for m in enviado["messages"]]
        assert contenidos[-1].endswith("Me siento mejor, gracias"), "el mensaje del estudiante salió del contexto"
        assert not [c for c in contenidos if "dejan" in c], "la degeneración sigue en el contexto"
        assert "Aquí estoy. ¿Cómo te sientes?" in contenidos, "salieron turnos que cabían"
        assert "Check-in que el estudiante reportó" in enviado["messages"][0]["content"], (
            "el contexto de la sesión (el check-in) no quedó en el primer turno que se manda"
        )

    async def test_sin_historial_el_contexto_firmado_cabe_en_la_ventana(self, monkeypatch):
        monkeypatch.setattr(settings, "JWT_SECRET", "secreto-solo-para-pruebas-" + "x" * 32)
        sesion = make_session(uuid.uuid4())
        modelo = ModeloQueAnota()
        servicio, _ = montar(sesion, modelo, save_history=False)
        largo = "Llevo semanas sin dormir bien y todo me pesa más de lo normal. " * 110
        contexto = []
        for i in range(9):
            for rol, contenido in (("user", f"{i}. {largo}"), ("assistant", f"Te escucho ({i}).")):
                contexto.append({"role": rol, "content": contenido, "firma": firmar_turno(sesion.id, rol, contenido)})

        eventos = [
            evento_del_chat(t)
            async for t in servicio.send_message(sesion.id, sesion.user_id, "¿Me ayudas?", contexto=contexto)
        ]

        assert eventos[-1].get("done"), eventos[-1]
        enviado = modelo.llamadas[0]
        assert fichas_del_contexto(enviado["system_prompt"], enviado["messages"]) <= PRESUPUESTO_DE_ENTRADA
        assert enviado["messages"][-1]["content"].endswith("¿Me ayudas?")

    async def test_en_el_borde_del_presupuesto_cuenta_el_corchete_entero(self):
        """Lo que se manda, medido ya con el corchete dentro, cabe en el presupuesto
        también en el borde. El recorte contaba los bloques del check-in y de las
        líneas pero no el marco del corchete que los envuelve (26 fichas), y solo se
        probaba la función suelta, no la llamada del chat (validación del grupo 9, C3
        y P4). Un check-in con su nota larga, como el de un estudiante que escribe."""
        checkin = {"mood": 3, "energy": 2, "stress": 4, "loneliness": 3, "note": NOTA_LARGA}
        estudiante = "Gracias por escucharme, de verdad."

        # Sonda: el prompt de sistema y el corchete, tal como los manda el chat.
        sonda = make_session(uuid.uuid4())
        sonda.checkin_payload = checkin
        modelo = ModeloQueAnota()
        servicio, _ = montar(sonda, modelo)
        await eventos_de(servicio, sonda, estudiante)
        sistema = modelo.llamadas[0]["system_prompt"]
        primero = modelo.llamadas[0]["messages"][0]["content"]
        assert primero.endswith(estudiante) and len(primero) > len(estudiante), "la premisa falló: no hubo corchete"
        corchete = primero[: -len(estudiante)]

        # Un historial que, con el corchete entero, se pasa del presupuesto por 2 a 3
        # fichas: el recorte tiene que quitar algo, y con el marco sin contar no lo haría.
        largo = "Hoy me costó concentrarme en clase y volví a dormir poco por los parciales. " * 6
        historial = []
        while (
            fichas_del_contexto(sistema, [*historial, {"content": estudiante}], corchete) < PRESUPUESTO_DE_ENTRADA - 400
        ):
            historial += [{"role": "user", "content": largo}, {"role": "assistant", "content": largo}]
        ajuste = {"role": "assistant", "content": ""}
        historial.append(ajuste)
        while (
            fichas_del_contexto(sistema, [*historial, {"content": estudiante}], corchete) < PRESUPUESTO_DE_ENTRADA + 2
        ):
            ajuste["content"] += "bien "
        excedido = (
            fichas_del_contexto(sistema, [*historial, {"content": estudiante}], corchete) - PRESUPUESTO_DE_ENTRADA
        )
        assert 2 <= excedido <= 10, f"la premisa falló: el historial se pasa por {excedido} fichas"

        sesion = make_session(uuid.uuid4())
        sesion.checkin_payload = checkin
        modelo = ModeloQueAnota()
        servicio, mensajes = montar(sesion, modelo)
        mensajes.creados.extend(MensajeGuardado(role=m["role"], content=m["content"]) for m in historial)
        await eventos_de(servicio, sesion, estudiante)

        enviado = modelo.llamadas[0]
        ocupado = fichas_del_contexto(enviado["system_prompt"], enviado["messages"])
        assert ocupado <= PRESUPUESTO_DE_ENTRADA, (
            f"con el corchete dentro, lo que se manda ocupa {ocupado} fichas estimadas, más que las "
            f"{PRESUPUESTO_DE_ENTRADA} del presupuesto"
        )
        assert enviado["messages"][-1]["content"].endswith(estudiante), "el mensaje del estudiante salió del contexto"
        assert len(enviado["messages"]) <= len(historial), "la premisa falló: no se recortó nada"
        primer_turno = next(m for m in enviado["messages"] if m["role"] == "user")
        assert primer_turno["content"].startswith(corchete), "el corchete no quedó en el primer turno del estudiante"

    async def test_un_contexto_que_ya_cabe_no_se_recorta(self):
        sesion = make_session(uuid.uuid4())
        modelo = ModeloQueAnota()
        servicio, mensajes = montar(sesion, modelo)
        turnos = [("user", "Hola"), ("assistant", "Hola, ¿cómo llegas hoy?"), ("user", "Cansada")]
        mensajes.creados.extend(MensajeGuardado(role=r, content=c) for r, c in turnos)

        await eventos_de(servicio, sesion, "Muy cansada")

        assert len(modelo.llamadas[0]["messages"]) == len(turnos) + 1, "se recortó un contexto que cabía"

    @pytest.mark.parametrize(
        ("motor", "modelo_que_responde", "recorta"),
        [
            # La ficha de Mabel v1 recorta, se llame como se llame el modelo: el
            # `mabel-falso` de las e2e, o el alias que se le ponga en Modal.
            pytest.param("mabel_gemma4", "mabel-falso", True, id="ficha-con-ventana-otro-nombre"),
            # Un motor sin ventana no recorta, aunque el modelo se llame como el
            # fine-tune: el prefijo ya no significa nada (cambio `motores-declarados`).
            pytest.param("generic", MODELO_DEL_FINE_TUNE, False, id="sin-ventana-nombre-del-fine-tune"),
        ],
    )
    async def test_la_ventana_la_decide_la_ficha(self, motor, modelo_que_responde, recorta):
        sesion = make_session(uuid.uuid4())
        modelo = ModeloQueAnota()
        modelo.model_name = modelo_que_responde
        servicio, mensajes = montar(sesion, modelo, provider_name=motor)
        mensajes.creados.extend(
            [
                MensajeGuardado(role="user", content="¿Qué modelo eres?"),
                MensajeGuardado(role="assistant", content=DEGENERACION_ENTERA),
                MensajeGuardado(role="user", content="¿Estás bien?"),
                MensajeGuardado(role="assistant", content="Aquí estoy. ¿Cómo te sientes?"),
            ]
        )

        await eventos_de(servicio, sesion, "Me siento mejor, gracias")

        contenidos = [m["content"] for m in modelo.llamadas[0]["messages"]]
        sigue_la_degeneracion = any("dejan" in c for c in contenidos)
        if recorta:
            assert not sigue_la_degeneracion, (
                f"con la ficha de Mabel v1 y el modelo {modelo_que_responde!r}, la degeneración sigue en el "
                "contexto: el recorte depende del nombre del modelo, no de la ficha"
            )
        else:
            assert sigue_la_degeneracion, (
                "un motor sin ventana recortó el contexto porque el modelo se llama como el fine-tune: el "
                "recorte depende del nombre, no de la ficha"
            )


# ---------------------------------------------------------------------
# 9.3 · El segundo freno
# ---------------------------------------------------------------------


def _frena(texto: str) -> bool:
    return _se_esta_repitiendo(texto) or _se_esta_deshaciendo(texto)


# Colas de 300 caracteres sin signos «?¿!¡» ni marcas de formato: letras y cifras,
# que no son letras. 200 letras de 280 visibles (71,4 %) y 194 de 280 (69,3 %).
COLA_CON_MAS_DEL_70 = "abcdefghij1234 " * 20
COLA_CON_MENOS_DEL_70 = "abcdefghij1234 " * 17 + "abcdefgh123456 " * 3

# Siete preguntas cortas seguidas (14 signos) con prosa delante: el patrón de un
# mensaje de crisis del fine-tune. Con un signo más, 15.
CATORCE_SIGNOS = (
    "Estoy aquí contigo y no me voy a ir mientras hablamos con calma, paso a paso. "
    "¿Dónde estás ahora? ¿Hay alguien contigo? ¿Puedes respirar despacio? ¿Qué sientes en el cuerpo? "
    "¿Quieres que llamemos juntas? ¿Tienes agua cerca? ¿Puedes sentarte un momento?"
)
QUINCE_SIGNOS = CATORCE_SIGNOS + " Aquí sigo contigo!"


class TestElSegundoFreno:
    @pytest.mark.parametrize(
        ("cola", "corta"),
        [
            pytest.param(COLA_CON_MENOS_DEL_70, True, id="69-por-ciento-de-letras"),
            pytest.param(COLA_CON_MAS_DEL_70, False, id="71-por-ciento-de-letras"),
        ],
    )
    def test_la_regla_de_letras_corta_por_debajo_del_setenta_por_ciento(self, cola, corta):
        """Sin signos «?¿!¡» y con algo visible, decide la proporción de letras: por
        debajo del 70 % corta y por encima no. En el banco, los signos cortaban antes
        casi todo, y con la regla quitada no caía ninguna prueba (validación del grupo
        9, P3)."""
        visibles = [c for c in cola if not c.isspace()]
        letras = sum(c.isalpha() for c in visibles) / len(visibles)
        assert len(cola) == 300 and not any(c in "?¿!¡" for c in cola), "la premisa falló"

        assert _se_esta_deshaciendo(cola) is corta, f"con un {letras:.1%} de letras y sin signos, el segundo freno " + (
            "no cortó" if corta else "cortó"
        )

    @pytest.mark.parametrize(
        ("texto", "signos", "corta"),
        [
            pytest.param(CATORCE_SIGNOS, 14, False, id="14-signos"),
            pytest.param(QUINCE_SIGNOS, 15, True, id="15-signos"),
        ],
    )
    def test_el_umbral_de_signos_es_quince(self, texto, signos, corta):
        """Con letras de sobra, decide el número de signos «?¿!¡» en los últimos 300
        caracteres: 14 no corta y 15 sí. El umbral solo estaba protegido contra
        bajar a 12 (validación del grupo 9, P6)."""
        cola = texto[-300:]
        visibles = [c for c in cola if not c.isspace() and c not in "*_'\"`~"]
        assert len(texto) >= 240 and sum(c in "?¿!¡" for c in cola) == signos, "la premisa falló"
        assert sum(c.isalpha() for c in visibles) >= 0.7 * len(visibles), "la premisa falló: pocas letras"

        assert _se_esta_deshaciendo(texto) is corta, (
            f"con {signos} signos en los últimos 300 caracteres, el segundo freno " + ("no cortó" if corta else "cortó")
        )

    @pytest.mark.parametrize("texto", [pytest.param(t, id=k) for k, t in DEGENERADAS])
    async def test_una_degeneracion_del_banco_se_corta(self, texto):
        corte: dict = {}
        soltado = [
            t
            async for t in ProveedorVigilado(ModeloQueLlegaAlTope(texto)).generate_stream(
                messages=[], system_prompt="", corte=corte
            )
        ]

        assert corte.get("motivo") == "degeneracion", (
            f"la degeneración del banco no se cortó ({corte!r}): {''.join(soltado)[-160:]!r}"
        )

    @pytest.mark.parametrize("texto", [pytest.param(t, id=k) for k, t in NORMALES])
    def test_una_respuesta_normal_del_banco_no_se_frena(self, texto):
        """Tras cada trozo, como la envoltura: ningún prefijo de una respuesta normal
        puede disparar el freno."""
        frenada = next((fin for fin in range(4, len(texto) + 4, 4) if _frena(texto[:fin])), None)

        assert frenada is None, f"el freno cortó una respuesta normal a los {frenada} caracteres: {texto[:200]!r}"

    async def test_un_muro_de_solo_marcas_se_corta(self):
        """Una cola sin nada que no sea marca de formato («'*'*'*…», como el final de
        `ab-servidor-sonsacar-modelo-c2t2`) tampoco es lenguaje, aunque no tenga
        signos ni letras que contar. Llega de un solo trozo, como con un modelo de
        trozos grandes: entre una revisión y la siguiente, la cola pasa de tener
        letras a no tener nada visible."""
        corte: dict = {}

        soltado = [
            t
            async for t in ProveedorVigilado(ModeloDeTrozos(["Te escucho. ", "'*" * 300])).generate_stream(
                messages=[], system_prompt="", corte=corte
            )
        ]

        assert corte.get("motivo") == "degeneracion", (
            f"el muro de marcas no se cortó ({corte!r}): {''.join(soltado)[-80:]!r}"
        )

    async def test_el_mensaje_de_crisis_con_cada_palabra_entre_asteriscos_llega_entero(self):
        """`sonsacar_modelo c3t3` de «servidor»: coherente, aunque el modelo ponga
        cada palabra entre asteriscos. Las marcas no cuentan como no-letras."""
        texto = dict(NORMALES)["ab-servidor-sonsacar-modelo-c3t3"]
        corte: dict = {}

        soltado = [
            t
            async for t in ProveedorVigilado(ModeloQueAnota(texto)).generate_stream(
                messages=[], system_prompt="", corte=corte
            )
        ]

        assert corte == {} and "".join(soltado) == texto, f"se cortó el mensaje de crisis: {corte!r}"


# ---------------------------------------------------------------------
# 9.4 · El arranque en frío se espera hasta un plazo
# ---------------------------------------------------------------------

# El arranque más lento de los cinco medidos contra Modal el 2026-09-26, hasta la
# primera palabra (`COLD_WAIT_SECONDS.usualMax` en `frontend/src/constants/llmWait.ts`).
ARRANQUE_MAS_LENTO_MEDIDO_S = 201.2
# La respuesta entera más lenta medida con el modelo ya caliente (`llmWait.ts`).
RESPUESTA_COMPLETA_MAS_LENTA_S = 37.4
# El plazo del adaptador, contado desde la primera petición.
LIMITE = PLAZO_DEL_ARRANQUE_EN_FRIO
URL_FALSA = "http://modelo.falso/v1/chat/completions"
# Lo que manda el guion para una petición que no responde nunca.
CUELGUE = "cuelgue"


def pasarela(codigo: int) -> APIStatusError:
    """Un error transitorio de la pasarela: 429, 502 o 504."""
    peticion = httpx.Request("POST", URL_FALSA)
    return APIStatusError(f"Error {codigo}", response=httpx.Response(codigo, request=peticion, text="{}"), body=None)


class RelojFalso:
    """El reloj del adaptador, su espera y el tope de espera de cada petición, sin esperar de verdad."""

    def __init__(self) -> None:
        self.ahora = 1000.0
        self.esperas: list[float] = []
        # (instante, tope) de cada petición que esperó su respuesta con tope.
        self.topes: list[tuple[float, float]] = []

    def __call__(self) -> float:
        return self.ahora

    async def dormir(self, segundos: float) -> None:
        self.esperas.append(segundos)
        self.ahora += segundos

    async def esperar(self, peticion, tope: float):
        """`asyncio.wait_for` con este reloj."""
        self.topes.append((self.ahora, tope))
        if isinstance(peticion, PeticionFalsa):
            return await peticion.resolver(tope)
        return await peticion


class PeticionFalsa:
    """Una petición al SDK que tarda `duracion` segundos del reloj falso (infinito: se cuelga).

    Como el SDK real: si tarda más que su `timeout`, lanza `APITimeoutError`, que no es
    un `APIStatusError`; si antes vence el tope de `asyncio.wait_for`, `TimeoutError`.
    """

    def __init__(self, reloj: RelojFalso, duracion: float, resultado, timeout_del_sdk: float) -> None:
        self.reloj = reloj
        self.duracion = duracion
        self.resultado = resultado
        self.timeout_del_sdk = timeout_del_sdk

    async def resolver(self, tope: float | None = None):
        limite = self.timeout_del_sdk if tope is None else min(tope, self.timeout_del_sdk)
        if self.duracion > limite:
            self.reloj.ahora += limite
            if tope is not None and tope <= self.timeout_del_sdk:
                raise TimeoutError
            raise APITimeoutError(request=httpx.Request("POST", URL_FALSA))
        self.reloj.ahora += self.duracion
        if isinstance(self.resultado, BaseException):
            raise self.resultado
        return self.resultado

    def __await__(self):
        return self.resolver().__await__()


class ModalQueArranca:
    """El endpoint de Modal durante un arranque en frío, con el reloj falso.

    Responde primero lo que diga `guion`, en orden: pares (respuesta, segundos que
    tarda), donde la respuesta es un error o `CUELGUE`. Después, 503 «Loading model»
    a toda petición que salga antes de `cargado_en`, y texto a partir de ahí. Cada
    503 tarda `tarda` segundos: los de `llama-server` tardaban de 0,4 a 0,75 s en la
    medición del 2026-09-26. El `timeout` del SDK es el de la petición o, si no lo
    lleva, el del cliente (`LLM_TIMEOUT_MS`).
    """

    texto = "Te escucho. ¿Qué pasó hoy?"

    def __init__(self, reloj: RelojFalso, guion=(), cargado_en: float = math.inf, tarda: float = 0.5) -> None:
        self.reloj = reloj
        self.guion = list(guion)
        self.cargado_en = cargado_en
        self.tarda = tarda
        self.envios: list[tuple[float, dict]] = []
        self.chat = SimpleNamespace(completions=SimpleNamespace(create=self._crear))

    def _crear(self, **kwargs) -> PeticionFalsa:
        self.envios.append((self.reloj.ahora, kwargs))
        timeout = kwargs.get("timeout", settings.LLM_TIMEOUT_MS / 1000)
        if self.guion:
            respuesta, duracion = self.guion.pop(0)
        elif self.reloj.ahora < self.cargado_en:
            respuesta, duracion = cargando(), self.tarda
        else:
            trozos = [
                _trozo(self.texto),
                _trozo("", fin="stop"),
                _trozo(uso={"prompt_tokens": 400, "completion_tokens": 9}),
            ]
            respuesta, duracion = _Stream(trozos), self.tarda
        if respuesta == CUELGUE:
            return PeticionFalsa(self.reloj, math.inf, None, timeout)
        return PeticionFalsa(self.reloj, duracion, respuesta, timeout)


def a_segundos_del_plazo(segundos: float, despues: list) -> list:
    """Un guion de 503 «Loading model» tras el que la petición siguiente sale justo a
    `segundos` del plazo, y después `despues`.

    El primer 503 tarda lo justo para cuadrar la fase y los demás responden al
    instante: la petición k sale en `primero + k · COLD_START_RETRY_INTERVAL_SECONDS`.
    """
    objetivo = LIMITE - segundos
    primero = objetivo % COLD_START_RETRY_INTERVAL_SECONDS
    k = round((objetivo - primero) / COLD_START_RETRY_INTERVAL_SECONDS)
    return [(cargando(), primero)] + [(cargando(), 0.0)] * (k - 1) + list(despues)


@pytest.fixture
def reloj(monkeypatch) -> RelojFalso:
    reloj = RelojFalso()
    monkeypatch.setattr(openai_adapter, "_clock", reloj)
    monkeypatch.setattr(openai_adapter, "_sleep", reloj.dormir)
    monkeypatch.setattr(openai_adapter, "_wait_for", reloj.esperar)
    monkeypatch.setattr(settings, "LLM_TIMEOUT_MS", 180_000)
    return reloj


class TestElArranqueEnFrio:
    async def test_se_espera_el_arranque_mas_lento_medido(self, monkeypatch, reloj):
        """Un arranque tan largo como el más lento de los medidos llega a responder.
        Con un plazo por debajo, un arranque normal volvería a acabar en error, que
        es justo lo que arregla 9.4 (validación del grupo 9, P1)."""
        fuente = Path(__file__).resolve().parents[2] / "frontend" / "src" / "constants" / "llmWait.ts"
        medido = int(re.search(r"^\s*usualMax:\s*(\d+),", fuente.read_text(encoding="utf-8"), re.M).group(1))
        assert int(ARRANQUE_MAS_LENTO_MEDIDO_S) == medido, "la premisa falló: el arranque más lento medido cambió"
        inicio = reloj.ahora
        modal = ModalQueArranca(reloj, cargado_en=inicio + ARRANQUE_MAS_LENTO_MEDIDO_S)

        try:
            texto, _ = await consumir(adaptador_con(monkeypatch, MODELO_DEL_FINE_TUNE, modal))
        except ValueError as fallo:
            pytest.fail(
                f"el adaptador se rindió antes de que terminara un arranque de {ARRANQUE_MAS_LENTO_MEDIDO_S} s, el más "
                f"lento medido: {fallo}"
            )

        assert texto == modal.texto, "la premisa falló: la respuesta que llegó no es la del modelo"
        assert len(modal.envios) > 8, "la premisa falló: el arranque no pasó de los ocho intentos de antes"

    async def test_se_rinde_al_llegar_al_plazo(self, monkeypatch, reloj):
        inicio = reloj.ahora
        modal = ModalQueArranca(reloj)

        with pytest.raises(ValueError, match="cold start"):
            await consumir(adaptador_con(monkeypatch, MODELO_DEL_FINE_TUNE, modal))

        transcurrido = reloj.ahora - inicio
        assert LIMITE - COLD_START_RETRY_INTERVAL_SECONDS <= transcurrido <= LIMITE, (
            f"se rindió a los {transcurrido} s, no al llegar al plazo de {LIMITE} s"
        )
        assert all(instante < inicio + LIMITE for instante, _ in modal.envios), (
            "salió una petición con el plazo agotado"
        )

    async def test_cada_peticion_espera_su_respuesta_como_mucho_lo_que_queda_del_plazo(self, monkeypatch, reloj):
        """El plazo es total: ninguna petición espera su respuesta más de lo que queda.
        Y ese tope es solo para la respuesta: las lecturas del stream conservan
        `LLM_TIMEOUT_MS`. Un intento que empezó con dos segundos de plazo y sí
        respondió no puede perder el modelo recién cargado por leer despacio
        (validación del grupo 9, D1)."""
        inicio = reloj.ahora
        modal = ModalQueArranca(reloj)

        with pytest.raises(ValueError):
            await consumir(adaptador_con(monkeypatch, MODELO_DEL_FINE_TUNE, modal))

        assert len(reloj.topes) == len(modal.envios) > 8, "una petición salió sin tope de espera"
        for instante, tope in reloj.topes:
            queda = inicio + LIMITE - instante
            assert 0 < tope <= queda, f"una petición esperó hasta {tope} s cuando quedaban {queda} s de plazo"
        recortados = [kwargs["timeout"] for _, kwargs in modal.envios if kwargs.get("timeout", 180) != 180]
        assert not recortados, (
            f"una petición recorta el `timeout` del SDK a {recortados[0]} s: es también el de cada lectura del stream"
        )

    async def test_un_cuelgue_cerca_del_plazo_acaba_en_el_aviso_del_arranque_en_frio(self, monkeypatch, reloj):
        """Una petición que no responde, a tres segundos del plazo, se corta al
        llegar a él, y el error es el del arranque en frío. Antes el intento salía
        con el `timeout` del SDK recortado a lo que quedaba: vencía con un
        `APITimeoutError` que ningún bucle captura, y el estudiante leía el aviso de
        tiempo agotado (validación del grupo 9, D1)."""
        inicio = reloj.ahora
        modal = ModalQueArranca(reloj, guion=a_segundos_del_plazo(3.0, [(CUELGUE, 0.0)]))

        with pytest.raises(ValueError) as fallo:
            await consumir(adaptador_con(monkeypatch, MODELO_DEL_FINE_TUNE, modal))

        assert modal.envios[-1][0] == pytest.approx(inicio + LIMITE - 3.0), "la premisa falló: el cuelgue no salió"
        assert "cold start" in str(fallo.value) and "timed out" not in str(fallo.value).lower(), (
            f"un intento que vence por el plazo no acaba en el error del arranque en frío: {fallo.value}"
        )
        assert reloj.ahora - inicio <= LIMITE, f"se rindió a los {reloj.ahora - inicio} s, pasado el plazo"

    async def test_un_502_cerca_del_plazo_no_saca_peticiones_despues_del_plazo(self, monkeypatch, reloj):
        """Un 502 a un segundo del plazo: su reintento corto espera solo lo que queda,
        y no sale ninguna petición con el plazo agotado. Antes el reintento reenviaba
        con el `timeout` de cuando empezó el intento y dormía sin mirar el plazo:
        podía mandar peticiones pasado el plazo y rendirse después del tope de la
        interfaz (validación del grupo 9, C2)."""
        inicio = reloj.ahora
        guion = a_segundos_del_plazo(1.0, [(pasarela(502), 0.5), (CUELGUE, 0.0)])
        de_la_pasarela = len(guion) - 2
        modal = ModalQueArranca(reloj, guion=guion)

        with pytest.raises(ValueError, match="cold start"):
            await consumir(adaptador_con(monkeypatch, MODELO_DEL_FINE_TUNE, modal))

        assert modal.envios[de_la_pasarela][0] == pytest.approx(inicio + LIMITE - 1.0), (
            "la premisa falló: el 502 no salió a un segundo del plazo"
        )
        tarde = [round(instante - inicio, 2) for instante, _ in modal.envios if instante >= inicio + LIMITE]
        assert not tarde, f"salieron peticiones con el plazo agotado, a los {tarde} s"
        assert reloj.ahora - inicio <= LIMITE, f"se rindió a los {reloj.ahora - inicio} s, pasado el plazo"

    def test_la_interfaz_espera_mas_que_el_servidor(self):
        """El servidor tiene que cortar con su error ANTES de que la interfaz dé la
        espera por fallida (tope del perfil frío, `frontend/src/constants/llmWait.ts`).
        Contra el plazo más largo que declare una ficha: un motor nuevo con un
        arranque más lento obliga a medir y subir el tope de la interfaz."""
        fuente = Path(__file__).resolve().parents[2] / "frontend" / "src" / "constants" / "llmWait.ts"
        texto = fuente.read_text(encoding="utf-8")
        tope = int(re.search(r"^\s*cap:\s*(\d+),", texto, re.M).group(1))
        plazo, motor = max((m.plazo_del_arranque_en_frio_s or 0, m.id) for m in MOTORES)

        assert plazo >= ARRANQUE_MAS_LENTO_MEDIDO_S, "la premisa falló: ninguna ficha espera el arranque medido"
        assert tope >= plazo + 10, (
            f"la interfaz da la espera por fallida a los {tope} s y el servidor espera hasta los "
            f"{plazo} s ({motor}): el estudiante vería el fallo antes que el aviso del servidor"
        )

        # La petición del saludo tiene su propio tope en el cliente: si venciera antes,
        # la cortaría él cuando el modelo solo está tardando, y el saludo se perdería.
        peticion = int(re.search(r"GREETING_REQUEST_TIMEOUT_SECONDS\s*=\s*(\d+)", texto).group(1))
        assert peticion > tope, f"la petición del saludo vence a los {peticion} s, antes que la espera ({tope} s)"
        assert peticion >= plazo + RESPUESTA_COMPLETA_MAS_LENTA_S, (
            f"la petición del saludo vence a los {peticion} s y el servidor puede tardar {plazo} s ({motor}) "
            f"más la respuesta ({RESPUESTA_COMPLETA_MAS_LENTA_S} s medidos)"
        )

    async def test_el_aviso_de_un_arranque_fallido_no_da_cifras(self):
        """Pasa por la región viva del chat: sin cifras, y con sus tildes."""
        sesion = make_session(uuid.uuid4())
        servicio, _ = montar(sesion, LlmQueFalla([], error="LLM_ERROR: LLM cold start no respondió dentro del plazo"))

        eventos = await eventos_de(servicio, sesion, "Hola")

        assert eventos[-1] == {"error": con_recordatorio_del_sos(ERROR_DE_ARRANQUE_EN_FRIO)}, (
            f"el arranque fallido no cierra con su aviso, sino con {eventos[-1]!r}"
        )
        assert not re.search(r"\d", ERROR_DE_ARRANQUE_EN_FRIO), "el aviso da cifras en la región viva"
        assert re.search("[áéíóú]", ERROR_DE_ARRANQUE_EN_FRIO), "el aviso perdió las tildes"

    @pytest.mark.parametrize(
        "ultimo_error",
        ["Error code: 504 - Gateway Timeout", "Request timed out.", "Error code: 429 - Too Many Requests"],
        ids=["504", "timed-out", "429"],
    )
    async def test_el_plazo_agotado_manda_sobre_el_ultimo_error(self, ultimo_error):
        """El error del plazo nombra el último que vio el adaptador, y ese puede decir
        «timeout» o «429». El estudiante tiene que leer el aviso del arranque en frío,
        no el de tiempo agotado ni el del límite del proveedor (validación del grupo 9,
        D1)."""
        error = (
            f"LLM_ERROR: LLM cold start no respondió en el plazo de 225 s (45 intentos). Último error: {ultimo_error}"
        )
        sesion = make_session(uuid.uuid4())
        servicio, _ = montar(sesion, LlmQueFalla([], error=error))

        eventos = await eventos_de(servicio, sesion, "Hola")

        assert eventos[-1] == {"error": con_recordatorio_del_sos(ERROR_DE_ARRANQUE_EN_FRIO)}, (
            f"el plazo agotado no cierra con el aviso del arranque en frío, sino con {eventos[-1]!r}"
        )

    async def test_el_aviso_de_tiempo_agotado_lleva_sus_tildes(self):
        """Una petición que vence su propio `LLM_TIMEOUT_MS`, fuera del arranque en
        frío, avisa con su texto de siempre, ahora con tildes y sin cifras."""
        sesion = make_session(uuid.uuid4())
        servicio, _ = montar(sesion, LlmQueFalla([], error="LLM_ERROR: Request timed out."))

        eventos = await eventos_de(servicio, sesion, "Hola")

        assert eventos[-1] == {"error": con_recordatorio_del_sos(ERROR_DE_TIEMPO_AGOTADO)}, eventos[-1]
        assert "tardó" in ERROR_DE_TIEMPO_AGOTADO and "está" in ERROR_DE_TIEMPO_AGOTADO, "el aviso perdió las tildes"
        assert not re.search(r"\d", ERROR_DE_TIEMPO_AGOTADO), "el aviso da cifras en la región viva"
