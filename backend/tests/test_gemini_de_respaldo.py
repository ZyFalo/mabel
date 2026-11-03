"""Gemini se queda de respaldo, con sus dos defectos arreglados (decisión 31 del PO).

Los dos los encontró la auditoría del 2026-09-27 (`docs/AUDITORIA_CODIGO_2026-09-27.md`, §5):

- **ARQ3-01.** Cuando Gemini bloquea una respuesta, el SDK lanza un error que
  enlaza a `https://ai.google.dev/api/generate-content#finishreason`. El chat
  buscaba `"rate"` en el texto del error para reconocer un límite del proveedor,
  y «gene**rate**-content» lo tiene: el estudiante leía «límite del proveedor
  alcanzado» por una respuesta bloqueada. Aquí el error sale del SDK real, no de
  una copia de su texto.
- **ARQ3-02.** Lo propio de cada motor vivía en cuatro sitios, y el panel ya
  contradecía a la fábrica: con Gemini activo en la base y `openai_compat` en el
  entorno, enseñaba el modelo de Gemini con la dirección, el tiempo y la clave de
  Modal. Desde el cambio `motores-declarados`, todo sale de la ficha del motor
  activo.

Sin red: el SDK de Gemini construye su respuesta bloqueada en memoria, y la base
es un doble.
"""

from __future__ import annotations

import uuid

import google.generativeai as genai
import pytest
from google.generativeai import protos
from google.generativeai.types import generation_types

from app.core.config import settings
from app.models.system_config import SystemConfig
from app.routers.llm_health_router import _health_target_for
from app.services.admin.config_service import AdminConfigService
from app.services.chat_service import ChatService
from app.services.llm import get_llm_provider
from app.services.llm.gemini_adapter import GeminiAdapter
from tests.support import eventos_del_chat
from tests.test_admin_config import BaseConSystemConfig
from tests.test_cierre_del_turno import LlmQueFalla, Prefs, RepoDePreferencias, RepoDeSesiones, make_session
from tests.test_proveedor_vigilado import BaseConElProveedorActivo, RepoDeMensajesConSaludo

# Lo que el estudiante lee cuando el chat cree que es un límite del proveedor: el
# de la pausa breve y el del tope de gasto, que comparten la misma rama.
LIMITE_DEL_PROVEEDOR = "límite del proveedor alcanzado"
TOPE_DE_GASTO = "límite del servicio"


def _montar(llm, provider_name: str) -> tuple[ChatService, object]:
    sesion = make_session(uuid.uuid4())
    servicio = ChatService(
        session_repo=RepoDeSesiones([sesion]),
        message_repo=RepoDeMensajesConSaludo(),
        preference_repo=RepoDePreferencias(Prefs(True)),
        llm=llm,
        guardrails=None,
        provider_name=provider_name,
    )
    return servicio, sesion


async def _error_del_envio(servicio: ChatService, sesion) -> str:
    eventos = await eventos_del_chat(servicio.send_message(sesion.id, sesion.user_id, "Hola"))
    errores = [e["error"] for e in eventos if "error" in e]
    assert errores, f"el envío no terminó en error: {eventos!r}"
    return errores[-1]


async def _respuesta_bloqueada(self, contents, **kwargs):
    """Lo que devuelve el SDK cuando Gemini bloquea la respuesta por seguridad."""

    async def trozos():
        yield protos.GenerateContentResponse(
            candidates=[protos.Candidate(finish_reason=protos.Candidate.FinishReason.SAFETY)]
        )

    return await generation_types.AsyncGenerateContentResponse.from_aiterator(trozos())


class TestARQ3_01:
    async def test_una_respuesta_bloqueada_no_es_un_limite_del_proveedor(self, monkeypatch):
        monkeypatch.setattr(settings, "GEMINI_API_KEY", "clave-de-prueba")
        monkeypatch.setattr(genai.GenerativeModel, "generate_content_async", _respuesta_bloqueada)
        adaptador, motor = await get_llm_provider(BaseConElProveedorActivo("gemini"))
        assert isinstance(adaptador, GeminiAdapter), "la premisa falló: el motor activo no es el de Gemini"
        servicio, sesion = _montar(adaptador, motor)

        error = await _error_del_envio(servicio, sesion)

        assert LIMITE_DEL_PROVEEDOR not in error and TOPE_DE_GASTO not in error, (
            f"una respuesta que Gemini bloqueó llegó como un límite del proveedor: {error!r}. El error del SDK "
            "enlaza a «generate-content», y «generate» contiene «rate»"
        )

    @pytest.mark.parametrize(
        "error",
        [
            "Error code: 429 - Too Many Requests",
            "429 Resource has been exhausted (e.g. check quota).",
            "RESOURCE_EXHAUSTED: el proyecto agotó su cuota",
            "Rate limit reached for requests",
            "rate_limit_exceeded",
            "Ratelimit hit, slow down",
            "Too Many Requests",
        ],
    )
    async def test_un_limite_de_verdad_se_sigue_reconociendo(self, error):
        servicio, sesion = _montar(LlmQueFalla([], error=error), "gemini")

        recibido = await _error_del_envio(servicio, sesion)

        assert LIMITE_DEL_PROVEEDOR in recibido or TOPE_DE_GASTO in recibido, (
            f"el error {error!r} es un límite del proveedor y el estudiante leyó otra cosa: {recibido!r}"
        )


class TestARQ3_02:
    """Con Gemini activo en la base y `openai_compat` en el entorno —lo que había en
    producción antes del 21 de septiembre—, el panel enseñaba la dirección, el tiempo
    y la clave de Modal junto al modelo de Gemini (reproducido en la auditoría)."""

    @pytest.fixture(autouse=True)
    def base_y_entorno_discrepan(self, monkeypatch):
        monkeypatch.setattr(settings, "LLM_PROVIDER", "openai_compat")
        monkeypatch.setattr(settings, "LLM_BASE_URL", "https://falso--mabel-api-serve.modal.run/v1")
        monkeypatch.setattr(settings, "LLM_MODEL", "mabel-gemma4-e4b-Q4_K_M")
        monkeypatch.setattr(settings, "LLM_TIMEOUT_MS", 180_000)
        monkeypatch.setattr(settings, "LLM_API_KEY", "clave-del-servidor-de-modal-9999")
        monkeypatch.setattr(settings, "GEMINI_MODEL", "gemini-2.5-flash")
        monkeypatch.setattr(settings, "GEMINI_TIMEOUT_MS", 30_000)
        monkeypatch.setattr(settings, "GEMINI_API_KEY", "clave-de-la-api-de-gemini-1234")

    async def test_la_ficha_del_panel_sale_entera_del_motor_activo(self):
        servicio = AdminConfigService(BaseConSystemConfig([SystemConfig(key="llm_provider_active", value="gemini")]))

        info = await servicio.get_llm_info()

        assert info["model"] == "gemini-2.5-flash", f"el panel no informa del modelo de Gemini: {info['model']!r}"
        assert "modal" not in str(info["base_url"]), (
            f"con Gemini activo, el panel enseña la dirección de Modal: {info['base_url']!r} (ARQ3-02)"
        )
        assert info["base_url"] is None, f"el SDK de Gemini no tiene dirección HTTP: {info['base_url']!r}"
        assert info["timeout_ms"] == 30_000, (
            f"con Gemini activo, el panel enseña el tiempo de espera de Modal: {info['timeout_ms']} ms (ARQ3-02)"
        )
        assert info["api_key_masked"].endswith("1234"), (
            f"con Gemini activo, el panel enseña otra clave: {info['api_key_masked']!r} (ARQ3-02)"
        )


class TestLaClave:
    async def test_el_adaptador_y_el_sondeo_usan_la_misma_clave(self, monkeypatch):
        """El sondeo de `/llm/health` probaba `GEMINI_API_KEY` y, vacía, la clave
        compatible; el adaptador solo la primera. El chip decía «listo» con un
        adaptador sin clave. Las dos salen ahora de la ficha de Gemini."""
        configurada: list[str] = []
        monkeypatch.setattr(genai, "configure", lambda **kwargs: configurada.append(kwargs.get("api_key")))
        monkeypatch.setattr(settings, "GEMINI_API_KEY", "")
        monkeypatch.setattr(settings, "LLM_API_KEY", "clave-compartida-5678")

        adaptador, _ = await get_llm_provider(BaseConElProveedorActivo("gemini"))
        _, autorizacion = _health_target_for("gemini")

        assert isinstance(adaptador, GeminiAdapter), "la premisa falló: el motor activo no es el de Gemini"
        assert configurada == ["clave-compartida-5678"], (
            f"el adaptador de Gemini se configuró con {configurada!r}, y el sondeo con {autorizacion!r}: el chip "
            "diría que el motor está listo con un adaptador sin clave"
        )
        assert autorizacion == "Bearer clave-compartida-5678"
