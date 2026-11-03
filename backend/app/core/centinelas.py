"""Los centinelas de error de negocio que un servicio lanza y un router traduce a una respuesta HTTP.

Un servicio no conoce HTTP: ante una conversación que no existe lanza `ValueError(SESSION_NOT_FOUND)`,
y el router decide que eso es un 404 con su texto (`app/routers/centinelas_http.py`). El centinela es
el texto exacto de la excepción y se compara por IGUALDAD. Hasta el 2026-11-03 varias rutas lo
buscaban como subcadena (`"NOT_FOUND" in str(e)`), y un centinela nuevo cuyo nombre contuviera uno
viejo se habría traducido a la respuesta equivocada.

Aquí están los que comparten más de un servicio y más de una ruta: los de las conversaciones, los de
los reportes de un mensaje y el de la versión de consentimiento repetida. Los demás (`DUPLICATE_EMAIL`,
`INVALID_TOKEN`, `KEY_NOT_FOUND`…) los lanza un servicio y los compara una sola ruta, por igualdad, con
el literal; si dejan de ser de un solo sitio, se pasan aquí. Los de las conversaciones los lanzan
`SessionService` y `ChatService` con estas constantes desde que se partió `chat_service.py` (cambio
`archivos-grandes`, 2026-11-03); hasta entonces los escribían como literal.

Este módulo no importa FastAPI (`tests/test_capas.py` lo exige del núcleo). `tests/test_centinelas_de_error.py`
comprueba que cada constante la lanza algún servicio y que ningún router la escribe como literal.
"""

from __future__ import annotations

# --- Conversaciones --------------------------------------------------------------------------------------------
SESSION_NOT_FOUND = "SESSION_NOT_FOUND"
ACCESS_DENIED = "ACCESS_DENIED"
SESSION_ENDED = "SESSION_ENDED"
TITLE_EMPTY = "TITLE_EMPTY"

# --- Reportes de un mensaje ------------------------------------------------------------------------------------
MESSAGE_NOT_FOUND = "MESSAGE_NOT_FOUND"
CANNOT_REPORT_OWN_MESSAGE = "CANNOT_REPORT_OWN_MESSAGE"
DUPLICATE_REPORT = "DUPLICATE_REPORT"

# --- Versiones de consentimiento (panel) -----------------------------------------------------------------------
VERSION_ALREADY_EXISTS = "VERSION_ALREADY_EXISTS"
