"""Lo que lee el estudiante cuando un turno o un saludo no llega, y el cierre de un turno sin respuesta.

Los textos de cada caso (el freno, el tope, la respuesta vacía, el arranque en frío,
el tiempo agotado, la configuración), `con_recordatorio_del_sos` y
`_cierre_sin_respuesta`, por donde pasan los cuatro caminos sin respuesta, la única
definición de «sin texto» (`_sin_texto`), la traducción del fallo del proveedor a un
aviso (`aviso_del_fallo_del_proveedor`) y el fallo del saludo (`SaludoFallido`). Se
movieron tal cual desde `chat_service.py` el 2026-11-03 (cambio `archivos-grandes`);
la traducción del fallo era una cadena de `if` dentro de `ChatService.send_message`.
"""

import re
import uuid

from app.core.firma_de_turnos import firmar_turno
from app.core.limites import RECORDATORIO_DEL_SOS
from app.schemas.chat import ErrorEvent
from app.services.llm.motores import MotorSinConfigurar
from app.services.llm.vigilancia import hay_algo_que_leer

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


def con_recordatorio_del_sos(mensaje: str) -> str:
    """El aviso de un turno que Mabel deja sin respuesta, con el recordatorio del botón SOS.

    B4 del plan de cierre (2026-10-17, dentro del cambio `deteccion-en-dos-capas`):
    el aviso del límite de mensajes recordaba el SOS y ninguno de los que cierran
    un turno sin respuesta lo hacía, aunque es el mismo caso: Mabel no contesta, y
    las líneas del panel SOS no dependen del modelo. Un solo texto,
    `RECORDATORIO_DEL_SOS`, el del límite.
    """
    return f"{mensaje} {RECORDATORIO_DEL_SOS}"


def _cierre_sin_respuesta(session_id: uuid.UUID, content: str, save_history: bool, mensaje: str) -> ErrorEvent:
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
    if save_history:
        return ErrorEvent(error=con_recordatorio_del_sos(mensaje))
    return ErrorEvent(error=con_recordatorio_del_sos(mensaje), firma_usuario=firmar_turno(session_id, "user", content))


def aviso_del_fallo_del_proveedor(e: ValueError) -> str:
    """Lo que lee el estudiante cuando el proveedor falla: un texto accionable según el motivo.

    Antes el chat tragaba el error y el estudiante leía un mensaje genérico: imposible
    saber si era un tiempo agotado, una clave rechazada, un límite o un modelo que no
    existe. Hasta el 2026-11-03 era código en línea de `ChatService.send_message`
    (cambio `archivos-grandes`), y se movió tal cual; el servicio sigue registrando el
    error y le añade el recordatorio del SOS al cerrar.
    """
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
                "Mabel necesita una pausa breve (límite del proveedor alcanzado). Intenta de nuevo en unos minutos."
            )
    elif "401" in err_str or "api key" in err_lower:
        user_msg = ERROR_DE_CONFIGURACION
    elif "timeout" in err_lower or "timed out" in err_lower:
        user_msg = ERROR_DE_TIEMPO_AGOTADO
    elif "model" in err_lower and ("not found" in err_lower or "404" in err_str):
        user_msg = "El modelo configurado no está disponible. Avisa al administrador (revisar LLM_MODEL en Railway)."
    elif "connect" in err_lower or "network" in err_lower or "name or service" in err_lower:
        user_msg = "No pude conectar con Mabel. Revisa tu conexión o avisa al administrador si persiste."
    else:
        # Incluimos el tipo de excepcion en el mensaje para que
        # el evaluador de la tesis pueda reportar info util en
        # lugar del placeholder generico. El traceback completo
        # queda en logs del backend.
        err_class = type(e).__name__
        user_msg = f"Error al generar respuesta ({err_class}). Intenta de nuevo o avisa al administrador si persiste."
    return user_msg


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
