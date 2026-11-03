"""El adaptador OpenAI-compat lee el stream del modelo falso de las e2e.

Qué protege. Las e2e del saludo y de la memoria sin historial arrancan el
backend contra `frontend/e2e/modelo-falso.mjs`, un servidor compatible con
OpenAI que responde siempre lo mismo (diseño de `flujo-del-estudiante`,
decisión 3). Si ese servidor no hablara exactamente el formato de streaming
que lee `OpenAICompatAdapter`, las e2e medirían un camino que producción no
recorre, o fallarían por el instrumento y no por el código. Esta prueba lo
comprueba contra el adaptador real, incluido el trozo final de `usage`, que es
de donde salen los tokens de cada mensaje.

Arranca el servidor con Node en un puerto libre y lo apaga al terminar. Sin
Node en la máquina se salta: el servidor es JavaScript porque lo arranca
Playwright.
"""

from __future__ import annotations

import re
import shutil
import subprocess
from pathlib import Path

import httpx
import pytest

from app.core.config import settings
from app.services.llm.openai_adapter import OpenAICompatAdapter

NODE = shutil.which("node")
SERVIDOR = Path(__file__).resolve().parents[2] / "frontend" / "e2e" / "modelo-falso.mjs"

pytestmark = pytest.mark.skipif(NODE is None, reason="sin Node no se puede arrancar el modelo falso")

SALUDO = "Hola, soy Mabel. Gracias por contarme cómo llegas hoy. ¿Qué te gustaría conversar?"


@pytest.fixture
def modelo_falso():
    proceso = subprocess.Popen(
        [NODE, str(SERVIDOR), "0"],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    try:
        linea = proceso.stdout.readline()
        encontrada = re.search(r"http://127\.0\.0\.1:\d+/v1", linea)
        assert encontrada, f"el modelo falso no dijo dónde escucha: {linea!r} {proceso.stderr.read()!r}"
        yield encontrada.group(0)
    finally:
        proceso.terminate()
        proceso.wait(timeout=5)


@pytest.fixture
def adaptador(modelo_falso, monkeypatch):
    monkeypatch.setattr(settings, "LLM_BASE_URL", modelo_falso)
    monkeypatch.setattr(settings, "LLM_API_KEY", "clave-de-prueba")
    monkeypatch.setattr(settings, "LLM_MODEL", "mabel-falso")
    return OpenAICompatAdapter()


async def test_el_adaptador_lee_el_stream_y_el_consumo(adaptador):
    uso: dict = {}
    mensajes = [{"role": "user", "content": "Es el primer mensaje de esta sesión. Saluda."}]

    trozos = [t async for t in adaptador.generate_stream(messages=mensajes, system_prompt="sistema", usage_sink=uso)]

    assert "".join(trozos) == SALUDO
    assert len(trozos) > 1, "llegó en un solo trozo: el modelo falso no está haciendo streaming"
    assert uso.get("prompt_tokens", 0) > 0 and uso.get("completion_tokens", 0) > 0, (
        f"el adaptador no leyó el trozo final de usage: {uso}"
    )


async def test_una_respuesta_cuenta_los_turnos_que_recibio(adaptador):
    """Lo que las e2e leen en pantalla para saber si el modelo recibió el contexto."""
    mensajes = [
        {"role": "assistant", "content": SALUDO},
        {"role": "user", "content": "Hoy dormí poco"},
        {"role": "assistant", "content": "Respuesta de prueba 1: te leí «Hoy dormí poco»."},
        {"role": "user", "content": "Y tengo parcial mañana"},
    ]

    texto = "".join([t async for t in adaptador.generate_stream(messages=mensajes, system_prompt="sistema")])

    assert texto == "Respuesta de prueba 2: te leí «Y tengo parcial mañana»."


async def test_registra_lo_que_recibe_y_responde_al_sondeo(adaptador, modelo_falso):
    mensajes = [{"role": "user", "content": "Hola"}]
    [t async for t in adaptador.generate_stream(messages=mensajes, system_prompt="sistema")]

    async with httpx.AsyncClient() as cliente:
        modelos = await cliente.get(modelo_falso + "/models")
        registro = (await cliente.get(modelo_falso.removesuffix("/v1") + "/registro")).json()

    assert modelos.status_code == 200, "el sondeo de /llm/health no encontraría el modelo"
    # El sondeo también queda anotado: es como la e2e comprueba que el backend
    # está conectado a este modelo antes de pedirle nada que cueste.
    assert [r["tipo"] for r in registro] == ["mensaje", "sondeo"]
    assert registro[0]["mensajes"][-1] == {"role": "user", "content": "Hola"}


async def test_con_la_marca_responde_una_derivacion_que_la_segunda_capa_reconoce(adaptador):
    """El instrumento de `sos-por-derivacion.spec.ts` (cambio `deteccion-en-dos-capas`).

    La e2e manda un mensaje sin ninguna clave de riesgo, con una marca de prueba, y
    espera que se abra el panel SOS: solo lo puede abrir la segunda capa, leyendo la
    respuesta. Si la frase del modelo falso cambiara y la segunda capa dejara de
    reconocerla, la e2e fallaría por el instrumento; esto lo dice antes, y sin
    navegador.
    """
    from app.services.chat.lineas_de_crisis import _LINEAS_DE_CRISIS_POR_DEFECTO
    from app.services.derivacion import derivacion

    mensaje = "Estoy muy cansado de todo y ya no sé qué hacer [e2e:derivacion]"
    turno = [{"role": "user", "content": mensaje}]

    texto = "".join([t async for t in adaptador.generate_stream(messages=turno, system_prompt="sistema")])

    hallada = derivacion(texto, mensaje, list(_LINEAS_DE_CRISIS_POR_DEFECTO))
    assert hallada is not None, f"la segunda capa no reconoce la respuesta del modelo falso: {texto!r}"
    assert hallada == {"lineas_nombradas": ["106"]}
