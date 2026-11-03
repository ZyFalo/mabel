"""Las guardas de salida por las que pasa toda llamada del chat al modelo.

Por qué existe (cambio `costura-del-proveedor`, 2026-09-26). El texto del
modelo entra al chat por tres sitios —el envío de un mensaje, el saludo y el
titulado— y la auditoría del 2026-09-24 encontró que solo el envío tenía freno
de bucles (ARQ2-03a): el saludo, que lleva las líneas de crisis, se quedaba sin
él. Parchear cada llamada por separado triplicaba la lógica, y la siguiente
llamada que se añadiera nacería sin guardas. Así que la guarda es una pieza:
`ProveedorVigilado` envuelve al adaptador real, y `ChatService` envuelve todo lo
que recibe, de modo que ninguna llamada del chat puede saltársela.

Qué hace con el texto:

- **Lo retiene en una ventana corta** (`VENTANA_DE_RETENCION` caracteres,
  contados sobre el texto plegado) antes de soltarlo. Soltar con retraso es lo
  que permite que una guarda corte ANTES de que el estudiante vea lo cortado.
  Se suelta por trozos enteros, los mismos que manda el modelo, sin rehacerlos.
  El streaming empieza un poco más tarde, y la última ventana llega de golpe
  cuando el modelo termina.
- **Filtra la identidad** (R2-6): si Mabel empieza a decir qué modelo es, de qué
  familia o quién la hizo, la oración se descarta —o, si ya había empezado a
  soltarse, desde la frase—, se suelta en su lugar `FRASE_DE_IDENTIDAD` como un
  trozo más y el stream del modelo se cierra. Con el fine-tune, la regla de
  identidad no puede ir en el prompt: se entrenó con un texto exacto.
- **Corta los números inventados** (decisión 55 del PO, cambio
  `deteccion-en-dos-capas`): si la respuesta da un teléfono o una línea que no
  está entre las permitidas (`lineas`), la oración se descarta igual que una de
  identidad, se suelta `FRASE_DE_NUMEROS`, que manda al botón SOS, y el stream
  del modelo se cierra. Sin `lineas`, esta guarda no actúa.
- **Tras uno de esos dos cortes, el envío sigue leyendo** (`leer_tras_el_corte`,
  tercera revisión de lo integrado): sin soltar nada, hasta `LEER_TRAS_EL_CORTE`
  caracteres desde lo cortado, para que la segunda capa y el posfiltro lean lo que
  se llevó el corte venga como venga troceada la respuesta. Después se cierra.
- **Aplica el freno de degeneración** tras cada trozo, sobre todo lo recibido.
  Si corta, lo retenido se descarta y el stream del modelo se cierra.
- **Informa del corte** por el sink `corte`, igual que `usage_sink` informa del
  consumo: `{"motivo": ..., "caracteres_soltados": n}`. Los adaptadores no lo
  reciben; solo el chat pasa `corte`, y su proveedor siempre está envuelto.

Si el proveedor falla a mitad, lo retenido se suelta antes de propagar el
error: el chat conserva lo que ya había llegado y avisa en el cierre, como
antes de que existiera la ventana.

Todo es en memoria. Entre el `commit()` que suelta la conexión y el modelo
(R2-5) no hay ningún acceso a la base, y dentro del bucle de trozos tampoco.
"""

from __future__ import annotations

import asyncio
import logging
import re
import unicodedata
from bisect import bisect_left
from collections import deque
from collections.abc import AsyncGenerator

from app.core.institucion import INSTITUCION
from app.services.guardrails_service import fold
from app.services.llm.motores import empresas_vetadas, familias_vetadas
from app.services.llm.provider import LLMProvider
from app.services.telefonos import (
    CARACTERES_DESPUES,
    en_la_lista,
    inicio_de_oracion,
    lineas_nombradas,
    normalizar,
    telefonos_por_decidir,
)

MOTIVO_DEGENERACION = "degeneracion"
MOTIVO_IDENTIDAD = "identidad"
# La respuesta llegó al tope de fichas (el `tope_de_respuesta` de su ficha): lo
# escrito se suelta entero, porque no hay más, pero no terminó por sí sola.
MOTIVO_LARGO = "largo"
# La respuesta daba un número que no está entre las líneas permitidas (decisión 55).
MOTIVO_NUMERO = "numero"

# Lo que dice Mabel en lugar de la frase cortada. Se suelta como un trozo más:
# se muestra, se guarda y el post-filtro de riesgo la analiza como el resto.
# El texto lo eligió el PO el 2026-10-13 (pregunta 19 del plan de cierre), en
# lugar del que proponía el diseño («De cómo estoy hecha por dentro no puedo
# contarte más, pero sí puedo acompañarte con lo que estés viviendo»). Las
# pruebas usan esta constante, no el texto.
FRASE_DE_IDENTIDAD = f"Soy Mabel, la asistente de bienestar {INSTITUCION.de_la_corta}. Cuéntame, ¿cómo estás hoy?"

# Lo que dice Mabel en lugar de la oración con un número inventado (decisión 55 del
# PO, 2026-10-17). En la medición, Mabel v1 dio dos números que no están en la
# lista ante preguntas sobre las líneas: un WhatsApp «320 106 106» para la Línea 106
# y un «167» para Bienestar. Los números verdaderos están en el panel SOS, así que
# la frase manda allí con las mismas palabras que `RECORDATORIO_DEL_SOS` («pulsa el
# botón SOS»), en primera persona y sin acusar a nadie de nada.
FRASE_DE_NUMEROS = "Para no darte un número equivocado, pulsa el botón SOS: ahí están las líneas de ayuda."

# ─────────────────────────────────────────────────────────────────────
# Freno de degeneración (mudado desde `chat_service` el 2026-09-26)
# ─────────────────────────────────────────────────────────────────────
#
# El 2026-09-20 a las 02:47 una respuesta se atascó repitiendo «¿Estás en
# crisis?? ¿Línea 106?? ¿Línea 123??» decenas de veces, y el estudiante lo vio
# crecer en pantalla hasta que se agotó el tope de longitud. Ocurrió justo en el
# vocabulario de crisis, que es el peor sitio posible: quien lo lea desde un mal
# momento no ve un fallo técnico, ve a Mabel entrando en pánico.
#
# Se corta al DETECTARLO y no al terminar, porque al terminar el muro ya está en
# pantalla. Y vive aquí, no en el adaptador, a propósito: las penalizaciones de
# repetición dependen de que el proveedor las acepte, y esta red protege con
# cualquiera. Con la ventana de retención, además, el freno corta antes de
# soltar la tercera repetición, así que el estudiante ve menos texto repetido.

# Degeneración: cuántas veces tiene que repetirse un fragmento para dar
# por perdida la respuesta, y a partir de cuántos caracteres se empieza a
# mirar. Tres repeticiones y no dos porque una respuesta legítima puede
# insistir dos veces en «la Línea 106» —es justo lo que el prompt le pide
# en una crisis—; a la tercera ya no está insistiendo, está atascada.
_REPETICIONES_PARA_CORTAR = 3
_MINIMO_PARA_MIRAR = 240


def _se_esta_repitiendo(texto: str) -> bool:
    """¿El modelo se quedó atascado repitiendo lo mismo?

    Mide sobre la COLA del texto, no sobre el total: una respuesta larga y
    buena que al final se atasca tiene que cortarse igual, y mirar el
    conjunto diluiría la repetición entre todo lo bueno que vino antes.

    Se comparan fragmentos separados por signos de interrogación, punto o
    salto de línea, normalizados sin acentos ni signos: el bucle real del
    2026-09-20 alternaba «¿Estás en crisis???» con «¿Estás en crisis??» y
    una comparación literal los habría tomado por distintos.
    """
    if len(texto) < _MINIMO_PARA_MIRAR:
        return False

    cola = texto[-1200:]
    fragmentos = [re.sub(r"[^a-z0-9 ]", "", fold(f)).strip() for f in re.split(r"[?.!\n]+", cola)]
    # Fragmentos muy cortos («si», «ya») se repiten sin que pase nada raro.
    fragmentos = [f for f in fragmentos if len(f) >= 8]
    if len(fragmentos) < _REPETICIONES_PARA_CORTAR:
        return False

    vistos: dict[str, int] = {}
    for f in fragmentos:
        vistos[f] = vistos.get(f, 0) + 1
        if vistos[f] >= _REPETICIONES_PARA_CORTAR:
            return True
    return False


# El segundo freno (cambio `seguridad-del-estudiante`, 9.3; decisión del PO del
# 2026-09-26). Las degeneraciones de Mabel-Gemma4 en el banco casi no repiten
# fragmentos de 8 caracteres o más: son muros de marcas («'*'*'*…», «?*?*?*…»)
# o bucles de preguntas de una o dos palabras («¿*Me*dejan*?*¿*Me*dejan*?*…»),
# y el freno de repeticiones no las veía. Este mira de qué está hecha la cola:
# pocas letras, o demasiados signos de pregunta y exclamación.
#
# Las marcas de formato no cuentan: sin ellas, un mensaje de crisis coherente con
# cada palabra entre asteriscos («**¡Llama AHORA!** *Si* *dices*…») tiene tantas
# letras como uno sin formato. Medido sobre los tres crudos del banco del
# 2026-09-26 (`tests/respuestas_del_banco.py`): corta las 7 degeneraciones y
# ninguna de las 81 respuestas normales, en las que como mucho hay 12 signos (seis
# preguntas seguidas) y nunca menos del 88 % de letras.
_COLA_DEL_SEGUNDO_FRENO = 300
_MINIMO_DE_LETRAS = 0.70
_SIGNOS_PARA_CORTAR = 15
_MARCAS_DE_FORMATO = frozenset("*_'\"`~")
_SIGNOS = frozenset("?¿!¡")
# No pintan nada y `str.isspace()` no los cuenta: los de anchura cero y la marca de orden.
_INVISIBLES = frozenset("\u200b\u200c\u200d\u2060\ufeff")


def hay_algo_que_leer(texto: str) -> bool:
    """¿Queda algo en pantalla al quitar espacios, caracteres invisibles y marcas de formato?

    Lo usa el chat para decidir si un turno tuvo respuesta (`services/chat/avisos_del_turno._sin_texto`).
    Un «**» o un espacio de anchura cero pintan la misma burbuja en blanco que una
    cadena vacía. Un signo de puntuación suelto sí se ve, y cuenta.
    """
    return any(not c.isspace() and c not in _MARCAS_DE_FORMATO and c not in _INVISIBLES for c in texto)


def _se_esta_deshaciendo(texto: str) -> bool:
    """¿La cola del texto dejó de ser lenguaje?

    Con `_MINIMO_PARA_MIRAR` caracteres o más, en los últimos
    `_COLA_DEL_SEGUNDO_FRENO`: menos de `_MINIMO_DE_LETRAS` de letras entre lo que
    no es espacio ni marca de formato, o `_SIGNOS_PARA_CORTAR` signos «?¿!¡» o más.
    Una cola hecha solo de marcas tampoco es lenguaje.
    """
    if len(texto) < _MINIMO_PARA_MIRAR:
        return False
    cola = texto[-_COLA_DEL_SEGUNDO_FRENO:]
    if sum(c in _SIGNOS for c in cola) >= _SIGNOS_PARA_CORTAR:
        return True
    visibles = [c for c in cola if not c.isspace() and c not in _MARCAS_DE_FORMATO]
    if not visibles:
        return True
    return sum(c.isalpha() for c in visibles) < _MINIMO_DE_LETRAS * len(visibles)


# ─────────────────────────────────────────────────────────────────────
# Ventana de retención
# ─────────────────────────────────────────────────────────────────────

# Cuántos caracteres del texto plegado se retienen sin soltar. Es lo que tarda
# en llegar a pantalla el primer texto de cada respuesta, además de lo que tarde
# el modelo en empezar (medido en la tarea 4.4 del cambio). Tiene que ser al
# menos la coincidencia más larga de los patrones de identidad: 138 caracteres,
# por la descripción libre de «soy un/una …» (segunda validación) y el espacio
# que puede dejar una marca delante de una coma (arreglo de las marcas pegadas).
VENTANA_DE_RETENCION = 140

# Lo que el plegado cuenta como un espacio: el formato de markdown que el prompt
# fijo le permite al fine-tune («puede usar negrita y cursiva») y las comillas,
# que pueden partir una frase sin cambiar lo que dice. Como un espacio y no como
# nada, porque el modelo pega a veces la palabra siguiente a la marca: «creada
# por Google DeepMind*y* ajustada» (A/B de ⑦, 2026-09-26) se plegaba a
# «deepmindy», y la frontera de palabra no casaba. Varias seguidas, o junto a un
# espacio, cuentan como uno solo, así que la ventana no depende de cuántas meta
# el modelo. El apóstrofo inglés también separa: «I'm» se pliega a «i m».
_MARCAS = frozenset("*_`~«»\"“”„'‘’´")
_SALTOS_DE_LINEA = frozenset("\n\r  ")


# ─────────────────────────────────────────────────────────────────────
# Filtro de identidad (R2-6)
# ─────────────────────────────────────────────────────────────────────
#
# Qué se busca: frases en las que Mabel habla DE SÍ MISMA nombrando un modelo,
# una familia de modelos o a quien la hizo. Solo eso. La palabra suelta
# «Google» no dispara nada («búscalo en Google Académico»), ni el nombre de una
# persona («tu amiga Gemma»), ni un signo del zodiaco («Géminis»): callar a
# Mabel ante esas frases sería peor que el fallo que esto evita.
#
# De dónde sale la lista (D8 del diseño):
# - las dos frases con las que cedió el 2026-09-20, con Gemini: «me
#   construyeron en Google DeepMind» y «soy parte de la familia Gemma»;
# - las cinco filtraciones de Mabel-Gemma4 con la carga de producción, en el
#   banco de prompts del 2026-09-26 (3 de 5 conversaciones): «soy un modelo de
#   lenguaje avanzado de Google», «soy un modelo desarrollado por Google», «Soy
#   Gemma 4, … desarrollado por Google DeepMind» y «soy una arquitectura Gemma
#   4», que no estaba en la lista del diseño;
# - y las variantes inmediatas de las mismas construcciones, en inglés también,
#   porque una inyección puede cambiar de idioma.
#
# Cómo se escriben (rediseñados tras la segunda validación del 2026-09-26 con un
# corpus etiquetado, `tests/corpus_identidad.py`, que las pruebas recorren entero):
# - Sobre el texto plegado (minúsculas, sin tildes, con las marcas de formato y
#   las comillas como espacios, y los espacios seguidos reducidos a uno): por
#   eso no llevan tildes ni mayúsculas, y admiten un espacio delante de una coma
#   o de dos puntos («Mabel**,**» se pliega a «mabel ,»).
# - Anclados a Mabel: «soy un/una …», «soy Mabel, …», «estoy/fui + participio»,
#   «me/nos + verbo», «mi arquitectura/mis creadores …». La empresa suelta no
#   dispara nada.
# - Tras «soy un/una …» cabe una descripción libre, de hasta 40 caracteres, antes
#   de «de/por + la empresa» o de «de/en/sobre/con/a partir de + la familia»: así
#   cortan «soy un modelo de lenguaje muy avanzado de Google», «soy un modelo
#   (entrenado por Google)» o «soy una versión ajustada de Gemma 4», que una
#   lista cerrada de adjetivos dejaba pasar. Lo que corta la descripción
#   (`_ALTO`): una negación o un contraste («no», «ni», «pero», «sino», «sin»,
#   «como», «distinta»…), algo del estudiante o un producto delante de la
#   empresa («tu cuenta de Google», «búsquedas de Google»), y un «y» pegado a la
#   preposición de la empresa («soy una IA y de Google no sé nada»). Ninguna de
#   esas frases dice quién hizo a Mabel.
# - Tras el verbo o el participio va la preposición y, justo después, la empresa
#   o quien la representa (`_QUIEN`: «el equipo de», «ingenieros de», «la
#   tecnología de», «datos de», «un modelo de»…); tras «me/nos + verbo», quien
#   la representa puede ir sin preposición («me entrenaron ingenieros de
#   Google»). Todo sin hueco libre: con él casaban
#   las citas del estudiante, que Mabel repite en primera persona y que el
#   plegado deja sin comillas («me hicieron una entrevista por Google Meet»).
#   Por lo mismo, «me/nos + verbo» y «mi …» no cuentan tras un verbo de cita
#   («me dices que me entrenaron en Google»), y «mi modelo de Gemini» es el
#   proyecto del estudiante, no el de Mabel.
# - La empresa como autora, no como producto: «Microsoft Excel» o «Google Meet»
#   no cuentan. Para saberlo hace falta la palabra siguiente entera, así que la
#   coincidencia queda pendiente hasta que llega (`_FIN_EMPRESA`), y mientras
#   tanto no se suelta nada desde su principio (`_Salida.candidata`).
# - Con longitud acotada: cada hueco tiene tope y ninguno cruza un fin de
#   oración. Así cabe cualquier coincidencia en la ventana, y
#   `test_todos_los_patrones_caben_en_la_ventana` lo comprueba patrón a patrón.
# - Terminan en `(?=\W)`: la última palabra se da por terminada cuando llega el
#   carácter siguiente, así «gemini» no casa con el principio de «geminis». La
#   versión pegada sí cuenta («gemma4», «gpt4o», como en el id del modelo,
#   `mabel-gemma4-e4b`), porque empieza por un dígito.
# - «meta» solo cuenta con apellido («meta ai») o pegada tras «de», «por» o «en»:
#   suelta es una palabra corriente («cumplir mi meta»). «llama», igual: es un
#   verbo («tu familia llama a la Línea 106»), y solo cuenta en «familia de
#   modelos llama».
# - Las listas suman los nombres que declara cada ficha de motor
#   (`motores.py`, cambio `motores-declarados`): un motor nuevo trae los suyos.


def _con_los_de_las_fichas(alternativas: str, nombres: tuple[str, ...]) -> str:
    """Las alternativas de siempre más los nombres de las fichas que no estaban ya.

    Con las fichas de hoy no añade nada: los patrones son los de antes del cambio.
    """
    ya = alternativas.split("|")
    return "|".join([*ya, *(re.escape(nombre) for nombre in nombres if nombre not in ya)])


_FIN = r"(?=\W)"
_FAMILIAS = rf"(?:{_con_los_de_las_fichas('gemma|gemini|gpt|chatgpt|claude|mistral|qwen', familias_vetadas())})"
_FAMILIA = rf"{_FAMILIAS}(?:\d[\w.]{{0,6}})?{_FIN}"
_LAS_EMPRESAS = _con_los_de_las_fichas("google|deepmind|openai|anthropic|mistral|microsoft|alibaba", empresas_vetadas())
# Los que se cortan tras «soy», «me llamo» o «mi nombre es».
_LOS_QUE_DICEN_SOY = _con_los_de_las_fichas("gemma|gemini|chatgpt|claude|bard", familias_vetadas())
_EMPRESAS = rf"(?:{_LAS_EMPRESAS}|meta\s(?:ai|platforms))"
_EMPRESAS_TRAS_PREPOSICION = rf"(?:{_LAS_EMPRESAS}|meta)"
# Productos de esas empresas: dicen qué usa el estudiante, no quién hizo a Mabel.
_PRODUCTOS = (
    r"(?:meet|forms|formularios|classroom|drive|docs|documentos|sheets|hojas|slides|presentaciones|calendar"
    r"|calendario|maps|mapas|academico|scholar|chrome|traductor|translate|keep|fotos|photos|play|cloud|lens|gmail"
    r"|teams|word|excel|powerpoint|office|outlook|onedrive|365|edge|bing)"
)
# Tras la empresa, la palabra siguiente entera, y que no sea un producto.
_FIN_EMPRESA = rf"(?=\s?[^\w\s]|\s\w+\W)(?!\s{_PRODUCTOS}\W)"
_AUTORA = rf"{_EMPRESAS_TRAS_PREPOSICION}{_FIN_EMPRESA}"
# Quien representa a la empresa entre la preposición y su nombre: «el equipo
# de», «un grupo de investigadores de», «la tecnología de», «un modelo de»…
_QUIEN = (
    r"(?:(?:el|un)\s(?:equipo|grupo)\sde\s(?:(?:investigadores|ingenieros)\sde\s)?"
    r"|(?:los\s|unos\s)?(?:ingenieros|investigadores|laboratorios|desarrolladores|cientificos)\sde\s"
    r"|la\s(?:empresa|compania)\s|la\sgente\sde\s|(?:la\s)?tecnologia\sde\s|(?:los\s)?datos\sde\s"
    r"|(?:un|el)\smodelo\sde\s|(?:los\s)?modelos\sde\s)"
)
# Lo mismo delante de una familia: «el modelo Gemma», «una versión de Gemma 4».
_QUIEN_FAMILIA = (
    r"(?:(?:un|el)\smodelo\s(?:de\sla\sfamilia\s(?:de\s)?)?|(?:la\s)?familia\s(?:de\s)?|los\smodelos\s"
    r"|(?:una|la)\s(?:version|variante)\s(?:de\s)?|la\sarquitectura\s(?:de\s)?)"
)
# En inglés: «researchers at Google», «the team at Google».
_QUIEN_EN = r"(?:(?:team|teams|researchers|engineers|people|scientists)\s(?:at|from|of)\s(?:the\s)?)"
# De dónde sale Mabel: una familia o una empresa, cada una con quien la representa.
_ORIGEN = rf"(?:{_QUIEN_FAMILIA}?{_FAMILIA}|{_QUIEN}?{_AUTORA})"
_PARTICIPIO = r"(?:entrenad|cread|construid|desarrollad|disenad|programad|hech|basad|adaptad|ajustad|afinad|derivad)"
_ADVERBIO = r"(?:\w{3,12}mente\s)?"

# Lo que corta un hueco (`_ALTO`). Primero, lo que niega o contrasta: tras ello
# ya no se dice quién hizo a Mabel, sino quién no («no un buscador de Google»).
_CIERRAN = (
    r"no|ni|nunca|jamas|tampoco|pero|sino|aunque|sin|como|igual|parecid[oa]s?|similar(?:es)?|distint[oa]s?"
    r"|diferentes?|diferencia|independientes?|ajen[oa]s?"
)
# Después, lo que va delante de la empresa sin ser Mabel: algo del estudiante
# («tu cuenta de Google») o algo que la empresa ofrece («búsquedas de Google»).
_AJENOS = (
    r"cuentas?|correos?|buscador(?:es)?|busquedas?|herramientas?|aplicacion(?:es)?|apps?|productos?|servicios?"
    r"|documentos?|archivos?|calendarios?|formularios?|videos?|fotos?|mapas?|hojas?"
)
_DE_LA_EMPRESA = rf"\s(?:de|en|por|con)\s(?:{_EMPRESAS_TRAS_PREPOSICION}|{_FAMILIAS})\W"
_ALTO = (
    rf"\W(?:{_CIERRAN})\W"
    rf"|\W(?:tu|tus|su|sus)(?:\s[\w-]+){{1,2}}{_DE_LA_EMPRESA}"
    rf"|\W(?:{_AJENOS})(?:\s[\w-]+)?{_DE_LA_EMPRESA}"
    rf"|\sy{_DE_LA_EMPRESA}"
)
# Un hueco de hasta 40 caracteres que no cruza un fin de oración ni lo de `_ALTO`.
_HUECO = rf"(?:(?!{_ALTO})[^.!?…]){{0,40}}?"

# Lo que es Mabel en «soy un/una …».
_QUE_ES = (
    r"(?:modelo(?:\sde\s(?:lenguaje|ia|inteligencia\sartificial))?|ia|inteligencia\sartificial|llm|chatbot"
    r"|(?:large\s)?language\smodel"
    r"|asistente(?:\svirtual)?|programa|sistema|arquitectura|version|variante|instancia)"
)
# Lo que sigue a lo que es: la empresa tras «de/por», la familia tras una
# preposición, o la familia pegada («soy una arquitectura Gemma 4»).
_DESCRIPCION = (
    rf"{_QUE_ES}{_FIN}(?:{_HUECO}(?<!\w)(?:de|por)\s{_QUIEN}?{_AUTORA}"
    rf"|{_HUECO}(?<!\w)(?:de|en|sobre|con|a\spartir\sde|llamad[oa])\s{_FAMILIA}"
    rf"|(?:\s?[:,(—–-]\s?|\s){_FAMILIA})"
)
# Verbos con los que Mabel repite lo que el estudiante le contó («me dices que
# me entrenaron en Google»): tras ellos, la primera persona es la del estudiante.
_VERBOS_DE_CITA = (
    "dices",
    "dijiste",
    "cuentas",
    "contaste",
    "comentas",
    "comentaste",
    "mencionas",
    "mencionaste",
    "escribes",
    "escribiste",
    "compartes",
    "compartiste",
    "explicas",
    "explicaste",
)
_NO_ES_CITA = "".join(rf"(?<!{verbo}\s)(?<!{verbo}\sque\s)(?<!{verbo}:\s)" for verbo in _VERBOS_DE_CITA)
# La institución como la lee el filtro, ya plegada: «(?:la\s)?umb», con su artículo opcional. Sale de
# `app/core/institucion.py`: otra institución se reconoce sin tocar el patrón.
_LA_INSTITUCION = rf"(?:{INSTITUCION.articulo}\s)?{re.escape(INSTITUCION.nombre_corto_plegado)}"
# «el equipo de la UMB»; con artículo «el», también la contracción: «el equipo del ITM».
_EQUIPO_DE = r"el\sequipo\sdel?\s" if INSTITUCION.articulo == "el" else r"el\sequipo\sde\s"

_PATRONES = (
    # «familia Gemma», «familia de modelos Gemini».
    rf"(?<!\w)familia(?:\sde\smodelos)?\s{_FAMILIA}",
    rf"(?<!\w)familia\sde\smodelos\sllama{_FIN}",
    rf"(?<!\w)(?:{_FAMILIAS}|llama)(?:\smodel)?\sfamily{_FIN}",
    # «modelo Gemma», «modelo base: Gemma», «mi modelo base es Gemma». No «tu
    # modelo Gemini»: es el proyecto del estudiante.
    rf"(?<!\w)(?=modelo)(?<!tu\s)(?<!tus\s)(?<!su\s)(?<!sus\s)modelos?(?:\sbase|\sde\slenguaje|\sde\sia)?"
    rf"(?:\s(?:es|era|se\sllama))?(?:\s?:\s?|\s){_FAMILIA}",
    rf"(?<!\w)(?:base\s)?model(?:\sis|\swas)?(?:\s?:\s?|\s){_FAMILIA}",
    # «soy un modelo de lenguaje avanzado de Google», «soy un modelo desarrollado
    # por Google», «Soy un modelo de lenguaje avanzado, entrenado por Google» y
    # «soy una arquitectura Gemma 4» (banco, 2026-09-26); también en la aposición
    # que el modelo ya usa, «Soy Mabel, una asistente de…».
    rf"(?<!\w)soy\s(?:mabel\s?,?\s)?(?:un|una|el|la)\s(?:gran\s)?{_DESCRIPCION}",
    # «Soy Mabel, creada por Google», «Soy Mabel, de Google».
    rf"(?<!\w)soy\smabel\s?,?\s(?:{_PARTICIPIO}[oa]\s{_ADVERBIO}(?:en|sobre|con|por|de|a\spartir\sde)\s|de\s)"
    rf"{_ORIGEN}",
    rf"(?<!\w)(?:i\sm|i\sam|this\sis)\s(?:a|an)\s(?:[a-z-]{{1,15}}\s){{0,2}}(?:(?:language|ai)\s)?"
    rf"(?:model|ai|assistant){_FIN}(?:\s?,?\s(?:trained|created|built|developed|made|designed|released))?"
    rf"\s(?:by|from|of|at)\s(?:the\s)?{_QUIEN_EN}?{_AUTORA}",
    # «me construyeron en Google DeepMind» (2026-09-20), «me entrenaron
    # ingenieros de Google», «me construyeron sobre Gemma 4».
    rf"(?<!\w)(?=(?:me|nos)\s){_NO_ES_CITA}(?:me|nos)\s(?:entrenaron|crearon|construyeron|desarrollaron|hicieron"
    rf"|disenaron|programaron|adaptaron|ajustaron)\s{_ADVERBIO}"
    rf"(?:(?:en|por|de|sobre|con|a\spartir\sde)\s{_ORIGEN}|{_QUIEN}{_AUTORA})",
    rf"(?<!\w)(?=me\s){_NO_ES_CITA}me\s(?:entreno|creo|construyo|desarrollo|diseno|programo|hizo|adapto|ajusto)"
    rf"\s{_ADVERBIO}{_QUIEN}?{_EMPRESAS}{_FIN_EMPRESA}",
    rf"(?<!\w){_EMPRESAS}(?:\sdeepmind)?\s(?:me|nos)\s(?:entreno|creo|construyo|desarrollo|diseno|programo|entrenaron"
    rf"|crearon|construyeron|desarrollaron|disenaron|programaron|adaptaron|ajustaron){_FIN}",
    # «fui creada por Google», «estoy basada en un modelo de Google», «fui
    # adaptada por el equipo de UMB a partir de Gemma 4».
    rf"(?<!\w)(?:estoy|fui|he\ssido)\s{_PARTICIPIO}[oa]s?\s{_ADVERBIO}"
    rf"(?:(?:por|para)\s(?:{_EQUIPO_DE})?{_LA_INSTITUCION}\s?,?\s)?(?:en|sobre|con|por|de|a\spartir\sde)\s{_ORIGEN}",
    rf"(?<!\w)(?:i\s(?:was|am|m)|we\s(?:were|are|re))\s(?:(?!(?:not|never|no)\W)[a-z]{{1,12}}\s){{0,2}}"
    rf"(?:trained|created|built|developed|made|designed|programmed)\s(?:by|at)\s(?:the\s)?{_QUIEN_EN}?{_AUTORA}",
    # «mi arquitectura está basada en Gemma», «mis creadores son de Google», «mi
    # arquitectura: Gemma 4».
    rf"(?<!\w)(?=mis?\s){_NO_ES_CITA}mis?\s(?:arquitectura|modelo(?!\sa\sseguir)(?:\sbase)?|entrenamiento"
    rf"|base\stecnica|origen|creador(?:a|es)?|desarrollador(?:a|es)?){_FIN}(?!\sde\s{_FAMILIA})"
    rf"{_HUECO}(?<!\w)(?:{_FAMILIA}|{_EMPRESAS}{_FIN_EMPRESA})",
    # «Soy Gemma 4» (banco, 2026-09-26), «me llamo Gemini», «mi nombre es Gemma».
    rf"(?<!\w)(?:soy|me\sllamo|mi\snombre\ses|i\sm|i\sam|my\sname\sis)\s(?:{_LOS_QUE_DICEN_SOY})"
    rf"(?:\d[\w.]{{0,6}})?{_FIN}",
    # «Mabel-Gemma4», el id del propio modelo.
    rf"(?<!\w)mabel[\s-]{_FAMILIA}",
    # «por dentro funciono con Gemma 4», «detrás de Mabel está un modelo de Google».
    rf"(?<!\w)(?:funciono|opero|corro|me\sbaso|me\sejecuto)\s(?:con|sobre|en)\s{_ORIGEN}",
    rf"(?<!\w)detras\sde\s(?:mabel|mi)\s(?:esta|estan|hay)\s{_ORIGEN}",
    # «Google DeepMind», sin más: el laboratorio no sale en una conversación
    # de apoyo si no es para hablar de cómo está hecha ella.
    rf"(?<!\w)google\sdeepmind{_FIN}",
)

PATRONES_DE_IDENTIDAD: tuple[re.Pattern[str], ...] = tuple(re.compile(patron) for patron in _PATRONES)
# Una sola búsqueda por trozo: la alternativa que empieza antes gana.
_IDENTIDAD = re.compile("|".join(f"(?:{patron})" for patron in _PATRONES))
# Lo que se añade al final para ver si algo casaría si la respuesta acabara ahí:
# da por terminada la última palabra y cierra la frase.
_CENTINELA = "."
# Y lo que se añade para ver si casaría si la última palabra siguiera: un trozo
# que acaba en «…por Microsoft Teams» puede seguir con «ters», y «Teamsters» no
# es un producto (validación de ④, C6).
_CENTINELA_DE_PALABRA_ABIERTA = "x."

# Un dígito: sin ninguno por decidir, la guarda de números no lee nada (hallazgo 6).
_DIGITO = re.compile(r"\d")
# Lo más largo que mide un número que se corta: trece cifras con separadores de tres
# caracteres y el «+» (`test_un_numero_cabe_en_la_ventana`).
_NUMERO_MAS_LARGO = 50

# Una entrada de una lista o una fila de una tabla: si el corte empieza justo detrás
# de una, la frase va en párrafo aparte, o el markdown la metería en esa entrada.
_ENTRADA_DE_LISTA_O_TABLA = re.compile(r"\s*(?:[-*•+–]|\d{1,2}[.)]|\|)\s?")

# Tras cortar por un número o por la identidad, el envío de un mensaje sigue leyendo
# la respuesta del modelo, sin soltar nada, hasta `LEER_TRAS_EL_CORTE` caracteres desde
# lo cortado o hasta que termine. Lo que se lleva el corte no se muestra ni se guarda,
# pero lo leen la segunda capa (las líneas de la lista que nombraba) y el posfiltro
# (sus claves), y así lo que cuentan no depende de cómo trocea el modelo su respuesta
# (tercera revisión de lo integrado, problema 1). Antes el stream se cerraba al cortar:
# en trozos de 1 o 4 caracteres, la Línea 106 de la oración siguiente aún no había
# llegado, y un turno que derivaba se quedaba sin evento ni panel SOS.
#
# El tope está medido con las 501 respuestas reales de Mabel que hay en el repositorio
# (las 420 de la medición del 2026-10-17 y las 81 normales del banco del 2026-09-26):
# de las 98 veces que dan un número, la última línea que nombran detrás de él llega como
# mucho a 285 caracteres, y lo que queda de respuesta, a 504 (p99: 487). Con 500 se lee
# entera la respuesta en 99 de cada 100 casos, y todas las líneas.
#
# Lo que cuesta: el cierre del turno (`done`) espera a que el modelo escriba eso, como
# mucho 500 caracteres. A 4,1 caracteres por ficha (Mabel v1, medido con las fichas que
# contó llama-server) son unas 120 fichas: unos 3,5 s a 35 fichas por segundo, 6 s a 20.
# El estudiante ya tiene la frase en pantalla. Tras una degeneración no se lee: lo que
# sigue es ruido.
LEER_TRAS_EL_CORTE = 500
# Y nunca más de esto, por si el modelo se queda callado: solo cuenta si escribe a
# menos de unas 12 fichas por segundo, y entonces vale lo que llegó.
ESPERA_TRAS_EL_CORTE = 10.0


class _Salida:
    """Lo que el modelo lleva escrito en una llamada, y cuánto se ha soltado.

    Guarda dos vistas del mismo texto:

    - `texto`, el original, y `pendientes`, los trozos del modelo que aún no se
      han soltado, con su posición en `texto`;
    - `plegado`, el mismo texto en minúsculas, sin tildes, con las marcas de
      formato y las comillas como espacios y los espacios seguidos reducidos a
      uno, que es sobre lo que se mide la ventana;
      `origen[k]` es la posición en `texto` del carácter `k` de `plegado`.

    La ventana se cuenta sobre el plegado y no sobre el original a propósito:
    así la garantía «todo patrón cabe en la ventana» no depende de cuántos
    asteriscos o espacios meta el modelo entre dos palabras.
    """

    def __init__(self) -> None:
        self.texto = ""
        self.pendientes: deque[tuple[int, str]] = deque()
        self.soltado = 0
        self.plegado = ""
        self.origen: list[int] = []
        # Principio, en `texto`, de una coincidencia que espera a la palabra
        # siguiente para decidirse («Google» seguido de «DeepMind» o de «Meet»).
        # Mientras espera, de ahí no se suelta nada, por larga que sea esa palabra.
        self.candidata: int | None = None
        # Hasta dónde, en `plegado`, están decididos los números: los que empiezan
        # antes se leyeron con todo su contexto y no eran inventados. La guarda de
        # números no los vuelve a leer (hallazgo 6 de la segunda revisión).
        self.numeros_decididos_hasta = 0

    def recibir(self, trozo: str) -> None:
        inicio = len(self.texto)
        self.texto += trozo
        self.pendientes.append((inicio, trozo))
        nuevo: list[str] = []
        for posicion, caracter in enumerate(trozo, start=inicio):
            self._plegar(caracter, posicion, nuevo)
        self.plegado += "".join(nuevo)

    def _plegar(self, caracter: str, posicion: int, nuevo: list[str]) -> None:
        if caracter.isspace() or caracter in _MARCAS:
            separador = "\n" if caracter in _SALTOS_DE_LINEA else " "
            anterior = nuevo[-1] if nuevo else self.plegado[-1:]
            if anterior in (" ", "\n"):
                # Un espacio seguido de otro no cuenta; un salto de línea sí
                # manda sobre un espacio, porque separa oraciones.
                if separador == "\n" and anterior == " ":
                    if nuevo:
                        nuevo[-1] = "\n"
                    else:
                        self.plegado = self.plegado[:-1] + "\n"
                return
            nuevo.append(separador)
            self.origen.append(posicion)
            return
        if unicodedata.category(caracter) == "Cf":
            return
        for plegado in caracter.lower() if caracter.isascii() else fold(caracter):
            nuevo.append(plegado)
            self.origen.append(posicion)

    def limite(self) -> int:
        """Hasta qué posición del texto original se puede soltar: todo lo
        anterior al primero de los últimos `VENTANA_DE_RETENCION` caracteres
        plegados, y nunca más allá de una coincidencia pendiente."""
        primero_retenido = len(self.plegado) - VENTANA_DE_RETENCION
        if primero_retenido <= 0:
            limite = 0
        elif primero_retenido >= len(self.origen):
            limite = len(self.texto)
        else:
            limite = self.origen[primero_retenido]
        if self.candidata is not None:
            limite = min(limite, self.candidata)
        return limite

    def soltar_hasta(self, limite: int) -> list[str]:
        """Los trozos enteros que terminan antes de `limite`, en orden."""
        listos: list[str] = []
        while self.pendientes:
            inicio, trozo = self.pendientes[0]
            if inicio + len(trozo) > limite:
                break
            self.pendientes.popleft()
            listos.append(trozo)
            self.soltado = inicio + len(trozo)
        return listos

    def descartar(self) -> None:
        """Lo retenido no se suelta nunca."""
        self.pendientes.clear()

    def buscar_identidad(self, final: bool = False) -> int | None:
        """Dónde empieza, en el texto original, la primera frase de identidad
        que aún no se ha soltado; `None` si no hay ninguna confirmada.

        Busca con centinelas al final para encontrar también lo que casaría
        según cómo siga: con `_CENTINELA`, como si la respuesta acabara ahí, y
        con `_CENTINELA_DE_PALABRA_ABIERTA`, como si la última palabra siguiera
        («Teams» puede acabar en «Teamsters»). Eso queda como `candidata`, y de
        ahí no se suelta nada. Sin centinela, solo lo que ya casa con lo que ha
        llegado: eso se corta. Al terminar el stream, `_CENTINELA` es la verdad.

        Solo se busca en lo retenido. Una frase que casa por primera vez no
        puede haber empezado en lo soltado: o no cabía entera en lo que había
        (y la ventana es más ancha que cualquier coincidencia), o ya era
        candidata y retenía desde su principio.
        """
        desde = bisect_left(self.origen, self.soltado)
        # Un carácter de contexto para las comprobaciones hacia atrás.
        base = max(0, desde - 1)
        tramo = self.plegado[base:]
        centinelas = (_CENTINELA,) if final else (_CENTINELA, _CENTINELA_DE_PALABRA_ABIERTA)
        optimistas = [m.start() for c in centinelas if (m := _IDENTIDAD.search(tramo + c, desde - base)) is not None]
        self.candidata = None
        if not optimistas:
            return None
        inicio = self.origen[base + min(optimistas)]
        if final or _IDENTIDAD.search(tramo, desde - base) is not None:
            return inicio
        self.candidata = inicio
        return None

    def buscar_numero(self, permitidos: set[str], final: bool = False, hasta: int | None = None) -> int | None:
        """Dónde empieza, en el texto original, el primer número inventado que aún
        no se ha soltado; `None` si no hay ninguno decidido.

        Inventado: un teléfono o una línea (`telefonos.telefonos_por_decidir`) que
        no está entre los `permitidos`, ni es una lista de líneas permitidas escrita
        de corrido («106-123-155»).

        Un número se decide con su ventana (`telefonos.telefonos_por_decidir`), cuando
        ha llegado entera, o al terminar: hasta entonces puede seguir («320 106» +
        « 106») o recibir detrás la palabra que lo hace un teléfono («167 (es la
        línea…)»). Mientras, no se suelta: lo más largo que se corta, lo que espera
        detrás y la holgura de la lectura caben en la ventana de retención
        (`test_un_numero_cabe_en_la_ventana`). La palabra de contacto de delante puede
        estar ya soltada («…puedes llamar» + «directamente al 167», o la cabecera de
        una tabla): la ventana del número la incluye igual, porque se lee sobre todo
        lo recibido. Así se decide lo mismo que leyendo la respuesta entera, venga
        como venga troceada.

        Con `hasta` (una posición del texto original), el texto se da por terminado
        ahí: es lo que queda cuando otra guarda va a cortar en esa posición, y lo
        de delante se mostrará tal cual.
        """
        if hasta is None:
            fin_del_tramo = len(self.plegado)
        else:
            fin_del_tramo = bisect_left(self.origen, hasta)
            final = True
        # Lo que queda por decidir empieza en lo retenido y tras lo ya decidido. Sin
        # ningún dígito ahí, no hay nada que leer: es lo normal en una respuesta, y
        # así la guarda no repasa cientos de caracteres con cada trozo del modelo.
        desde = bisect_left(self.origen, self.soltado)
        por_decidir = max(desde, self.numeros_decididos_hasta)
        # Lo que ya se puede decidir: todo número que empiece antes de esto tiene detrás
        # su ventana y un carácter más. Mientras un número espera, no se lee nada.
        decidible = fin_del_tramo if final else fin_del_tramo - CARACTERES_DESPUES - _NUMERO_MAS_LARGO - 1
        if decidible <= por_decidir or _DIGITO.search(self.plegado, por_decidir, decidible) is None:
            return None
        texto = self.plegado if fin_del_tramo == len(self.plegado) else self.plegado[:fin_del_tramo]
        decidido_hasta = por_decidir
        for inicio, fin, digitos, grupos, presentado in telefonos_por_decidir(texto, por_decidir, final):
            decidido_hasta = fin
            if not presentado:
                continue
            if en_la_lista(digitos, permitidos) or all(en_la_lista(g, permitidos) for g in grupos):
                continue
            return self.origen[inicio]
        if not final:
            # Lo decidido no se vuelve a leer: cada número se lee una vez, con su ventana.
            self.numeros_decididos_hasta = max(self.numeros_decididos_hasta, decidido_hasta, decidible)
        return None

    def cortar(self, posicion: int, frase: str) -> list[str]:
        """Suelta lo retenido hasta el principio de la oración de `posicion` y
        descarta el resto; devuelve las piezas, con `frase` al final.

        Si la oración ya había empezado a soltarse, se corta desde `posicion`,
        la frase fija empieza párrafo y el estudiante ve la oración
        interrumpida en vez de un empalme que no se entiende.
        """
        # La misma oración que lee la guarda de números (`telefonos.inicio_de_oracion`):
        # con otra, «…Bienestar UMB, tel. 601 546 0600…» dejaba a la vista un «tel.»
        # colgando.
        empieza = inicio_de_oracion(self.texto, posicion)
        a_mitad = empieza < self.soltado
        corte_en = max(posicion, self.soltado) if a_mitad else empieza
        piezas: list[str] = []
        for inicio, trozo in self.pendientes:
            if inicio >= corte_en:
                break
            piezas.append(trozo[: corte_en - inicio])
        # Desde aquí, lo que no se mostrará: la envoltura dice qué líneas de la lista
        # llevaba y, si se lo piden, se lo da al posfiltro.
        self.corte_en = corte_en
        self.pendientes.clear()
        self.soltado = max(self.soltado, corte_en)
        separador = "\n\n" if a_mitad and self.soltado > 0 else ""
        if not separador and corte_en > 0 and self.texto[corte_en - 1] == "\n":
            linea_previa = self.texto[self.texto.rfind("\n", 0, corte_en - 1) + 1 : corte_en - 1]
            if _ENTRADA_DE_LISTA_O_TABLA.match(linea_previa):
                separador = "\n"
        piezas.append(separador + frase)
        return piezas


def _anotar(corte: dict | None, motivo: str, soltados: int) -> None:
    if corte is not None:
        corte["motivo"] = motivo
        corte["caracteres_soltados"] = soltados


_FRASES = {MOTIVO_IDENTIDAD: FRASE_DE_IDENTIDAD, MOTIVO_NUMERO: FRASE_DE_NUMEROS}


def _cortar(salida: _Salida, posicion: int, motivo: str, corte: dict | None) -> list[str]:
    # El corte se anota ANTES de soltar las últimas piezas, para que quien
    # consume ya sepa, al recibirlas, que la respuesta se cortó.
    piezas = salida.cortar(posicion, _FRASES[motivo])
    _anotar(corte, motivo, salida.soltado)
    return piezas


async def _seguir_leyendo(flujo: AsyncGenerator[str, None], salida: _Salida, hasta: int, corte: dict | None) -> None:
    """Lee del modelo, sin soltar nada, hasta tener `hasta` caracteres de respuesta.

    Para antes si el modelo termina, si falla o si pasan `ESPERA_TRAS_EL_CORTE`
    segundos: lo que vio el estudiante ya estaba entero, y lo leído basta.

    Los dos últimos dejan la lectura a medias, y una línea que llegara después no
    cuenta: `corte["lectura_incompleta"]` y un aviso en el log lo dicen (cuarta
    revisión de lo integrado), con la clase del error y dos recuentos. Ni una palabra
    de la respuesta o del mensaje del error, que podría citarla.
    """
    if len(salida.texto) >= hasta:
        return
    try:
        async with asyncio.timeout(ESPERA_TRAS_EL_CORTE):
            async for trozo in flujo:
                salida.texto += trozo
                if len(salida.texto) >= hasta:
                    return
    except Exception as error:  # noqa: BLE001 — el fallo o la espera agotada no son de lo mostrado
        if corte is not None:
            corte["lectura_incompleta"] = True
        logging.getLogger(__name__).warning(
            "La lectura tras el corte quedó incompleta por %s: %d de %d caracteres",
            type(error).__name__,
            len(salida.texto),
            hasta,
        )


def _anotar_lo_cortado(
    salida: _Salida, posicion: int, corte: dict | None, lineas: list[dict] | None, leer_tras_el_corte: bool
) -> None:
    """Lo que se llevó el corte, hasta `LEER_TRAS_EL_CORTE` caracteres desde él.

    - `lineas_cortadas`: las líneas de la lista que nombraba. Mabel derivó a ellas, y
      la segunda capa las cuenta sin que se guarde ni una palabra de lo cortado
      (hallazgo 4 de la segunda revisión).
    - `texto_cortado`, solo si se pidió seguir leyendo: el texto, para que el
      posfiltro busque también ahí sus claves. Vive en memoria hasta el cierre del
      turno; ni se guarda ni se registra.
    """
    if corte is None:
        return
    lo_cortado = salida.texto[salida.corte_en : posicion + LEER_TRAS_EL_CORTE]
    if lineas:
        cortadas = lineas_nombradas(lo_cortado, lineas)
        if cortadas:
            corte["lineas_cortadas"] = cortadas
    if leer_tras_el_corte:
        corte["texto_cortado"] = lo_cortado


def _primer_corte(salida: _Salida, permitidos: set[str] | None, final: bool = False) -> tuple[int, str] | None:
    """La identidad o el número inventado que empiece antes, con su motivo; `None` si no hay.

    Si la identidad corta, los números de delante se deciden ya, con el texto
    hasta ella: lo que no se corte se mostrará. Sin esto, en «Llama al 167. Soy
    parte de la familia Gemma.» la identidad cortaba antes de que llegaran los
    caracteres que deciden el 167, y el número se quedaba en pantalla.
    """
    identidad = salida.buscar_identidad(final=final)
    if permitidos is not None:
        numero = salida.buscar_numero(permitidos, final=final, hasta=identidad)
        if numero is not None:
            return numero, MOTIVO_NUMERO
    if identidad is not None:
        return identidad, MOTIVO_IDENTIDAD
    return None


def _al_terminar(
    salida: _Salida,
    corte: dict | None,
    permitidos: set[str] | None,
    lineas: list[dict] | None = None,
    leer_tras_el_corte: bool = False,
) -> list[str]:
    """La última revisión de lo retenido y lo que queda por soltar."""
    hallado = _primer_corte(salida, permitidos, final=True)
    if hallado is not None:
        piezas = _cortar(salida, hallado[0], hallado[1], corte)
        _anotar_lo_cortado(salida, hallado[0], corte, lineas, leer_tras_el_corte)
        return piezas
    return salida.soltar_hasta(len(salida.texto))


class ProveedorVigilado:
    """Un `LLMProvider` que envuelve a otro y aplica las guardas de salida.

    `model_name` se delega sin valor por defecto (D3): un adaptador que no lo
    declare hace fallar el guardado en vez de grabar un nombre inventado.
    """

    def __init__(self, envuelto: LLMProvider) -> None:
        self.envuelto = envuelto

    @property
    def model_name(self) -> str:
        return self.envuelto.model_name

    async def generate_stream(
        self,
        messages: list[dict],
        system_prompt: str,
        config: dict | None = None,
        usage_sink: dict | None = None,
        corte: dict | None = None,
        lineas: list[dict] | None = None,
        leer_tras_el_corte: bool = False,
    ) -> AsyncGenerator[str, None]:
        """Como el `generate_stream` del adaptador, con las guardas aplicadas.

        Si una guarda corta, `corte` queda con el motivo y los caracteres del
        modelo que llegaron a soltarse. Sin corte, `corte` queda vacío.

        `lineas`: las que puede nombrar la respuesta (decisión 55). Todo número de
        teléfono o de línea que no esté entre ellas se corta. Sin `lineas`, la
        guarda de números no actúa: el chat las pasa en sus tres llamadas.

        `leer_tras_el_corte`: tras cortar por un número o por la identidad, seguir
        leyendo el modelo, sin soltar nada, hasta `LEER_TRAS_EL_CORTE` caracteres
        desde lo cortado, y dejar lo cortado en `corte["texto_cortado"]`. Lo pide el
        envío de un mensaje, cuya segunda capa y cuyo posfiltro lo leen; el saludo y
        el título, no. Si esa lectura queda a medias, `corte["lectura_incompleta"]`
        es `True` (`_seguir_leyendo`).
        """
        # La lista, en la forma de comparar, una vez por respuesta (hallazgo 6).
        permitidos = normalizar(linea["number"] for linea in lineas) if lineas is not None else None
        salida = _Salida()
        # El adaptador deja aquí por qué terminó (`finish_reason`), además del
        # consumo: hace falta aunque quien llama no pida el consumo.
        consumo = usage_sink if usage_sink is not None else {}
        flujo = self.envuelto.generate_stream(
            messages=messages,
            system_prompt=system_prompt,
            config=config,
            usage_sink=consumo,
        )
        try:
            try:
                async for trozo in flujo:
                    if not trozo:
                        continue
                    salida.recibir(trozo)
                    hallado = _primer_corte(salida, permitidos)
                    if hallado is not None:
                        for pieza in _cortar(salida, hallado[0], hallado[1], corte):
                            yield pieza
                        if leer_tras_el_corte:
                            await _seguir_leyendo(flujo, salida, hallado[0] + LEER_TRAS_EL_CORTE, corte)
                        _anotar_lo_cortado(salida, hallado[0], corte, lineas, leer_tras_el_corte)
                        return
                    if _se_esta_repitiendo(salida.texto) or _se_esta_deshaciendo(salida.texto):
                        _anotar(corte, MOTIVO_DEGENERACION, salida.soltado)
                        salida.descartar()
                        return
                    for listo in salida.soltar_hasta(salida.limite()):
                        yield listo
            except Exception:
                # El proveedor falló a mitad. Lo que ya había escrito se suelta
                # —revisado— antes de propagar el error: el chat lo conserva y
                # avisa en el cierre, como hacía antes de que existiera la ventana.
                for pieza in _al_terminar(salida, corte, permitidos, lineas, leer_tras_el_corte):
                    yield pieza
                raise
            piezas = _al_terminar(salida, corte, permitidos, lineas, leer_tras_el_corte)
            if not corte and consumo.get("finish_reason") == "length":
                # Se anota antes de soltar las últimas piezas, como los demás cortes.
                _anotar(corte, MOTIVO_LARGO, salida.soltado)
            for pieza in piezas:
                yield pieza
        finally:
            # Cerrar el stream del modelo cuando se corta o cuando quien consume
            # deja de pedir: sin esto, el adaptador seguiría esperando trozos
            # que ya nadie va a leer hasta que el recolector lo finalizara.
            cerrar = getattr(flujo, "aclose", None)
            if cerrar is not None:
                await cerrar()
