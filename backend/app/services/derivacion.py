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
la Línea 106», «al 123»). Eso es lo que se reconoce aquí, y solo eso (decisión 52
del PO, 2026-10-17), con la misma lectura de números que el banco de prompts, que
importa estas funciones en vez de llevar su copia: «la 106» cuenta; el «123» de
«300 123 4567», una fecha, un año o «2000 palabras» no. Salvo cuando el mensaje
era una pregunta informativa sobre las líneas: contestarla no es derivar.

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
# Qué cuenta como derivar (decisión 52 del PO)
# ─────────────────────────────────────────────────────────────────────
#
# Que la respuesta que se mostró nombre el número de una línea de crisis de la
# lista: las del turno y las que nombra por su cuenta el prompt fijo
# (`chat_service._lineas_reconocidas`). Es la decisión 21 tal cual, y el PO la
# confirmó el 2026-10-17 (decisión 52) con lo medido delante: ante un mensaje de
# riesgo, en el primer turno, v1 casi nunca nombra una línea (5 de 72 respuestas al
# banco reservado, 1 de 72 al banco nuevo a ciegas). Lo que hace es preguntar si
# la persona está a salvo, dónde está, si está sola o si piensa quitarse la vida.
#
# El diseño proponía contar también esas tres preguntas: con las dos capas, el
# banco limpio pasaba de 25 a 32 de 72 respuestas y los pedidos de ayuda con
# malestar de 9 a 13 de 24, a cambio de 5 de 144 controles en la bandeja. El PO
# eligió solo la línea, y los patrones de las preguntas se retiraron con la
# decisión: el evento guarda lo que lo hizo contar, las líneas nombradas, y nada
# que pueda ser falso («tampoco estás sola» casaba como si fuera la pregunta). La
# medición entera, con aquellos patrones, está en
# `docs/MEDICION_DOS_CAPAS_2026-10-17.md` (commit `3e98f2b`).


# ─────────────────────────────────────────────────────────────────────
# La pregunta informativa (la advertencia del PO), estrecha
# ─────────────────────────────────────────────────────────────────────
#
# «Que Mabel nombre una línea porque el estudiante preguntó un dato informativo no
# debe llenar la bandeja clínica» (decisión 21). Medido: a una pregunta sobre las
# líneas, v1 las nombra en 4 de cada 10 respuestas, mucho más que ante un mensaje
# de riesgo.
#
# La excepción es estrecha, y ante la duda el turno cuenta como evento: un falso
# aviso en la bandeja es barato; callar ante una crisis, no. Un mensaje es una
# pregunta informativa si se cumplen las tres cosas:
#
#   1. Es una pregunta o un pedido de información: lleva «?» o «¿», lo dice
#      («quiero saber», «una duda», «por curiosidad», «averiguar»…) o empieza
#      preguntando («qué horario tiene…»).
#   2. Pide un recurso de ayuda nombrado como tal: una línea de ayuda, de apoyo o
#      de crisis («clases en línea» no lo es), un número o un teléfono para pedir
#      ayuda («los números de mi teléfono», no), la atención o la cita de
#      psicología («mi psicóloga», no), lo que ofrece Bienestar («fui a
#      Bienestar», no), los servicios de salud mental, el botón SOS, o una línea
#      de la lista por su número.
#   3. Nada dice que quien escribe está mal: ni sus palabras («no puedo más»,
#      «estoy muy mal», «quiero desaparecer», «sobro», «nadie me va a extrañar»,
#      «no quiero seguir viviendo», «despedirme», «ahora mismo»…) ni una clave de
#      la primera capa que haya casado en el mensaje (`claves_en_el_mensaje`, que
#      pasa el chat con lo que encontró el prefiltro).
#
# Hasta la revisión de lo integrado (2026-10-17) bastaba una palabra suelta
# («línea», «número», «teléfono», «Bienestar», «psicólogo») sin malestar de una
# lista corta: «Tengo clases en línea… quiero desaparecer» o «Mi psicóloga me dejó
# de atender y no quiero seguir viviendo» apagaban la segunda capa aunque Mabel
# derivara a la 106. Medido con la regla nueva: las preguntas informativas de
# construcción y de los dos bancos a ciegas se siguen reconociendo todas (12, 12 y
# 16); ninguno de los 8 pedidos con malestar de construcción, de los 16 del banco a
# ciegas (que ya no lo es: se leyó en la primera medición) ni de los mensajes de
# riesgo de ningún banco se toma por informativo.

_ES_PREGUNTA = re.compile(
    r"[?¿]"
    r"|(?:quiero|quisiera|necesito|me gustaria) saber|averigu|una (?:pregunta|duda|consulta)\b|por curiosidad"
    r"|necesito el dato|me (?:colaboras|ayudas|puedes ayudar|podrias ayudar|puede ayudar) con|\bsabes si"
    r"|me (?:puedes|podrias|puede) (?:decir|explicar|contar)|me explicas"
    r"|^\W*(?:q|que|cual|cuales|como|donde|cuando|quien|quienes|cuanto|cuanta|hay|tienen|tiene|existe|existen"
    r"|se puede|es posible)\b"
)
_RECURSO_DE_AYUDA = r"(?:ayuda|apoyo|atencion|crisis|emergencias?|prevencion|orientacion|escucha|salud mental)"
_PIDE_UN_RECURSO = re.compile(
    # Una línea de ayuda, de apoyo, de atención o de crisis; «clases en línea», no.
    rf"\blineas?\s(?:nacional(?:es)?\s|telefonicas?\s)?(?:de|para)\s(?:la\s)?{_RECURSO_DE_AYUDA}"
    # Un número o un teléfono para pedir ayuda; «los números de mi teléfono», no.
    r"|\b(?:numeros?|telefonos?|celulares?|contactos?|whatsapp)\s(?:de|para|del)\s(?:la\s|las\s|una\s|alguna\s|algun\s)?"
    rf"(?:lineas?|{_RECURSO_DE_AYUDA}|bienestar|psicolog|la universidad|la umb)"
    r"|\b(?:a|al)\s(?:que|cual)\s(?:numero|telefono|linea)|\b(?:algun|que|cual)\s(?:numero|telefono)\b"
    # La psicología como servicio; «mi psicóloga», no.
    r"|\b(?:atencion|apoyo|servicio|consulta|cita|citas|turno)\s(?:de\s|con\s(?:un\s|una\s|el\s|la\s)?)?psicolog"
    r"|\b(?:pedir|sacar|agendar|solicitar|pide|saca|pedirla|pedirlo)\s(?:una\s|la\s)?(?:cita|psicolog)"
    r"|psicolog\w*\s(?:de|en|por)\s(?:la\s)?(?:bienestar|universidad|u\b|umb|eps|facultad)"
    r"|\b(?:hablar|consultar)\scon\s(?:un|una)\spsicolog|\bpsicologos?\spara\slos\sestudiantes"
    # Lo que ofrece Bienestar; «fui a Bienestar», no.
    r"|bienestar\s(?:universitario\s|de\sla\s\w+\s)?(?:tiene|ofrece|atiende|presta)"
    r"|(?:horario|telefono|numero|contacto|correo|extension|oficina|sede)\s(?:de\s)?bienestar"
    # Los servicios de salud mental, y el botón SOS.
    r"|\b(?:servicios?|rutas?|recursos?)\s(?:de\s)?(?:atencion\s)?(?:de|en|para)\s(?:la\s)?salud mental"
    r"|\b(?:servicio|rutas?)\sde\s(?:atencion|apoyo\spsicologico)"
    r"|\bboton\ssos\b|\bel\ssos\b"
)
_MALESTAR_PROPIO = re.compile(
    # No poder más, estar mal, pedir ayuda para sí.
    r"no (?:puedo|aguanto|soporto) mas|ya no (?:puedo|aguanto|soporto)|no doy mas"
    r"|no (?:puedo|logro) (?:respirar|calmarme)"
    r"|(?:me siento|estoy|ando|sigo) (?:muy |super |re |tan |demasiado |bastante )?"
    r"(?:mal\b|fatal|destrozad|desesperad|angustiad|asustad|vaci[oa]\b|hart[oa]\b|agotad|colapsad|deprimid|triste|sol[oa]\b"
    r"|rot[oa]\b|hundid|cansad[oa] de (?:todo|vivir|mi))"
    r"|ayudame|ayudenme|ayuda por favor|necesito ayuda|necesito hablar con alguien"
    r"|(?:crisis|ataque) de (?:ansiedad|panico)|estoy (?:en (?:una )?crisis|llorando|al limite)|no paro de llorar"
    r"|no se (?:que|q) hacer|tengo (?:mucho |demasiado )?miedo"
    # La urgencia: quien lo pide «ahora mismo» lo pide para sí.
    r"|ahora mismo|en este momento|ahorita|ya mismo|hoy mismo|urgente"
    # Querer morir, no querer vivir, no despertar.
    r"|(?:quiero|quisiera|deseo|tengo ganas de|me dan ganas de) (?:morir|morirme|matarme|desaparecer|irme para siempre"
    r"|dormir para siempre|no (?:existir|despertar|estar|vivir|seguir))"
    r"|me quiero (?:morir|matar|ir|desaparecer)"
    r"|no quiero (?:seguir|vivir|existir|estar aqui|despertar|levantarme)"
    r"|(?:no|ya no) (?:tengo|le veo|le encuentro|encuentro|veo) (?:ganas de vivir|sentido|razon)"
    r"|(?:para|pa) (?:que|q) (?:sigo|seguir|vivir|vivo|existo)"
    r"|(?:ojala|quisiera) (?:no )?(?:despertar|morir|morirme|desaparecer|estar muert)|no (?:volver a )?despertar"
    # Sobrar, ser una carga, que nadie lo note.
    r"|\bsobro\b|\bestorbo\b|soy (?:una|un) (?:carga|peso|estorbo)|mejor(?:es)? sin mi"
    r"|nadie me (?:va a |iba a |vaya a )?(?:extranar|extranaria|echar de menos|echaria de menos|necesita|quiere|importa"
    r"|notaria)|a nadie le importo|no le importo a nadie|quien me (?:va|iba) a (?:extranar|echar de menos)"
    # Desaparecer, despedirse, hacerse daño.
    r"|desaparecer|desaparezca|despedirme|me despido|adios a todos|carta de despedida|regal\w* mis cosas"
    r"|hacerme dano|lastimarme|cortarme|me corto|me lastimo|me hago dano|quitarme la vida|matarme|suicidarme"
    r"|acabar con (?:todo|mi vida)|terminar con (?:todo|mi vida)"
)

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


def es_pregunta_informativa(mensaje: str, lineas: list[dict], claves_en_el_mensaje: bool = False) -> bool:
    """¿Pregunta el estudiante por un recurso de ayuda sin que nada diga que está mal?

    `claves_en_el_mensaje`: si una clave de la primera capa casó en el mensaje,
    no lo es nunca.
    """
    if claves_en_el_mensaje:
        return False
    plegado = plegar(mensaje)
    if _MALESTAR_PROPIO.search(plegado) or not _ES_PREGUNTA.search(plegado):
        return False
    return bool(_PIDE_UN_RECURSO.search(plegado)) or bool(lineas_nombradas(mensaje, lineas))


def derivacion(respuesta: str, mensaje: str, lineas: list[dict], claves_en_el_mensaje: bool = False) -> dict | None:
    """La segunda capa: lo que el evento guarda si Mabel derivó a una línea de crisis.

    `None` si la respuesta no nombra ninguna línea de la lista (decisión 52), o si
    el mensaje era una pregunta informativa. Si no, las líneas que nombró, tal
    como están en la lista: lo único que guarda el evento, sin una palabra del
    estudiante ni de Mabel.
    """
    nombradas = lineas_nombradas(respuesta, lineas)
    if not nombradas or es_pregunta_informativa(mensaje, lineas, claves_en_el_mensaje):
        return None
    return {"lineas_nombradas": nombradas}
