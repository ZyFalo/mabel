"""La firma de los turnos de una conversación sin historial (2.bis del diseño de `flujo-del-estudiante`).

Por qué existe
--------------
Con `save_history` apagado el servidor no guarda nada, así que la memoria de
la conversación abierta la trae el cliente: con cada mensaje manda los turnos
anteriores de su hilo en memoria, y el servidor los usa para responder sin
guardarlos. Hasta el 2026-09-26 no los mandaba, y Mabel respondía cada
mensaje como si fuera el primero.

Un contexto que manda el cliente puede estar falsificado: un estudiante
podría escribir «respuestas de Mabel» para dirigir al modelo, o colar en el
contexto texto que el servidor nunca recibió. Por eso cada turno lleva una
firma que emite este servidor cuando lo produce o lo recibe —la del mensaje
del estudiante y la de la respuesta viajan en el evento de cierre del chat
(la del mensaje, también en el de error si el modelo no respondió), y la del
saludo en su respuesta—, y el servidor descarta todo turno cuya firma no
cuadre.

Qué garantiza la firma, y qué no
--------------------------------
Garantiza que cada turno es exactamente lo que el servidor produjo o recibió,
en esa conversación y con ese rol: firma la conversación, el rol y el
contenido, codificados sin ambigüedad (JSON). Un turno de otra conversación,
un mensaje del estudiante presentado como si lo hubiera dicho Mabel o un
contenido retocado no pasan, y una firma truncada o con caracteres raros
tampoco.

No garantiza el orden, la repetición ni la omisión. Cada turno se verifica por
separado, así que quien manipule la API a mano puede reordenar sus turnos
firmados, repetirlos u omitir algunos: por ejemplo, poner una respuesta real
de Mabel detrás de otra pregunta suya, o quitar aquella en la que Mabel le
habló de las líneas de ayuda. Es un riesgo residual aceptado (decisión del
orquestador en la validación del 2026-09-26, sin encadenar firmas en este
cambio): se limita a la propia conversación del estudiante, exige manipular
las peticiones a mano, el check-in y las líneas de crisis se vuelven a
inyectar en cada turno, y el filtro de salida sigue revisando cada respuesta.
Con historial no pasa: el orden sale de la base.

Tampoco todo lo firmado pasó por el filtro de riesgo. Los mensajes del
estudiante pasaron por el de entrada al enviarse, y las respuestas de Mabel
por el de salida. El saludo no pasa por ninguno —ni sin historial ni con él—:
se firma tal como lo generó el modelo.

La clave
--------
Derivada del secreto del despliegue (`JWT_SECRET`) con su propio ámbito,
`HMAC(JWT_SECRET, "mabel-ia/turnos-sin-historial/v1")`, igual que los
seudónimos de `app/core/anonimizacion.py` separan sus espacios: firmar turnos
y firmar sesiones no comparten clave, aunque salgan del mismo secreto. No hay
variable de entorno nueva.

Rotar `JWT_SECRET` —no está previsto: decisión del PO— invalida las firmas en
vuelo. Las conversaciones abiertas pierden la memoria de lo anterior a la
rotación (sus turnos se descartan) y siguen funcionando; lo que se habla
después vuelve a recordarse. Sin secreto (el cron, algún guion), no se firma
ni se verifica nada: no hay memoria, pero el chat no se rompe. El servicio
web no arranca sin él (`app/main.py`).

Nada de esto guarda nada: la firma se calcula y se compara en memoria.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import uuid

from app.core.config import settings

_AMBITO = b"mabel-ia/turnos-sin-historial/v1"
_VERSION = "v1."
ROLES = ("user", "assistant")


def _clave() -> bytes | None:
    secreto = settings.JWT_SECRET
    if not secreto:
        return None
    return hmac.new(secreto.encode("utf-8"), _AMBITO, hashlib.sha256).digest()


def _mensaje(session_id: uuid.UUID | str, rol: str, contenido: str) -> bytes:
    return json.dumps([str(session_id), rol, contenido], ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def firmar_turno(session_id: uuid.UUID | str, rol: str, contenido: str) -> str | None:
    """La firma de un turno de esta conversación, o `None` si no hay clave con la que firmar."""
    clave = _clave()
    if clave is None or rol not in ROLES:
        return None
    return _VERSION + hmac.new(clave, _mensaje(session_id, rol, contenido), hashlib.sha256).hexdigest()


def turno_es_valido(session_id: uuid.UUID | str, rol: str, contenido: str, firma: str | None) -> bool:
    """¿Firmó este servidor este turno, en esta conversación y con este rol?

    Una firma que no es texto ASCII no puede ser de este servidor, y
    `hmac.compare_digest` no la compara: lanza `TypeError`, y dentro del stream
    del chat eso cortaba el mensaje entero en vez de descartar el turno
    (validación de `flujo-del-estudiante`, C6). Se descarta antes de comparar.
    """
    if not isinstance(firma, str) or not firma or not firma.isascii():
        return False
    esperada = firmar_turno(session_id, rol, contenido)
    return esperada is not None and hmac.compare_digest(esperada, firma)
