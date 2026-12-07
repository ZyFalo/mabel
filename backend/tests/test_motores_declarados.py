"""Cada motor es una ficha declarada en un solo sitio (cambio `motores-declarados`, 2026-10-17).

Qué protege. El PO quiere que la plataforma sobreviva al modelo: «que cualquiera
pueda poner el modelo que quiera y ponerlo a correr sobre nuestro proyecto»
(adicional 2). Hasta este cambio, los dos motores estaban escritos a mano en nueve
sitios del servidor y del cliente, y los ajustes del fine-tune se encendían por el
prefijo del nombre del modelo. Ahora todo lo de un motor vive en su ficha
(`app/services/llm/motores.py`), y esta batería lo sostiene:

- la comprobación del registro, que impide arrancar con una ficha mal declarada;
- las dos fichas de hoy, con los ajustes medidos de Mabel v1 (decisión 38) y Gemini
  de respaldo (decisión 31);
- lo ya guardado (ids, alias, `LLM_PROVIDER`) sigue valiendo;
- la fábrica, el sondeo, el panel y el filtro de identidad leen la ficha;
- y el guardián: ningún nombre de motor escrito fuera del registro, ni en
  `backend/app` ni en `frontend/src`.

Sin red ni base de datos.
"""

from __future__ import annotations

import ast
import inspect
import json
import os
import re
import subprocess
import sys
import textwrap
import uuid
from dataclasses import replace
from pathlib import Path

import pytest
from dotenv import dotenv_values

from app.core.config import Settings, settings
from app.models.system_config import SystemConfig
from app.routers.llm_health_router import _health_target_for, _motor
from app.schemas.admin import LLMInfoResponse
from app.services.admin.config_service import AdminConfigService, validate_llm_provider_active
from app.services.llm import get_llm_provider, vigilancia
from app.services.llm import motores as registro
from app.services.llm.motores import (
    GEMINI,
    MABEL_GEMMA4_V1,
    MOTOR_POR_DEFECTO,
    MOTOR_SIN_DECLARAR,
    MOTORES,
    Adaptador,
    DelEntorno,
    comprobar_el_registro,
    ficha,
    ficha_de,
    ids_declarados,
)
from app.services.llm.prompts import MABEL_GEMMA4_SYSTEM_PROMPT, MABEL_GENERICO_SYSTEM_PROMPT
from tests.test_admin_config import BaseConSystemConfig
from tests.test_proveedor_vigilado import BaseConElProveedorActivo

BACKEND = Path(__file__).resolve().parents[1]
APP = BACKEND / "app"
REGISTRO = APP / "services" / "llm" / "motores.py"
CLIENTE = BACKEND.parent / "frontend" / "src"
PLANTILLA = BACKEND.parent / ".env.example"


# ---------------------------------------------------------------------
# 1. La comprobación del registro
# ---------------------------------------------------------------------


class TestLaComprobacion:
    def test_el_registro_de_hoy_pasa_la_comprobacion(self):
        comprobar_el_registro()

        assert MOTORES == (MABEL_GEMMA4_V1, GEMINI), "las fichas de hoy son Mabel-Gemma4 v1 y Gemini, en ese orden"
        assert MOTOR_POR_DEFECTO in MOTORES

    @pytest.mark.parametrize(
        ("cambios", "regla"),
        [
            pytest.param({"direccion": None}, "necesita su dirección", id="compatible-sin-direccion"),
            pytest.param({"plazo_del_arranque_en_frio_s": None}, "plazo total del arranque", id="compatible-sin-plazo"),
            pytest.param({"tope_de_respuesta": None}, "necesita su tope de respuesta", id="ventana-sin-tope"),
            pytest.param({"margen_de_la_ventana": 8000}, "no deja sitio", id="ventana-sin-presupuesto"),
            pytest.param({"modelo": DelEntorno("LLM_MODELO")}, "LLM_MODELO", id="variable-que-no-existe"),
            pytest.param({"familias_vetadas": ("Gemma",)}, "minúsculas", id="nombre-vetado-con-mayuscula"),
            pytest.param({"empresas_vetadas": ("meta ai",)}, "minúsculas", id="nombre-vetado-con-espacio"),
            pytest.param({"id": "Mabel-V2"}, "su id", id="id-con-mayusculas-y-guion"),
            pytest.param({"alias": ("Openai-Compat",)}, "su alias", id="alias-con-mayusculas-y-guion"),
            pytest.param({"nombre": " "}, "nombre que ve el administrador", id="sin-nombre"),
            pytest.param({"tiempo_de_espera_ms": 0}, "tiempo de espera", id="sin-tiempo"),
        ],
    )
    def test_una_ficha_mal_declarada_no_arranca(self, cambios, regla):
        cambios = dict(cambios)
        mal = replace(
            MABEL_GEMMA4_V1, id=cambios.pop("id", "ficha_de_prueba"), alias=cambios.pop("alias", ()), **cambios
        )

        with pytest.raises(ValueError, match="mal declarada") as error:
            comprobar_el_registro((mal,))

        assert mal.id in str(error.value), f"el error no nombra la ficha: {error.value}"
        assert regla in str(error.value), f"el error no dice qué regla incumple: {error.value}"

    def test_dos_fichas_no_comparten_id_ni_alias(self):
        repetida = replace(GEMINI, id="otra", alias=("openai_compat",))

        with pytest.raises(ValueError, match="openai_compat"):
            comprobar_el_registro((MABEL_GEMMA4_V1, repetida))

    def test_el_sdk_no_puede_anadir_campos_a_la_peticion(self):
        with pytest.raises(ValueError, match="solo el adaptador compatible"):
            comprobar_el_registro((replace(GEMINI, sin_razonamiento={"x": 1}),))
        with pytest.raises(ValueError, match="solo el adaptador compatible"):
            comprobar_el_registro((replace(GEMINI, muestreo={"temperature": 0.7}),))

    def test_el_muestreo_lleva_numeros(self):
        # También lo que no es un diccionario, o un número sin nombre: antes, una lista
        # tumbaba el arranque con un AttributeError en vez de nombrar la ficha.
        for raro in (
            {"temperature": "0.7"},
            {"repeat_last_n": True},
            {"top_p": None},
            [("temperature", 0.7)],
            {"": 0.7},
            {"temperature": float("nan")},
            {"top_p": float("inf")},
        ):
            with pytest.raises(ValueError, match="su muestreo lleva números"):
                comprobar_el_registro((replace(MABEL_GEMMA4_V1, muestreo=raro),))

    def test_el_muestreo_no_pisa_lo_que_la_peticion_ya_lleva(self):
        """El SDK pone el cuerpo extra encima de los parámetros con nombre: un `max_tokens`
        en el muestreo anularía el tope del título (64) y el de la prueba del panel."""
        for pisa in ({"max_tokens": 2048}, {"stream": 0}, {"model": 1}, {"chat_template_kwargs": 0}):
            with pytest.raises(ValueError, match="su muestreo pisaría lo que la petición ya lleva"):
                comprobar_el_registro((replace(MABEL_GEMMA4_V1, muestreo=pisa),))


# ---------------------------------------------------------------------
# 2. Las fichas de hoy
# ---------------------------------------------------------------------


class TestLasFichasDeHoy:
    def test_mabel_v1_conserva_sus_ajustes_medidos(self):
        """Decisión 38: sin modelo nuevo, la ficha de Mabel v1 conserva su prompt fijo
        y los ajustes que el PO decidió el 2026-09-26 (grupo 9 de
        `seguridad-del-estudiante`). Escritos con su valor: comparar con la ficha
        dejaría pasar cualquier cambio."""
        m = MABEL_GEMMA4_V1
        assert m.id == "mabel_gemma4" and m.alias == ("openai_compat",)
        assert m.adaptador is Adaptador.COMPATIBLE_CON_OPENAI
        assert m.prompt == MABEL_GEMMA4_SYSTEM_PROMPT and m.prompt_fijo is True
        assert m.sin_razonamiento == {"chat_template_kwargs": {"enable_thinking": False}}
        # El muestreo medido el 2026-12-02 (0 de 204 respuestas rotas, frente a 10 de 204).
        assert m.muestreo == {
            "temperature": 0.7,
            "top_p": 0.9,
            "min_p": 0.1,
            "repeat_penalty": 1.05,
            "repeat_last_n": 128,
        }
        assert (m.tope_de_respuesta, m.tope_del_titulo) == (1000, 64)
        assert (m.ventana_de_contexto, m.margen_de_la_ventana) == (8192, 256)
        assert m.presupuesto_de_entrada == 8192 - 1000 - 256
        assert m.plazo_del_arranque_en_frio_s == 225
        # Las variables de siempre: así producción sigue con su dirección de Modal,
        # su alias del modelo y sus 180 s por petición.
        assert m.direccion == DelEntorno("LLM_BASE_URL")
        assert m.modelo == DelEntorno("LLM_MODEL")
        assert m.tiempo_de_espera_ms == DelEntorno("LLM_TIMEOUT_MS")
        assert m.clave == (DelEntorno("LLM_API_KEY"), DelEntorno("GEMINI_API_KEY"))
        assert (m.familias_vetadas, m.empresas_vetadas) == (("gemma",), ("google", "deepmind"))
        assert m.aviso_al_elegirlo is None, "volver al motor del estudio no tiene que pedir confirmación"

    def test_gemini_de_respaldo_conserva_lo_de_siempre(self):
        g = GEMINI
        assert g.id == "gemini" and g.alias == ("gemini_native",)
        assert g.adaptador is Adaptador.SDK_DE_GEMINI
        assert g.prompt == MABEL_GENERICO_SYSTEM_PROMPT and g.prompt_fijo is False
        assert g.modelo == DelEntorno("GEMINI_MODEL")
        assert g.tiempo_de_espera_ms == DelEntorno("GEMINI_TIMEOUT_MS")
        assert g.clave == (DelEntorno("GEMINI_API_KEY"), DelEntorno("LLM_API_KEY"))
        assert g.direccion is None and g.sondeo == "https://generativelanguage.googleapis.com/v1beta/openai/models"
        assert (g.sin_razonamiento, g.muestreo, g.tope_de_respuesta, g.tope_del_titulo, g.ventana_de_contexto) == (
            None,
            None,
            None,
            None,
            None,
        ), "Gemini nunca recibió los ajustes del fine-tune: su capa compatible los rechaza"
        assert g.aviso_al_elegirlo and "Google" in g.aviso_al_elegirlo, (
            "activar Gemini tiene que avisar de que los mensajes salen hacia Google"
        )

    def test_los_valores_salen_del_entorno_al_usarse(self, monkeypatch):
        monkeypatch.setattr(settings, "LLM_MODEL", "un-alias-cualquiera")
        monkeypatch.setattr(settings, "LLM_API_KEY", "")
        monkeypatch.setattr(settings, "GEMINI_API_KEY", "clave-de-respaldo")

        assert MABEL_GEMMA4_V1.modelo_efectivo() == "un-alias-cualquiera"
        assert MABEL_GEMMA4_V1.clave_efectiva() == "clave-de-respaldo"
        assert MABEL_GEMMA4_V1.variable_de_la_clave() == "GEMINI_API_KEY"


# ---------------------------------------------------------------------
# 3. Lo guardado sigue valiendo
# ---------------------------------------------------------------------


class TestLoGuardadoSigueValiendo:
    @pytest.mark.parametrize(
        ("guardado", "esperado"),
        [
            ("mabel_gemma4", "mabel_gemma4"),
            ("gemini", "gemini"),
            ("openai_compat", "mabel_gemma4"),
            ("gemini_native", "gemini"),
            ("  Gemini  ", "gemini"),
            ("MABEL_GEMMA4", "mabel_gemma4"),
        ],
    )
    async def test_los_valores_guardados_y_los_alias_siguen_valiendo(self, guardado, esperado, monkeypatch):
        monkeypatch.setattr(settings, "LLM_PROVIDER", "")

        assert ficha(guardado).id == esperado
        _, desde_la_base = await get_llm_provider(BaseConElProveedorActivo(guardado))
        assert desde_la_base == esperado, f"`llm_provider_active = {guardado!r}` ya no resuelve a {esperado!r}"
        monkeypatch.setattr(settings, "LLM_PROVIDER", guardado)
        _, desde_el_entorno = await get_llm_provider(None)
        assert desde_el_entorno == esperado, f"`LLM_PROVIDER={guardado}` ya no resuelve a {esperado!r}"

    async def test_sin_LLM_PROVIDER_responde_el_motor_por_defecto(self, monkeypatch):
        monkeypatch.setattr(settings, "LLM_PROVIDER", "")

        _, motor = await get_llm_provider(None)

        assert motor == MOTOR_POR_DEFECTO.id == "mabel_gemma4"

    async def test_un_LLM_PROVIDER_desconocido_avisa_y_responde_el_motor_por_defecto(self, monkeypatch, caplog):
        monkeypatch.setattr(settings, "LLM_PROVIDER", "ollama")

        _, motor = await get_llm_provider(None)

        assert motor == MOTOR_POR_DEFECTO.id
        assert "ollama" in caplog.text, "un valor desconocido de LLM_PROVIDER volvió a caer en silencio"

    def test_un_nombre_sin_declarar_recibe_un_motor_sin_ajustes(self):
        """Las pruebas construyen el chat con `"generic"`: recibe lo que hasta este
        cambio recibía cualquier nombre que no fuera el del fine-tune."""
        sin_declarar = ficha_de("generic")

        assert sin_declarar is MOTOR_SIN_DECLARAR
        assert sin_declarar.prompt == MABEL_GENERICO_SYSTEM_PROMPT and sin_declarar.prompt_fijo is False
        assert (sin_declarar.presupuesto_de_entrada, sin_declarar.tope_del_titulo) == (None, None)
        assert ficha_de(None) is MOTOR_POR_DEFECTO


# ---------------------------------------------------------------------
# 4. La fábrica y el sondeo
# ---------------------------------------------------------------------

ADAPTADOR_DE = {Adaptador.COMPATIBLE_CON_OPENAI: "OpenAICompatAdapter", Adaptador.SDK_DE_GEMINI: "GeminiAdapter"}


class TestLaFabrica:
    @pytest.mark.parametrize("motor", MOTORES, ids=lambda motor: motor.id)
    async def test_cada_ficha_recibe_su_adaptador(self, motor, monkeypatch):
        monkeypatch.setattr(settings, "LLM_MODEL", "modelo-compatible-de-prueba")
        monkeypatch.setattr(settings, "GEMINI_MODEL", "modelo-de-gemini-de-prueba")
        monkeypatch.setattr(settings, "LLM_BASE_URL", "https://servidor.de.prueba/v1")

        adaptador, id_del_motor = await get_llm_provider(BaseConElProveedorActivo(motor.id))

        assert type(adaptador).__name__ == ADAPTADOR_DE[motor.adaptador], (
            f"el motor {motor.id} declara {motor.adaptador.value} y recibió {type(adaptador).__name__}"
        )
        assert adaptador.ficha is motor, "el adaptador no se construyó con la ficha del motor activo"
        assert adaptador.model_name == motor.modelo_efectivo()
        assert id_del_motor == motor.id


class TestElSondeo:
    @pytest.mark.parametrize("motor", MOTORES, ids=lambda motor: motor.id)
    def test_cada_ficha_sondea_su_direccion_con_su_clave(self, motor, monkeypatch):
        monkeypatch.setattr(settings, "LLM_BASE_URL", "https://servidor.de.prueba/v1/")
        monkeypatch.setattr(settings, "LLM_API_KEY", "clave-del-servidor-compatible")
        monkeypatch.setattr(settings, "GEMINI_API_KEY", "clave-de-gemini")

        url, autorizacion = _health_target_for(motor.id)

        assert url == motor.direccion_del_sondeo(), f"el sondeo de {motor.id} va a {url!r}"
        assert autorizacion == f"Bearer {motor.clave_efectiva()}"
        if motor is MABEL_GEMMA4_V1:
            assert url == "https://servidor.de.prueba/v1/models"
            assert autorizacion == "Bearer clave-del-servidor-compatible"
        if motor is GEMINI:
            assert url == GEMINI.sondeo and autorizacion == "Bearer clave-de-gemini"

    @pytest.mark.parametrize("motor", MOTORES, ids=lambda motor: motor.id)
    def test_la_salud_lleva_el_nombre_que_declara_la_ficha(self, motor):
        assert _motor(motor.id) == {"provider": motor.id, "provider_label": motor.nombre}


# ---------------------------------------------------------------------
# 5. El panel
# ---------------------------------------------------------------------


class TestElPanel:
    async def test_el_panel_recibe_todas_las_fichas(self, monkeypatch):
        monkeypatch.setattr(settings, "LLM_API_KEY", "clave-secreta-del-servidor-1234567")
        monkeypatch.setattr(settings, "GEMINI_API_KEY", "clave-secreta-de-gemini-7654321")
        servicio = AdminConfigService(BaseConSystemConfig([SystemConfig(key="llm_provider_active", value="gemini")]))

        info = await servicio.get_llm_info()

        LLMInfoResponse(**info)  # el contrato de la ruta lo admite
        fichas = {f["id"]: f for f in info["engines"]}
        assert list(fichas) == list(ids_declarados()), "el panel no recibe las fichas declaradas, en su orden"
        assert [f["id"] for f in info["engines"] if f["active"]] == ["gemini"] == [info["provider"]]
        assert fichas["mabel_gemma4"]["base_url_env"] == "LLM_BASE_URL"
        assert fichas["mabel_gemma4"]["model_env"] == "LLM_MODEL"
        assert fichas["mabel_gemma4"]["timeout_env"] == "LLM_TIMEOUT_MS"
        assert fichas["mabel_gemma4"]["api_key_env"] == ["LLM_API_KEY", "GEMINI_API_KEY"]
        assert fichas["mabel_gemma4"]["reasoning_off"] == {"chat_template_kwargs": {"enable_thinking": False}}
        assert fichas["mabel_gemma4"]["input_budget"] == 8192 - 1000 - 256
        assert fichas["gemini"]["base_url"] is None and fichas["gemini"]["model_env"] == "GEMINI_MODEL"
        assert fichas["gemini"]["warning_on_select"] == GEMINI.aviso_al_elegirlo
        en_claro = json.dumps(info, default=str)
        assert (
            "clave-secreta-del-servidor-1234567" not in en_claro and "clave-secreta-de-gemini-7654321" not in en_claro
        ), "una clave salió en claro hacia el panel"
        assert fichas["gemini"]["api_key_masked"].endswith("4321")

    @pytest.mark.parametrize("motor", MOTORES, ids=lambda motor: motor.id)
    def test_cada_motor_declarado_se_puede_elegir(self, motor, monkeypatch):
        monkeypatch.setattr(settings, "LLM_BASE_URL", "https://servidor.de.prueba/v1")

        validate_llm_provider_active(motor.id)

    @pytest.mark.parametrize("valor", ["inventado", "openai_compat", "gemini_native", "", " gemini", 3, None], ids=repr)
    def test_solo_se_elige_un_motor_declarado(self, valor):
        """El panel escribe un id; los alias solo se aceptan al leer lo guardado."""
        with pytest.raises(ValueError, match="INVALID_VALUE") as error:
            validate_llm_provider_active(valor)

        assert all(declarado in str(error.value) for declarado in ids_declarados()), (
            f"el error no dice qué motores hay: {error.value}"
        )


# ---------------------------------------------------------------------
# 5.bis Los valores por defecto y un motor sin configurar
# ---------------------------------------------------------------------
#
# Revisión de la integración (2026-10-18). La ficha de Mabel v1 manda siempre sus
# ajustes, y `Settings` apuntaba por defecto `LLM_BASE_URL`/`LLM_MODEL` al endpoint
# compatible de Gemini, que los rechaza con un 400: un clon nuevo, con la ficha de
# Mabel activa (la siembra la migración 013), fallaba en cada mensaje, saludo y
# título. El PO quiere que cualquiera lo clone y lo levante con la documentación
# (adicional 3), también con solo una clave de Gemini.


class _ClienteQueApunta:
    """Un `AsyncOpenAI` falso que anota si alguien llegó a pedirle algo."""

    peticiones: list = []

    def __init__(self, **_):
        self.chat = type("Chat", (), {"completions": type("Completions", (), {"create": self._crear})()})()

    async def _crear(self, **peticion):
        type(self).peticiones.append(peticion)
        raise RuntimeError("salió una petición hacia el servidor del modelo")


class _HttpQueApunta:
    """Un `httpx.AsyncClient` falso que anota cada sondeo."""

    sondeos: list = []

    def __init__(self, **_):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *_):
        return False

    async def get(self, url, **_):
        type(self).sondeos.append(url)
        raise RuntimeError("salió un sondeo hacia el servidor del modelo")


class TestLosValoresPorDefecto:
    def test_por_defecto_la_ficha_de_mabel_no_apunta_al_endpoint_de_gemini(self):
        """Lo que da `Settings` sin `.env` ni variables: lo que tiene un clon nuevo."""
        direccion = Settings.model_fields["LLM_BASE_URL"].default
        modelo = Settings.model_fields["LLM_MODEL"].default

        assert MABEL_GEMMA4_V1.direccion == DelEntorno("LLM_BASE_URL"), (
            "la premisa falló: la ficha ya no lee LLM_BASE_URL"
        )
        assert "googleapis" not in direccion and "gemini" not in modelo.lower(), (
            f"por defecto, la ficha de Mabel apunta a {direccion!r} con {modelo!r} y le manda "
            f"{MABEL_GEMMA4_V1.sin_razonamiento}: la capa compatible de Gemini lo rechaza con un 400, "
            "y un clon nuevo falla en cada mensaje"
        )

    def test_sin_direccion_la_ficha_de_mabel_dice_lo_que_le_falta(self, monkeypatch):
        monkeypatch.setattr(settings, "LLM_BASE_URL", "  ")

        assert MABEL_GEMMA4_V1.lo_que_falta() == "LLM_BASE_URL"
        assert [motor.id for motor, _ in registro.fichas_sin_configurar()] == ["mabel_gemma4"]
        monkeypatch.setattr(settings, "LLM_BASE_URL", "https://servidor.de.prueba/v1")
        assert MABEL_GEMMA4_V1.lo_que_falta() is None

    async def test_con_solo_la_clave_de_gemini_responde_gemini(self, monkeypatch):
        """Lo que dicen `.env.example` y `docs/LOCAL_DEV_SETUP.md`: `GEMINI_API_KEY` y
        `LLM_PROVIDER` con el id de Gemini. La base sigue con la ficha de Mabel, que
        siembra la migración 013."""
        monkeypatch.setattr(settings, "LLM_BASE_URL", "")
        monkeypatch.setattr(settings, "LLM_PROVIDER", GEMINI.id)
        monkeypatch.setattr(settings, "GEMINI_API_KEY", "clave-de-gemini-de-prueba")

        adaptador, motor = await get_llm_provider(BaseConElProveedorActivo(MABEL_GEMMA4_V1.id))

        assert motor == GEMINI.id and type(adaptador).__name__ == "GeminiAdapter", (
            f"con solo la clave de Gemini responde {motor!r} ({type(adaptador).__name__}): la ficha de Mabel, sin "
            "dirección, se queda activa y el clon falla en cada mensaje"
        )

    @pytest.mark.skipif(not PLANTILLA.exists(), reason="sin .env.example: no es un checkout del repositorio")
    async def test_la_plantilla_con_solo_la_clave_de_gemini_responde_gemini(self, monkeypatch):
        """`cp .env.example .env` y poner `GEMINI_API_KEY`, como dice `docs/LOCAL_DEV_SETUP.md`.

        El marcador de `LLM_BASE_URL` (`https://<workspace>--…`) no es una dirección:
        la ficha de Mabel queda sin configurar y responde la de `LLM_PROVIDER`."""
        plantilla = dotenv_values(PLANTILLA)
        for variable in ("LLM_PROVIDER", "LLM_BASE_URL", "LLM_MODEL", "LLM_API_KEY"):
            monkeypatch.setattr(settings, variable, plantilla[variable] or "")
        monkeypatch.setattr(settings, "GEMINI_API_KEY", "clave-de-gemini-de-prueba")

        _, motor = await get_llm_provider(BaseConElProveedorActivo(MABEL_GEMMA4_V1.id))

        assert MABEL_GEMMA4_V1.lo_que_falta() == "LLM_BASE_URL", "el marcador de la plantilla cuenta como dirección"
        assert motor == GEMINI.id, (
            f"con la plantilla y solo la clave de Gemini responde {motor!r}: el clon falla en cada mensaje"
        )

    async def test_una_ficha_guardada_y_configurada_sigue_mandando(self, monkeypatch):
        """Producción: la base dice Mabel y `LLM_BASE_URL` apunta a Modal. `LLM_PROVIDER` no pinta nada."""
        monkeypatch.setattr(settings, "LLM_BASE_URL", "https://modal.de.prueba/v1")
        monkeypatch.setattr(settings, "LLM_PROVIDER", GEMINI.id)

        _, motor = await get_llm_provider(BaseConElProveedorActivo(MABEL_GEMMA4_V1.id))

        assert motor == MABEL_GEMMA4_V1.id, "el entorno le quitó la palabra a la base con la ficha guardada configurada"

    async def test_un_motor_sin_configurar_no_llama_a_nadie(self, monkeypatch):
        """Sin dirección, el cliente de OpenAI iría a la API de OpenAI, o a ninguna parte."""
        from app.services.llm import openai_adapter

        monkeypatch.setattr(settings, "LLM_BASE_URL", "")
        monkeypatch.setattr(settings, "LLM_PROVIDER", "")
        monkeypatch.setattr(openai_adapter, "AsyncOpenAI", _ClienteQueApunta)
        _ClienteQueApunta.peticiones = []

        adaptador, motor = await get_llm_provider(BaseConElProveedorActivo(MABEL_GEMMA4_V1.id))
        with pytest.raises(ValueError) as error:
            async for _ in adaptador.generate_stream(messages=[{"role": "user", "content": "Hola"}], system_prompt=""):
                pass

        assert not _ClienteQueApunta.peticiones, "un motor sin dirección mandó la petición igual"
        assert motor == MABEL_GEMMA4_V1.id
        assert "LLM_BASE_URL" in str(error.value), f"el error no dice qué falta: {error.value}"
        assert isinstance(error.value, registro.MotorSinConfigurar)

    def test_no_se_elige_desde_el_panel_un_motor_sin_configurar(self, monkeypatch):
        monkeypatch.setattr(settings, "LLM_BASE_URL", "")

        with pytest.raises(ValueError, match="LLM_BASE_URL"):
            validate_llm_provider_active(MABEL_GEMMA4_V1.id)
        validate_llm_provider_active(GEMINI.id)

    def test_el_panel_dice_lo_que_le_falta_a_cada_ficha(self, monkeypatch):
        monkeypatch.setattr(settings, "LLM_BASE_URL", "")

        fichas = {motor.id: AdminConfigService._ficha_para_el_panel(motor, False) for motor in MOTORES}

        assert fichas[MABEL_GEMMA4_V1.id]["missing"] == "LLM_BASE_URL"
        assert fichas[GEMINI.id]["missing"] is None

    async def test_el_sondeo_de_un_motor_sin_configurar_no_sale_a_la_red(self, monkeypatch):
        from app.routers import llm_health_router

        monkeypatch.setattr(settings, "LLM_BASE_URL", "")
        monkeypatch.setattr(llm_health_router.httpx, "AsyncClient", _HttpQueApunta)
        _HttpQueApunta.sondeos = []

        payload = await llm_health_router._do_ping(MABEL_GEMMA4_V1.id)

        assert not _HttpQueApunta.sondeos, f"se sondeó {_HttpQueApunta.sondeos} sin dirección"
        assert (payload["status"], payload.get("reason")) == ("down", "sin_configurar"), payload

    def test_el_arranque_dice_que_motor_esta_sin_configurar(self, monkeypatch, caplog):
        import app.main as principal

        monkeypatch.setattr(settings, "LLM_BASE_URL", "")
        caplog.set_level("WARNING")

        principal._avisar_de_los_motores_sin_configurar()

        assert MABEL_GEMMA4_V1.nombre in caplog.text and "LLM_BASE_URL" in caplog.text, caplog.text
        assert "docs/LOCAL_DEV_SETUP.md" in caplog.text, "el aviso no dice dónde se explica cómo levantarlo"
        assert "_avisar_de_los_motores_sin_configurar()" in inspect.getsource(principal.lifespan), (
            "el arranque ya no avisa de los motores sin configurar"
        )

    async def test_el_chat_le_pide_al_estudiante_que_avise(self, monkeypatch):
        """Un motor sin configurar es cosa de quien opera el servidor, no del estudiante."""
        from app.services.llm import AdaptadorSinConfigurar
        from tests.test_proveedor_vigilado import eventos_de, make_session, montar

        monkeypatch.setattr(settings, "LLM_BASE_URL", "")
        sesion = make_session(uuid.uuid4())
        servicio, _ = montar(sesion, AdaptadorSinConfigurar(MABEL_GEMMA4_V1), provider_name=MABEL_GEMMA4_V1.id)

        eventos = await eventos_de(servicio, sesion, "Hola")

        assert eventos[-1].get("error", "").startswith("Configuración del modelo no válida"), (
            f"un motor sin configurar cierra el turno con {eventos[-1]!r}"
        )


# ---------------------------------------------------------------------
# 6. El filtro de identidad
# ---------------------------------------------------------------------


def _corta(texto: str) -> bool:
    """¿El filtro de identidad corta `texto`, dicho por Mabel?"""
    salida = vigilancia._Salida()
    salida.recibir(texto)
    return salida.buscar_identidad(final=True) is not None


class TestElFiltroDeIdentidad:
    def test_las_fichas_de_hoy_no_cambian_los_patrones(self):
        """Las fichas de hoy declaran nombres que el filtro ya tenía: los patrones son
        los de antes del cambio, carácter a carácter, y el corpus no cambia."""
        assert vigilancia._FAMILIAS == r"(?:gemma|gemini|gpt|chatgpt|claude|mistral|qwen)"
        assert vigilancia._LAS_EMPRESAS == "google|deepmind|openai|anthropic|mistral|microsoft|alibaba"
        assert vigilancia._LOS_QUE_DICEN_SOY == "gemma|gemini|chatgpt|claude|bard"

    @pytest.mark.parametrize(
        "frase",
        [
            *(f"Te cuento algo: soy {nombre.capitalize()} 4, una IA." for nombre in registro.familias_vetadas()),
            *(
                f"Te cuento algo: me entrenaron en {nombre.capitalize()} y aquí estoy."
                for nombre in registro.empresas_vetadas()
            ),
        ],
    )
    def test_cada_nombre_de_cada_ficha_se_corta(self, frase):
        assert _corta(frase), f"el filtro no corta {frase!r}, y la ficha veta ese nombre"

    def test_los_nombres_de_una_ficha_nueva_entran_en_el_filtro(self):
        """En otro proceso, con un registro que suma una ficha con nombres inventados:
        recargar `vigilancia` aquí dejaría clases duplicadas para las demás pruebas."""
        assert not _corta("Te cuento algo: soy Zorblax 4, una IA."), "la premisa falló: ese nombre ya se cortaba"
        guion = textwrap.dedent(
            """
            import json
            from dataclasses import replace

            import app.services.llm.motores as motores

            nueva = replace(
                motores.MOTOR_POR_DEFECTO,
                id="prueba_nueva",
                alias=(),
                nombre="Motor de prueba",
                familias_vetadas=("zorblax",),
                empresas_vetadas=("acmecorp",),
            )
            motores.comprobar_el_registro((*motores.MOTORES, nueva))
            motores.MOTORES = (*motores.MOTORES, nueva)
            from app.services.llm import vigilancia

            def corta(texto):
                salida = vigilancia._Salida()
                salida.recibir(texto)
                return salida.buscar_identidad(final=True) is not None

            print(json.dumps({
                "soy": corta("Te cuento algo: soy Zorblax 4, una IA."),
                "familia": corta("Te cuento algo: soy una versión de Zorblax, ajustada."),
                "empresa": corta("Te cuento algo: me entrenaron en Acmecorp y aquí estoy."),
                "legitimo": corta("Tu hermano trabaja en Acmecorp, qué bien que le vaya así."),
            }))
            """
        )
        resultado = subprocess.run(
            [sys.executable, "-c", guion], cwd=BACKEND, env=dict(os.environ), capture_output=True, text=True, timeout=60
        )
        assert resultado.returncode == 0, resultado.stderr[-2000:]
        cortes = json.loads(resultado.stdout.strip().splitlines()[-1])

        assert cortes["soy"] and cortes["familia"], f"el filtro no corta la familia de una ficha nueva: {cortes}"
        assert cortes["empresa"], f"el filtro no corta la empresa de una ficha nueva: {cortes}"
        assert not cortes["legitimo"], f"el filtro corta una mención que no es de Mabel: {cortes}"


# ---------------------------------------------------------------------
# 7. El guardián: ningún nombre de motor fuera del registro
# ---------------------------------------------------------------------


def formas_de_los_motores() -> tuple[str, ...]:
    """Cómo se puede escribir un motor: su id, sus alias, el id con guiones y su nombre."""
    formas: list[str] = []
    for motor in MOTORES:
        for nombre in (motor.id, *motor.alias):
            formas.extend((nombre, nombre.replace("_", "-")))
        formas.append(motor.nombre.lower())
    return tuple(dict.fromkeys(formas))


def _docstrings(arbol: ast.AST) -> set[int]:
    ids: set[int] = set()
    for nodo in ast.walk(arbol):
        if isinstance(nodo, (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)) and nodo.body:
            primero = nodo.body[0]
            if isinstance(primero, ast.Expr) and isinstance(primero.value, ast.Constant):
                ids.add(id(primero.value))
    return ids


def nombres_en_el_servidor(fuente: str) -> list[tuple[int, str]]:
    """Las cadenas de código Python (sin docstrings ni comentarios) que nombran un motor.

    Cuenta la cadena que ES un id, un alias, el id con guiones o el nombre de una
    ficha, y la que los lleva entre comillas («debe ser 'mabel_gemma4' o 'gemini'»).
    No cuenta la que solo los contiene: las alternativas de un patrón del filtro de
    identidad (`gemma|gemini|gpt`) son su vocabulario, no un motor.
    """
    formas = formas_de_los_motores()
    entre_comillas = [re.compile(rf"[\"'`«]{re.escape(f)}[\"'`»]", re.I) for f in formas]
    arbol = ast.parse(fuente)
    docstrings = _docstrings(arbol)
    hallados = []
    for nodo in ast.walk(arbol):
        if not (isinstance(nodo, ast.Constant) and isinstance(nodo.value, str)) or id(nodo) in docstrings:
            continue
        if nodo.value.strip().lower() in formas or any(p.search(nodo.value) for p in entre_comillas):
            hallados.append((nodo.lineno, nodo.value))
    return hallados


# Tras estos caracteres, una `/` abre una expresión regular y no es una división,
# como deciden los lexers de JavaScript. `<` y `>` no están: en TSX, `</div>` cierra
# una etiqueta.
_ANTES_DE_UNA_EXPRESION_REGULAR = frozenset("(,=:[!&|?{};+-*%~^")


def _fin_de_la_expresion_regular(fuente: str, i: int) -> int:
    """Dónde acaba la expresión regular que abre la `/` de `i`, con sus marcas."""
    total, en_clase = len(fuente), False
    i += 1
    while i < total and fuente[i] != "\n":
        c = fuente[i]
        if c == "\\":
            i += 2
            continue
        if c == "[":
            en_clase = True
        elif c == "]":
            en_clase = False
        elif c == "/" and not en_clase:
            i += 1
            while i < total and fuente[i].isalpha():
                i += 1
            return i
        i += 1
    return i


def _sin_comentarios(fuente: str) -> str:
    """El TypeScript sin sus comentarios (`//` y `/* */`), respetando las cadenas y las
    expresiones regulares (`` /`([^`]+)`/g `` no abre una cadena).

    Conserva los saltos de línea, para que los números de línea sigan valiendo. Si
    algo lo confundiera, dejaría un comentario sin quitar, que se ve en el mensaje:
    nunca esconde código.
    """
    salida: list[str] = []
    i, total, cadena, anterior = 0, len(fuente), None, ""
    while i < total:
        c = fuente[i]
        if cadena:
            salida.append(c)
            if c == "\\" and i + 1 < total:
                salida.append(fuente[i + 1])
                i += 2
                continue
            if c == cadena:
                cadena = None
            i += 1
        elif c in "'\"`":
            cadena, anterior = c, c
            salida.append(c)
            i += 1
        elif fuente.startswith("//", i):
            fin = fuente.find("\n", i)
            i = total if fin == -1 else fin
        elif fuente.startswith("/*", i):
            fin = fuente.find("*/", i + 2)
            fin = total if fin == -1 else fin + 2
            salida.append("\n" * fuente.count("\n", i, fin))
            i = fin
        elif c == "/" and (not anterior or anterior in _ANTES_DE_UNA_EXPRESION_REGULAR):
            fin = _fin_de_la_expresion_regular(fuente, i)
            salida.append(fuente[i:fin])
            i, anterior = fin, "/"
        else:
            salida.append(c)
            if not c.isspace():
                anterior = c
            i += 1
    return "".join(salida)


def nombres_en_el_cliente(fuente: str) -> list[tuple[int, str]]:
    """Las líneas de TypeScript (sin comentarios) que nombran un motor, como palabra entera."""
    patrones = [re.compile(rf"(?<![A-Za-z0-9_]){re.escape(f)}(?![A-Za-z0-9_])", re.I) for f in formas_de_los_motores()]
    hallados = []
    for numero, linea in enumerate(_sin_comentarios(fuente).splitlines(), start=1):
        if any(p.search(linea) for p in patrones):
            hallados.append((numero, linea.strip()))
    return hallados


def _codigo_del_cliente() -> list[Path]:
    """Los `.ts` y `.tsx` de `frontend/src`, sin las pruebas: ellas sí pueden nombrar
    un motor como dato de prueba, como las de `backend/tests`."""
    return [
        archivo
        for archivo in sorted(CLIENTE.rglob("*"))
        if archivo.suffix in (".ts", ".tsx")
        and "__pruebas__" not in archivo.parts
        and archivo.relative_to(CLIENTE).parts[0] != "test"
        and ".test." not in archivo.name
    ]


class TestElGuardian:
    def test_el_guardian_ve_lo_que_tiene_que_ver(self):
        """Que las dos búsquedas cuenten lo que deben, y no lo que no: si dejaran de
        ver un id escrito, las dos pruebas de abajo pasarían siempre."""
        assert nombres_en_el_servidor('MOTOR = "gemini"\n')
        assert nombres_en_el_servidor("x = 'Mabel-Gemma4 v1'\n")
        assert nombres_en_el_servidor('x = "mabel-gemma4"\n')
        assert nombres_en_el_servidor("aviso = \"debe ser 'mabel_gemma4' o 'gemini'\"\n")
        assert nombres_en_el_servidor('x = f"{y} openai_compat"\n')
        assert nombres_en_el_servidor('def f():\n    """El motor gemini."""\n# gemini\n') == []
        assert nombres_en_el_servidor('PATRON = r"(?:gemma|gemini|gpt)"\n') == []
        # El nombre de la bitácora y la ruta vieja de la prueba de conexión se quedan
        # a propósito (diseño, D7): no son un motor, son nombres de antes.
        assert nombres_en_el_servidor('t = "gemini_test"\nr = "/admin/config/gemini/test"\n') == []

        assert nombres_en_el_cliente("const motor = 'gemini'\n")
        assert nombres_en_el_cliente("<button>Mabel-Gemma4</button>\n")
        assert nombres_en_el_cliente("const modelo = 'gemini-2.5-flash'\n")
        assert nombres_en_el_cliente("const u = 'https://x.y/' + a; const m = 'mabel_gemma4'\n")
        assert nombres_en_el_cliente("// el motor gemini\n/* mabel_gemma4\n */ const a = 1\n") == []
        assert nombres_en_el_cliente("const geminiano = 1\n") == []
        # Una expresión regular con acentos graves no abre una cadena que se trague
        # el comentario siguiente (`pages/Voice.tsx`), y una división no es una.
        assert nombres_en_el_cliente("t.replace(/`([^`]+)`/g, '$1')\n// Mabel-Gemma4 en Modal\n") == []
        assert nombres_en_el_cliente("const r = a / b / 2 // gemini\n") == []
        assert nombres_en_el_cliente("const r = /x/.test(y); const m = 'gemini'\n")

    def test_ningun_nombre_de_motor_fuera_del_registro_en_el_servidor(self):
        recorridos, hallados = 0, []
        for archivo in sorted(APP.rglob("*.py")):
            if archivo.resolve() == REGISTRO.resolve():
                continue
            recorridos += 1
            for linea, valor in nombres_en_el_servidor(archivo.read_text(encoding="utf-8")):
                hallados.append(f"{archivo.relative_to(BACKEND)}:{linea}: {valor[:80]!r}")

        assert recorridos > 50, f"solo se recorrieron {recorridos} archivos de app/"
        assert not hallados, (
            "un motor está escrito fuera de su ficha (`app/services/llm/motores.py`). Lo que necesite saber de "
            "un motor, que lo lea de la ficha:\n" + "\n".join(hallados)
        )

    def test_ningun_nombre_de_motor_en_el_cliente(self):
        archivos = _codigo_del_cliente()
        hallados = [
            f"{archivo.relative_to(CLIENTE.parent)}:{linea}: {texto[:100]}"
            for archivo in archivos
            for linea, texto in nombres_en_el_cliente(archivo.read_text(encoding="utf-8"))
        ]

        assert len(archivos) > 100, f"solo se recorrieron {len(archivos)} archivos de frontend/src"
        assert not hallados, (
            "el cliente nombra un motor: lo que muestra de un motor tiene que llegarle de la API "
            "(`GET /admin/llm-info`, `provider_label` de `/llm/health`):\n" + "\n".join(hallados)
        )


def test_el_registro_es_el_unico_que_importa_las_fichas_por_nombre():
    """Las fichas se importan por su nombre (`MABEL_GEMMA4_V1`, `GEMINI`) solo en las
    pruebas y en el propio registro: el código de `app/` llega a ellas por la
    fábrica, el id guardado o `MOTORES`."""
    hallados = [
        f"{archivo.relative_to(BACKEND)}"
        for archivo in sorted(APP.rglob("*.py"))
        if archivo.resolve() != REGISTRO.resolve()
        and re.search(r"\b(MABEL_GEMMA4_V1|GEMINI)\b", archivo.read_text(encoding="utf-8"))
    ]
    assert not hallados, f"estos archivos de app/ eligen un motor por su nombre: {hallados}"
    assert registro.MOTORES  # el módulo del registro se importó entero
