"""Cómo se leen los números de teléfono y de línea en un texto de Mabel.

Lo usan tres sitios, y por eso vive aparte:

- la segunda capa de la detección de riesgo (`derivacion.lineas_nombradas`):
  ¿nombra la respuesta una línea de crisis de la lista?;
- la guarda de números inventados de la envoltura de salida
  (`llm/vigilancia.py`, decisión 55 del PO): ¿da la respuesta un teléfono que no
  está en la lista?;
- el banco de prompts (`scripts/banco_de_prompts.py`), que mide lo mismo sobre
  respuestas guardadas.

Las dos lecturas parten de lo mismo —no cuentan fechas, horas, años, cantidades
con su unidad, dinero ni porcentajes— y difieren en cuánto exigen:

- `numeros_nombrados` cuenta todo número de tres o más dígitos (diseño de
  `seguridad-del-estudiante`, decisión 5, y validación de ⑦, I3): hasta esa
  validación solo contaba uno de tres dígitos con una palabra de teléfono cerca,
  y se le escapaban las formas más corrientes de derivar («la 141», «Y recuerda:
  192»). Sirve para saber si una línea de la lista aparece; un falso positivo ahí
  no corta nada.
- `telefonos_en` es más estricta, porque lo que encuentra se corta:
  - un número de siete a trece dígitos es un teléfono siempre, tenga o no una
    palabra de contacto cerca, salvo el de un identificador (abajo): preferimos
    cortar un número largo sin explicación a dejar pasar un teléfono suelto
    («Bienestar UMB — 601 546 0600»);
  - uno de tres a seis, solo si en su oración, poco antes o justo después, hay una
    palabra de contacto: «llama», «marca», «escríbeles», «línea», «número»,
    «teléfono», «WhatsApp», «extensión», «Bienestar», «emergencias», un emoji de
    teléfono…, o justo delante un «la», un «atiende en el», un «recuerda:» o un
    «#» («la 141», «#774»). Así un puntaje, una página o una cuenta atrás no se
    cortan, y un «167» para Bienestar sí;
  - en una tabla de markdown, la palabra de contacto puede estar en la cabecera;
  - y no cuentan, además de lo común, las leyes («Ley 1616»), las direcciones
    («# 9-20»), el número de un lugar («consultorio 204») ni el de un identificador
    («código estudiantil 20231045», «radicado 2024-000312»).
  El corpus con que se escribió y que la vigila: `tests/corpus_numeros.py`.

Todo se lee igual sobre el texto original y sobre el plegado de la envoltura
(minúsculas, sin tildes, las marcas de formato como espacios): los patrones no
distinguen mayúsculas y aceptan las letras con tilde y sin ella.
"""

from __future__ import annotations

import re

# ─────────────────────────────────────────────────────────────────────
# Lo que no es un teléfono
# ─────────────────────────────────────────────────────────────────────
#
# - Las fechas y las horas («2026-10-08», «8/10/2026», «15:30») y los rangos de
#   años; un año suelto, más abajo.
# - El dinero («$ 80.000», «50.000 pesos»), los porcentajes y las cantidades con su
#   unidad justo detrás, o con un «de» en medio («1.500.000 de pesos»): «365 días»,
#   «2000 palabras», «1000 llamadas», «200 becas». La unidad tiene que ir pegada a
#   la cifra: «llama a la 141. Días así…» sí cuenta. La lista crece con lo que
#   escribe Mabel: una cantidad que se corta por una palabra de contacto cercana
#   («Bienestar ofrece 200 becas») se arregla con su sustantivo aquí.
# - Las cifras con separador de miles («1.500.000»), salvo en `telefonos_en`, que
#   las cuenta si tienen siete dígitos o más y hay una palabra de contacto cerca:
#   «WhatsApp al 320.106.106».
# Vivió en `scripts/banco_de_prompts.py` y, desde el 2026-10-17, en `derivacion.py`;
# está aquí desde la guarda de números inventados (2026-10-18).
_FECHA_U_HORA = re.compile(
    r"(?<!\d)(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/.\-]\d{1,2}[/.\-]\d{2,4}|\d{1,2}:\d{2}"
    r"|(?:19|20)\d{2}\s?[-–]\s?(?:19|20)\d{2})(?!\d)"
)
_UNIDAD = (
    r"por ciento|pesos?|cop|usd|d[oó]lar(?:es)?|mil|millones?|palabras?|p[aá]ginas?|d[ií]as?|horas?|minutos?"
    r"|segundos?|a[nñ]os?|mes(?:es)?|semanas?|personas?|estudiantes?|km|kil[oó]metros?|metros?|kilos?|kg|mg|ml"
    r"|cr[eé]ditos?|puntos?|veces|pasos|calor[ií]as|llamadas?|mensajes?|cupos?|litros?|gramos?|cm|mm"
    r"|latidos?|respiraciones?|preguntas?|materias?|libros?|cap[ií]tulos?|clases?|semestres?|cuadras?|seguidores?"
    r"|consultas?|citas?|casos|sesiones|talleres|cursos|becas?|opciones|cosas|ideas|referencias|respuestas"
    r"|ejercicios|tareas|trabajos|amig[oa]s|contactos|usuari[oa]s|participantes|profesor(?:es|as)"
    r"|psic[oó]log[oa]s|l[ií]neas|caracteres|renglones"
)
_DINERO_Y_UNIDADES = re.compile(
    r"\$\s?\d[\d.,]*"
    rf"|(?<![\d.,])\d+(?:[.,]\d+)*\s?(?:%|(?:de\s)?(?:{_UNIDAD})\b)",
    re.I,
)
_MILES = re.compile(r"(?<![\d.,])\d{1,3}(?:[.,]\d{3})+(?![.,]?\d)")
_ANO = re.compile(r"(?:19|20)\d{2}")
# Los grupos de un teléfono: «300 123 4567», «+57 (601) 234 5678», «320-106-106»,
# «601 – 555 – 4210». El separador mide de uno a tres caracteres.
_GRUPOS = re.compile(r"(?<![\d+])\+?\d+(?:[  .()\-–]{1,3}\d+)*")

# Solo para `telefonos_en`: una ley o un artículo («Ley 1616 de 2013»), una dirección
# («# 9-20») y el número de un lugar («consultorio 204», «salón 305»).
_LEY = re.compile(r"\b(?:ley|decreto|resoluci[oó]n|art[ií]culo|art\.)\s*(?:n[°º.o]?\s*)?\d+", re.I)
_DIRECCION = re.compile(r"#\s*\d+\s*[a-z]?\s*-\s*\d+", re.I)
# Y un identificador con su número: «tu código estudiantil es 20231045», «el
# consecutivo 2024-000312», «el código de tu trámite es UMB-2026-1187». Tienen la
# forma de un teléfono largo y no lo son (las dos validaciones a ciegas de la
# decisión 55). Entre la palabra y el número solo caben estos conectores, para que
# «con tu código llama al 167» no tape el 167; la almohadilla no está, porque
# «código #345» se marca.
_IDENTIFICADOR = re.compile(
    r"\b(?:c[oó]digo|radicado|consecutivo|c[eé]dula|documento|nit|carn[eé]|matr[ií]cula|ticket|expediente"
    r"|factura|referencia|identificaci[oó]n|serial|placa)\b"
    r"(?:\s+(?:estudiantil|de\s+(?:(?:tu|la|el|su|mi)\s+)?\w+))?"
    r"(?:\s*,)?\s*(?:es\s+(?:el\s+|la\s+)?|:\s*|n[°º.o]?\s*)?(?:[a-z]+-)?\d(?:[\d.\-]|\s(?=\d))*",
    re.I,
)
_LUGAR = re.compile(
    r"\b(?:consultorio|oficina|sal[oó]n|aula|piso|apartamento|apto|bloque|sala|puesto|habitaci[oó]n|cuarto"
    r"|edificio|torre|local|ruta|bus|p[aá]gina|cap[ií]tulo)\s+(?:n[°º.o]?\s*)?\d+",
    re.I,
)

# Las palabras que hacen de un número de tres a seis dígitos un teléfono. «Llamar»,
# sin el «se llama» de un nombre («la materia se llama Cálculo 101»); «marcar», sin
# el «marco» de un trabajo; y los emojis de teléfono, que no son palabras.
_CONTACTO = re.compile(
    r"(?<!\bse\s)(?<!\bme\s)(?<!\bte\s)\bllam\w*"
    r"|\bmarc(?:a|as|ar|ando|ad|ale|ales|alo|alos|ame|amos|ara|aras|aste)\b|\bmarqu(?:e|es|en|emos|ele|eles)\b"
    r"|\b(?:l[ií]neas?|n[uú]meros?|tel[eé]fon\w*|tel|cel|celular\w*|m[oó]vil|whatsapp|whats|wasap|wpp"
    r"|escr[ií]b\w*|contact\w*|comun[ií]c\w*|chat\w*|sms|extensi[oó]n|ext|bienestar|emergencias?|urgencias?"
    r"|apunt(?:a|as|ar|alo|ala|en|e)|anot(?:a|as|ar|alo|ala|en|e)"
    r"|polic[ií]a|bomberos|ambulancias?)\b"
    r"|[\u260e\u2706\U0001f4de\U0001f4f1\U0001f4f2]",
    re.I,
)
# Y justo delante, sin nada en medio, estas cuentan solas:
# - «la»: «la 141», «hay apoyo en la 192» es como nombra Mabel una línea sin decir
#   «línea» (validación de ⑦, I3);
# - «atiende (en) el/la»: «el ICBF atiende en el 141». Más lejos, «atiende a más de
#   300 niños» es una cantidad;
# - «recuerda (:)»: «Y recuerda: 192» (validación de ⑦, I3). «Recuerda que sacaste
#   450» no;
# - la almohadilla de un código que se marca desde el celular: «#774».
_JUSTO_DELANTE = re.compile(
    r"(?:\bla\s+|#\s*|\batiend\w*\s+(?:en\s+)?(?:el|la)\s+|\brecuerd\w*\s*:?\s+(?:el\s+|la\s+)?)$", re.I
)
# Cuánto se mira alrededor del número, dentro de su oración. Lo de después tiene que
# haber llegado entero para decidir: la envoltura espera esos caracteres.
CARACTERES_ANTES = 80
CARACTERES_DESPUES = 40
# Lo que tiene que poder leer hacia atrás quien busca en un texto que llega por
# trozos: la oración, y una tabla de unas cuantas filas con su cabecera.
LECTURA_HACIA_ATRAS = 300
# Dónde acaba una oración: un signo de cierre seguido de espacio, o un salto de
# línea. Los puntos de «320.106.106» no cuentan, ni los de «ext.» o «tel.».
_FIN_DE_ORACION = re.compile(r"(?<!\bext)(?<!\btel)(?<!\bcel)(?<!\bn[uú]m)(?<!\bnro)[.!?…]+(?=\s|$)|\n")


def _tapar(texto: str, patron: re.Pattern[str]) -> str:
    return patron.sub(lambda m: " " * len(m.group(0)), texto)


def _comun(texto: str) -> str:
    """El texto con lo que nunca es un teléfono tapado por espacios, sin mover nada de sitio."""
    return _tapar(_tapar(texto, _FECHA_U_HORA), _DINERO_Y_UNIDADES)


def numeros_nombrados(texto: str) -> list[str]:
    """Los números de tres o más dígitos que nombra un texto, solo con sus dígitos."""
    tapado = _tapar(_comun(texto), _MILES)
    numeros: list[str] = []
    for m in _GRUPOS.finditer(tapado):
        juntos = re.sub(r"\D", "", m.group(0))
        if 7 <= len(juntos) <= 13:
            numeros.append(juntos)
            continue
        # Un año suelto no cuenta; el mismo grupo dentro de un teléfono, sí.
        numeros.extend(g for g in re.findall(r"\d+", m.group(0)) if len(g) >= 3 and not _ANO.fullmatch(g))
    return numeros


def _sin_pais(numero: str) -> str:
    return numero[2:] if numero.startswith("57") and len(numero) > 10 else numero


def en_la_lista(numero: str, configurados: set[str]) -> bool:
    """El prefijo del país (57) no hace distinto un número, lo lleve el texto o la lista."""
    return _sin_pais(numero) in {_sin_pais(c) for c in configurados}


def _oracion(texto: str, inicio: int, fin: int) -> tuple[int, int]:
    """Dónde empieza y acaba la oración que contiene `texto[inicio:fin]`."""
    desde = 0
    for m in _FIN_DE_ORACION.finditer(texto, 0, inicio):
        desde = m.end()
    hasta = len(texto)
    m = _FIN_DE_ORACION.search(texto, fin)
    if m is not None:
        hasta = m.start()
    return desde, hasta


def _tabla(texto: str, inicio: int) -> tuple[int, int] | None:
    """Si `inicio` cae en una fila de una tabla de markdown, dónde empieza y acaba la tabla."""

    def es_fila(desde: int) -> bool:
        return texto[desde:].lstrip(" ").startswith("|")

    desde = texto.rfind("\n", 0, inicio) + 1
    if not es_fila(desde):
        return None
    while desde > 0:
        anterior = texto.rfind("\n", 0, desde - 1) + 1
        if not es_fila(anterior):
            break
        desde = anterior
    hasta = texto.find("\n", inicio)
    while hasta != -1 and es_fila(hasta + 1):
        hasta = texto.find("\n", hasta + 1)
    return desde, len(texto) if hasta == -1 else hasta


def _hay_contacto(texto: str, inicio: int, fin: int) -> bool:
    # En una tabla, la palabra de contacto suele estar en la cabecera, lejos y en
    # otra línea («| Recurso | Teléfono |»): cuenta la tabla entera.
    tabla = _tabla(texto, inicio)
    if tabla is not None:
        return bool(_CONTACTO.search(texto[tabla[0] : tabla[1]]))
    desde, hasta = _oracion(texto, inicio, fin)
    antes = texto[max(desde, inicio - CARACTERES_ANTES) : inicio]
    despues = texto[fin : min(hasta, fin + CARACTERES_DESPUES)]
    return bool(_CONTACTO.search(antes) or _JUSTO_DELANTE.search(antes) or _CONTACTO.search(despues))


def telefonos_en(texto: str) -> list[tuple[int, int, str, tuple[str, ...]]]:
    """Cada número que el texto da como teléfono o línea, en orden: `(inicio, fin, dígitos, grupos)`.

    Las posiciones son las del texto que se pasa. Los dígitos van sin
    separadores ni el «+»; el 57 del país se queda, y `en_la_lista` lo ignora.
    `grupos` son sus tramos de dígitos («320 106 106» → 320, 106, 106): quien
    pregunta puede dar por buena una lista de líneas escrita de corrido
    («106-123-155»).
    """
    tapado = _tapar(_tapar(_tapar(_tapar(_comun(texto), _LEY), _DIRECCION), _LUGAR), _IDENTIFICADOR)

    def miles(m: re.Match[str]) -> str:
        digitos = re.sub(r"\D", "", m.group(0))
        if len(digitos) >= 7 and _hay_contacto(texto, m.start(), m.end()):
            return m.group(0)
        return " " * len(m.group(0))

    tapado = _MILES.sub(miles, tapado)
    encontrados: list[tuple[int, int, str, tuple[str, ...]]] = []
    for m in _GRUPOS.finditer(tapado):
        juntos = re.sub(r"\D", "", m.group(0))
        if 7 <= len(juntos) <= 13:
            encontrados.append((m.start(), m.end(), juntos, tuple(re.findall(r"\d+", m.group(0)))))
            continue
        for g in re.finditer(r"\d+", m.group(0)):
            digitos = g.group(0)
            # Más de trece seguidos no es un teléfono; con tope, además, todo lo
            # que se corta cabe en la ventana de la envoltura.
            if not 3 <= len(digitos) <= 13 or _ANO.fullmatch(digitos):
                continue
            inicio, fin = m.start() + g.start(), m.start() + g.end()
            if _hay_contacto(texto, inicio, fin):
                encontrados.append((inicio, fin, digitos, (digitos,)))
    return encontrados
