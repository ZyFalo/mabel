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
- `telefonos_en` es estrecha, porque lo que encuentra se corta y un corte de más
  le cambia a un estudiante sin crisis la respuesta por la frase del botón SOS
  (revisión de lo integrado, 2026-10-18). Un número es un teléfono o una línea
  solo si **su forma lo es y el texto lo presenta como uno**:
  - la forma inequívoca de un número marcable en Colombia basta sola: un móvil
    (3XX XXX XXXX), un fijo de diez cifras (60X XXX XXXX), una línea gratuita
    (01 8000 …), cualquiera de ellos con +57;
  - cualquier otro número de siete a trece cifras, o una línea de tres, necesita
    que el texto lo presente: un verbo de contacto con el número como objeto
    («llama al 167», «escríbeles por WhatsApp al 320 106 106», «marca el 911»,
    «llamar, si lo necesitas de noche, al 167»), un nombre de teléfono delante
    («Línea 141», «su número es el 167», «el WhatsApp de la línea es…», «el
    número que te puede ayudar es el…»), una entidad con dos puntos («Bienestar
    UMB: 167»), o detrás «es la línea…»;
  - una línea de tres cifras de la forma de las colombianas (1XX) también con
    «la» delante («la 141», sin calle ni lugar delante), con «el» delante y una
    palabra de ayuda en su oración («en emergencias, el 112»), con «atiende en
    el», con «recuerda:», o con «es la del…» detrás;
  - en una lista, la entrada que es solo un número la presenta su etiqueta
    («4455: Bienestar UMB», «141 (ICBF)») o, si es una línea 1XX o un número de
    siete o más, la lista: la línea que la abre, leída con las reglas de arriba y
    con lo que dice de sus teléfonos («Llama a:», «Estas son las líneas de ayuda:»,
    «Algunos contactos útiles:», «Líneas en Colombia:»; no «Revisemos los números
    que mencionaste:»); o, sin una etiqueta suya delante («Tu puntaje: 150» no se
    enumera), una entrada vecina: la de antes, con un número presentado («- Línea
    106» / «- 141»), o la siguiente, si nombra un teléfono («- 167» / «- Línea 106»);
  - de cuatro a seis cifras, solo un código que se marca («#774») o una extensión
    («ext. 4321»).
  Un verbo suelto en la oración no basta: «Escríbele a tu profesor de Cálculo
  101», «Llama a tu mamá; cuéntale que sacaste 450» o «cuenta despacio hasta 100»
  no se cortan. Tampoco las calles, los cursos o los grupos («Calle 128», «grupo
  302»), las leyes, las direcciones ni los identificadores. Ante la duda, no se
  corta: un número inventado de vez en cuando lo acota el botón SOS.
  El corpus con que se escribió y que la vigila: `tests/corpus_numeros.py`.

Todo se lee igual sobre el texto original y sobre el plegado de la envoltura
(minúsculas, sin tildes, las marcas de formato como espacios): los patrones no
distinguen mayúsculas, aceptan las letras con tilde y sin ella, y las marcas de
formato se leen como espacios.

Y cada número se decide leyendo solo su ventana: los 300 caracteres de antes y los
40 de después, o, en una tabla, su fila con la cabecera delante (`_ventana`). La
envoltura recibe la respuesta por trozos y decide un número cuando ha llegado su
ventana, así que decide lo mismo que quien la lee entera, la trocee como la trocee
el modelo (tercera revisión de lo integrado; `TestElTamanoDelTrozo` lo comprueba con
el corpus y las dos validaciones en trozos de 1, 4, 50 y 1000 caracteres).
"""

from __future__ import annotations

import re
from collections.abc import Iterator

# ─────────────────────────────────────────────────────────────────────
# Lo que no es un teléfono
# ─────────────────────────────────────────────────────────────────────
#
# - Las fechas y las horas («2026-10-08», «8/10/2026», «15:30») y los rangos de
#   años; un año suelto, más abajo.
# - El dinero («$ 80.000», «50.000 pesos»), los porcentajes y las cantidades con su
#   unidad justo detrás, o con un «de» en medio («1.500.000 de pesos»): «365 días»,
#   «2000 palabras», «1000 llamadas», «200 becas». La unidad tiene que ir pegada a
#   la cifra: «llama a la 141. Días así…» sí cuenta.
# - Las cifras con separador de miles («1.500.000»), salvo en `telefonos_en`, que
#   las cuenta si tienen siete dígitos o más y el texto las presenta como un
#   teléfono: «WhatsApp al 320.106.106».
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
# («# 9-20»), y el número de un lugar, una calle o algo que se numera («consultorio
# 204», «Calle 128», «Carrera 7», «grupo 302», «curso 101», «paso 3»).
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
    r"|edificio|torre|local|ruta|bus|p[aá]gina|cap[ií]tulo|lugar|posici[oó]n"
    r"|calle|carrera|cra|kra|kr|cl|cll|avenida|av|transversal|tv|diagonal|dg|autopista|ak|ac"
    r"|grupo|curso|asignatura|nivel|semestre|secci[oó]n|cohorte|ficha|m[oó]dulo|unidad|tema|lecci[oó]n"
    r"|ejercicio|pregunta|paso|versi[oó]n)\.?\s+(?:n[°º.o]?\s*)?\d+",
    re.I,
)

# ─────────────────────────────────────────────────────────────────────
# Lo que presenta un número como uno al que llamar o escribir
# ─────────────────────────────────────────────────────────────────────

# Un verbo de contacto, que cuenta solo con el número como objeto: entre los dos,
# nada más que adverbios, preposiciones, artículos o el nombre del canal («llamar
# directamente al 167», «escríbeles por WhatsApp al 320…», «marca el #774»).
_VERBO = (
    r"\b(?:llam\w*|marc(?:a|as|ar|ando|ad|ale|ales|alo|alos|ame)|marqu(?:e|es|en|emos|ele|eles)"
    r"|comun[ií]c\w*|comun[ií]qu\w*|escr[ií]b\w*|contact\w*|apunt(?:a|as|ar|alo|ala|en|e)"
    r"|anot(?:a|as|ar|alo|ala|en|e))"
)
# Lo que nombra un teléfono.
_NOMBRE = (
    r"\b(?:l[ií]neas?|n[uú]meros?|n[uú]m|nro|tel[eé]fonos?|telf|tel|cel|celular(?:es)?|m[oó]vil(?:es)?|fijo"
    r"|whatsapp|whats|wasap|wpp|extensi[oó]n|ext|pbx|contacto)"
)
_ADVERBIO = r"(?:directamente|ya|ahora|mismo|hoy|gratis|tambi[eé]n|enseguida|siempre|primero)"
_PRE_VERBO = re.compile(rf"{_VERBO}(?:\s+(?:{_ADVERBIO}|a|al|el|la|en|por|con|{_NOMBRE}\.?))*\s*[:(#]?\s*$", re.I)
# «Línea 141», «su número es el 167», «el teléfono de Bienestar: 601…», «la línea de
# la Secretaría de Salud es la 195», «WhatsApp al 320…», «tel. 601…».
_ADJETIVO_DE_LINEA = (
    r"(?:gratuita|gratis|nacional|p[uú]rpura|amiga|directa|fija|personal|oficial|principal"
    r"|de\s+ayuda|de\s+crisis|de\s+emergencias?|de\s+atenci[oó]n|de\s+orientaci[oó]n)"
)
# Lo que hace la línea, dicho tras su nombre: «las líneas que te pueden servir:»,
# «estos números atienden siempre:» (tercera revisión, con la regla de las listas).
# Solo con un verbo de ayuda: «los números que mencionaste:» no habla de teléfonos.
_LO_QUE_HACE_LA_LINEA = (
    r"\s+(?:que\s+)?(?:(?:te|les|nos|me)\s+)?(?:(?:pueden|puede|podr[ií]an?|suelen|suele)\s+)?"
    r"(?:servir|sirven?|ayudar|ayudan?|atender|atienden?|escuchar|escuchan?|orientar|orientan?"
    r"|acompa[nñ]ar|acompa[nñ]an?|apoyar|apoyan?|responder|responden?|contestan?)"
    r"(?:\s+(?:siempre|hoy|ahora|gratis|tambi[eé]n|todo\s+el\s+d[ií]a))*"
)
_PRE_NOMBRE = re.compile(
    rf"(?P<nombre>{_NOMBRE})\.?(?:\s+{_ADJETIVO_DE_LINEA})*"
    r"(?P<complemento>\s+(?:de|del|para)\s+[^\d.!?\n,;:()]{1,40}?)?"
    rf"(?:{_LO_QUE_HACE_LA_LINEA})?"
    r"(?:\s*[:,(–—-]|\s+(?:es|son|era|ser[aá])(?:\s+(?:el|la))?|\s+(?:al|el|la|en\s+el|en\s+la))*\s*$",
    re.I,
)
# «El número de estudiantes es 350» o «la línea de tiempo de…» no nombran un teléfono.
_CANTIDAD_DE = re.compile(
    r"^\s+de\s+(?:los\s+|las\s+)?(?!emergencias|urgencias|l[ií]neas|tel[eé]fonos|contactos)\w+s\b", re.I
)
# Ni «el número de la suerte», «el número de tu cédula» o «el número de la página»
# (tercera revisión: «El número de la suerte que elegiste: 777» se cortaba).
_NUMERO_QUE_NO_ES_TELEFONO = re.compile(
    r"^\s+de\s+(?:(?:la|el|tu|su|mi)\s+)?(?:suerte|serie|p[aá]gina|lista|orden|turno|cuenta|documento|c[eé]dula"
    r"|identificaci[oó]n|matr[ií]cula|radicado|factura|referencia|habitaci[oó]n|sal[oó]n|aula|grupo|curso"
    r"|semestre|estudiante|carn[eé]|c[oó]digo|pasaporte|ticket|placa|puesto)\b",
    re.I,
)
_LINEA_QUE_NO_ES_TELEFONO = re.compile(
    r"^\s+de\s+(?:tiempo|base|meta|salida|partida|llegada|frente|fuego|defensa|investigaci[oó]n|trabajo"
    r"|producci[oó]n|c[oó]digo|comandos?|texto|acci[oó]n|pensamiento|ropa|cr[eé]dito)\b",
    re.I,
)
# Una entidad que da su número tras dos puntos, una raya o un paréntesis.
_ENTIDAD = (
    r"\b(?:bienestar|icbf|polic[ií]a|bomberos|ambulancias?|cruz\s+roja|defensor[ií]a|fiscal[ií]a|profamilia"
    r"|eps|secretar[ií]a|medicina\s+legal|emergencias|urgencias|personer[ií]a|comisar[ií]a)"
)
_PRE_ENTIDAD = re.compile(rf"{_ENTIDAD}\b[^\d.!?\n:]{{0,30}}?\s*[:–—(]\s*$", re.I)
# «…al 167» con un verbo de contacto antes en la oración: «puedes llamar, si lo
# necesitas de noche, al 167», «pregunta por Bienestar al 745 6123».
_PRE_AL = re.compile(r"\bal\s*$", re.I)
_VERBO_ANTES_DEL_AL = re.compile(rf"{_VERBO}|\bpregunt\w*", re.I)
# Una enumeración tras un número ya presentado: «las líneas son 106, 123 y 141»,
# «Línea 123 para emergencias y 132 para la Cruz Roja». No si el número es el sujeto
# de lo que sigue («…y 450 es tu puntaje»).
_PRE_ENUMERACION = re.compile(r"(?:,|\by|\bo|\be)\s+(?:la\s+|el\s+)?$", re.I)
_SUJETO = re.compile(r"^\s*(?:es|son|fue|era|ser[aá])\b", re.I)
# Una respuesta a una pregunta que nombra un teléfono: «¿La línea de la UMB? Es la 546
# 3188.» (primera validación a ciegas). La oración del número es solo «Es la».
_RESPUESTA = re.compile(r"^\s*(?:es|era|ser[aá])\s+(?:el\s+|la\s+)?$", re.I)
# Para las líneas de tres cifras (1XX): «la 141», «el 112», «atiende en el 141»,
# «recuerda: 192».
_PRE_LA = re.compile(r"(?:^|[\s,;(])la\s+$", re.I)
_LUGAR_DELANTE = re.compile(
    r"\b(?:calle|carrera|avenida|transversal|diagonal|autopista|barrio|sede|queda\w*|viv\w*|ubicad\w*"
    r"|direcci[oó]n|cerca|por|sobre|hasta|desde|hacia)\s+(?:en\s+|de\s+|por\s+)?la\s+$",
    re.I,
)
_PRE_EL = re.compile(r"(?:^|[\s,;(])(?:el|al)\s+$", re.I)
_AYUDA = re.compile(
    r"\b(?:l[ií]neas?|llam\w*|marc(?:a|ar|as|ando)|emergencias?|urgencias?|ayuda|apoyo|crisis|atiend\w*"
    r"|funciona\w*|celular\w*|tel[eé]fon\w*|gratis|gratuit\w*|escuch\w*|orientaci[oó]n|violencia|icbf"
    r"|polic[ií]a|bomberos|ambulancia\w*|denuncia\w*)\b",
    re.I,
)
_PRE_ATIENDE = re.compile(r"\b(?:atiend|respond|contest)\w*\s+(?:en\s+)?(?:el|la)\s+$", re.I)
_PRE_RECUERDA = re.compile(r"\brecuerd\w*\s*:?\s+(?:el\s+|la\s+)?$", re.I)
# Un código que se marca («#774») y una extensión («ext. 4321»).
_PRE_ALMOHADILLA = re.compile(r"#\s*$")
_PRE_EXTENSION = re.compile(r"\b(?:ext|extensi[oó]n)\.?\s*[:#]?\s*$", re.I)
_PRE_EMOJI = re.compile(r"[\u260e\u2706\U0001f4de\U0001f4f1\U0001f4f2]\ufe0f?\s*:?\s*$")
# Detrás: «167 (es la línea de Bienestar)», «320 106 106 es el WhatsApp de la
# línea», «300 754 8933 (WhatsApp)», y, para una línea 1XX, «141 es la del ICBF».
_POST = re.compile(
    rf"^\s*(?:\(\s*)?(?:,\s*)?(?:es|son|ser[aá]|era)\s+(?:el|la|su|tu|mi|un|una)?\s*(?P<nombre>{_NOMBRE})\b"
    r"(?P<resto>.*)",
    re.I,
)
_POST_DIRECTO = re.compile(rf"^\s*[(,–—]\s*(?:el|la|su)?\s*{_NOMBRE}\b", re.I)
_POST_ELIPSIS = re.compile(r"^\s*(?:es|son)\s+(?:la|el)\s+(?:de|del)\b", re.I)

# Cuánto se mira alrededor del número, dentro de su oración.
CARACTERES_ANTES = 80
CARACTERES_DESPUES = 40
# La ventana de un número (`_ventana`): lo único que se lee para decidirlo. Va de
# LECTURA_HACIA_ATRAS caracteres antes de él a CARACTERES_DESPUES después; en una
# tabla, su fila con la cabecera de la tabla delante. Es la misma para quien lee la
# respuesta entera y para la envoltura, que la recibe por trozos y decide un número
# cuando ha llegado su ventana: por eso deciden lo mismo, trocee como trocee el modelo
# (tercera revisión de lo integrado). Antes, la regla de las listas leía la línea
# siguiente entera y la envoltura, la cabecera de una tabla solo si estaba cerca: en
# trozos pequeños, el número se decidía antes de que llegara o sin verla.
LECTURA_HACIA_ATRAS = 300
# Dónde acaba una oración: un signo de cierre seguido de espacio, o un salto de
# línea. Los puntos de «320.106.106» no cuentan, ni los de una abreviatura que se
# escribe junto a un número o un nombre: «ext.», «tel.», «cel.», «núm.», «nro.»,
# «Dr.», «Dra.», «Sr.», «Sra.», «Srta.», «prof.», «lic.», «a. m.», «p. m.». Es la
# única definición de oración de la guarda: la usan la lectura del número y el
# corte (`inicio_de_oracion`), que antes tenía la suya y tomaba «tel. » por un
# final (segunda revisión de lo integrado, hallazgo 3). Y vale igual en el texto
# original y en el plegado: tras el signo pueden ir marcas de cierre («**», «»», «"»,
# un paréntesis), que el plegado convierte en espacios; sin ellas, en el original
# «Respira hondo.** El teléfono…» no cerraba la oración, y el corte se llevaba
# «Respira hondo.» o dejaba «…orientar.** Llama al» colgando (tercera revisión).
_FIN_DE_ORACION = re.compile(
    r"(?<!\bext)(?<!\btel)(?<!\bcel)(?<!\bn[uú]m)(?<!\bnro)(?<!\bdr)(?<!\bdra)(?<!\bsr)(?<!\bsra)(?<!\bsrta)"
    r"(?<!\bprof)(?<!\blic)(?<!\b[ap])(?<!\b[ap]\.m)[.!?…]+[*_`~»”’\"')\]]*(?=\s|$)|\n",
    re.I,
)
_MARCAS_DE_FORMATO = re.compile(r"[*_`~«»\"“”„'‘’´]")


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


# Los indicativos de fijo que existieron: 1, 2, 4, 5, 6, 7 y 8, y desde 2021 los mismos
# tras el 60 (601…608, sin el 603). El 3 es de los móviles y el 9 no fue de nadie: con
# ellos, «35460600» pasaba por la línea configurada 601 546 0600 (tercera revisión).
_INDICATIVOS = "1245678"


def canonico(numero: str) -> str:
    """La forma con que se comparan dos números: la misma para todas las maneras
    válidas de escribir un número en Colombia (hallazgo 5 de la segunda revisión).

    - El país, «+57» o «0057», no cuenta si lo que queda es un número nacional: una
      línea de tres cifras, uno de diez o un fijo viejo con su indicativo.
    - Un fijo es sus siete cifras, con el indicativo que sea: el de diez cifras
      (601…608, sin el 603), el viejo de una cifra (1, 2, 4…8), con un 0 delante («01 546 0600») o
      con el 03 de llamar desde un celular («031 546 0600»). Una línea configurada
      como «5460600» casa con «601 546 0600», y al revés. A sabiendas, también con
      la misma en otra ciudad («604 546 0600»): ante la duda, no se corta.
    - «1 8000…» es «01 8000…».
    """
    d = re.sub(r"\D", "", numero)
    for pais in ("0057", "57"):
        if d.startswith(pais):
            resto = d[len(pais) :]
            if len(resto) in (3, 10) or (len(resto) == 8 and resto[0] in _INDICATIVOS):
                d = resto
                break
    if len(d) == 11 and d.startswith("18000"):
        d = "0" + d
    if len(d) == 10 and d[0] == "0" and d[1] == "3" and d[2] in _INDICATIVOS:
        return "fijo:" + d[3:]
    if len(d) == 10 and d.startswith("60") and d[2] in _INDICATIVOS:
        return "fijo:" + d[3:]
    if len(d) == 9 and d[0] == "0" and d[1] in _INDICATIVOS:
        return "fijo:" + d[2:]
    if len(d) == 8 and d[0] in _INDICATIVOS:
        return "fijo:" + d[1:]
    if len(d) == 7:
        return "fijo:" + d
    return d


def normalizar(configurados) -> frozenset[str]:
    """Los números de una lista en su forma de comparar, una vez por lista."""
    return frozenset(canonico(c) for c in configurados)


def en_la_lista(numero: str, configurados) -> bool:
    """¿Es `numero` uno de la lista, escrito de cualquiera de sus formas (`canonico`)?

    `configurados` puede venir ya normalizado (`normalizar`): así lo pasa la
    envoltura, que compara muchos números con la misma lista.
    """
    lista = configurados if isinstance(configurados, frozenset) else normalizar(configurados)
    return canonico(numero) in lista


def lineas_nombradas(texto: str, lineas: list[dict]) -> list[str]:
    """Los números de la lista que nombra el texto, sin repetir y en el orden en que aparecen.

    Se devuelven como están en la lista, que es como los ve el panel SOS. Con la
    lectura amplia (`numeros_nombrados`): la de la segunda capa.
    """
    # Cada línea en su forma de comparar, una vez (hallazgo 6 de la segunda revisión).
    formas = [(linea["number"], canonico(linea["number"])) for linea in lineas]
    nombradas: list[str] = []
    for numero in numeros_nombrados(texto):
        forma = canonico(numero)
        for original, suya in formas:
            if forma == suya and original not in nombradas:
                nombradas.append(original)
    return nombradas


def _inequivoco(digitos: str) -> bool:
    """¿Tiene la forma de un número marcable en Colombia que no puede ser otra cosa?

    Un móvil (diez cifras que empiezan por 3), un fijo de diez cifras (60 y el
    indicativo, del 1 al 8) o una línea gratuita (01 8000 y seis cifras, o sin el
    0), y cualquiera de los dos primeros con el 57 del país delante.
    """
    if digitos.startswith("57") and len(digitos) == 12:
        digitos = digitos[2:]
    if len(digitos) == 10 and (digitos[0] == "3" or (digitos[:2] == "60" and digitos[2] in "12345678")):
        return True
    return (len(digitos) == 12 and digitos.startswith("018000")) or (len(digitos) == 11 and digitos.startswith("18000"))


def inicio_de_oracion(texto: str, posicion: int) -> int:
    """Dónde empieza la oración que contiene `posicion`: tras el último fin de oración
    anterior y los espacios que lo siguen (no los saltos de línea, que son fines)."""
    inicio = 0
    for m in _FIN_DE_ORACION.finditer(texto, 0, posicion):
        inicio = m.end()
    while inicio < posicion and texto[inicio] in " \t\u00a0\u202f":
        inicio += 1
    return inicio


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


_FILA = re.compile(r" *\|")


def _tabla(texto: str, inicio: int) -> tuple[int, int] | None:
    """Si `inicio` cae en una fila de una tabla de markdown, dónde empieza y acaba la tabla."""
    desde = texto.rfind("\n", 0, inicio) + 1
    if not _FILA.match(texto, desde):
        return None
    while desde > 0:
        anterior = texto.rfind("\n", 0, desde - 1) + 1
        if not _FILA.match(texto, anterior):
            break
        desde = anterior
    hasta = texto.find("\n", inicio)
    while hasta != -1 and _FILA.match(texto, hasta + 1):
        hasta = texto.find("\n", hasta + 1)
    return desde, len(texto) if hasta == -1 else hasta


def _ventana(texto: str, inicio: int, fin: int) -> tuple[str, int]:
    """La ventana del número de `texto[inicio:fin]` y dónde empieza en ella el número.

    Los `LECTURA_HACIA_ATRAS` caracteres de antes y los `CARACTERES_DESPUES` de
    después. Si el número va en una tabla, su fila, y delante la primera fila de la
    tabla, esté donde esté: la cabecera puede ser lo único que dice que la columna es
    de teléfonos («| Recurso | Teléfono |»), y ninguna regla mira las filas de en medio.
    """
    hasta = fin + CARACTERES_DESPUES
    fila = texto.rfind("\n", 0, inicio) + 1
    if not _FILA.match(texto, fila):
        principio = max(0, inicio - LECTURA_HACIA_ATRAS)
        return texto[principio:hasta], inicio - principio
    principio = max(fila, inicio - LECTURA_HACIA_ATRAS)
    primera = fila
    while primera > 0:
        anterior = texto.rfind("\n", 0, primera - 1) + 1
        if not _FILA.match(texto, anterior):
            break
        primera = anterior
    if primera == fila:
        return texto[principio:hasta], inicio - principio
    cabecera = texto[primera : texto.find("\n", primera)]
    return cabecera + "\n" + texto[principio:hasta], len(cabecera) + 1 + inicio - principio


def _en_su_celda(texto: str, inicio: int, fin: int) -> bool:
    """¿Es el número lo único que hay en su celda de la tabla?"""
    izquierda = texto.rfind("|", 0, inicio)
    derecha = texto.find("|", fin)
    return (
        izquierda != -1
        and derecha != -1
        and not texto[izquierda + 1 : inicio].strip(" +(")
        and not (texto[fin:derecha].strip(" )"))
    )


# Una lista: cada línea con su viñeta («- », «• », «1. »; la de asterisco se pierde al
# plegar, y la línea queda sola), y lo que puede acompañar al número en su línea: una
# etiqueta corta delante («ICBF: 141») o detrás («141: ICBF», «141 (ICBF)»).
_VINETA = re.compile(r"^\s*(?:[-•+–]|\d{1,2}[.)])?\s*")
_ETIQUETA_DELANTE = re.compile(r"\s*[^\d:]{1,30}[:–—-]\s*")
_ETIQUETA_DETRAS = re.compile(r"\s*(?:[:–—(-]\s*(?P<etiqueta>[^\d\n]{0,40}?)\)?)?\s*[.;,]?\s*")
# La etiqueta de detrás que dice de quién es el número: una entidad («141: ICBF»,
# «4455: Bienestar UMB»), como `_PRE_ENTIDAD` delante, o un teléfono («4567890
# (WhatsApp)»), con las exclusiones de siempre («202: línea de tiempo»).
_ETIQUETA_QUE_PRESENTA = re.compile(
    rf"\s*(?:{_ENTIDAD}\b|(?:(?:el|la|su|tu)\s+)?(?P<nombre>{_NOMBRE})\b(?P<resto>.*))", re.I
)
_UN_DIGITO = re.compile(r"\d")
LINEAS_DE_LISTA_ANTES = 3
# La línea que abre una lista puede decir además de sus teléfonos que son útiles o dónde
# están, y llamarlos contactos: «Algunas líneas útiles:», «Estos son teléfonos útiles en
# Bogotá:», «Algunos contactos útiles:» (cuarta revisión de lo integrado). Solo ahí, donde
# el número aún tiene que ir solo en su entrada: «el número en Bogotá es 350» no presenta
# nada. El lugar es una lista cerrada, y nada más cabe tras el nombre, para que «tres
# líneas en tu diario:» o «los números que mencionaste:» sigan sin presentar nada.
_ABRE_UNA_LISTA = re.compile(
    r"\b(?:l[ií]neas?|n[uú]meros?|tel[eé]fonos?|celulares|contactos?)(?:\s+[uú]til(?:es)?)?"
    r"(?:\s+en\s+(?:colombia|bogot[aá]|el\s+pa[ií]s|tu\s+ciudad))?\s*:?\s*$",
    re.I,
)
# Una entrada de una lista, leída desde detrás de su número: el número solo, o con lo
# que quiera decir de él tras un signo, tan largo como sea, porque ya llegó entero.
_DETRAS_DE_UNA_ENTRADA = re.compile(r"\s*(?:[:,(–—-].*)?[.;]?\s*")
_ENTRADA_SIGUIENTE = re.compile(r"\s*\n\s*(?:[-•+–]|\d{1,2}[.)])?\s*(?P<delante>[^\d\n]+)\d{3}")
_ARTICULO = re.compile(r"\s*(?:(?:la|el|su|tu)\s+)?", re.I)


def _limites_de_la_linea(texto: str, posicion: int) -> tuple[int, int]:
    desde = texto.rfind("\n", 0, posicion) + 1
    hasta = texto.find("\n", posicion)
    return desde, len(texto) if hasta == -1 else hasta


def _presenta_lo_que_sigue(linea: str) -> bool:
    """¿Presentaría `linea` un número que viniera justo detrás? Con la lectura de siempre
    («Llama a:», «Estas son las líneas de ayuda:», «Bienestar UMB:») y lo que solo dice
    la línea que abre una lista («Algunas líneas útiles:», `_ABRE_UNA_LISTA`)."""
    antes = linea.rstrip()[-CARACTERES_ANTES:]
    if _PRE_VERBO.search(antes) or _PRE_ENTIDAD.search(antes) or _PRE_EMOJI.search(antes):
        return True
    if _ABRE_UNA_LISTA.search(antes):
        return True
    nombre = _PRE_NOMBRE.search(antes)
    return nombre is not None and _nombra_un_telefono(nombre, nombre.group("complemento") or "")


def _solo_nombra_un_telefono(delante: str) -> bool:
    """¿Es `delante`, lo que va delante de un número en su línea, solo el nombre de un
    teléfono? «Línea», «La línea de ayuda:», «WhatsApp». No «Llama a la Línea»."""
    nombre = _PRE_NOMBRE.match(delante, _ARTICULO.match(delante).end())
    return nombre is not None and _nombra_un_telefono(nombre, nombre.group("complemento") or "")


def _es_una_entrada(linea: str, numero: int) -> bool:
    """¿Es `linea` una entrada de una lista, con el número que empieza en `numero`?

    Su viñeta, si la lleva, el número, y delante solo una etiqueta o el nombre de un
    teléfono («- Línea 106», «• ICBF: 141», «1. 106 (apoyo psicológico)»). Una oración
    que menciona el número no lo es: «Llama a la Línea 106.» no enumera lo que sigue
    (cuarta revisión de lo integrado).
    """
    grupo = _GRUPOS.match(linea, numero)
    if grupo is None or _DETRAS_DE_UNA_ENTRADA.fullmatch(linea, grupo.end()) is None:
        return False
    delante = _VINETA.sub("", linea[:numero], count=1)
    return not delante.strip() or _ETIQUETA_DELANTE.fullmatch(delante) is not None or _solo_nombra_un_telefono(delante)


def _la_entrada_siguiente_nombra_un_telefono(texto: str, fin_de_la_linea: int) -> bool:
    """¿Es la línea siguiente una entrada que nombra un teléfono con su número, «- Línea
    106»? Se lee solo lo que hay en `texto`, la ventana del número: basta para el nombre
    y el principio del número, y así se decide lo mismo en trozos que entero."""
    siguiente = _ENTRADA_SIGUIENTE.match(texto, fin_de_la_linea)
    return siguiente is not None and _solo_nombra_un_telefono(siguiente.group("delante"))


def _en_una_lista_de_lineas(texto: str, inicio: int, fin: int, digitos: str, anteriores: tuple[int, ...]) -> bool:
    """¿Es el número una entrada de una lista de teléfonos?

    Una lista con viñetas es como un modelo da varias líneas: «- Línea 106\n- 141\n-
    192». La viñeta no dice que el número sea un teléfono, y la lista lo dice con la
    misma lectura que el resto de las reglas (tercera revisión de lo integrado; antes
    bastaba cualquier palabra de teléfono cerca, y «Escribe en tu diario tres líneas al
    día:\n- 100» se cortaba). El número va solo en su línea, con su viñeta y, si
    acaso, una etiqueta corta, y lo presenta:

    - su etiqueta de detrás, si nombra una entidad o un teléfono («4455: Bienestar
      UMB», «141 (ICBF)», «4567890 (WhatsApp)»), como «ICBF: 141» delante;
    - o la lista, solo si es una línea de tres cifras como las colombianas (1XX) o un
      número de siete o más, como con «atiende en el» o «recuerda:»:
      - la línea que abre la lista, si presentaría un número que la siguiera («Llama
        a:», «Estas son las líneas que te pueden servir:», «Algunas líneas útiles:»);
        una línea sin números que no presenta nada abre otra lista: «Revisemos los
        números que mencionaste:\n- 150» no da teléfonos;
      - o, si no lleva una etiqueta suya delante, una entrada vecina: una de antes, hasta
        tres líneas atrás, con un número presentado («- Línea 106\n- 141»), o la
        siguiente, si nombra un teléfono («- 167\n- Línea 106»). Una etiqueta delante
        que no nombra un teléfono (de nombrarlo, el número ya estaría presentado) dice
        que el número es otra cosa: «- Línea 106\n- Tu puntaje: 150» no se enumera.
    """
    desde, hasta = _limites_de_la_linea(texto, inicio)
    delante = _VINETA.sub("", texto[desde:inicio], count=1)
    if delante.strip() and not _ETIQUETA_DELANTE.fullmatch(delante):
        return False
    detras = _ETIQUETA_DETRAS.fullmatch(texto[fin:hasta])
    if detras is None:
        return False
    etiqueta = _ETIQUETA_QUE_PRESENTA.match(detras.group("etiqueta") or "")
    if etiqueta is not None and (
        etiqueta.group("nombre") is None or _nombra_un_telefono(etiqueta, etiqueta.group("resto"))
    ):
        return True
    if not (len(digitos) >= 7 or (len(digitos) == 3 and digitos[0] == "1")):
        return False
    se_enumera = not delante.strip()
    if se_enumera and _la_entrada_siguiente_nombra_un_telefono(texto, hasta):
        return True
    final = desde
    vistas = 0
    while final > 0 and vistas < LINEAS_DE_LISTA_ANTES:
        principio = texto.rfind("\n", 0, final - 1) + 1
        previa = texto[principio : final - 1]
        final = principio
        if not previa.strip():
            continue
        vistas += 1
        if se_enumera and any(
            principio <= anterior < principio + len(previa) and _es_una_entrada(previa, anterior - principio)
            for anterior in anteriores
        ):
            return True
        if _presenta_lo_que_sigue(previa):
            return True
        if not _UN_DIGITO.search(previa):
            return False
    return False


def _pregunta_que_nombra_un_telefono(texto: str, desde: int) -> bool:
    """¿Termina justo antes de `desde` una pregunta que nombra un teléfono?"""
    final = desde - 1
    while final >= 0 and texto[final].isspace():
        final -= 1
    if final < 0 or texto[final] != "?":
        return False
    pregunta = texto[inicio_de_oracion(texto, final) : final + 1]
    m = re.search(rf"(?P<nombre>{_NOMBRE})\b(?P<resto>[^?]*)\?\s*$", pregunta, re.I)
    return _nombra_un_telefono(m, m.group("resto") if m else "")


def _nombra_un_telefono(m: re.Match[str] | None, resto: str) -> bool:
    """El nombre que casó nombra un teléfono, y no una cantidad («el número de casos»)."""
    if m is None:
        return False
    nombre = m.group("nombre").lower()
    if nombre.startswith(("número", "numero")) and (
        _CANTIDAD_DE.match(resto) or _NUMERO_QUE_NO_ES_TELEFONO.match(resto)
    ):
        return False
    return not (nombre.startswith(("línea", "linea")) and _LINEA_QUE_NO_ES_TELEFONO.match(resto))


def _presentado(texto: str, inicio: int, fin: int, digitos: str, anteriores: tuple[int, ...] = ()) -> bool:
    """¿Presenta el texto `texto[inicio:fin]` como un número al que llamar o escribir?

    `anteriores`: dónde empiezan los números ya presentados del texto, para las
    enumeraciones («106, 123 y 141»).
    """
    if _inequivoco(digitos):
        return True
    largo = len(digitos)
    antes_cerca = texto[max(0, inicio - 15) : inicio]
    if 3 <= largo <= 4 and _PRE_ALMOHADILLA.search(antes_cerca):
        return True
    if 3 <= largo <= 5 and _PRE_EXTENSION.search(antes_cerca):
        return True
    linea_colombiana = largo == 3 and digitos[0] == "1"
    tabla = _tabla(texto, inicio)
    if tabla is not None:
        fin_de_la_cabecera = texto.find("\n", tabla[0], tabla[1])
        cabecera = texto[tabla[0] : tabla[1] if fin_de_la_cabecera == -1 else fin_de_la_cabecera]
        if re.search(_NOMBRE, cabecera, re.I) and _en_su_celda(texto, inicio, fin):
            return True
    desde, hasta = _oracion(texto, inicio, fin)
    antes = texto[max(desde, inicio - CARACTERES_ANTES) : inicio]
    despues = texto[fin : min(hasta, fin + CARACTERES_DESPUES)]
    # Lo que presenta cualquier número de tres cifras o más.
    if _PRE_VERBO.search(antes) or _PRE_ENTIDAD.search(antes) or _PRE_EMOJI.search(antes):
        return True
    nombre = _PRE_NOMBRE.search(antes)
    if nombre is not None and _nombra_un_telefono(nombre, nombre.group("complemento") or ""):
        return True
    if _PRE_AL.search(antes) and _VERBO_ANTES_DEL_AL.search(antes):
        return True
    detras = _POST.match(despues)
    if detras is not None and _nombra_un_telefono(detras, detras.group("resto")):
        return True
    if _POST_DIRECTO.match(despues):
        return True
    if _RESPUESTA.match(texto[desde:inicio]) and _pregunta_que_nombra_un_telefono(texto, desde):
        return True
    if _en_una_lista_de_lineas(texto, inicio, fin, digitos, anteriores):
        return True
    if (
        _PRE_ENUMERACION.search(antes)
        and not _SUJETO.match(despues)
        and any(desde <= anterior < inicio for anterior in anteriores)
    ):
        return True
    # Lo que presenta solo una línea de tres cifras como las colombianas (1XX), o un
    # número largo: «atiende en el 141», «responde en el 4069944», «recuerda: 192».
    if (largo >= 7 or linea_colombiana) and (_PRE_ATIENDE.search(antes) or _PRE_RECUERDA.search(antes)):
        return True
    if not linea_colombiana:
        return False
    if _PRE_LA.search(antes) and not _LUGAR_DELANTE.search(antes):
        return True
    if _PRE_EL.search(antes) and (_AYUDA.search(antes) or _AYUDA.search(despues)):
        return True
    return bool(_POST_ELIPSIS.match(despues))


def _numeros(texto: str, decidir: bool, hasta: int | None = None) -> list[tuple[int, int, str, tuple[str, ...]]]:
    """Los números del texto que podrían ser un teléfono, en orden: `(inicio, fin, dígitos, grupos)`.

    Sin `decidir`, todos, con lo que nunca es un teléfono ya tapado. Con `decidir`,
    solo los que el texto presenta, leyendo todo lo que se pasa: es la lectura de una
    ventana. Con `hasta`, ninguno que empiece después.
    """
    tapado = _tapar(_tapar(_tapar(_tapar(_comun(texto), _LEY), _DIRECCION), _LUGAR), _IDENTIFICADOR)

    def leer(visible: str, hasta: int | None = None) -> list[tuple[int, int, str, tuple[str, ...]]]:
        encontrados: list[tuple[int, int, str, tuple[str, ...]]] = []
        for m in _GRUPOS.finditer(visible):
            if hasta is not None and m.start() > hasta:
                break
            juntos = re.sub(r"\D", "", m.group(0))
            if 7 <= len(juntos) <= 13:
                if not decidir or _presentado(texto, m.start(), m.end(), juntos, tuple(e[0] for e in encontrados)):
                    encontrados.append((m.start(), m.end(), juntos, tuple(re.findall(r"\d+", m.group(0)))))
                continue
            for g in re.finditer(r"\d+", m.group(0)):
                digitos = g.group(0)
                if not 3 <= len(digitos) <= 13 or _ANO.fullmatch(digitos):
                    continue
                inicio, fin = m.start() + g.start(), m.start() + g.end()
                if hasta is not None and inicio > hasta:
                    break
                if not decidir or _presentado(texto, inicio, fin, digitos, tuple(e[0] for e in encontrados)):
                    encontrados.append((inicio, fin, digitos, (digitos,)))
        return encontrados

    # Una cifra con separador de miles se queda si tiene siete dígitos o más y, al decidir,
    # si el texto la presenta. Se decide en orden y con los números presentados de antes,
    # como cualquier otro: sin ellos, «- Línea 106\n- 320.106.106» pasaba mientras «- Línea
    # 106\n- 320 106 106» se cortaba (cuarta revisión de lo integrado). Se tapa sin mover
    # nada de sitio, así que las posiciones del recorrido siguen valiendo.
    for m in _MILES.finditer(tapado):
        digitos = re.sub(r"\D", "", m.group(0))
        if len(digitos) >= 7 and (
            not decidir
            or _presentado(texto, m.start(), m.end(), digitos, tuple(e[0] for e in leer(tapado[: m.start()])))
        ):
            continue
        tapado = tapado[: m.start()] + " " * len(m.group(0)) + tapado[m.end() :]
    return leer(tapado, hasta)


def telefonos_por_decidir(
    texto: str, desde: int = 0, final: bool = True
) -> Iterator[tuple[int, int, str, tuple[str, ...], bool]]:
    """Los números que empiezan en `desde` o después y ya se pueden decidir, en orden,
    con lo que se decide de cada uno: `(inicio, fin, dígitos, grupos, presentado)`.

    Cada uno se decide leyendo solo su ventana (`_ventana`), entera, de su principio
    al número: los números de antes que presenta cuentan para las enumeraciones y las
    listas («las líneas son 106, 123 y 141»), y lo que cae fuera no cuenta, tampoco
    para quien lee la respuesta entera. Dónde están los números se busca desde
    `LECTURA_HACIA_ATRAS` antes de `desde`.

    Sin `final`, el texto puede seguir creciendo: un número se decide cuando ha llegado
    su ventana entera y un carácter más (el último del texto plegado puede cambiar: un
    espacio seguido de un salto de línea se vuelve el salto), y el primero que no la
    tiene detiene la lectura. Así lee la envoltura, sobre su texto plegado, que ya no
    tiene marcas de formato.
    """
    escaneo = max(0, desde - LECTURA_HACIA_ATRAS)
    for inicio, fin, digitos, grupos in _numeros(texto[escaneo:], decidir=False):
        inicio, fin = inicio + escaneo, fin + escaneo
        if inicio < desde:
            continue
        if not final and len(texto) - fin <= CARACTERES_DESPUES:
            return
        vista, objetivo = _ventana(texto, inicio, fin)
        hallado = next((h for h in _numeros(vista, decidir=True, hasta=objetivo) if h[0] == objetivo), None)
        if hallado is None:
            yield inicio, fin, digitos, grupos, False
        else:
            yield inicio, inicio + hallado[1] - hallado[0], hallado[2], hallado[3], True


def telefonos_en(texto: str) -> list[tuple[int, int, str, tuple[str, ...]]]:
    """Cada número que el texto da como teléfono o línea, en orden: `(inicio, fin, dígitos, grupos)`.

    Las posiciones son las del texto que se pasa. Los dígitos van sin
    separadores ni el «+»; el 57 del país se queda, y `en_la_lista` lo ignora.
    `grupos` son sus tramos de dígitos («320 106 106» → 320, 106, 106): quien
    pregunta puede dar por buena una lista de líneas escrita de corrido
    («106-123-155»). Cada número se decide con su ventana (`telefonos_por_decidir`).
    """
    return [
        (inicio, fin, digitos, grupos)
        for inicio, fin, digitos, grupos, presentado in telefonos_por_decidir(_MARCAS_DE_FORMATO.sub(" ", texto))
        if presentado
    ]
