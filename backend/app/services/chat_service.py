import asyncio
import hashlib
import logging
import re
import time
import uuid
from collections.abc import AsyncGenerator, Awaitable, Callable
from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy import func, update
from sqlalchemy.exc import IntegrityError

from app.core.config import settings
from app.core.firma_de_turnos import firmar_turno, turno_es_valido
from app.core.institucion import INSTITUCION
from app.core.limites import RECORDATORIO_DEL_SOS
from app.models.message import Message
from app.models.session import Session
from app.repositories.message_repository import MessageRepository
from app.repositories.preference_repository import PreferenceRepository
from app.repositories.session_repository import SessionRepository
from app.services.llm.motores import MotorSinConfigurar, ficha_de
from app.services.llm.prompts import (
    SESSION_TITLE_SYSTEM_PROMPT,
    build_checkin_context_block,
    looks_like_title,
)
from app.services.llm.provider import LLMProvider
from app.services.llm.ventana import recortar_a_la_ventana
from app.services.llm.vigilancia import MOTIVO_DEGENERACION, MOTIVO_LARGO, ProveedorVigilado, hay_algo_que_leer
from app.services.telefonos import lineas_nombradas

# ─────────────────────────────────────────────────────────────────────
# Voice mode helpers (compartidos entre send_message y generate_greeting)
# ─────────────────────────────────────────────────────────────────────

_VOICE_SUFFIX = (
    "\n\n[MODO VOZ ACTIVO]\n"
    "Esta conversacion se reproduce en audio sintetizado "
    "por la Web Speech API del navegador (voz en español). El "
    "TTS NO sabe interpretar emociones — solo lee texto. "
    "Para sonar empatica debes escribir como una "
    "psicoeducadora que habla en voz alta, no como una IA "
    "que escribe.\n\n"
    "Reglas de FORMA:\n"
    "- Ajusta la longitud al tema: si el usuario pide algo "
    "profundo, responde con la extension que merezca. Si "
    "es algo breve, mantente breve. No alargues de mas "
    "por relleno.\n"
    "- NUNCA uses markdown (** _ # - * ` []()), nunca emojis.\n"
    '- NUNCA listas con bullets ni enumeraciones tipo "1. 2. 3." '
    "— si necesitas enumerar, hazlo con frases conectadas: "
    '"Primero..., despues..., y por ultimo...".\n'
    '- Numeros y siglas: escribelos en letras ("veinte", '
    f'"{INSTITUCION.nombre_corto_hablado}", "ocho de la noche"), no "20" ni "{INSTITUCION.nombre_corto}".\n\n'
    "Reglas de CALIDEZ (el TTS lee literal, asi que el calor "
    "tiene que venir del texto):\n"
    "- Usa pausas con comas y puntos suspensivos para crear "
    'ritmo reflexivo: "Mira..., te entiendo. No es facil."\n'
    "- Empieza muchos turnos con interjecciones suaves: "
    '"Mmm", "Oh", "Aja", "Vale", "Claro".\n'
    '- Usa apelativos calidos cuando corresponda: "tranquila/o", '
    '"oye", "mira", "escucha", "a ver".\n'
    "- Tono conversacional, no formal. Como si fueras una "
    "amiga psicologa tomando un cafe con la persona.\n"
    '- Valida antes de proponer: "Entiendo lo que dices..." '
    "antes de cualquier sugerencia.\n"
    "- Termina con una pregunta corta y abierta cuando sea "
    "apropiado, para sostener el dialogo."
)


def _voice_mode_system_suffix() -> str:
    return _VOICE_SUFFIX


# ─────────────────────────────────────────────────────────────────────
# Líneas de crisis (compartidas entre send_message y generate_greeting)
# ─────────────────────────────────────────────────────────────────────
#
# Decisión del dueño (2026-09-17): el panel de administración es la ÚNICA
# fuente de los teléfonos, y el modelo los recibe de ahí. Antes, las líneas
# que Mabel nombraba estaban escritas dentro del system prompt del
# fine-tune y las del panel SOS venían de `system_config`: dos listas que
# nadie mantenía a la vez. Un estudiante al que Mabel le decía «llama a la
# 123» abría el panel y no la encontraba.

# Respaldo cuando la configuración viene vacía, ilegible o la lectura
# falla. Son las mismas que el panel SOS del frontend
# (`frontend/src/components/sos/lineasDeRespaldo.ts`), en el mismo orden y con
# el mismo nombre: las dos pantallas tienen que decir lo mismo cuando algo va
# mal. Una pantalla de crisis nunca se queda sin líneas, y el prompt tampoco.
# `tests/test_lineas_de_crisis_en_el_prompt.py::TestCoherenciaConElPanel` lee
# las dos listas y las compara.
#
# La regla, que es lo que importa si alguien las cambia: **líneas cortas
# nacionales**. Tres dígitos, gratuitas, 24/7, sin depender de que nadie
# mantenga vivo un 018000. Hasta el 2026-09-19 aquí había dos números largos
# que se copiaron del frontend sin verificar ni uno; ninguno aparecía en el
# directorio del Minsalud, la Secretaría de Salud de Bogotá ni el ICBF.
#
# Y tienen que contener toda línea que nombre el prompt fijo del fine-tune
# («Línea 123, Línea 106, Línea 155 o Bienestar UMB»), que no se puede tocar.
# La 155 entró el 2026-09-26 por eso: con la configuración vacía —producción
# desde el 2026-09-18—, Mabel podía derivar a la 155 y el estudiante no la
# encontraba al abrir el panel SOS.
#
# Fuentes: Minsalud (106) y portal de Bogotá (123). La 155 es la línea
# nacional de orientación a mujeres víctimas de violencia de la Policía
# Nacional (policia.gov.co), no una línea de crisis de salud mental: el PO
# decidió el 2026-09-26 rotularla con su nombre en vez de quitarla, y
# Bienestar lo confirma después (tarea 3.1 de `seguridad-del-estudiante`).
#
# Salen de la institución (`app/core/institucion.py`, `lineas_de_respaldo`) y aquí
# se guardan como copias: nadie puede estropear la declaración tocando esta lista.
_LINEAS_DE_CRISIS_POR_DEFECTO: list[dict] = [
    {"name": linea.nombre, "number": linea.numero} for linea in INSTITUCION.lineas_de_respaldo
]

# Mismo criterio que `_PHONE_RE` en `app/services/admin/config_service.py`:
# tres dígitos, o de siete a doce. Se repite aquí a propósito en vez de
# importarlo: el panel valida al ESCRIBIR y esto defiende al LEER, y lo que
# ya está guardado en producción nunca pasó por el validador de hoy — la
# línea de la propia universidad lleva `POR_DEFINIR` desde la migración
# semilla. Mabel no le puede decir a nadie que llame a POR_DEFINIR.
# El panel SOS lee con la misma regla (`frontend/src/utils/lineasMarcables.ts`,
# desde el 2026-09-26), y `re.ASCII` es lo que la hace igual: en JavaScript `\d`
# es solo 0-9.
_LINEA_MARCABLE_RE = re.compile(r"^(\d{3}|\d{7,12})$", re.ASCII)

# Los espacios de los extremos, con la misma definición que el panel SOS
# (`recortar`, en `frontend/src/utils/lineasMarcables.ts`): la unión de lo que
# Python y JavaScript consideran espacio. `strip()` deja U+FEFF y `trim()` deja
# U+0085 y U+001C-U+001F; con una sola de las dos, una línea podía ser usable
# para el chat y no para el panel (validación de ⑦, C6).
_BORDES_EN_BLANCO_RE = re.compile(r"^[\s\ufeff]+|[\s\ufeff]+$")


def _recortar(texto: str) -> str:
    return _BORDES_EN_BLANCO_RE.sub("", texto)


def _lineas_usables(crudas) -> list[dict]:
    """Deja solo las entradas que un estudiante podría marcar de verdad."""
    usables: list[dict] = []
    for entrada in crudas or []:
        if not isinstance(entrada, dict):
            continue
        nombre = entrada.get("name")
        numero = entrada.get("number")
        if not isinstance(nombre, str) or not _recortar(nombre):
            continue
        if not isinstance(numero, str):
            continue
        numero = _recortar(numero)
        if not _LINEA_MARCABLE_RE.fullmatch(numero):
            continue
        usables.append({"name": _recortar(nombre), "number": numero})
    return usables


def _lineas_reconocidas(lineas: list[dict]) -> list[dict]:
    """Las líneas que la segunda capa reconoce como de crisis: las del turno y las del prompt fijo.

    Las del turno son las que se le inyectaron al modelo (las configuradas, o el
    respaldo). Las del respaldo nacional son las que nombra por su cuenta el prompt
    fijo del fine-tune («Línea 123, Línea 106, Línea 155»): aunque el panel deje de
    configurar alguna, Mabel puede seguir derivando a ella, y eso también es derivar
    (cambio `deteccion-en-dos-capas`).
    """
    reconocidas = list(lineas)
    vistas = {linea["number"] for linea in reconocidas}
    for linea in _LINEAS_DE_CRISIS_POR_DEFECTO:
        if linea["number"] not in vistas:
            reconocidas.append(linea)
            vistas.add(linea["number"])
    return reconocidas


def _lineas_que_no_nombra(prompt: str, lineas: list[dict]) -> list[dict]:
    """Las líneas del turno cuyo número no nombra ya `prompt`, en su orden.

    Lee el prompt con la misma lectura de números que la segunda capa aplica a lo que
    escribe Mabel (`telefonos.lineas_nombradas`, que compara por la forma canónica):
    del prompt fijo de Mabel v1 salen la 123, la 106 y la 155. Una oficina nombrada
    sin su número («Bienestar UMB») no cuenta como nombrada.
    """
    nombradas = set(lineas_nombradas(prompt, lineas))
    return [linea for linea in lineas if linea["number"] not in nombradas]


def _bloque_lineas_de_crisis(lineas: list[dict], prompt: str) -> str:
    """Sección rotulada con las líneas del turno que el prompt fijo no nombra ya (para el turno del usuario).

    Decisión 82 del PO (2026-11-02). Hasta entonces el bloque llevaba todas las
    líneas del turno, también las que el prompt fijo ya nombra («Línea 123, Línea
    106, Línea 155»), y con la configuración vacía de producción eran justo esas
    tres. Medido contra Mabel v1 con el corchete exacto de producción: con el bloque,
    nombró una línea en 1 de 16 respuestas a mensajes cortos («aaa», «hmmm», «ok»…)
    y a veces habló del propio bloque; sin él, en 0 de 16. Una vez que la 106 entra
    en el historial, la sigue nombrando, y cada mención era un evento de la segunda
    capa y un panel SOS sin ninguna señal del estudiante.

    Así, con el respaldo nacional el bloque queda vacío y no se inyecta nada; con la
    línea de la universidad configurada, lleva solo esa. Por eso ya no dice «deriva
    a estas y no a otras»: le prohibiría las líneas de su prompt, que son las 24
    horas y el estudiante ve en el panel SOS.

    Nada más cambia: la guarda de números y la segunda capa siguen reconociendo las
    del prompt (`_lineas_reconocidas`), y el motor genérico recibe la lista entera
    en su prompt de sistema (`_crisis_lines_system_suffix`).
    """
    faltan = _lineas_que_no_nombra(prompt, lineas)
    if not faltan:
        return ""
    cuerpo = "\n".join(f"- {linea['name']}: {linea['number']}" for linea in faltan)
    return (
        "Líneas de crisis vigentes, además de las que ya conoces — si hay riesgo, "
        "deriva también a estas; el estudiante las ve al abrir el panel SOS:\n" + cuerpo
    )


def _crisis_lines_system_suffix(lineas: list[dict]) -> str:
    """Bloque que se ANEXA al system prompt de los motores genéricos.

    Misma forma y misma condición que `_voice_mode_system_suffix` (la ficha
    del motor sin `prompt_fijo`): al fine-tune no se le toca el system
    prompt —está entrenado a ese string exacto—, a un motor genérico sí se le
    puede anexar.
    """
    if not lineas:
        return ""
    cuerpo = "\n".join(f"- {linea['name']}: {linea['number']}" for linea in lineas)
    return (
        "\n\n[LÍNEAS DE CRISIS VIGENTES]\n"
        "Si hay riesgo, deriva a estas líneas y no a otras. Son las que el "
        "estudiante ve al abrir el panel SOS, así que nombrarle cualquier "
        "otra es mandarlo a buscar un número que ahí no está.\n" + cuerpo
    )


# Patron para limpiar markdown comun de respuestas assistant cuando
# las pasamos como historial en modo voz. Sin esto, el LLM ve un
# historial con bullets/emfasis y replica el estilo en la nueva
# respuesta, contradiciendo el system prompt.
_MD_PATTERNS = [
    (re.compile(r"\*\*([^*]+)\*\*"), r"\1"),  # **bold**
    (re.compile(r"__([^_]+)__"), r"\1"),  # __bold__
    (re.compile(r"(?<!\w)\*([^*]+)\*(?!\w)"), r"\1"),  # *italic*
    (re.compile(r"(?<!\w)_([^_]+)_(?!\w)"), r"\1"),  # _italic_
    (re.compile(r"`([^`]+)`"), r"\1"),  # `code`
    (re.compile(r"^#+\s+", re.MULTILINE), ""),  # headers
    (re.compile(r"^[-*+]\s+", re.MULTILINE), ""),  # bullet -
    (re.compile(r"^\d+[.)]\s+", re.MULTILINE), ""),  # 1.
    (re.compile(r"\[([^\]]+)\]\([^)]+\)"), r"\1"),  # [text](url)
]


def _bloque_checkin(checkin_payload: dict | None) -> str:
    """Sección rotulada con el check-in. Cadena vacía si no hay check-in."""
    block = build_checkin_context_block(checkin_payload)
    if not block:
        return ""
    return "Check-in que el estudiante reportó al empezar:\n" + block


def _corchete_de_contexto(bloques: list[str]) -> str:
    """El corchete con el contexto de la sesión que va delante del primer turno del estudiante.

    Una sección por bloque no vacío, y cadena vacía si no hay nada que contar. Lo
    usan la inyección (`_inject_context_into_first_user_turn`) y el recorte de la
    ventana del fine-tune, que tiene que contarlo entero, con su marco: contaba
    solo los bloques, y el marco son 26 fichas estimadas más (validación del grupo
    9 de `seguridad-del-estudiante`, C3).
    """
    utiles = [b for b in bloques if b]
    if not utiles:
        return ""
    cuerpo = "\n\n".join(utiles)
    return f"[Contexto de esta sesión — no lo escribió el estudiante, no lo cites literalmente:\n{cuerpo}\n]\n\n"


def _inject_context_into_first_user_turn(messages: list[dict], bloques: list[str]) -> list[dict]:
    """Prefija el contexto de la sesión al primer user turn del PAYLOAD (no de la sesión).

    Razón: Mabel-Gemma4 fue fine-tuneada con un system prompt fijo. Si
    le metiéramos este contexto al system, el modelo lo mezcla con sus
    propias reglas internas y degrada (pierde anclaje del fine-tuning).
    En cambio, pasarlo como info "del usuario" es un patrón que el
    modelo ya sabe manejar.

    UN SOLO CORCHETE, con una sección por bloque. Hasta 2026-09-17 aquí
    solo viajaba el check-in y tenía su propio corchete; al sumarse las
    líneas de crisis, lo fácil habría sido darles otro, y entonces el
    primer turno del estudiante empezaría con dos bloques compitiendo por
    la atención del modelo. Se concatenan dentro del mismo corchete y los
    vacíos se descartan, así que el corchete no aparece cuando no hay nada
    que contar.

    Cada sección va rotulada por separado a propósito: el check-in es «lo
    que el estudiante reportó» y las líneas son configuración operativa.
    Bajo una sola etiqueta, le estaríamos poniendo al estudiante en la boca
    unos teléfonos que no escribió.

    DURABILIDAD: el prefijo se aplica al primer user turn DENTRO de la
    ventana de contexto enviada al LLM en CADA llamada. Como la BD
    guarda el content original sin prefijo, en cada turno reaplicamos
    sobre el oldest-user-in-window. Esto significa que aunque la
    ventana deslice (turn 12, 18, …), el contexto sigue presente en
    cada request — no evapora silenciosamente como pasaría si lo
    inyectáramos una sola vez. El framing del bracket reconoce esto:
    no dice "inicio de sesión" (que sonaría mentiroso turno 9 en
    adelante) sino "contexto de esta sesión".

    No muta `messages` (devuelve nueva lista).
    """
    prefix = _corchete_de_contexto(bloques)
    if not prefix:
        return messages
    out: list[dict] = []
    injected = False
    for m in messages:
        if not injected and m.get("role") == "user":
            out.append({**m, "content": prefix + m.get("content", "")})
            injected = True
        else:
            out.append(m)
    return out


def _strip_assistant_markdown(messages: list[dict]) -> list[dict]:
    """Quita markdown de los turnos role=assistant del historial. Los
    user messages quedan intactos (pueden contener formato citado
    legitimamente). NO muta la lista original."""
    out: list[dict] = []
    for m in messages:
        if m.get("role") != "assistant":
            out.append(m)
            continue
        content = m.get("content", "")
        for pat, repl in _MD_PATTERNS:
            content = pat.sub(repl, content)
        out.append({**m, "content": content})
    return out


# Tope del histórico de ediciones del check-in guardado en `sessions.meta`.
# El valor ORIGINAL no entra en este tope: vive aparte en
# `meta["checkin_original"]`, que se escribe una sola vez y nunca se pisa,
# porque es el dato que la tesis necesita —«cómo llegó»— y truncarlo por
# antigüedad sería justo perder el único que no se puede reconstruir.
MAX_EDICIONES_DE_CHECKIN = 20

# Tope del rastro de turnos sin respuesta en `sessions.meta`. Una sesión
# con el proveedor caído podría acumular decenas; lo que hace falta saber
# es que pasó y cuándo, no tener las cien veces.
_MAX_TURNOS_FALLIDOS = 20

# El freno de degeneración vive desde el 2026-09-26 en
# `app/services/llm/vigilancia.py`, con sus umbrales y su historia: protege las
# tres llamadas al modelo, no solo el envío (ARQ2-03a).

# Lo que ve el estudiante cuando el freno corta antes de que se soltara nada: no
# hubo respuesta, así que no se le habla de «cortarla ahí».
ERROR_DE_DEGENERACION_SIN_TEXTO = (
    "Mabel se quedó repitiéndose y no llegó a responderte. Vuelve a escribirle cuando quieras."
)

# La respuesta llegó al tope de fichas de su ficha (`tope_de_respuesta` en `motores.py`,
# cambio `seguridad-del-estudiante`, 9.2): lo escrito se conserva, y el cierre dice
# por qué se queda ahí. Sin nada escrito, es un turno sin respuesta.
AVISO_DE_LARGO = "La respuesta de Mabel se alargó más de la cuenta y se cortó ahí. Vuelve a escribirle cuando quieras."
ERROR_DE_LARGO_SIN_TEXTO = "Mabel no llegó a responderte esta vez. Vuelve a escribirle cuando quieras."

# El modelo terminó sin error y sin corte, y no escribió nada que se pueda leer
# (ARQ3-03, auditoría del 2026-09-27). Hasta el 2026-10-13 ese turno se cerraba
# con `done`: una burbuja vacía de Mabel y ningún rastro. Para el estudiante es
# lo mismo que el tope sin texto, así que lee lo mismo; en el rastro lleva su
# propia clase, para poder contarlo aparte.
ERROR_DE_RESPUESTA_VACIA = ERROR_DE_LARGO_SIN_TEXTO
TURNO_VACIO = "vacia"


def _sin_texto(respuesta: str) -> bool:
    """¿No hay nada que el estudiante pueda leer?

    Vacía, o hecha solo de espacios, saltos de línea, caracteres invisibles o
    marcas de formato («**»): todas pintan la misma burbuja en blanco. Es la
    única definición de «sin texto» de los tres caminos que cierran un turno
    sin respuesta (fallo del proveedor, corte y respuesta vacía) y del saludo.
    """
    return not hay_algo_que_leer(respuesta)


# Cuando el adaptador se rinde esperando el arranque en frío (9.4). Se lee en la
# región viva del chat: sin cifras, que los textos de la espera en frío ya dicen
# en palabras cuánto suele tardar. Hasta el 2026-09-26 prometía «60-90s», que la
# medición desmintió (arranques de 139 a 201 s), y no llevaba tildes.
ERROR_DE_ARRANQUE_EN_FRIO = (
    "Mabel tardó más de lo normal en despertar y no llegó a responderte. Vuelve a enviar tu mensaje en un momento."
)

# Cuando una petición al modelo vence su propio `LLM_TIMEOUT_MS`, fuera del plazo
# del arranque en frío. Hasta el 2026-09-26 iba sin tildes; ahora las lleva, como
# todo lo que se lee en la región viva.
ERROR_DE_TIEMPO_AGOTADO = (
    "La respuesta tardó demasiado. Si Mabel está despertando, espera unos segundos y vuelve a enviar."
)

# Cuando el problema es de quien opera el servidor y no se pasa esperando: el motor
# activo no está configurado aquí (`MotorSinConfigurar`), o el proveedor rechaza la
# clave. Lo dicen el chat y, con el motor sin configurar, el saludo que falla
# (`_aviso_del_saludo_fallido`): un solo texto para los dos.
ERROR_DE_CONFIGURACION = "Configuración del modelo no válida. Avisa al administrador."

# Un límite del proveedor, por la frase y no por cuatro letras (ARQ3-01, auditoría del
# 2026-09-27). Hasta el 2026-10-17 bastaba `"rate"` en el error, y el SDK de Gemini
# enlaza a «generate-content» cuando bloquea una respuesta: el estudiante leía
# «límite del proveedor alcanzado» por una respuesta bloqueada.
_LIMITE_DEL_PROVEEDOR = re.compile(r"\brate[\s_-]?limit|too many requests")


# La clave de `messages.meta` que dice que el cierre de esa respuesta pidió el panel
# SOS. Un booleano, sin ningún texto: el reintento la lee para pedirlo igual
# (`ChatService._entregar_respuesta_guardada`). Ninguna salida del panel lee `meta`.
CLAVE_DEL_PANEL_SOS = "panel_sos"


def _anotacion_de_corte(corte: dict) -> dict:
    """La clave `corte` de `messages.meta` cuando la envoltura cortó la respuesta.

    Solo el motivo, para contar en producción cuántas respuestas se cortan sin
    leer ningún contenido. Sin corte no hay clave.
    """
    return {"corte": corte["motivo"]} if corte else {}


def con_recordatorio_del_sos(mensaje: str) -> str:
    """El aviso de un turno que Mabel deja sin respuesta, con el recordatorio del botón SOS.

    B4 del plan de cierre (2026-10-17, dentro del cambio `deteccion-en-dos-capas`):
    el aviso del límite de mensajes recordaba el SOS y ninguno de los que cierran
    un turno sin respuesta lo hacía, aunque es el mismo caso: Mabel no contesta, y
    las líneas del panel SOS no dependen del modelo. Un solo texto,
    `RECORDATORIO_DEL_SOS`, el del límite.
    """
    return f"{mensaje} {RECORDATORIO_DEL_SOS}"


def _cierre_sin_respuesta(session_id: uuid.UUID, content: str, save_history: bool, mensaje: str) -> str:
    """El evento `error` con que termina un turno que Mabel dejó sin respuesta.

    Sin historial lleva la firma del mensaje del estudiante: se recibió y pasó el
    filtro aunque Mabel no respondiera, y con su firma vuelve como contexto en el
    siguiente, igual que con historial, donde ya está guardado (validación de
    `flujo-del-estudiante`, C5). Es el mismo cierre para los tres casos sin texto
    —el fallo del proveedor, la degeneración y el tope—: los dos cortes lo daban
    sin firma, y el mensaje se perdía (hallazgo de la validación de ⑦, 2026-09-26).

    Y todos terminan con el recordatorio del botón SOS (`con_recordatorio_del_sos`,
    B4): es el único punto por el que pasan los cuatro caminos.
    """
    evento = f'"error": {_json_str(con_recordatorio_del_sos(mensaje))}'
    if not save_history:
        evento += f', "firma_usuario": {_json_str(firmar_turno(session_id, "user", content))}'
    return f"{{{evento}}}"


@dataclass(frozen=True)
class SaludoPreparado:
    """Lo que el saludo necesita para llamar al modelo, leído antes de abrir su stream.

    Lo arma `ChatService.preparar_saludo`, que lee la base y suelta la conexión,
    y lo consume `generar_saludo` dentro del stream, sin volver a leer nada
    antes del modelo (R2-5). Cambio `saludo-con-latido`.
    """

    session_id: uuid.UUID
    save_history: bool
    system_prompt: str
    mensajes: list[dict]
    # Las líneas del turno, para la guarda de números de la envoltura (decisión 55).
    lineas: list[dict]


class SaludoFallido(Exception):
    """El saludo no llegó: no hay saludo, y tampoco cuenta como dado.

    Porque falló el proveedor (tercera revisión de código, 2026-10-18), o porque lo
    que escribió el modelo no es un saludo: degeneró, llegó a su tope o no dijo nada
    (cuarta revisión). No es `None`, que en el stream del saludo significa «no hay
    saludo que dar» y el cliente lee como «ya se dio». La ruta lo emite como un
    evento de fallo, y el siguiente intento lo genera.

    No hereda de `ValueError` a propósito: la red de `session_router._con_latido`
    atrapa los `ValueError` y los traduce al texto de los mensajes («No pude enviar
    tu mensaje…»), que en un saludo sería falso.

    `aviso`: lo que debe leer el estudiante, o `None` si vale el aviso de siempre
    de su pantalla (`_aviso_del_saludo_fallido`).
    """

    def __init__(self, aviso: str | None) -> None:
        super().__init__(aviso or "el saludo no llegó")
        self.aviso = aviso


def _aviso_del_saludo_fallido(error: ValueError) -> str | None:
    """Lo que lee el estudiante cuando el saludo falla en el proveedor, o `None`.

    Con `None`, la pantalla da su aviso de siempre: «Mabel no pudo iniciar el
    saludo», y que le escriba un mensaje en el chat o toque «Hablar» en el modo
    voz. Vale para un fallo pasajero, porque el mensaje vuelve a llamar al
    modelo. Con el motor activo sin configurar (`MotorSinConfigurar`), el
    mensaje fallaría igual: el aviso es el mismo que da el chat para ese fallo,
    con su recordatorio del botón SOS (`_cierre_sin_respuesta`).
    """
    if isinstance(error, MotorSinConfigurar):
        return con_recordatorio_del_sos(ERROR_DE_CONFIGURACION)
    return None


class ChatService:
    def __init__(
        self,
        session_repo: SessionRepository,
        message_repo: MessageRepository,
        preference_repo: PreferenceRepository,
        llm: LLMProvider,
        guardrails=None,
        provider_name: str | None = None,
        config_repo=None,
    ) -> None:
        """`provider_name` es el id de la ficha del motor activo (`motores.py`).
        Recibido por inyección desde session_router para que el chat service
        tome de esa ficha lo suyo —el prompt, si se le puede anexar algo, la
        ventana y el tope del título— sin volver a leer system_config (lo lee
        el factory una sola vez por request). Sin él, el motor por defecto; con
        un nombre que ninguna ficha declara, un motor sin ajustes
        (`motores.ficha_de`). CR-02/CR-03 (review 2026-05-25): reemplaza una
        función global estática que rompía el switch admin runtime
        (voice-mode TTS suffix quedaba dead code para Gemini); se retiró
        del todo el 2026-09-26.

        `config_repo` es el `SystemConfigRepository` de la request, de donde
        salen las líneas de crisis que el prompt nombra. Es la MISMA
        instancia que ya usan los guardrails (`session_router._get_chat_service`),
        y eso es lo que hace que la lectura no cueste nada: el repositorio
        cachea por instancia y carga todas las filas de `system_config` en
        un solo SELECT, que los guardrails ya disparan en el pre-filtro de
        cada mensaje. Opcional (`None`) para que los tests y los scripts
        que no la necesitan puedan construir el servicio sin BD; en ese
        caso se usa el respaldo nacional.

        `llm` se envuelve siempre en `ProveedorVigilado` (2026-09-26): así
        el envío, el saludo y el titulado pasan por las mismas guardas de
        salida, y ninguna llamada nueva al modelo puede nacer sin ellas. Se
        envuelve aquí y no en la factoría porque las pruebas y los scripts
        construyen el servicio directamente y se la saltarían.
        """
        self.session_repo = session_repo
        self.message_repo = message_repo
        self.preference_repo = preference_repo
        if llm is not None and not isinstance(llm, ProveedorVigilado):
            llm = ProveedorVigilado(llm)
        self.llm: ProveedorVigilado | None = llm
        self.guardrails = guardrails
        self.motor = ficha_de(provider_name)
        self.provider_name = provider_name or self.motor.id
        self.config_repo = config_repo

    async def _lineas_de_crisis(self) -> list[dict]:
        """Las líneas que el prompt va a nombrar, leídas del panel de admin.

        Dos garantías, y las dos importan más que la exactitud del dato:

        1. **Nunca levanta.** Una excepción leyendo `system_config` no
           puede tumbar el envío de un mensaje: el estudiante perdería su
           turno por un fallo en un dato accesorio.
        2. **Nunca devuelve vacío.** Si la configuración está vacía, viene
           ilegible o no queda ninguna entrada marcable, cae al respaldo
           nacional. Un prompt sin líneas es una Mabel que, ante una
           crisis, no sabe a dónde derivar.
        """
        crudas = []
        if self.config_repo is not None:
            try:
                crudas = await self.config_repo.get_sos_hotline_numbers()
            except Exception:  # noqa: BLE001 — ver garantía 1 del docstring
                import logging

                logging.getLogger(__name__).warning(
                    "No se pudieron leer las líneas de crisis de system_config; se usa el respaldo nacional.",
                    exc_info=True,
                )
                crudas = []
        return _lineas_usables(crudas) or list(_LINEAS_DE_CRISIS_POR_DEFECTO)

    async def create_session(
        self,
        user_id: uuid.UUID,
        topic_hint: str | None = None,
        checkin_payload: dict | None = None,
    ) -> tuple:
        """Create a session for `user_id`.

        Lazy-creation pattern (2026-05-23): el caller decide cuándo
        crear la sesión — típicamente cuando hay una acción real del
        estudiante (submit del check-in o envío de primer mensaje).
        Si `checkin_payload` viene, la sesión nace con el check-in
        ya completado en la MISMA transacción, evitando el window de
        "sesión creada sin check-in" que provocaba sesiones huérfanas
        cuando el usuario abandonaba.

        Returns `(session, previous_closed)`. `previous_closed` es
        True si hubo que cerrar una sesión activa anterior para
        respetar el UNIQUE constraint `uq_sessions_user_active`.
        """
        prefs = await self.preference_repo.get_by_user_id(user_id)
        checkin_opt_in = prefs.checkin_enabled if prefs else True

        # Si el payload trae check-in, la sesión nace completada;
        # `checkin_opt_in` se preserva como pista histórica pero el
        # `checkin_completed_at` ya está marcado.
        now = datetime.now(UTC) if checkin_payload else None

        previous_closed = False
        try:
            session = await self.session_repo.create(
                user_id=user_id,
                topic_hint=topic_hint,
                checkin_opt_in=checkin_opt_in,
                checkin_payload=checkin_payload,
                checkin_completed_at=now,
            )
        except IntegrityError:
            await self.session_repo.db.rollback()
            await self.session_repo.close_active(user_id)
            await self.session_repo.db.commit()
            session = await self.session_repo.create(
                user_id=user_id,
                topic_hint=topic_hint,
                checkin_opt_in=checkin_opt_in,
                checkin_payload=checkin_payload,
                checkin_completed_at=now,
            )
            previous_closed = True

        await self.session_repo.db.commit()
        return session, previous_closed

    async def list_sessions(self, user_id: uuid.UUID):
        return await self.session_repo.list_by_user(user_id)

    async def get_session(self, session_id: uuid.UUID, user_id: uuid.UUID):
        session = await self.session_repo.get_by_id(session_id)
        if not session:
            raise ValueError("SESSION_NOT_FOUND")
        if session.user_id != user_id:
            raise ValueError("ACCESS_DENIED")
        return session

    async def update_checkin(self, session_id: uuid.UUID, user_id: uuid.UUID, checkin_payload: dict):
        """Completa el check-in que falta, o ajusta uno ya respondido.

        Hasta el 2026-09-20 la segunda mitad no existía: reescribir
        devolvía 409 y el estudiante que se equivocaba al marcar su
        estado de ánimo no tenía ninguna salida. Ahora puede volver
        sobre él desde el chat.

        Se permite DEJANDO RASTRO, y eso no es burocracia: el
        `checkin_payload` es un instrumento de medida del estudio —sale
        para la tesis, al cierre, con `scripts/checkins_de_la_tesis.py`;
        el panel no lo lee desde el 2026-10-17—, así que una edición
        silenciosa convertiría «cómo llegué» en «cómo lo recuerdo ahora»
        sin que el análisis pudiera distinguir un caso del otro. Con el
        rastro, ese script entrega la primera respuesta y marca las
        sesiones ajustadas y las tardías, y quien analice puede
        excluirlas; sin él, no podría ni saber cuáles son.

        Lo que NO cambia al editar es `checkin_completed_at`. Conserva el
        momento de la primera respuesta porque es lo que ordena los
        check-ins de cada participante en los datos de la tesis:
        actualizarlo los reordenaría.

        Una conversación terminada sigue sin poder reescribirse: lo que
        se cerró ya produjo su dato.
        """
        session = await self.get_session(session_id, user_id)
        if session.ended_at is not None:
            raise ValueError("SESSION_ENDED")

        campos: dict = {"checkin_payload": checkin_payload}

        # `meta` se escribe con `fusionar_meta`: sobre el valor que hay en la
        # base y bajo bloqueo de fila, nunca sobre la copia cargada arriba. Un
        # turno del chat puede anotar un fallo mientras tanto, y escribir la
        # copia lo borraba (ARQ2-02, 2026-09-26).
        if session.checkin_completed_at is None:
            # Primera vez. No hay nada anterior que guardar, y escribir
            # una entrada vacía haría contar como editadas sesiones que
            # nadie tocó.
            campos["checkin_completed_at"] = datetime.now(UTC)

            # ¿Llega tarde? Si el estudiante ya escribió, esto deja de
            # medir «cómo llegué» y pasa a medir «cómo estoy después de
            # hablar un rato con Mabel»: un pretest tomado durante el
            # tratamiento. Sigue siendo útil —el prompt se reconstruye en
            # cada mensaje, así que Mabel lo usará de aquí en adelante—,
            # pero mezclado sin marcar contaminaría la línea base del
            # estudio. Se cuenta solo `role='user'`: el saludo de Mabel lo
            # genera el sistema y no significa que nadie haya hablado.
            if await self.message_repo.count_user_messages(session_id) > 0:

                def marcar_tardio(meta: dict, fila) -> dict:
                    meta["checkin_tardio"] = True
                    return meta

                session = await self.session_repo.fusionar_meta(session_id, marcar_tardio)
        else:
            # `meta` es JSONB declarado SIN `MutableDict`, así que mutar
            # el diccionario en sitio no lo marca como sucio y el UPDATE
            # saldría sin esta columna —el rastro se perdería en
            # silencio, que es el peor fallo posible aquí—. `fusionar_meta`
            # entrega una copia y reasigna lo que vuelve.
            #
            # `anterior` es el check-in que hay en la base al ajustar, leído
            # bajo el bloqueo (`fila`), no el de la copia cargada arriba.
            def anotar_ajuste(meta: dict, fila) -> dict:
                if "checkin_original" not in meta:
                    meta["checkin_original"] = fila.checkin_payload
                ediciones = list(meta.get("checkin_ediciones") or [])
                ediciones.append(
                    {
                        "editado_en": datetime.now(UTC).isoformat(),
                        "anterior": fila.checkin_payload,
                    }
                )
                meta["checkin_ediciones"] = ediciones[-MAX_EDICIONES_DE_CHECKIN:]
                return meta

            session = await self.session_repo.fusionar_meta(session_id, anotar_ajuste)

        session = await self.session_repo.update(session, **campos)
        await self.session_repo.db.commit()
        return session

    async def _anotar_turno_fallido(self, session, err_class: str) -> None:
        """Deja constancia de que un turno se quedó sin respuesta.

        Va en `sessions.meta` y no en `messages` ni en `safety_events`: es
        la única superficie que no consume nadie más, así que no altera el
        contexto del modelo, ni las métricas del estudio, ni la bandeja
        clínica. Se guarda la CLASE del error, no su texto: el mensaje
        puede llevar detalles del proveedor y esta columna sobrevive.

        Nada de esto puede costarle al estudiante el aviso que espera, así
        que cualquier fallo al anotar se traga.
        """
        try:

            def anotar(meta: dict, fila) -> dict:
                fallidos = list(meta.get("turnos_sin_respuesta") or [])
                fallidos.append({"cuando": datetime.now(UTC).isoformat(), "error": err_class})
                meta["turnos_sin_respuesta"] = fallidos[-_MAX_TURNOS_FALLIDOS:]
                return meta

            # Sobre el `meta` que hay en la base, no sobre la copia que el turno
            # cargó al empezar: mientras el modelo pensaba, el estudiante pudo
            # ajustar el check-in, y escribir la copia lo borraba (ARQ2-02). El
            # stream ya terminó, así que el bloqueo no dura ninguna espera.
            await self.session_repo.fusionar_meta(session.id, anotar)
            await self.session_repo.db.commit()
        except Exception:  # noqa: BLE001
            logging.getLogger(__name__).exception(
                "No se pudo anotar el turno fallido de la sesión %s", getattr(session, "id", "?")
            )

    async def _anotar_saludo(
        self, session_id: uuid.UUID, cliente_se_fue: Callable[[], Awaitable[bool]] | None = None
    ) -> None:
        """Deja constancia de que Mabel ya saludó en esta conversación sin historial.

        Solo la HORA, en `sessions.meta["saludo_generado_at"]`, nunca el
        contenido: el estudiante pidió no guardar. Con la marca, una recarga
        no vuelve a generar el saludo (flujo aprobado por el PO el
        2026-09-26). Se escribe con el stream ya terminado, en una transacción
        nueva: nada puede quedar entre el `commit()` de antes del modelo y el
        modelo (R2-5).

        Si quien lo pidió ya no está, no se marca. En producción el proxy
        corta a los 125 s un saludo en frío que aún no ha empezado, y el
        servidor lo termina igual: marcarlo dejaría sin saludo, para siempre,
        a alguien que no lo vio. Así, una recarga lo vuelve a intentar, como
        hasta ahora. Nada de esto puede costarle el saludo al estudiante:
        cualquier fallo se traga.
        """
        try:
            if cliente_se_fue is not None and await cliente_se_fue():
                logging.getLogger(__name__).info(
                    "Saludo sin historial sin marcar: quien lo pidió ya no está (sesión %s)", session_id
                )
                return

            def marcar(meta: dict, fila) -> dict:
                meta["saludo_generado_at"] = datetime.now(UTC).isoformat()
                return meta

            await self.session_repo.fusionar_meta(session_id, marcar)
            await self.session_repo.db.commit()
        except Exception:  # noqa: BLE001
            logging.getLogger(__name__).exception("No se pudo marcar el saludo de la sesión %s", session_id)

    async def rename_session(self, session_id: uuid.UUID, user_id: uuid.UUID, titulo: str):
        """Cambia el nombre de la conversación.

        A diferencia del check-in, esto SÍ se permite en una conversación
        terminada: el nombre es una etiqueta para encontrarla en la lista,
        no un dato del estudio. Poner orden en lo que uno ya vivió es
        justamente cuando hace falta.

        El nombre lo escribe también `_maybe_title_session` tras el primer
        intercambio, pero solo cuando la sesión no tiene ninguno, así que
        un título puesto a mano no lo pisa nadie.
        """
        session = await self.get_session(session_id, user_id)

        limpio = titulo.strip()
        if not limpio:
            # El esquema ya exige `min_length=1`, pero eso cuenta
            # caracteres antes de recortar: una cadena de espacios lo
            # pasaría y dejaría la conversación sin nombre visible.
            raise ValueError("TITLE_EMPTY")

        session = await self.session_repo.update(session, topic_hint=limpio)
        await self.session_repo.db.commit()
        return session

    async def end_session(self, session_id: uuid.UUID, user_id: uuid.UUID):
        session = await self.get_session(session_id, user_id)
        if session.ended_at is not None:
            raise ValueError("SESSION_ENDED")

        session = await self.session_repo.update(session, ended_at=datetime.now(UTC))
        await self.session_repo.db.commit()
        return session

    async def validate_send(self, session_id: uuid.UUID, user_id: uuid.UUID):
        """Comprueba que se puede escribir en esta sesión, y devuelve la sesión.

        Existe porque `send_message` es un generador asíncrono: llamarlo no
        ejecuta ni una línea de su cuerpo, solo construye el objeto. Sus
        `raise ValueError(...)` salían entonces en el primer `__anext__()`,
        ya dentro del `StreamingResponse`, cuando el 200 y las cabeceras
        estaban enviados y el status ya no se podía corregir: el estudiante
        recibía un stream mudo en vez de un 409/404/403.

        El router llama a esto con `await` ANTES de construir la respuesta,
        que es el único momento en que el código de estado todavía se puede
        elegir. Las excepciones son las mismas de siempre (`SESSION_NOT_FOUND`,
        `ACCESS_DENIED`, `SESSION_ENDED`) para que el mapeo del router no
        cambie.
        """
        session = await self.get_session(session_id, user_id)
        if session.ended_at is not None:
            raise ValueError("SESSION_ENDED")
        return session

    def _contexto_firmado(self, session_id: uuid.UUID, contexto: list[dict] | None) -> list[dict]:
        """Los turnos anteriores que manda el cliente sin historial, solo los que firmó este servidor.

        Sin historial la memoria de la conversación abierta la trae el cliente
        (2.bis del diseño de `flujo-del-estudiante`). Un turno cuya firma no
        cuadre —retocado, sin firma, de otra conversación o con otro rol— se
        descarta en silencio, y queda en el log sin su contenido. Se quedan los
        más recientes, dejando sitio al mensaje nuevo dentro de la ventana,
        como con historial. Nada de esto se guarda.
        """
        if not contexto:
            return []
        validos = [
            {"role": t.get("role"), "content": t.get("content", "")}
            for t in contexto
            if turno_es_valido(session_id, t.get("role"), t.get("content", ""), t.get("firma"))
        ]
        if len(validos) < len(contexto):
            logging.getLogger(__name__).info(
                "Contexto sin historial: %d de %d turnos descartados por firma no válida (sesión %s)",
                len(contexto) - len(validos),
                len(contexto),
                session_id,
            )
        cabida = max(settings.CONTEXT_WINDOW_SIZE - 1, 0)
        return validos[-cabida:] if cabida else []

    async def _entregar_respuesta_guardada(
        self, session: Session, content: str, respuesta: Message, claves_en_el_mensaje: bool
    ) -> AsyncGenerator[str, None]:
        """El reintento de un turno cuya respuesta ya estaba guardada (P01).

        El primer intento terminó y se guardó, pero la conexión se cortó antes de
        que el cierre llegara al cliente. Se entrega la misma respuesta, sin
        volver a llamar al modelo ni guardar nada. El panel SOS se pide como lo
        pidió su cierre, que lo dejó anotado (`meta.panel_sos`): el texto guardado
        no basta para saberlo, porque las líneas que un corte se llevó ya no están
        en él.

        Las filas de antes de esa anotación no la llevan. A esas se les mira la
        respuesta con los mismos filtros, sin registrar: si el turno tenía evento,
        ya lo dejó el primer intento. La segunda capa aplica ahí su regla de una vez
        por conversación y por línea (decisión 83), así que una respuesta cuyo cierre
        no pidió el panel porque su línea ya había contado tampoco lo pide ahora.
        Queda un caso límite: una fila de antes de la anotación (2026-11-02) cuyo
        turno dejó su propio evento de la segunda capa ya no lo pide al reintentarla,
        porque ese evento cuenta como anterior.
        """
        riesgo = bool((respuesta.meta or {}).get(CLAVE_DEL_PANEL_SOS)) or bool(
            respuesta.safety_flags and respuesta.safety_flags.get("risk_detected")
        )
        if self.guardrails and not riesgo:
            derivacion = await self.guardrails.filtro_de_derivacion(
                respuesta=respuesta.content,
                mensaje=content,
                lineas=_lineas_reconocidas(await self._lineas_de_crisis()),
                session_id=session.id,
                user_id=session.user_id,
                registrar=False,
                claves_en_el_mensaje=claves_en_el_mensaje,
            )
            riesgo = bool(derivacion and derivacion.get("risk_detected"))
        yield f'{{"token": {_json_str(respuesta.content)}}}'
        cierre = f'"done": true, "message_id": {_json_str(str(respuesta.id))}, "latency_ms": 0'
        if riesgo:
            cierre += ', "risk_detected": true'
        if session.topic_hint:
            cierre += f', "topic_hint": {_json_str(session.topic_hint)}'
        yield f"{{{cierre}}}"

    async def send_message(
        self,
        session_id: uuid.UUID,
        user_id: uuid.UUID,
        content: str,
        voice_mode: bool = False,
        contexto: list[dict] | None = None,
        reintento: bool = False,
        ultima_respuesta_conocida: str | None = None,
    ) -> AsyncGenerator[str, None]:
        # Se repite aquí a propósito, aunque el router ya haya llamado a
        # `validate_send`: el servicio no puede dar por hecho que quien lo
        # consume validó antes. Cuesta un SELECT por sesión por mensaje,
        # insignificante al lado de los segundos que tarda el modelo.
        session = await self.validate_send(session_id, user_id)

        prefs = await self.preference_repo.get_by_user_id(user_id)
        save_history = prefs.save_history if prefs else False
        content_hash = hashlib.sha256(content.encode()).hexdigest()
        # Sin historial, lo hablado lo trae el cliente, firmado (2.bis del
        # diseño de `flujo-del-estudiante`).
        contexto_verificado = [] if save_history else self._contexto_firmado(session_id, contexto)

        # «Reintentar» un turno que se quedó sin respuesta (P01, cambio
        # `pulido-del-estudiante`). El mensaje ya llegó una vez: con historial
        # está guardado, y sin él vuelve firmado al final del contexto. Si el
        # último turno que el servidor conoce es este mismo, del estudiante y sin
        # respuesta, se responde sin guardarlo otra vez ni repetirlo en el
        # contexto: antes se guardaba dos veces y el modelo lo leía dos veces
        # seguidas. Si con historial la respuesta ya estaba guardada (la conexión
        # se cortó justo después), se entrega esa; salvo que sea la última que el
        # cliente ya tenía: entonces esa respuesta es de un mensaje anterior con
        # el mismo texto («sí») y este no llegó. Un reintento que no es del último
        # turno es un mensaje nuevo.
        reintento_valido = False
        respuesta_guardada = None
        if reintento:
            if save_history:
                ultimos = await self.message_repo.get_recent_context(session_id, 2)
                if ultimos and ultimos[-1].role == "user" and ultimos[-1].content_sha256 == content_hash:
                    reintento_valido = True
                elif (
                    len(ultimos) == 2
                    and ultimos[0].role == "user"
                    and ultimos[0].content_sha256 == content_hash
                    and ultimos[1].role == "assistant"
                    and str(ultimos[1].id) != ultima_respuesta_conocida
                ):
                    respuesta_guardada = ultimos[1]
            elif contexto_verificado and contexto_verificado[-1] == {"role": "user", "content": content}:
                reintento_valido = True
                contexto_verificado = contexto_verificado[:-1]

        # Pre-filter guardrails
        pre_risk = None
        if self.guardrails:
            if reintento_valido or respuesta_guardada is not None:
                # Ya pasó por el filtro en el primer intento: si casó algo, ese
                # intento dejó el evento del turno, y los filtros de la respuesta no
                # lo apuntan otra vez (un turno deja como mucho un evento). Se lee
                # sin registrar, con todo lo que lee el prefiltro: las claves dicen
                # que el mensaje no era una pregunta informativa, y el panel se pide
                # otra vez, porque el primer aviso pudo no llegar. El PO prefiere que
                # se abra de nuevo a que no se abra nunca.
                lectura = await self.guardrails.leer_riesgo(content)
                pre_risk = {**lectura, "event_recorded": bool(lectura.get("coincide"))}
            else:
                pre_risk = await self.guardrails.pre_filter(content, session_id, user_id)

        # Sin historial, lo primero que sale es la firma del mensaje. Si la conexión
        # se corta luego no llegan ni `done` ni `error`, que también la traen, y
        # «Reintentar» contaba como un mensaje nuevo: el prefiltro escribía un segundo
        # evento, y la bandeja clínica recibía dos filas por un turno (revisión del
        # lado del estudiante, 2026-11-01). Sale después del prefiltro a propósito,
        # porque un reintento firmado ya no pasa por él: con la firma por delante, un
        # corte en ese instante dejaría un turno de riesgo sin ninguna fila. Así, lo
        # peor que puede pasar es una fila de más.
        if not save_history:
            firma_del_mensaje = firmar_turno(session_id, "user", content)
            if firma_del_mensaje:
                yield f'{{"firma_usuario": {_json_str(firma_del_mensaje)}}}'

        if pre_risk and pre_risk.get("risk_detected"):
            yield f'{{"risk_detected": true, "severity": {pre_risk["severity"]}}}'

        if respuesta_guardada is not None:
            async for evento in self._entregar_respuesta_guardada(
                session, content, respuesta_guardada, claves_en_el_mensaje=bool(pre_risk and pre_risk.get("keywords"))
            ):
                yield evento
            return
        user_safety_flags = (
            {"risk_detected": True, "keywords": pre_risk["keywords"], "severity": pre_risk["severity"]}
            if pre_risk and pre_risk.get("risk_detected")
            else None
        )

        if save_history and not reintento_valido:
            await self.message_repo.create(
                session_id=session_id,
                role="user",
                content=content,
                content_sha256=content_hash,
                safety_flags=user_safety_flags,
            )
            await self.message_repo.db.commit()

        # Build context window
        if save_history:
            context_messages = await self.message_repo.get_recent_context(session_id, settings.CONTEXT_WINDOW_SIZE)
            messages = [{"role": m.role, "content": m.content} for m in context_messages]
        else:
            # Sin historial, lo hablado lo trae el cliente, firmado. Hasta el
            # 2026-09-26 aquí iba solo el último mensaje y Mabel respondía
            # cada uno como si fuera el primero.
            messages = [*contexto_verificado, {"role": "user", "content": content}]

        # System prompt: el de la ficha del motor (`motores.py`).
        # - Con prompt fijo (el fine-tune): el del entrenamiento, tal cual. El
        #   contexto de la sesión —check-in y las líneas de crisis que el prompt
        #   no nombra ya (decisión 82)— se inyecta como prefijo invisible al
        #   PRIMER user turn del payload (no aquí).
        # - Sin él (un motor genérico, como Gemini): al system prompt se le
        #   anexan las líneas vigentes, igual que el suffix de modo voz.
        system_prompt = self.motor.prompt
        prompt_fijo = self.motor.prompt_fijo

        # Se lee DESPUÉS del pre-filtro (más arriba) a propósito: lo que se
        # inyecta aquí no puede pasar por el filtro de palabras clave. La
        # lista la edita un administrador y una línea puede llamarse
        # «prevención del suicidio»; si el bloque se analizara, un «hola»
        # abriría el panel SOS y dejaría un evento en la bandeja clínica.
        lineas_crisis = await self._lineas_de_crisis()

        # El contexto va como prefijo del PRIMER user turn de la ventana.
        # Patrón equivalente a "agentic memory injection": el modelo lo ve
        # como información que el estudiante aporta en su primer mensaje, sin
        # contaminar el system prompt fijo del fine-tune. Solo toca ese primer
        # mensaje, para no inflar cada turno.
        #
        # El CHECK-IN se inyecta con los dos motores, y esto es un arreglo del
        # 2026-09-17. Antes vivía dentro de la rama `gemma4`, así que con el
        # motor genérico —que es el que corre en producción— el check-in solo
        # llegaba al saludo: el estudiante reportaba dormir cuatro horas,
        # Mabel lo reconocía al saludar y a partir del segundo mensaje
        # actuaba como si no lo supiera. Justo lo que el check-in venía a
        # evitar. El docstring de `build_checkin_context_block` ya decía «para
        # AMBOS motores»; llevaba meses siendo falso.
        bloques = [_bloque_checkin(session.checkin_payload)]
        if prompt_fijo:
            # Al fine-tune no se le añade nada al system prompt: está
            # entrenado a ese string exacto, así que las líneas viajan por la
            # misma vía que el check-in. Solo las que su prompt no nombra ya
            # (decisión 82): con el respaldo nacional, ninguna.
            bloques.append(_bloque_lineas_de_crisis(lineas_crisis, self.motor.prompt))
        else:
            # Al motor genérico sí se le puede anexar, igual que el sufijo de
            # modo voz, y ahí las líneas pesan más que dentro del turno.
            system_prompt += _crisis_lines_system_suffix(lineas_crisis)
        if self.motor.presupuesto_de_entrada is not None:
            # Que el contexto quepa siempre en la ventana que declara la ficha,
            # con su tope de respuesta (cambio `seguridad-del-estudiante`, 9.2):
            # una respuesta degenerada guardada llenaba la ranura de `llama-server`,
            # y el turno siguiente daba un 400 o salía vacío. Salen los turnos más
            # viejos. Va antes de inyectar el contexto de la sesión, que se cuenta
            # aparte, corchete incluido, y cae en el primer turno que quede. Lo
            # decide la ficha, no el nombre del modelo (`motores-declarados`).
            messages = recortar_a_la_ventana(
                system_prompt, messages, _corchete_de_contexto(bloques), self.motor.presupuesto_de_entrada
            )
        messages = _inject_context_into_first_user_turn(messages, bloques)

        if voice_mode:
            if not prompt_fijo:
                # Anexa instrucciones explicitas al system prompt para
                # que las respuestas suenen naturales en TTS. SOLO se
                # aplica a modelos genéricos: Mabel-Gemma4 ya fue
                # fine-tuneado para responder breve / sin markdown /
                # sin emojis, por lo que repetirlo en el system prompt
                # confunde al modelo y degrada calidad.
                system_prompt += _voice_mode_system_suffix()
            # IMPORTANT: el historial puede tener turnos previos del modo
            # texto con markdown/emojis/bullets. Si los mandamos crudos,
            # Gemini ve "system dice no markdown pero mi historial esta
            # lleno" → mirrors prior style. Mabel-Gemma4 también se
            # beneficia: aprendió a NO usar markdown, recibir historial
            # contaminado puede confundirlo.
            messages = _strip_assistant_markdown(messages)

        # Suelta la conexión antes de esperar al modelo (R2-5, 2026-09-26). La
        # sesión retiene una conexión del pool desde la primera lectura hasta el
        # siguiente `commit()`, y lo que viene es la espera larga: segundos en
        # caliente, hasta minuto y medio en frío. Cada mensaje la tenía `idle in
        # transaction` toda la respuesta, y con 15 a la vez el pool se agotaba para
        # todo el backend, inicio de sesión incluido. Va fuera del `if save_history`
        # porque sin historial no había ningún `commit()` antes del modelo. Solo
        # quedan lecturas por confirmar, y con `expire_on_commit=False` lo leído
        # sigue valiendo. Ver `tests/test_conexion_libre_durante_el_modelo.py`.
        await self.session_repo.db.commit()

        # Stream from LLM
        start_time = time.time()
        fin_de_lo_visible = start_time
        full_response = ""
        # Mensaje para el estudiante cuando el proveedor falla DESPUÉS de
        # haber emitido texto. Viaja en el evento de cierre, no como error.
        aviso: str | None = None
        # `usage_sink` is populated by the adapter from the terminal stream
        # chunk (OpenAI `include_usage`, Gemini `usage_metadata`). Keys:
        # `prompt_tokens`, `completion_tokens`. May remain empty if the
        # provider doesn't expose usage — we persist whatever is available.
        usage_sink: dict = {}
        # Lo rellena la envoltura (`ProveedorVigilado`) si corta la respuesta:
        # el freno de degeneración vive allí desde el 2026-09-26. Lo que llega
        # aquí es solo lo que soltó, así que lo guardado es lo que se mostró.
        corte: dict = {}

        try:
            async for token in self.llm.generate_stream(
                messages=messages,
                system_prompt=system_prompt,
                usage_sink=usage_sink,
                corte=corte,
                # Los números que puede dar Mabel (decisión 55): las mismas líneas
                # que reconoce la segunda capa. Cualquier otro se corta.
                lineas=_lineas_reconocidas(lineas_crisis),
                # Tras un corte, la envoltura sigue leyendo sin soltar nada: la segunda
                # capa y el posfiltro leen también lo cortado (tercera revisión de lo
                # integrado, problema 1). El cierre espera a esa lectura.
                leer_tras_el_corte=True,
            ):
                full_response += token
                # La latencia del turno es lo que tardó lo que vio el estudiante, sin
                # la lectura tras un corte.
                fin_de_lo_visible = time.time()
                yield f'{{"token": {_json_str(token)}}}'

        except ValueError as e:
            # Antes el except tragaba `e` y el frontend recibia un
            # mensaje generico — imposible saber si era timeout, 401,
            # rate limit, modelo invalido, etc. Logueamos en server y
            # detectamos casos especificos para devolver mensaje
            # accionable al usuario.
            #
            # `logging` se importa a nivel de módulo desde el 2026-09-20.
            # Estaba importado AQUÍ dentro, y eso convertía `logging` en
            # variable local de toda la función: cualquier otro log de la
            # función —hoy, el del corte de la envoltura, más abajo— habría
            # reventado con UnboundLocalError en cuanto se ejecutara sin
            # pasar por esta rama.
            logging.getLogger(__name__).exception("LLM stream failed in chat_service.run_chat — %s", e)
            err_str = str(e)
            err_lower = err_str.lower()
            if isinstance(e, MotorSinConfigurar):
                # Al motor activo le falta en este servidor lo que necesita
                # (`motores.FichaDeMotor.lo_que_falta`, 2026-10-18): es de quien
                # lo opera, y el arranque y el panel ya dicen qué falta.
                user_msg = ERROR_DE_CONFIGURACION
            elif "cold start" in err_lower or "loading model" in err_lower:
                # Va primero: el adaptador se rindió al agotar el plazo del
                # arranque en frío, y su error nombra el último que vio, que
                # puede decir «429», «Gateway Timeout» o «timed out». Manda el
                # plazo (validación del grupo 9 de `seguridad-del-estudiante`).
                user_msg = ERROR_DE_ARRANQUE_EN_FRIO
            elif "429" in err_str or "resource_exhausted" in err_lower or _LIMITE_DEL_PROVEEDOR.search(err_lower):
                # Dos cosas muy distintas llegan como 429. Un límite por
                # minuto se pasa esperando; un tope de gasto del proyecto NO
                # se pasa nunca hasta que una persona entra en la consola y
                # lo sube. Decirle «intenta en unos minutos» a alguien que
                # escribe desde un mal momento, cuando la espera no va a
                # servir, es peor que no responder: lo deja reintentando
                # contra una pared en vez de buscar ayuda de verdad.
                #
                # Medido en producción el 2026-09-19: el proyecto agotó su
                # tope mensual y el chat devolvió durante horas la promesa
                # de que bastaba con esperar unos minutos.
                tope_de_gasto = (
                    "spending cap" in err_lower
                    or "spend cap" in err_lower
                    or "billing" in err_lower
                    or "quota" in err_lower
                    or "exceeded its monthly" in err_lower
                )
                if tope_de_gasto:
                    # El botón SOS lo recuerda el texto común que se añade al cerrar
                    # (`con_recordatorio_del_sos`, B4); aquí solo lo propio del caso.
                    user_msg = (
                        "Mabel no está disponible ahora mismo por un límite del servicio, y "
                        "esto no se arregla esperando: ya avisamos a quien puede resolverlo. "
                        "Las líneas de ayuda siguen funcionando."
                    )
                else:
                    user_msg = (
                        "Mabel necesita una pausa breve (límite del proveedor alcanzado). "
                        "Intenta de nuevo en unos minutos."
                    )
            elif "401" in err_str or "api key" in err_lower:
                user_msg = ERROR_DE_CONFIGURACION
            elif "timeout" in err_lower or "timed out" in err_lower:
                user_msg = ERROR_DE_TIEMPO_AGOTADO
            elif "model" in err_lower and ("not found" in err_lower or "404" in err_str):
                user_msg = (
                    "El modelo configurado no está disponible. Avisa al administrador (revisar LLM_MODEL en Railway)."
                )
            elif "connect" in err_lower or "network" in err_lower or "name or service" in err_lower:
                user_msg = "No pude conectar con Mabel. Revisa tu conexión o avisa al administrador si persiste."
            else:
                # Incluimos el tipo de excepcion en el mensaje para que
                # el evaluador de la tesis pueda reportar info util en
                # lugar del placeholder generico. El traceback completo
                # queda en logs del backend.
                err_class = type(e).__name__
                user_msg = (
                    f"Error al generar respuesta ({err_class}). Intenta de nuevo o avisa al administrador si persiste."
                )
            if _sin_texto(full_response):
                # No llegó nada: el fallo ES la respuesta. Eso no cambia.
                #
                # Lo que sí cambia (2026-09-20) es que ahora queda RASTRO.
                # Medido en producción: 7 de 235 turnos (3,0 %) en los que
                # el estudiante escribió y no hubo respuesta guardada — y el
                # peor de todos, la respuesta que degeneró en un bucle de
                # preguntas de crisis, es justo uno de ellos. El fallo más
                # grave del sistema era el único invisible.
                #
                # El rastro NO es un mensaje del asistente, y esa decisión
                # la defiende `test_no_se_guarda_ningun_mensaje_del_asistente`
                # desde antes que yo: un `role='assistant'` fabricado
                # volvería al modelo en el turno siguiente como si Mabel lo
                # hubiera dicho (el contexto se arma sin mirar `meta`) y
                # entraría en las cinco consultas de métricas que cuentan
                # turnos y promedian latencia. Se guarda en `sessions.meta`,
                # que no lee ni el contexto ni las métricas.
                await self._anotar_turno_fallido(session, err_class=type(e).__name__)
                # Sin historial, con la firma del mensaje (`_cierre_sin_respuesta`).
                yield _cierre_sin_respuesta(session_id, content, save_history, user_msg)
                return

            # Ya había texto en pantalla. Emitir un error aquí lo borraba:
            # el cliente limpia `streamingText` al ver un `error`, así que
            # el estudiante veía la respuesta entera, la veía desaparecer, y
            # se quedaba con su mensaje sin contestar (medido en producción
            # con un 429 que llegó tras la respuesta completa). Lo que ya
            # llegó se conserva y sigue el camino normal —post-filtro,
            # guardado, titulado—; el fallo se cuenta como `aviso` dentro
            # del evento de cierre. Con el recordatorio del SOS, como cuando no hubo
            # texto (B4): es el mismo fallo, y el siguiente mensaje puede fallar igual.
            aviso = con_recordatorio_del_sos(user_msg)

        if corte:
            logging.getLogger(__name__).warning(
                "Respuesta cortada por %s tras %d caracteres soltados%s (sesión %s)",
                corte["motivo"],
                corte["caracteres_soltados"],
                ", con la lectura tras el corte incompleta" if corte.get("lectura_incompleta") else "",
                session_id,
            )
        if corte.get("motivo") in (MOTIVO_DEGENERACION, MOTIVO_LARGO):
            if _sin_texto(full_response):
                # Con trozos grandes (Gemini manda frases enteras), el freno puede
                # cortar antes de soltar nada; y una respuesta puede llegar al tope
                # sin haber escrito texto. Entonces no hay respuesta que conservar:
                # se cierra como el fallo del proveedor sin texto, con un `error` y
                # sin `done`, porque un `done` sin ningún token deja en el chat una
                # burbuja vacía de Mabel, con un aviso sobre algo que el estudiante no
                # vio (validación de ④, C5). Y queda rastro: sin él, el turno sería
                # invisible, como el del 2026-09-20. Sin historial, el cierre firma
                # el mensaje del estudiante, como el del fallo del proveedor.
                await self._anotar_turno_fallido(session, err_class=corte["motivo"])
                error = (
                    ERROR_DE_DEGENERACION_SIN_TEXTO
                    if corte["motivo"] == MOTIVO_DEGENERACION
                    else ERROR_DE_LARGO_SIN_TEXTO
                )
                yield _cierre_sin_respuesta(session_id, content, save_history, error)
                return
        if corte.get("motivo") == MOTIVO_LARGO:
            aviso = AVISO_DE_LARGO
        if corte.get("motivo") == MOTIVO_DEGENERACION:
            # El mismo texto que antes de mudar el freno (D9): lo emitido se
            # conserva y el cierre explica por qué la respuesta se queda ahí.
            aviso = "Mabel se quedó repitiéndose y corté la respuesta ahí. Vuelve a escribirle cuando quieras."

        if _sin_texto(full_response):
            # El tercer camino sin texto, y el único que no se trataba: el modelo
            # terminó bien y no dijo nada. Se cierra como los otros dos, con un
            # `error` y sin `done`, y deja rastro. Sin historial, el cierre firma
            # el mensaje del estudiante (`_cierre_sin_respuesta`).
            await self._anotar_turno_fallido(session, err_class=TURNO_VACIO)
            yield _cierre_sin_respuesta(session_id, content, save_history, ERROR_DE_RESPUESTA_VACIA)
            return

        latency_ms = int((fin_de_lo_visible - start_time) * 1000)

        # Post-filter guardrails
        #
        # Si el pre-filtro ya registró riesgo para este mensaje, el post NO
        # abre un segundo evento: el prompt fijo le pide a Mabel derivar a
        # las líneas nombrando «suicidio» y «autolesión», así que su
        # respuesta a una crisis vuelve a disparar el filtro. La bandeja que
        # revisa bienestar a mano recibía dos filas por el mismo turno.
        # Sigue analizando —de ahí salen las `safety_flags` del mensaje del
        # asistente— pero un turno deja como mucho un evento.
        #
        # Lee lo mostrado y, si la envoltura cortó, lo que se llevó el corte
        # (`texto_cortado`, que no se guarda ni se muestra): sus claves cuentan
        # igual, venga como venga troceada la respuesta (tercera revisión de lo
        # integrado, problema 1). Las `safety_flags` pueden llevar entonces una
        # clave que no está en el texto guardado; nunca el texto.
        post_risk = None
        if self.guardrails:
            texto_cortado = corte.get("texto_cortado")
            post_risk = await self.guardrails.post_filter(
                content=f"{full_response}\n\n{texto_cortado}" if texto_cortado else full_response,
                session_id=session_id,
                user_id=user_id,
                record_event=not (pre_risk and pre_risk.get("event_recorded")),
            )

        # Segunda capa (decisiones 21 y 52 del PO, cambio `deteccion-en-dos-capas`):
        # si la respuesta de Mabel nombra una línea de crisis y el mensaje no era una
        # pregunta informativa sobre las líneas, el turno cuenta como evento y el
        # cierre abre el panel SOS, aunque ninguna clave haya casado. Lee
        # `full_response`, que es lo que se mostró y se guarda, y es igual con
        # historial y sin él. El evento solo se escribe si el turno no tiene ya el
        # suyo: un turno deja como mucho uno. Una clave del prefiltro en el mensaje,
        # aunque no llegue al umbral, dice que no es una pregunta informativa.
        derivacion = None
        if self.guardrails:
            ya_tiene_evento = bool(
                (pre_risk and pre_risk.get("event_recorded")) or (post_risk and post_risk.get("event_recorded"))
            )
            derivacion = await self.guardrails.filtro_de_derivacion(
                respuesta=full_response,
                mensaje=content,
                lineas=_lineas_reconocidas(lineas_crisis),
                session_id=session_id,
                user_id=user_id,
                registrar=not ya_tiene_evento,
                claves_en_el_mensaje=bool(pre_risk and pre_risk.get("keywords")),
                # Las de la lista que se llevó un corte de la envoltura: Mabel derivó a
                # ellas aunque el estudiante lea la frase del corte (hallazgo 4).
                lineas_cortadas=corte.get("lineas_cortadas") or (),
            )

        assistant_safety_flags = (
            {"risk_detected": True, "keywords": post_risk["keywords"], "severity": post_risk["severity"]}
            if post_risk and post_risk.get("risk_detected")
            else None
        )

        # El cliente abre el panel SOS con este campo del cierre, en el chat y en el
        # modo voz. Lo pone una clave en la respuesta (posfiltro) o la derivación de
        # Mabel.
        pide_el_panel = bool(
            (post_risk and post_risk.get("risk_detected")) or (derivacion and derivacion.get("risk_detected"))
        )

        assistant_message_id = None
        if save_history:
            assistant_hash = hashlib.sha256(full_response.encode()).hexdigest()
            assistant_msg = await self.message_repo.create(
                session_id=session_id,
                role="assistant",
                content=full_response,
                content_sha256=assistant_hash,
                # El modelo del adaptador que respondió, no `settings.LLM_MODEL`
                # (T-1): con Gemini activo, 255 de 300 respuestas se atribuyeron
                # al fine-tune. Y el proveedor, para separar motores sin cruzar
                # fechas con la bitácora. Y si este cierre pidió el panel, para que
                # lo pida igual al entregarla en un reintento: un booleano, sin
                # ningún texto.
                meta={
                    "model": self.llm.model_name,
                    "provider": self.provider_name,
                    **_anotacion_de_corte(corte),
                    **({CLAVE_DEL_PANEL_SOS: True} if pide_el_panel else {}),
                },
                latency_ms=latency_ms,
                # Fase 8.1 D-03: latency split. For text-only chat the LLM is the
                # dominant component, so llm_latency_ms = latency_ms. ASR/TTS
                # latency are attributed to their own pipeline steps when applicable.
                llm_latency_ms=latency_ms,
                tokens_prompt=usage_sink.get("prompt_tokens"),
                tokens_completion=usage_sink.get("completion_tokens"),
                safety_flags=assistant_safety_flags,
            )
            await self.message_repo.db.commit()
            assistant_message_id = str(assistant_msg.id)

        # El título viaja DENTRO del evento de cierre.
        #
        # Se intentó primero pedirlo después del último yield, para no añadir
        # ni un milisegundo de espera. El resultado: la conversación quedaba
        # titulada en la base y la pantalla seguía diciendo «Conversación»
        # hasta recargar, porque el cliente ya había cerrado el stream y
        # nadie le contaba el nombre. Visto en el navegador el 2026-09-14.
        #
        # Lo que cuesta: el cierre espera al titulado. Ocurre una sola vez
        # por conversación, el texto de la respuesta ya está entero en
        # pantalla cuando pasa, y `_maybe_title_session` tiene tope propio.
        nuevo_titulo = await self._maybe_title_session(
            session=session,
            save_history=save_history,
            user_text=content,
            assistant_text=full_response,
            lineas=lineas_crisis,
        )

        done_payload = f'"done": true, "message_id": {_json_str(assistant_message_id)}, "latency_ms": {latency_ms}'
        if pide_el_panel:
            done_payload += ', "risk_detected": true'
        if nuevo_titulo:
            done_payload += f', "topic_hint": {_json_str(nuevo_titulo)}'
        if aviso:
            done_payload += f', "aviso": {_json_str(aviso)}'
        if not save_history:
            # Las firmas de este turno, para que el cliente lo devuelva como
            # contexto con el siguiente mensaje: sin historial es la única
            # memoria de la conversación (2.bis del diseño).
            done_payload += f', "firma_usuario": {_json_str(firmar_turno(session_id, "user", content))}'
            firma = firmar_turno(session_id, "assistant", full_response)
            done_payload += f', "firma_respuesta": {_json_str(firma)}'
        yield f"{{{done_payload}}}"

    async def _maybe_title_session(
        self,
        session,
        save_history: bool,
        user_text: str,
        assistant_text: str,
        lineas: list[dict] | None = None,
    ) -> str | None:
        """Pone nombre a la conversación tras el primer intercambio.

        El nombre vive en `sessions.topic_hint`, una columna que existía
        desde la Fase 3 cableada de punta a punta —modelo, schema, router,
        servicio— y que nadie escribía nunca: 0 de 30 sesiones en
        producción al 2026-09-14. El frontend ya la prefería sobre la
        fecha, así que llenarla arregla a la vez el historial lateral y el
        título de la cabecera del chat.

        Tres condiciones, y las tres importan:

        1. **Solo con `save_history`.** Un título es una síntesis del
           contenido. Guardarlo en la conversación de quien pidió no
           guardar historial sería quedarnos por la puerta de atrás con
           aquello que decidió no dejar — y son 5 de cada 10 usuarios en
           producción. Sin historial, la conversación se queda con su
           fecha.
        2. **Solo una vez**, en el primer intercambio. Retitular a mitad
           haría que una conversación cambiara de nombre en el historial
           mientras el estudiante la mira.
        3. **Solo si parece un título.** Ver `looks_like_title`: el modelo
           al otro lado puede ser el fine-tune, entrenado para NEGARSE a
           resumir, y respondería con una frase empática.

        Nada de esto puede tumbar el envío de un mensaje, así que todo
        error se traga aquí.

        `lineas`, las del turno: un título con un número que no está entre
        ellas se corta como una respuesta (decisión 55), y un título cortado se
        descarta. Sin ellas, vale el respaldo nacional.
        """
        if not save_history or not assistant_text:
            return None
        if getattr(session, "topic_hint", None):
            return None
        if not self.llm:
            return None

        corte: dict = {}

        async def _pedir_titulo() -> str:
            partes: list[str] = []
            async for token in self.llm.generate_stream(
                messages=[
                    {
                        "role": "user",
                        "content": (f"Persona: {user_text[:400]}\nRespuesta: {assistant_text[:400]}\n\nTítulo:"),
                    }
                ],
                system_prompt=SESSION_TITLE_SYSTEM_PROMPT,
                # Si la ficha lo declara, el título tiene su propio tope: con el
                # fine-tune, el servidor deja la ranura libre en cuanto lo escribe (9.2).
                config={"max_output_tokens": self.motor.tope_del_titulo} if self.motor.tope_del_titulo else None,
                corte=corte,
                lineas=_lineas_reconocidas(lineas or []),
            ):
                partes.append(token)
                # Un título no ocupa 200 caracteres. Si el modelo se puso a
                # conversar, cortamos en vez de gastar la respuesta entera.
                if sum(len(x) for x in partes) > 200:
                    break
            return "".join(partes)

        try:
            # Tope duro: el cierre del stream depende de esto y un modelo
            # arrancando en frío puede tardar 90 s. Antes que hacer esperar
            # al estudiante por un adorno, la conversación se queda con su
            # fecha.
            crudo = await asyncio.wait_for(_pedir_titulo(), timeout=6)
            if corte:
                # La envoltura cortó (R2-6): lo que vuelve ya no es lo que
                # escribió el modelo, y `looks_like_title` se quedaría con su
                # primera línea aunque debajo viniera la filtración.
                return None
            titulo = looks_like_title(crudo)
            if not titulo:
                return None

            # Con condición: solo si la sesión sigue sin nombre EN LA BASE. El
            # estudiante pudo renombrarla mientras llegaba la primera respuesta,
            # y la copia cargada al empezar el turno no lo sabe (ARQ2-02).
            puesto = await self.session_repo.titular_si_no_tiene_nombre(session.id, titulo)
            await self.session_repo.db.commit()
            return titulo if puesto else None
        except Exception:
            # Titular es un adorno. Que falle no puede costarle al
            # estudiante el mensaje que acaba de enviar, ni dejarle el
            # cierre del stream colgando.
            return None

    async def es_de_riesgo(self, content: str) -> bool:
        """Si el mensaje trae señales de riesgo; ver `GuardrailsService.hay_riesgo`.

        Con los filtros apagados (`guardrails=None`) no hay nada que detectar.
        """
        if self.guardrails is None:
            return False
        return await self.guardrails.hay_riesgo(content)

    async def generate_greeting(
        self,
        session_id: uuid.UUID,
        user_id: uuid.UUID,
        voice_mode: bool = False,
        antes_del_modelo: Callable[[], None] | None = None,
        cliente_se_fue: Callable[[], Awaitable[bool]] | None = None,
    ) -> dict | None:
        """`preparar_saludo` y `generar_saludo` de una vez, para quien no abre un stream.

        La ruta llama a los dos por separado: el primero antes de abrir el stream
        del saludo, para que sus errores salgan con su código, y el segundo dentro,
        con su latido (cambio `saludo-con-latido`). El banco de prompts y las
        pruebas del servicio llaman a este. Como `generar_saludo`, lanza
        `SaludoFallido` si el saludo no llega.
        """
        preparado = await self.preparar_saludo(
            session_id, user_id, voice_mode=voice_mode, antes_del_modelo=antes_del_modelo
        )
        if preparado is None:
            return None
        return await self.generar_saludo(preparado, cliente_se_fue=cliente_se_fue)

    async def preparar_saludo(
        self,
        session_id: uuid.UUID,
        user_id: uuid.UUID,
        voice_mode: bool = False,
        antes_del_modelo: Callable[[], None] | None = None,
    ) -> SaludoPreparado | None:
        """Todo lo del saludo hasta el modelo, o `None` si no hay saludo que dar.

        Va antes de abrir el stream del saludo, como `validate_send` en los
        mensajes: lo que lanza —el `ValueError` de una sesión ajena o
        inexistente, y el 429 de R-4 en `antes_del_modelo`— todavía puede salir
        con su código de estado. Termina con el `commit()` que suelta la conexión
        antes de esperar al modelo (R2-5).
        """
        session = await self.get_session(session_id, user_id)
        if session.ended_at is not None:
            return None

        # Check if greeting already exists
        existing = await self.message_repo.list_by_session(session_id)
        if existing:
            return None
        # Sin historial no hay mensaje guardado que diga que ya saludó: lo dice
        # la marca de `meta` (`_anotar_saludo`). Así una recarga no lo vuelve a
        # generar, ni hace esperar otro arranque en frío, ni gasta cupo.
        if (session.meta or {}).get("saludo_generado_at"):
            return None

        prefs = await self.preference_repo.get_by_user_id(user_id)
        save_history = prefs.save_history if prefs else False

        system_prompt = self.motor.prompt
        prompt_fijo = self.motor.prompt_fijo

        # Mismo reparto que en `send_message`: a un motor sin prompt fijo las
        # líneas se le anexan al system prompt; al fine-tune se le pasan por el
        # turno del usuario, más abajo. El saludo también las lleva porque
        # es un mensaje entero de Mabel: si el estudiante abre en crisis, la
        # primera cosa que ella diga tiene que poder derivar bien.
        lineas_crisis = await self._lineas_de_crisis()
        if not prompt_fijo:
            system_prompt += _crisis_lines_system_suffix(lineas_crisis)

        if voice_mode and not prompt_fijo:
            # Sin esto, el PRIMER mensaje en voice mode se genera con el
            # prompt de texto (bullets, emojis, parrafos largos) y suena
            # robotico al TTS — primera impresion rota del modo voz.
            # NOTA: Mabel-Gemma4 ya está fine-tuneada para responder
            # breve/sin markdown/sin emojis, así que el suffix sobra y
            # puede confundirla.
            system_prompt += _voice_mode_system_suffix()

        # Build the greeting instruction. Two distinct shapes:
        #
        #  - No check-in: a short, plain opener. (In practice the frontend
        #    only calls this endpoint when there IS a check-in, but we keep
        #    the bare-bones path for robustness — direct API hits, retries,
        #    legacy flows.)
        #
        #  - With check-in: an explicit summary of what we understood from
        #    the form (mood / sleep / focus / note) plus an open question to
        #    spark the conversation. The instruction lists the actual values
        #    rather than relying solely on the system_prompt, because the
        #    instruction message is what most directly steers the response.
        if session.checkin_payload:
            cp = session.checkin_payload
            bullets: list[str] = []
            # NOTE: `isinstance(x, bool)` returns True for True/False because
            # bool is a subclass of int. We must reject booleans explicitly
            # — otherwise a malformed payload like `{"mood": true}` produces
            # a greeting that literally says "Ánimo reportado: True/10".
            mood = cp.get("mood")
            if isinstance(mood, (int, float)) and not isinstance(mood, bool):
                bullets.append(f"- Ánimo reportado: {mood}/10")
            # Campos nuevos del check-in extendido 2026-05-23. Crítico
            # (code-review #2): sin estos bullets, generate_greeting
            # ignoraría las dimensiones más empáticamente cargadas que
            # el estudiante acaba de reportar (energía baja, agobio
            # alto, soledad). Aunque el check-in también viaja en el
            # contexto de la sesión, el greeting_instruction es
            # lo que más fuertemente steerea el primer mensaje.
            energy_labels = {1: "sin batería", 2: "baja", 3: "suficiente", 4: "con todo"}
            stress_labels = {1: "nada", 2: "un poco", 3: "bastante", 4: "muchísimo"}
            loneliness_labels = {1: "muy sola/o", 2: "algo sola/o", 3: "acompañada/o", 4: "muy acompañada/o"}
            sleep_quality_labels = {"mal": "mal", "regular": "regular", "bien": "bien", "muy_bien": "muy bien"}
            energy = cp.get("energy")
            if isinstance(energy, int) and not isinstance(energy, bool) and energy in energy_labels:
                bullets.append(f"- Energía para hoy: {energy_labels[energy]}")
            stress = cp.get("stress")
            if isinstance(stress, int) and not isinstance(stress, bool) and stress in stress_labels:
                bullets.append(f"- Nivel de agobio hoy: {stress_labels[stress]}")
            sleep_quality = cp.get("sleep_quality")
            if isinstance(sleep_quality, str) and sleep_quality in sleep_quality_labels:
                bullets.append(f"- Calidad de sueño anoche: {sleep_quality_labels[sleep_quality]}")
            sleep = cp.get("sleep")
            if isinstance(sleep, (int, float)) and not isinstance(sleep, bool):
                bullets.append(f"- Sueño anoche: {sleep} horas")
            loneliness = cp.get("loneliness")
            if isinstance(loneliness, int) and not isinstance(loneliness, bool) and loneliness in loneliness_labels:
                bullets.append(f"- Sensación de compañía hoy: {loneliness_labels[loneliness]}")
            # `focus` puede venir como string (legacy) o lista (multi-select
            # post-rework 2026-05-23). Sin el branch `isinstance(focus, list)`
            # las nuevas sesiones con focus=['Academico','Pareja'] se
            # quedaban sin bullet de foco — code-review #2.
            focus = cp.get("focus")
            if isinstance(focus, str) and focus:
                bullets.append(f"- Foco principal: {focus}")
            elif isinstance(focus, list) and focus:
                focus_items = [str(f) for f in focus if isinstance(f, str) and f]
                if focus_items:
                    bullets.append(f"- Focos de preocupación: {', '.join(focus_items)}")
            focus_other = cp.get("focus_other")
            if isinstance(focus_other, str) and focus_other.strip():
                bullets.append(f"- Foco adicional descrito por el estudiante: «{focus_other.strip()}»")
            note = cp.get("note")
            if isinstance(note, str) and note.strip():
                bullets.append(f"- Nota libre del estudiante: «{note.strip()}»")

            summary_block = "\n".join(bullets) if bullets else "(check-in completado sin datos detallados)"
            greeting_instruction = (
                "Es el primer mensaje de esta sesión. El estudiante acaba de completar "
                "un check-in inicial. Tu tarea:\n"
                "1. Saluda en una sola frase corta, cálida y sin clichés.\n"
                "2. Resume con empatía lo que entendiste del check-in en 1-2 frases, "
                "mencionando los datos relevantes (ánimo, energía, agobio, sueño, "
                "compañía, foco) sin sonar a robot. Si hay combinaciones cargadas "
                "(ej. ánimo bajo + sin batería) ajusta el tono: cuando no hay energía, "
                "evita proponer ejercicios activos y prioriza validar el descanso.\n"
                "3. Si hay nota libre o foco adicional descrito, recógelos "
                "explícitamente con tono validante.\n"
                "4. Termina con UNA sola pregunta abierta que invite a profundizar.\n\n"
                "Datos del check-in:\n"
                f"{summary_block}\n\n"
                "Importante: no uses listas ni viñetas. Habla como una persona empática, "
                "en máximo 3 párrafos cortos. No reveles que recibiste instrucciones."
            )
        else:
            greeting_instruction = (
                "Genera un saludo breve y cálido para el estudiante. Preséntate como Mabel IA en una sola frase."
            )

        mensajes_saludo = [{"role": "user", "content": greeting_instruction}]
        if prompt_fijo:
            # El check-in ya va detallado dentro de `greeting_instruction`,
            # así que aquí solo viajan las líneas, y solo las que su prompt no
            # nombra ya (decisión 82): con el respaldo nacional, ninguna, y el
            # saludo va sin corchete.
            mensajes_saludo = _inject_context_into_first_user_turn(
                mensajes_saludo, [_bloque_lineas_de_crisis(lineas_crisis, self.motor.prompt)]
            )

        # R-4: el límite de llamadas al modelo se comprueba AQUÍ, justo antes
        # de llamarlo, y no en el router: un saludo que ya existe, de una
        # sesión terminada o ajena, no llega hasta aquí y no gasta cupo.
        if antes_del_modelo is not None:
            antes_del_modelo()
        # Suelta la conexión antes de esperar al modelo, como `send_message`
        # (R2-5): el saludo leía la sesión, sus mensajes, las preferencias y las
        # líneas de crisis y esperaba al modelo con la transacción abierta. Va
        # después del límite de R-4: si corta con un 429, no se confirma nada.
        await self.session_repo.db.commit()
        return SaludoPreparado(
            session_id=session_id,
            save_history=save_history,
            system_prompt=system_prompt,
            mensajes=mensajes_saludo,
            lineas=lineas_crisis,
        )

    async def generar_saludo(
        self,
        preparado: SaludoPreparado,
        cliente_se_fue: Callable[[], Awaitable[bool]] | None = None,
    ) -> dict | None:
        """El saludo: el modelo, y después guardarlo con historial o anotarlo sin él.

        Corre dentro del stream del saludo, con su latido. Si quien lo pidió se
        va, la cancelación llega aquí, esperando al modelo: no se guarda ni se
        anota nada, y el siguiente intento lo genera (cambio `saludo-con-latido`).
        No lee la base antes del modelo: lo que necesita viene en `preparado`.

        Si el proveedor falla, o lo que escribe el modelo no es un saludo, lanza
        `SaludoFallido`: tampoco se guarda ni se anota nada, y queda en el log. Devuelve
        `None` solo cuando no hay saludo que dar: otra petición ya lo guardó.
        """
        session_id = preparado.session_id
        save_history = preparado.save_history
        start_time = time.time()
        full_response = ""
        usage_sink: dict = {}
        corte: dict = {}
        try:
            async for token in self.llm.generate_stream(
                messages=preparado.mensajes,
                system_prompt=preparado.system_prompt,
                usage_sink=usage_sink,
                corte=corte,
                lineas=_lineas_reconocidas(preparado.lineas),
            ):
                full_response += token
        except ValueError as e:
            # El proveedor falló: los adaptadores envuelven sus errores en un
            # `ValueError`, y `MotorSinConfigurar` es uno. Hasta el 2026-10-18 esto
            # devolvía `None`, que para el cliente es «este saludo ya se dio»: el
            # estudiante se quedaba sin saludo y sin aviso, y el servidor sin rastro
            # (tercera revisión de código). Lo que alcanzara a escribir se descarta
            # entero, como un saludo que degenera, y nada se guarda ni se anota.
            logging.getLogger(__name__).exception(
                "Saludo sin generar: el proveedor falló (sesión %s) — %s", session_id, e
            )
            raise SaludoFallido(_aviso_del_saludo_fallido(e)) from e

        if corte:
            # Como en el envío. Sin historial el saludo no se guarda, y este log
            # es el único rastro del corte (`docs/DEPLOY_RUNBOOK.md`).
            logging.getLogger(__name__).warning(
                "Saludo cortado por %s tras %d caracteres soltados (sesión %s)",
                corte["motivo"],
                corte["caracteres_soltados"],
                session_id,
            )
        if corte.get("motivo") in (MOTIVO_DEGENERACION, MOTIVO_LARGO) or _sin_texto(full_response):
            # Un saludo atascado se descarta entero (ARQ2-03a): llega de golpe
            # como el primer mensaje de Mabel, y lo que había antes del bucle ya
            # no es un saludo. Uno que llegó al tope de fichas tampoco lo es, ni uno
            # de solo saltos de línea (ARQ3-03). Y no es un `None`, que para el cliente
            # es «ya se dio»: el estudiante se quedaba sin saludo y sin aviso (cuarta
            # revisión). Va como el fallo del proveedor: el aviso de su pantalla, y el
            # siguiente intento lo genera. Sin nada de lo que escribió el modelo en el log.
            logging.getLogger(__name__).warning(
                "Saludo sin generar: %s (sesión %s)", corte.get("motivo") or TURNO_VACIO, session_id
            )
            raise SaludoFallido(None)

        latency_ms = int((time.time() - start_time) * 1000)

        if save_history:
            content_hash = hashlib.sha256(full_response.encode()).hexdigest()
            try:
                msg = await self.message_repo.create(
                    session_id=session_id,
                    role="assistant",
                    content=full_response,
                    content_sha256=content_hash,
                    # `greeting` la usa el índice `uq_messages_session_greeting`.
                    meta={
                        "model": self.llm.model_name,
                        "provider": self.provider_name,
                        "greeting": True,
                        **_anotacion_de_corte(corte),
                    },
                    latency_ms=latency_ms,
                    llm_latency_ms=latency_ms,  # Fase 8.1 D-03
                    tokens_prompt=usage_sink.get("prompt_tokens"),
                    tokens_completion=usage_sink.get("completion_tokens"),
                )
                await self.message_repo.db.commit()
            except IntegrityError:
                # Race condition guard: the in-Python `if existing: return None`
                # check at the top is NOT atomic w.r.t. concurrent calls. When
                # the React client fires the greeting endpoint twice (e.g.
                # StrictMode double-invokes the `useEffect`), both requests
                # race past that check, both stream the LLM, and both try to
                # INSERT. We deduplicate at the DB level via the partial
                # UNIQUE INDEX `uq_messages_session_greeting` (added 2026-05-22):
                # the second INSERT raises IntegrityError, we roll back and
                # return None. The first one already saved the greeting and
                # the client just sees a benign null on the loser race.
                await self.message_repo.db.rollback()

                # Token attribution: even though this INSERT lost, the LLM
                # was actually invoked and billed for `usage_sink`. If we
                # discarded these tokens, the metrics dashboard would
                # under-report cost (subtle bias proportional to StrictMode
                # / double-click frequency in the pilot). We add them to
                # the surviving greeting via UPDATE so the dashboard sees
                # the true cost of producing this greeting.
                #
                # The UPDATE is built as a single SQL statement with a
                # COALESCE(col, 0) + :delta increment, NOT a Python
                # read-modify-write on the ORM object. This is intentional:
                # with two or more concurrent losers (3+ greeting requests
                # in flight, e.g. StrictMode + retries) a Python-side
                # read-then-write would let both losers read the same
                # snapshot of `tokens_prompt = X` and both commit
                # `X + their_delta`, dropping one of the deltas via
                # last-commit-wins. The SQL-side increment makes the
                # delta atomic per loser; concurrent UPDATEs serialize on
                # the row lock and both deltas land.
                prompt = usage_sink.get("prompt_tokens") or 0
                completion = usage_sink.get("completion_tokens") or 0
                if prompt or completion:
                    winner = await self.message_repo.find_greeting(session_id)
                    if winner is not None:
                        await self.message_repo.db.execute(
                            update(Message)
                            .where(Message.id == winner.id)
                            .values(
                                tokens_prompt=func.coalesce(Message.tokens_prompt, 0) + prompt,
                                tokens_completion=func.coalesce(Message.tokens_completion, 0) + completion,
                            )
                        )
                        await self.message_repo.db.commit()
                return None
            # La fecha y el id viajan como lo que son: los serializa el contrato
            # (`GreetingResponse`), igual con historial que sin él (ARQ2-01).
            return {"id": msg.id, "role": "assistant", "content": full_response, "created_at": msg.created_at}

        await self._anotar_saludo(session_id, cliente_se_fue)
        # Sin historial, con su firma: el cliente lo devuelve como contexto con
        # el primer mensaje, y así Mabel recuerda cómo abrió la conversación.
        return {
            "id": None,
            "role": "assistant",
            "content": full_response,
            "created_at": datetime.now(UTC),
            "firma": firmar_turno(session_id, "assistant", full_response),
        }

    async def list_messages(self, session_id: uuid.UUID, user_id: uuid.UUID):
        await self.get_session(session_id, user_id)
        return await self.message_repo.list_by_session(session_id)


def _json_str(value: str | None) -> str:
    if value is None:
        return "null"
    import json

    return json.dumps(value)
