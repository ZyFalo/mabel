"""Cuántas fichas ocupa lo que se le manda a un modelo, y cómo se recorta para que quepa.

Por qué existe (cambio `seguridad-del-estudiante`, grupo 9, 2026-09-26). Una respuesta
degenerada guardada en el historial ocupaba la ranura entera de `llama-server` (8192
fichas), y el turno siguiente daba un 400 («exceeds the available context size») o
salía vacío: la conversación quedaba rota. Desde entonces, el contexto que el chat
manda cabe siempre en el presupuesto del motor, recortando los turnos más viejos.

Hasta el cambio `motores-declarados` (2026-10-17) este archivo se llamaba
`fine_tune.py` y guardaba, además, los ajustes de Mabel-Gemma4 y la regla que los
encendía por el prefijo del nombre del modelo. Los ajustes viven ahora en la ficha de
su motor (`motores.py`), que declara su ventana; aquí queda solo lo que no es de
ningún motor: la estimación y el recorte.
"""

from __future__ import annotations

import math
import re

# Lo que la plantilla del chat añade a cada mensaje (turno, rol y cierre). Medido con
# la de Gemma; con otra plantilla puede ser algo más, y para eso está el margen que
# declara cada ficha.
FICHAS_POR_MENSAJE = 8

_PALABRA = re.compile(r"\w+")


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


def recortar_a_la_ventana(sistema: str, mensajes: list[dict], extra: str, presupuesto: int) -> list[dict]:
    """Los mensajes que caben en `presupuesto`, quitando los más viejos.

    `presupuesto` es el de la ficha del motor (`FichaDeMotor.presupuesto_de_entrada`:
    su ventana menos su tope de respuesta y su margen). `extra` es lo que se va a
    inyectar en el primer turno (el check-in y las líneas de crisis), para contarlo.
    El último mensaje, el del estudiante, se queda siempre. No muta `mensajes`.
    """
    quedan = list(mensajes)
    while len(quedan) > 1 and fichas_del_contexto(sistema, quedan, extra) > presupuesto:
        quedan.pop(0)
    return quedan
