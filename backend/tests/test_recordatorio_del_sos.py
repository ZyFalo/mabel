"""Todo turno que se cierra sin respuesta recuerda el botón SOS, con un solo texto (B4 del plan de cierre).

Qué protege. El aviso del límite de mensajes recordaba el botón SOS desde R-4
(2026-09-23): quien escribe muy seguido en una aplicación de bienestar puede
estar pasándolo mal, y un límite no puede dejarlo sin salida. La revisión de A1
encontró que ningún aviso de un turno que se queda sin respuesta lo hacía, salvo
el del tope de gasto del proveedor. Y es el mismo caso: Mabel no contesta, y la
única vía que sigue viva son las líneas del panel SOS, que no dependen del
modelo.

Los caminos que cierran un turno sin respuesta (contados el 2026-10-17), todos por
`avisos_del_turno._cierre_sin_respuesta`:

- el fallo del proveedor sin texto, con ocho avisos según el fallo: el arranque
  en frío, el límite del proveedor, el tope de gasto, la configuración, el tiempo
  agotado, el modelo que no existe, la conexión y el genérico;
- la degeneración que se corta antes de soltar nada;
- el tope de fichas sin texto;
- la respuesta vacía.

El corte por identidad no deja nunca el turno sin respuesta: contesta con la
frase fija. Cuando el proveedor falla después de escribir, el aviso del cierre
también lo recuerda: es el mismo fallo, y el siguiente mensaje puede fallar igual.
"""

from __future__ import annotations

import re
import uuid
from collections.abc import AsyncGenerator
from pathlib import Path

import pytest

from app.core.limites import RECORDATORIO_DEL_SOS
from app.services.chat.avisos_del_turno import (
    AVISO_DE_LARGO,
    ERROR_DE_ARRANQUE_EN_FRIO,
    ERROR_DE_DEGENERACION_SIN_TEXTO,
    ERROR_DE_LARGO_SIN_TEXTO,
    ERROR_DE_RESPUESTA_VACIA,
    ERROR_DE_TIEMPO_AGOTADO,
    con_recordatorio_del_sos,
)
from tests.test_cierre_del_turno import LlmFijo, LlmQueFalla, eventos_de, make_session, montar

# Lo que levanta el adaptador en cada fallo, y el principio del aviso que le toca.
FALLOS_DEL_PROVEEDOR = [
    ("cold start: Loading model, plazo agotado", ERROR_DE_ARRANQUE_EN_FRIO),
    ("429 rate limit", "Mabel necesita una pausa breve"),
    ("429 Your project has exceeded its monthly spending cap", "Mabel no está disponible ahora mismo"),
    ("401 invalid api key", "Configuración del modelo no válida"),
    ("Request timed out", ERROR_DE_TIEMPO_AGOTADO),
    ("404 model not found", "El modelo configurado no está disponible"),
    ("Connection refused", "No pude conectar con Mabel"),
    ("algo que nadie esperaba", "Error al generar respuesta"),
]


class _ModeloQueDegeneraDeGolpe:
    """Un muro de signos en un solo trozo: el freno corta antes de soltar nada."""

    model_name = "modelo-de-prueba"

    async def generate_stream(self, messages, system_prompt, config=None, usage_sink=None) -> AsyncGenerator[str, None]:
        yield "¿?¡! " * 80


class _ModeloQueLlegaAlTopeSinTexto:
    model_name = "modelo-de-prueba"

    async def generate_stream(self, messages, system_prompt, config=None, usage_sink=None) -> AsyncGenerator[str, None]:
        if usage_sink is not None:
            usage_sink["finish_reason"] = "length"
        return
        yield


def _termina_con_un_recordatorio(aviso: str) -> bool:
    return aviso.endswith(" " + RECORDATORIO_DEL_SOS) and aviso.count("SOS") == 1


@pytest.mark.parametrize("fallo, principio", FALLOS_DEL_PROVEEDOR, ids=[f for f, _ in FALLOS_DEL_PROVEEDOR])
async def test_un_fallo_del_proveedor_sin_texto_recuerda_el_sos(fallo, principio):
    sesion = make_session(uuid.uuid4())
    servicio, _ = montar(sesion, LlmQueFalla([], error=fallo))

    eventos = await eventos_de(servicio, sesion, "Hola")

    aviso = eventos[-1]["error"]
    assert aviso.startswith(principio), aviso
    assert _termina_con_un_recordatorio(aviso), f"el aviso no recuerda el botón SOS (o lo repite): {aviso!r}"


@pytest.mark.parametrize(
    "modelo, aviso_de_siempre",
    [
        (_ModeloQueDegeneraDeGolpe(), ERROR_DE_DEGENERACION_SIN_TEXTO),
        (_ModeloQueLlegaAlTopeSinTexto(), ERROR_DE_LARGO_SIN_TEXTO),
        (LlmFijo(""), ERROR_DE_RESPUESTA_VACIA),
    ],
    ids=["degeneración", "tope de fichas", "respuesta vacía"],
)
async def test_un_corte_o_una_respuesta_vacia_recuerdan_el_sos(modelo, aviso_de_siempre):
    sesion = make_session(uuid.uuid4())
    servicio, _ = montar(sesion, modelo)

    eventos = await eventos_de(servicio, sesion, "Hola")

    assert eventos[-1] == {"error": con_recordatorio_del_sos(aviso_de_siempre)}, eventos[-1]


async def test_un_fallo_tras_escribir_tambien_lo_recuerda():
    sesion = make_session(uuid.uuid4())
    servicio, _ = montar(sesion, LlmQueFalla(["Te ", "leo."], error="429 rate limit"))

    eventos = await eventos_de(servicio, sesion, "Hola")

    assert eventos[-1]["done"] is True
    aviso = eventos[-1]["aviso"]
    assert _termina_con_un_recordatorio(aviso), f"el aviso tras escribir no recuerda el botón SOS: {aviso!r}"


async def test_una_respuesta_que_llego_no_lleva_el_recordatorio():
    """La contraprueba: con respuesta, el cierre del tope avisa como siempre, sin el SOS."""
    from tests.test_comportamiento_del_modelo import ModeloQueLlegaAlTope

    sesion = make_session(uuid.uuid4())
    servicio, _ = montar(sesion, ModeloQueLlegaAlTope("Te escucho. Cuéntame qué pasó hoy en clase."))

    eventos = await eventos_de(servicio, sesion, "Hola")

    assert eventos[-1].get("aviso") == AVISO_DE_LARGO


def test_el_limite_de_mensajes_usa_el_mismo_texto():
    ruta = Path(__file__).resolve().parents[1] / "app" / "middleware" / "limites_http.py"
    codigo = ruta.read_text(encoding="utf-8")

    assert codigo.count("{RECORDATORIO_DEL_SOS}") == 2, "los avisos del límite dejaron de usar el texto común"


def test_el_cliente_lleva_el_mismo_texto():
    """Cuando se corta la conexión, el aviso lo pone el cliente: tiene que decir lo mismo."""
    ruta = Path(__file__).resolve().parents[2] / "frontend" / "src" / "constants" / "recordatorioDelSos.ts"
    texto = ruta.read_text(encoding="utf-8")

    encontrado = re.search(r"RECORDATORIO_DEL_SOS\s*=\s*'([^']+)'", texto)
    assert encontrado, "no se encontró RECORDATORIO_DEL_SOS en el cliente"
    assert encontrado.group(1) == RECORDATORIO_DEL_SOS, "el cliente recuerda el botón SOS con otro texto"
