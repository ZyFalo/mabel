"""Plegar un texto para compararlo como se escribe de verdad.

Un módulo hoja: no importa nada de la aplicación, y lo leen tanto los filtros de
riesgo como el archivo de la institución, que `Settings` importa al arrancar.
"""

import unicodedata


def fold(text: str) -> str:
    """Minúsculas y sin tildes, para comparar como se escribe de verdad.

    Un estudiante en crisis no revisa la ortografía. `autolesión` con tilde
    no coincidía con la palabra configurada `autolesion`, y la lista tenía
    que llevar `hacerme daño` y `hacerme dano` por duplicado para cubrir lo
    mismo. Plegar las dos partes elimina esa clase entera de fallo.

    La ñ se pliega a n, que es justo lo que se quiere: quien escribe
    `hacerme dano` sin ñ está diciendo lo mismo.
    """
    return "".join(c for c in unicodedata.normalize("NFD", text.lower()) if unicodedata.category(c) != "Mn")
