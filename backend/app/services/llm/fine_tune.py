"""Cómo se le habla a Mabel-Gemma4 en `llama-server` (decisiones del PO del 2026-09-26).

Por qué existe (cambio `seguridad-del-estudiante`, grupo 9). El A/B contra el
fine-tune en Modal (36 + 36 generaciones) y el `/props` de `llama-server`
(versión b9294: 4 ranuras de 8192 fichas, `n_predict` −1, `repeat_penalty` 1.0)
mostraron tres cosas que dependen de cómo se sirve el modelo, no del chat:

- **Razonamiento oculto.** Si nadie se lo impide, el servidor razona en inglés
  en `delta.reasoning_content` antes de contestar: 10 de 36 respuestas lo
  hicieron, 3 salieron vacías, 1 dio error y la más lenta tardó 170 s. Con
  `SIN_RAZONAMIENTO`, ninguna razonó y la más lenta tardó 3,5 s.
- **Sin tope.** Con `n_predict` −1, una degeneración escribe hasta llenar la
  ranura: 7740 y 7780 fichas en el A/B. Las respuestas normales midieron entre
  18 y 158 fichas (61 respuestas sin razonamiento), así que `TOPE_DE_RESPUESTA`
  deja más de seis veces la más larga y corta una degeneración a una octava
  parte de lo que llegaron a escribir.
- **Una ranura de 8192 fichas.** Una respuesta degenerada guardada en el
  historial ocupaba la ranura entera, y el turno siguiente daba un 400
  («exceeds the available context size») o salía vacío: la conversación quedaba
  rota. Ahora el contexto que se manda cabe siempre en
  `PRESUPUESTO_DE_ENTRADA`, recortando los turnos más viejos
  (`recortar_a_la_ventana`).

Todo esto es del fine-tune y solo del fine-tune (`es_el_fine_tune`): Gemini
tiene su propia ventana, y la documentación de su capa OpenAI-compat no dice qué
hace con un campo que no conoce (OpenAI los rechaza con un 400). El `.env` local
apunta el proveedor `mabel_gemma4` a ese endpoint de Gemini, con un modelo de
Gemini: por eso la señal es el id del modelo y no el proveedor.
"""

from __future__ import annotations

import math
import re

# El id con el que producción sirve el fine-tune (`LLM_MODEL`,
# `mabel-gemma4-e4b-Q4_K_M`). Solo `llama-server` lo sirve.
PREFIJO_DEL_MODELO = "mabel-gemma4"

# Lo que se añade a cada petición para que `llama-server` no razone.
SIN_RAZONAMIENTO = {"chat_template_kwargs": {"enable_thinking": False}}

# Fichas por ranura de `llama-server` (`/props`, 2026-09-26).
VENTANA_DE_CONTEXTO = 8192
# Tope de fichas por respuesta, en el envío y en el saludo.
TOPE_DE_RESPUESTA = 1000
# El titulado corta a los 200 caracteres de todos modos; con este tope, además,
# el servidor deja la ranura libre en cuanto el título está escrito.
TOPE_DEL_TITULO = 64
# Para las fichas de la plantilla del chat y el error de la estimación.
MARGEN_DE_LA_VENTANA = 256
# Lo que puede ocupar lo que se manda: la ventana menos la respuesta y el margen.
PRESUPUESTO_DE_ENTRADA = VENTANA_DE_CONTEXTO - TOPE_DE_RESPUESTA - MARGEN_DE_LA_VENTANA
# Lo que la plantilla del chat añade a cada mensaje (turno, rol y cierre).
FICHAS_POR_MENSAJE = 8

_PALABRA = re.compile(r"\w+")


def es_el_fine_tune(model_name: str | None) -> bool:
    """¿El modelo al que se habla es el fine-tune de Mabel en `llama-server`?"""
    return bool(model_name) and model_name.lower().startswith(PREFIJO_DEL_MODELO)


def fichas_estimadas(texto: str) -> int:
    """Cuántas fichas ocupa `texto`, estimado hacia arriba.

    Ficha y media por palabra y ficha y cuarto por signo. Calibrado con las
    respuestas sin razonamiento del A/B: la estimación da entre 1,17 y 1,47 veces
    las fichas reales (mediana 1,36) en las 60 normales, y 1,17 en la
    degeneración más larga («¿*Me*dejan*?*» repetido, 1,48 caracteres por
    ficha), donde contar caracteres se quedaría muy corto. Nunca menos
    (`tests/test_comportamiento_del_modelo.py`).
    """
    palabras = len(_PALABRA.findall(texto))
    signos = sum(1 for c in texto if not c.isspace() and not c.isalnum() and c != "_")
    return math.ceil(1.5 * palabras + 1.25 * signos)


def fichas_del_contexto(sistema: str, mensajes: list[dict], extra: str = "") -> int:
    """Lo que ocuparía mandar el prompt de sistema, los mensajes y `extra`."""
    total = fichas_estimadas(sistema) + fichas_estimadas(extra) + FICHAS_POR_MENSAJE
    return total + sum(fichas_estimadas(m["content"]) + FICHAS_POR_MENSAJE for m in mensajes)


def recortar_a_la_ventana(sistema: str, mensajes: list[dict], extra: str = "") -> list[dict]:
    """Los mensajes que caben en `PRESUPUESTO_DE_ENTRADA`, quitando los más viejos.

    `extra` es lo que se va a inyectar en el primer turno (el check-in y las
    líneas de crisis), para contarlo. El último mensaje, el del estudiante, se
    queda siempre. No muta `mensajes`.
    """
    quedan = list(mensajes)
    while len(quedan) > 1 and fichas_del_contexto(sistema, quedan, extra) > PRESUPUESTO_DE_ENTRADA:
        quedan.pop(0)
    return quedan
