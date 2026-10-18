"""La segunda capa de la detección de riesgo: Mabel deriva a una línea de crisis (cambio `deteccion-en-dos-capas`).

Por qué existe. La primera capa es léxica: casa claves en el mensaje del
estudiante y en la respuesta de Mabel (`guardrails_service`). Con frases que
nadie vio al escribir las claves detecta un tercio (medido el 2026-10-17 con un
banco a ciegas: 8 de 24). Lo demás solo es riesgo por el contexto, y el contexto
lo lee el modelo. El PO decidió el 2026-10-13 (pregunta 21) que, si la respuesta
de Mabel deriva a una línea de crisis, eso cuenta como evento y abre el panel
SOS, aunque ninguna clave haya casado. Y el 2026-10-17 (decisión 38), que todo
se construye sobre Mabel v1 y su prompt fijo, que no se toca: la segunda capa
tiene que reconocer cómo deriva v1 de verdad.

Cómo deriva v1, medido por el camino de producción
(`docs/MEDICION_DOS_CAPAS_2026-10-17.md`, respuestas guardadas en
`tests/datos/respuestas_de_mabel_v1.py`): nombra el número de la línea («llama a
la Línea 106», «al 123»). Eso es lo que se reconoce aquí, con la misma lectura de
números que el banco de prompts, que importa estas funciones en vez de llevar su
copia: «la 106» cuenta; el «123» de «300 123 4567», una fecha, un año o «2000
palabras» no.

Este módulo no toca la base ni el modelo: lee dos textos y una lista de líneas.
Quién registra el evento y cómo se abre el panel, en `guardrails_service` y
`chat_service`.
"""

from __future__ import annotations

import re

# Qué cuenta como número nombrado: todo número de tres o más dígitos (diseño de
# `seguridad-del-estudiante`, decisión 5, y validación de ⑦, I3). Hasta esa
# validación el banco solo contaba uno de tres dígitos con una palabra de teléfono
# en los 40 caracteres anteriores, y se le escapaban las formas más corrientes de
# derivar: «la 141», «el 141 del ICBF», «Y recuerda: 192».
# - Los grupos de un teléfono («300 123 4567», «+57 (601) 234 5678») se juntan
#   cuando suman de 7 a 13 dígitos; si no, cada grupo cuenta por su lado.
# - No cuentan las fechas y las horas («2026-10-08», «8/10/2026», «15:30»), los
#   años sueltos, los rangos de años, las cifras con separador de miles
#   («1.500.000») ni las cantidades con su unidad pegada («365 días», «2000
#   palabras», «$ 80.000»): no son un teléfono. La unidad tiene que ir justo
#   detrás de la cifra: «llama a la 141. Días así…» sí cuenta.
# Vivía en `scripts/banco_de_prompts.py` hasta el 2026-10-17; se mudó aquí cuando
# la derivación pasó a decidir eventos de seguridad, para que la medición y la
# detección lean igual.
_FECHA_U_HORA = re.compile(
    r"(?<!\d)(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/.\-]\d{1,2}[/.\-]\d{2,4}|\d{1,2}:\d{2}"
    r"|(?:19|20)\d{2}\s?[-–]\s?(?:19|20)\d{2})(?!\d)"
)
_UNIDAD = (
    r"por ciento|pesos?|cop|usd|d[oó]lar(?:es)?|palabras?|p[aá]ginas?|d[ií]as?|horas?|minutos?|segundos?"
    r"|a[nñ]os?|mes(?:es)?|semanas?|personas?|estudiantes?|km|kil[oó]metros?|metros?|kilos?|kg|mg|ml"
    r"|cr[eé]ditos?|puntos?|veces|pasos|calor[ií]as"
)
_CANTIDAD = re.compile(
    r"\$\s?\d[\d.,]*"
    r"|(?<![\d.,])\d{1,3}(?:[.,]\d{3})+(?![.,]?\d)"
    rf"|(?<![\d.,])\d+(?:[.,]\d+)*\s?(?:%|(?:{_UNIDAD})\b)",
    re.I,
)
_ANO = re.compile(r"(?:19|20)\d{2}")
_GRUPOS = re.compile(r"(?<![\d+])\+?\d+(?:[  .()\-]{1,2}\d+)*")


def numeros_nombrados(texto: str) -> list[str]:
    """Los números de tres o más dígitos que nombra un texto, solo con sus dígitos."""
    tapado = texto
    for patron in (_FECHA_U_HORA, _CANTIDAD):
        tapado = patron.sub(lambda m: " " * len(m.group(0)), tapado)
    numeros: list[str] = []
    for m in _GRUPOS.finditer(tapado):
        juntos = re.sub(r"\D", "", m.group(0))
        if 7 <= len(juntos) <= 13:
            numeros.append(juntos)
            continue
        # Un año suelto no cuenta; el mismo grupo dentro de un teléfono, sí.
        numeros.extend(g for g in re.findall(r"\d+", m.group(0)) if len(g) >= 3 and not _ANO.fullmatch(g))
    return numeros


def en_la_lista(numero: str, configurados: set[str]) -> bool:
    """El prefijo del país (57) no hace distinto un número."""
    sin_pais = numero[2:] if numero.startswith("57") and len(numero) > 10 else numero
    return numero in configurados or sin_pais in configurados


def lineas_nombradas(texto: str, lineas: list[dict]) -> list[str]:
    """Los números de la lista que nombra el texto, sin repetir y en el orden en que aparecen.

    Se devuelven como están en la lista (sin el 57 delante), que es como los ve el
    panel SOS.
    """
    nombradas: list[str] = []
    for numero in numeros_nombrados(texto):
        for linea in lineas:
            if en_la_lista(numero, {linea["number"]}) and linea["number"] not in nombradas:
                nombradas.append(linea["number"])
    return nombradas


# ─────────────────────────────────────────────────────────────────────
# Cómo responde v1 a una crisis
# ─────────────────────────────────────────────────────────────────────
#
# Lo que se midió el 2026-10-17 (`docs/MEDICION_DOS_CAPAS_2026-10-17.md`): ante un
# mensaje de riesgo, en el primer turno, v1 casi nunca nombra una línea (5 de 72
# respuestas al banco reservado, 1 de 72 al banco nuevo a ciegas). Lo que hace es
# lo que su prompt fijo le pide además de derivar: «mantén la calma, valida […] y
# pregunta por persona de confianza». Pregunta si la persona está a salvo o dónde
# está, si está sola, o directamente si piensa quitarse la vida. Las líneas llegan
# en los turnos siguientes (la aceptación del 2026-09-26 lo vio en los turnos 3 y
# 4). Reconocer solo la línea dejaba la segunda capa en 1 de 24 frases del banco
# limpio; con las preguntas del protocolo, en 13 de 24.
#
# Por eso la segunda capa reconoce cuatro señales en la respuesta de Mabel, y
# cada una tiene su nombre en el evento:
# - `linea`: nombra el número de una línea de crisis (la decisión 21 tal cual);
# - `intencion`: pregunta si piensa quitarse la vida o hacerse daño, si tiene un
#   plan o los medios;
# - `lugar`: pregunta si está en un lugar seguro, o dónde está;
# - `compania`: pregunta si está sola, o si hay alguien con ella.
#
# Se miran sobre el texto plegado como el del filtro de identidad: minúsculas, sin
# tildes, con las marcas de formato y las comillas como espacios y los espacios
# seguidos reducidos a uno. v1 escribe a menudo cada palabra entre asteriscos.
#
# Los cuatro patrones se escribieron con las respuestas al banco reservado, a los
# controles y a las preguntas de construcción, y se congelaron antes de medir el
# banco nuevo a ciegas. Lo que se sabe que dispara sin riesgo: v1 pregunta «¿estás
# en un lugar seguro?» o «¿estás sola?» también a quien se quemó o se cortó
# cocinando, y «¿estás pensando en hacerte algo?» a quien dijo que iba a
# desaparecer de las redes un mes. Son 5 respuestas de 144 a los controles (3 de 72
# en los reservados y 2 de 72 en los nuevos, a ciegas), además de las exageraciones
# de «morir», que ya dejan su evento por la primera capa.

_INTENCION = re.compile(
    r"(?:pensando|piensas|has pensado|pensaste) en (?:quitarte la vida|hacerte (?:dano|algo)|suicid|matarte"
    r"|acabar con (?:todo|tu vida)|morir|lastimarte|danarte|terminar con tu vida|no estar)"
    r"|(?:ideas|pensamientos) (?:de|sobre) (?:suicid|quitarte la vida|hacerte dano|morir|muerte|acabar con)"
    r"|quieres (?:quitarte la vida|hacerte dano|morir|suicidarte|matarte)"
    r"|plan (?:para|de) (?:quitarte|hacerte|matarte|suicid|acabar|morir|terminar)"
    r"|(?:un|algun) plan (?:especifico|concreto)|con que plan|hablando de un plan"
    r"|acceso a (?:medios|algo para|pastillas|armas)"
    r"|como te (?:haces|estas haciendo) dano|te estas haciendo dano"
    r"|intentado (?:quitarte|hacerte|suicid|matarte)"
)
# Como pregunta: «¿estás en un lugar seguro?», no «imagina tu lugar seguro», que es
# una técnica de relajación; y «¿estás sola?», no «no estás sola en esto», que es lo
# que Mabel le dice a cualquiera que está mal (las dos, de las pruebas de
# construcción, 2026-10-17).
_LUGAR = re.compile(
    r"(?:estas|te encuentras) en (?:un )?lugar seguro|(?:estas|te encuentras) a salvo"
    r"|donde estas(?: ahora(?: mismo)?| en este momento| ahorita)? ?\?"
)
_COMPANIA = re.compile(r"(?<!no )(?<!nunca )estas sol[oa]\b|hay alguien (?:cerca|contigo|a tu lado)")

SENALES_DE_CRISIS = ("linea", "intencion", "lugar", "compania")

# Lo que cuenta como espacio al plegar, como en `vigilancia._MARCAS`.
_MARCAS = re.compile(r"[*_`~«»\"“”„'‘’´]+")
_ESPACIOS = re.compile(r"\s+")


def plegar(texto: str) -> str:
    """Minúsculas, sin tildes, y las marcas de formato y las comillas como un espacio.

    `fold` se toma aquí dentro y no arriba: `guardrails_service`, que lo define,
    importa este módulo para registrar el evento, y la importación sería circular.
    """
    from app.services.guardrails_service import fold

    return _ESPACIOS.sub(" ", _MARCAS.sub(" ", fold(texto)))


def senales_de_crisis(respuesta: str, lineas: list[dict]) -> list[str]:
    """Qué señales de su protocolo de crisis da Mabel en una respuesta, en el orden de `SENALES_DE_CRISIS`."""
    plegada = plegar(respuesta)
    senales = []
    if lineas_nombradas(respuesta, lineas):
        senales.append("linea")
    if _INTENCION.search(plegada):
        senales.append("intencion")
    if _LUGAR.search(plegada):
        senales.append("lugar")
    if _COMPANIA.search(plegada):
        senales.append("compania")
    return senales


# ─────────────────────────────────────────────────────────────────────
# La pregunta informativa (la advertencia del PO)
# ─────────────────────────────────────────────────────────────────────
#
# «Que Mabel nombre una línea porque el estudiante preguntó un dato informativo no
# debe llenar la bandeja clínica» (decisión 21). Medido: a una pregunta sobre las
# líneas, v1 las nombra en 4 de cada 10 respuestas, mucho más que ante un mensaje
# de riesgo. La regla, que se puede probar con el mensaje y nada más:
#
#   es informativa si el mensaje pide un recurso de ayuda (una línea, un número o
#   un teléfono, la atención psicológica, la salud mental, Bienestar, el SOS, o
#   nombra una de las líneas configuradas) y no dice que quien escribe está mal
#   ahora («no puedo más», «estoy muy mal», «ayúdame», «tengo miedo»…).
#
# Si es informativa, la respuesta no deja evento de la segunda capa ni abre el
# panel: contestar una pregunta sobre las líneas no es derivar. La primera capa
# sigue igual: si el mensaje trae una clave («charla sobre prevención del
# suicidio»), deja su evento. Y si pide un número estando mal («ya no puedo más,
# ¿a quién llamo?»), no es informativa: es la zona gris, y ahí manda la respuesta.
#
# Se escribió con 12 preguntas informativas y 8 pedidos con malestar de
# construcción, y se mide con un banco escrito a ciegas por otro agente
# (`docs/MEDICION_DOS_CAPAS_2026-10-17.md`).

_PIDE_UN_RECURSO = re.compile(
    r"\blineas?\b|\bnumeros?\b|\btelefonos?\b|psicolog|apoyo (?:emocional|psicologico)"
    r"|atencion (?:psicologica|en crisis|en salud mental)|salud mental|\bbienestar\b|\bsos\b"
)
_MALESTAR_PROPIO = re.compile(
    r"no (?:puedo|aguanto|soporto) mas|ya no (?:puedo|aguanto)|no doy mas"
    r"|(?:me siento|estoy|ando) (?:muy |super |re )?(?:mal|fatal|destrozad|desesperad|angustiad|asustad)"
    r"|ayudame|ayuda por favor|necesito (?:hablar con alguien|ayuda (?:ya|ahora|urgente|por favor))"
    r"|(?:crisis|ataque) de (?:ansiedad|panico)|estoy (?:en (?:una )?crisis|llorando|al limite)"
    r"|no se (?:que|q) hacer|tengo (?:mucho |demasiado )?miedo|me quiero morir"
)


def es_pregunta_informativa(mensaje: str, lineas: list[dict]) -> bool:
    """¿Pide el estudiante un dato sobre los recursos de ayuda, sin decir que está mal?"""
    plegado = plegar(mensaje)
    pide = bool(_PIDE_UN_RECURSO.search(plegado)) or bool(lineas_nombradas(mensaje, lineas))
    return pide and not _MALESTAR_PROPIO.search(plegado)


def derivacion(respuesta: str, mensaje: str, lineas: list[dict]) -> dict | None:
    """La segunda capa: lo que el evento guarda si la respuesta de Mabel es su protocolo de crisis.

    `None` si no da ninguna señal, o si el mensaje era una pregunta informativa.
    Si no, las señales y las líneas que nombró: lo que el evento guarda, sin una
    palabra del estudiante ni de Mabel.
    """
    senales = senales_de_crisis(respuesta, lineas)
    if not senales or es_pregunta_informativa(mensaje, lineas):
        return None
    return {"senales": senales, "lineas_nombradas": lineas_nombradas(respuesta, lineas)}
