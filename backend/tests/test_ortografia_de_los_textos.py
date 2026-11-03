"""Trinquete de ortografía: ningún texto que lea una persona sale sin tilde, sin eñe o sin «¿» y «¡».

Nació del hallazgo C-2 / CON3-01 de las auditorías: 59 sitios del servidor con 31 textos distintos
(«Sesion no encontrada», «Credenciales invalidas», «La contrasena debe tener…») que el estudiante leía tal
cual, y que cada cambio nuevo repetía —se escribía el texto propio con tildes y se dejaba sin tocar el de
al lado—. Una regla en un documento no lo impide; una prueba sí.

Qué mira: cada literal de cadena de `app/` que no sea un docstring (los f-strings, enteros, con un hueco
por cada expresión). Las FRASES —dos palabras o más—, no los identificadores: `session`, `version` o
`decision` son también inglés y aparecen como claves y nombres, así que una palabra suelta solo se mira
cuando se sabe que la lee alguien: el `detail=` y el `message=` de una respuesta. Un trozo con `_`, `/`, `-`
o `.` por dentro («safety_keywords», «/admin/users», «re-aceptar») tampoco es una palabra.

Qué cuenta como falta, con los datos de `frontend/src/test/ortografia-palabras.json` (los comparte con la
prueba de vitest, para que los dos lados digan lo mismo):

  1. una palabra de `siempre_mal`: ninguna lectura válida sin tilde («contrasena», «sesion», «mas»);
  2. una de `solo_en_espanol` en un texto en español: la forma sin tilde existe en inglés («menu»);
  3. cualquier palabra en singular que acabe en «-cion» o «-xion» (lleva tilde siempre; en inglés no existen),
     o en «-sion» dentro de un texto en español (en inglés «version» o «decision» son correctas). El plural no
     lleva tilde («sesiones») y por eso no acaba en «-sion»;
  4. una de `contextuales` junto a las palabras que la delatan: «ya esta», «el limite», «limite del». La
     misma forma es una palabra válida en otro sitio («esta cuenta», «que se limite»), y ahí no se marca;
  5. un interrogativo sin tilde tras «¿» o «¡» («¿Como estas?», «¡Que bueno!»), con o sin preposición delante;
  6. una frase que acaba en «?» sin «¿» en ella, o en «!» sin «¡». Solo si empieza por mayúscula o cifra:
     lo que empieza en minúscula es el resto de una frase partida por una expresión.

Un «texto en español» es el que lleva alguna de las `palabras_espanolas` (artículos, preposiciones…) o alguna
letra que solo existe en español (á é í ó ú ñ ¿ ¡). Es lo que evita que el inglés de un log o de una consulta
(«version», «decision») cuente como falta.

Qué NO mira, y por qué:
  - `services/llm/prompts.py`, `vigilancia.py` y `guardrails_service.py`: lo que se le envía al modelo y lo que
    detecta riesgo. Sus formas sin tilde son a propósito (se busca lo que la gente escribe sin ellas) y
    cambiarlas mueve el comportamiento.
  - Las `EXCEPCIONES` de abajo: dos textos, cada uno con su motivo. La prueba falla si una excepción deja de
    hacer falta, para que la lista no engorde sola.
  - Comentarios, docstrings y migraciones: no los lee nadie desde una pantalla.

El límite, dicho claro: el diccionario es una lista cerrada. Atrapa los errores que ya se vieron y los de las
palabras más corrientes, más todo «-ción» y «-sión»; no atrapa una palabra que no esté en él (una «-ía» rara,
un verbo en futuro, un «tu» por «tú»). Y al revés, «ya esta» y «no esta» se marcan siempre, aunque alguna vez
sea el demostrativo («no esta cuenta, sino la otra»): ahí se añade una excepción. Cuando aparezca una palabra
que falta, se añade al JSON y los dos lados la aprenden a la vez.
"""

from __future__ import annotations

import ast
import json
import re
import unicodedata
from collections.abc import Iterator
from pathlib import Path

import pytest

from app.services.admin.config_service import validate_config_value

_BACKEND = Path(__file__).resolve().parents[1]
_APP = _BACKEND / "app"
# El diccionario es uno solo para los dos lados y vive con las pruebas del cliente, como
# `lineas-marcables.casos.json`. Con una copia aquí, cada lado aprendería las palabras por su cuenta. El
# precio: estas pruebas necesitan el árbol del cliente al lado, y si no está, lo dicen.
_DICCIONARIO = _BACKEND.parent / "frontend" / "src" / "test" / "ortografia-palabras.json"
assert _DICCIONARIO.is_file(), (
    f"falta {_DICCIONARIO}: el trinquete de ortografía comparte su diccionario con el cliente y no puede correr "
    "en una copia que solo tenga `backend/`"
)
_DATOS = json.loads(_DICCIONARIO.read_text(encoding="utf-8"))

SIEMPRE_MAL: dict[str, str] = _DATOS["siempre_mal"]
SOLO_EN_ESPANOL: dict[str, str] = _DATOS["solo_en_espanol"]
CONTEXTUALES: list[dict] = _DATOS["contextuales"]
INTERROGATIVOS: dict[str, str] = _DATOS["interrogativos"]
PREPOSICIONES = frozenset(_DATOS["preposiciones"])
DETERMINANTES = frozenset(_DATOS["determinantes"])
PALABRAS_ESPANOLAS = frozenset(_DATOS["palabras_espanolas"])

# Lo que se le manda al modelo o detecta riesgo: se escribe sin tilde a propósito, o se compara con lo que la
# gente teclea. Ni el texto ni la detección se tocan por ortografía.
ARCHIVOS_FUERA = frozenset(
    {
        "services/llm/prompts.py",
        "services/llm/vigilancia.py",
        "services/guardrails_service.py",
    }
)

# (archivo, comienzo del texto, motivo). Solo lo que NO es un texto de pantalla y no vive en un archivo excluido.
EXCEPCIONES: tuple[tuple[str, str, str], ...] = (
    (
        "services/chat/entrada_del_modelo.py",
        "\n\n[MODO VOZ ACTIVO]",
        "se le envía al modelo como instrucción del sistema (sufijo del modo voz), no se muestra",
    ),
    (
        "services/admin/config_service.py",
        "Resultado de la ultima prueba de conexion LLM",
        "descripción de la fila `llm_last_test` de system_config: se guarda en la base y nadie la lee en pantalla",
    ),
)

# El nombre del argumento que lleva el texto de una respuesta: ahí hasta una sola palabra la lee alguien.
_ARGUMENTOS_VISIBLES = frozenset({"detail", "message", "mensaje", "aviso"})

_LETRAS = "A-Za-zÁÉÍÓÚÜáéíóúüÑñ"
_PURA = re.compile(f"[{_LETRAS}]+")
# Lo que rodea a una palabra sin ser parte de ella. Por la izquierda NO se quitan «.», «-», «#» ni «/»: con ellos es
# un selector de CSS o una ruta (`.boton`), no una palabra.
_BORDE_IZQUIERDO = "\"'«»“”‘’([{*~`|"
_BORDE_DERECHO = "\"'«»“”‘’)]}?!.,;:…*~`|"
_SOLO_EN_ESPANOL = re.compile("[áéíóúñÁÉÍÓÚÑ¿¡]")
_HUECO = "◊"


def _trozos(texto: str) -> list[str | None]:
    """Cada trozo entre espacios: la palabra, si es solo letras, o `None` si es otra cosa (id, ruta, HTML)."""
    salida: list[str | None] = []
    for trozo in texto.split():
        limpio = trozo.lstrip(_BORDE_IZQUIERDO + "¿¡").rstrip(_BORDE_DERECHO)
        salida.append(limpio if limpio and _PURA.fullmatch(limpio) else None)
    return salida


def _interrogativos_sin_tilde(texto: str) -> list[str]:
    """Los interrogativos sin tilde tras un «¿» o un «¡», con una preposición en medio si la hay."""
    crudos = texto.split()
    faltas: list[str] = []
    for i, crudo in enumerate(crudos):
        if not crudo.lstrip(_BORDE_IZQUIERDO).startswith(("¿", "¡")):
            continue
        # La palabra que abre la pregunta o la exclamación, y la siguiente si la primera es una preposición.
        siguientes = _trozos(" ".join(crudos[i : i + 3]))
        for j, palabra in enumerate(siguientes):
            if not palabra:
                break
            minuscula = palabra.lower()
            if minuscula in INTERROGATIVOS:
                faltas.append(f"«{palabra}» → «{INTERROGATIVOS[minuscula]}»")
                break
            if j == 0 and minuscula in PREPOSICIONES:
                continue
            break
    return faltas


def _regla_contextual(regla: dict, anterior: str | None, siguiente: str | None) -> bool:
    previas = DETERMINANTES if regla.get("anterior") == "determinantes" else frozenset(regla.get("anterior") or ())
    siguientes = frozenset(regla.get("siguiente") or ())
    return bool((anterior and anterior.lower() in previas) or (siguiente and siguiente.lower() in siguientes))


def problemas(texto: str, *, visible: bool = False) -> list[str]:
    """Las faltas de ortografía de un texto, cada una como «palabra → correcta». Vacía si está bien."""
    trozos = _trozos(texto)
    palabras = [t.lower() for t in trozos if t]
    if not visible and len(palabras) < 2:
        return []
    en_espanol = any(p in PALABRAS_ESPANOLAS for p in palabras) or bool(_SOLO_EN_ESPANOL.search(texto))
    contextuales = {regla["palabra"]: regla for regla in CONTEXTUALES}
    faltas: list[str] = []
    for i, trozo in enumerate(trozos):
        if not trozo:
            continue
        minuscula = trozo.lower()
        anterior = trozos[i - 1] if i > 0 else None
        siguiente = trozos[i + 1] if i + 1 < len(trozos) else None
        if minuscula in SIEMPRE_MAL:
            faltas.append(f"«{trozo}» → «{SIEMPRE_MAL[minuscula]}»")
        elif en_espanol and minuscula in SOLO_EN_ESPANOL:
            faltas.append(f"«{trozo}» → «{SOLO_EN_ESPANOL[minuscula]}»")
        elif len(minuscula) >= 5 and (
            minuscula.endswith(("cion", "xion")) or (en_espanol and minuscula.endswith("sion"))
        ):
            faltas.append(f"«{trozo}» → falta la tilde de «-ción», «-xión» o «-sión»")
        elif minuscula in contextuales and _regla_contextual(contextuales[minuscula], anterior, siguiente):
            faltas.append(f"«{trozo}» → «{contextuales[minuscula]['correcta']}» (por las palabras de al lado)")
    faltas.extend(_interrogativos_sin_tilde(texto))
    if en_espanol and len(palabras) >= 2:
        inicio = texto.lstrip()[:1]
        if inicio.isupper() or inicio.isdigit():
            cierre = texto.rstrip().rstrip("\"'»”)]*_`")
            if cierre.endswith("?") and "¿" not in texto:
                faltas.append("pregunta sin «¿» de apertura")
            if cierre.endswith("!") and "¡" not in texto:
                faltas.append("exclamación sin «¡» de apertura")
    return faltas


def _sin_tilde(palabra: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", palabra) if unicodedata.category(c) != "Mn")


def _textos(arbol: ast.AST) -> Iterator[tuple[int, str, bool]]:
    """(línea, texto, ¿lo lee alguien aunque sea una sola palabra?) de cada literal que no es un docstring."""
    docstrings: set[int] = set()
    visibles: set[int] = set()
    for nodo in ast.walk(arbol):
        if isinstance(nodo, ast.Module | ast.FunctionDef | ast.AsyncFunctionDef | ast.ClassDef):
            cuerpo = nodo.body
            if (
                cuerpo
                and isinstance(cuerpo[0], ast.Expr)
                and isinstance(cuerpo[0].value, ast.Constant)
                and isinstance(cuerpo[0].value.value, str)
            ):
                docstrings.add(id(cuerpo[0].value))
        elif isinstance(nodo, ast.Call):
            for palabra_clave in nodo.keywords:
                if palabra_clave.arg in _ARGUMENTOS_VISIBLES:
                    visibles.add(id(palabra_clave.value))
        elif isinstance(nodo, ast.Dict):
            for clave, valor in zip(nodo.keys, nodo.values, strict=True):
                if isinstance(clave, ast.Constant) and clave.value in _ARGUMENTOS_VISIBLES:
                    visibles.add(id(valor))
    # `ast.walk` recorre de arriba abajo: un f-string se ve antes que sus trozos, que así no se cuentan dos veces.
    en_fstring: set[int] = set()
    for nodo in ast.walk(arbol):
        if isinstance(nodo, ast.JoinedStr):
            partes = []
            for valor in nodo.values:
                if isinstance(valor, ast.Constant) and isinstance(valor.value, str):
                    en_fstring.add(id(valor))
                    partes.append(valor.value)
                else:
                    partes.append(_HUECO)
            yield nodo.lineno, "".join(partes), id(nodo) in visibles
        elif (
            isinstance(nodo, ast.Constant)
            and isinstance(nodo.value, str)
            and id(nodo) not in docstrings
            and id(nodo) not in en_fstring
        ):
            yield nodo.lineno, nodo.value, id(nodo) in visibles


def _archivos() -> list[Path]:
    return sorted(
        p
        for p in _APP.rglob("*.py")
        if p.relative_to(_APP).as_posix() not in ARCHIVOS_FUERA and "__pycache__" not in p.parts
    )


def _excepcion(relativa: str, texto: str) -> bool:
    return any(relativa == archivo and texto.startswith(comienzo) for archivo, comienzo, _ in EXCEPCIONES)


class TestElDetectorFunciona:
    """Sin esto, una regla rota pasaría por «el código está limpio»."""

    @pytest.mark.parametrize(
        "texto",
        [
            "Sesion no encontrada",
            "Token invalido",
            "Credenciales invalidas",
            "La contrasena debe tener al menos 1 mayuscula",
            "Si el email esta registrado, recibiras instrucciones",
            "Mabel necesita una pausa breve (limite del proveedor alcanzado).",
            "Configuracion del modelo no valida",
            "Revisa tu conexion o avisa al administrador",
            "No hay version de consentimiento activa",
            "Transicion de estado invalida",
            "El modelo configurado no esta disponible",
            "La version ya esta activa",
            "Hay un error en el menu de la pagina",
            "Estas son las que disparan el panel SOS automaticamente ante ideacion",
            "Cual es tu numero de telefono",
            "Perdiste el titulo del documento",
            "Cambiar el tamano de la fuente",
            "Cuando termine la conversacion ya no podras volver",
            "Aun no tienes conversaciones",
            "La lista no puede estar vacia",
            "Quieres cambiar tu calificacion?",
            "Gracias por escribirnos!",
            "¿Como estas hoy?",
            "Hola. ¿De donde vienes?",
            "¡Que bueno verte!",
            "Error al leer la version del archivo",  # «la» dice que es español; en inglés no se marcaría
        ],
    )
    def test_marca_lo_que_esta_mal(self, texto: str) -> None:
        assert problemas(texto), f"no vio la falta en: {texto!r}"

    @pytest.mark.parametrize(
        "texto",
        [
            "Sesión no encontrada",
            "Token inválido",
            "La contraseña debe tener al menos 1 mayúscula",
            "Si el email está registrado, recibirás instrucciones",
            "Tienes 3 sesiones abiertas y 2 conversaciones guardadas",  # el plural no lleva tilde
            "¿Cómo fue esta conversación?",
            "¡Gracias! ¿Quieres cambiar tu calificación?",
            "Hola, {nombre}. ¿Cómo estás?",
            "¿De dónde viene lo que sientes?",
            "¿Quieres que te cuente más?",  # «que» no abre la pregunta: sigue a «Quieres»
            "Que se limite a lo que dijo el estudiante",  # «limite» sin determinante delante es un verbo
            "Mabel valida lo que sientes y no lo juzga",  # «valida» es un verbo
            "Esta cuenta ya no existe",  # «esta» demostrativo
            "Cambio de contraseña",  # «cambio» es un sustantivo válido
            "session_id version decision",  # identificadores: no son frases
            "safety_keywords debe ser una lista",
            "GET /admin/users?user=abc&version=2 de la sesión",
            "Sin límite de caracteres",
            "Aún así sigue funcionando",
        ],
    )
    def test_deja_pasar_lo_correcto(self, texto: str) -> None:
        assert problemas(texto) == [], f"vio una falta que no hay en: {texto!r}"

    def test_el_ingles_no_cuenta(self) -> None:
        for texto in (
            "LLM health check failed for provider",
            "session version decision",
            "invalid session version for user",
            "Value error, field required",
        ):
            assert problemas(texto) == [], texto

    def test_una_palabra_suelta_solo_se_mira_si_la_lee_alguien(self) -> None:
        assert problemas("Sesion") == []  # podría ser un nombre, una clave
        assert problemas("Sesion", visible=True)  # un `detail=`: lo lee la persona

    def test_el_diccionario_es_coherente(self) -> None:
        """Cada clave es la forma sin tilde de su valor, y el valor sí lleva tilde o eñe."""
        for seccion in (SIEMPRE_MAL, SOLO_EN_ESPANOL, INTERROGATIVOS):
            for clave, correcta in seccion.items():
                assert clave == clave.lower() and clave == _sin_tilde(clave), clave
                assert _sin_tilde(correcta) == clave, f"{clave} ↔ {correcta}"
                assert correcta != clave, clave
        for regla in CONTEXTUALES:
            assert _sin_tilde(regla["correcta"]) == regla["palabra"] != regla["correcta"], regla
            assert regla.get("anterior") or regla.get("siguiente"), f"{regla['palabra']}: sin vecina que la delate"
        # Una palabra que en el idioma es válida sin tilde no puede estar en «siempre mal».
        validas = ("valida", "cambio", "esta", "uso", "inicio", "solo", "animo", "periodo", "limite", "publico", "aun")
        for valida in validas:
            assert valida not in SIEMPRE_MAL, f"«{valida}» es una palabra válida sin tilde"


class TestTextosDeLaAplicacion:
    def test_ningun_texto_de_usuario_sale_sin_tilde(self) -> None:
        encontradas: list[str] = []
        for ruta in _archivos():
            relativa = ruta.relative_to(_APP).as_posix()
            arbol = ast.parse(ruta.read_text(encoding="utf-8"))
            for linea, texto, visible in _textos(arbol):
                if _excepcion(relativa, texto):
                    continue
                for falta in problemas(texto, visible=visible):
                    encontradas.append(f"  app/{relativa}:{linea}  {falta}  en  {texto[:90]!r}")
        assert not encontradas, (
            "Hay textos de usuario con faltas de ortografía. Corrígelos (tildes, eñes, «¿» y «¡») sin cambiar "
            "ninguna palabra; si de verdad no es un texto de pantalla, añádelo a EXCEPCIONES con su motivo:\n"
            + "\n".join(encontradas)
        )

    def test_cada_excepcion_sigue_haciendo_falta(self) -> None:
        """Una excepción que ya no salta es una puerta abierta: se quita."""
        for archivo, comienzo, motivo in EXCEPCIONES:
            ruta = _APP / archivo
            assert ruta.exists(), f"{archivo} ya no existe: quita la excepción ({motivo})"
            arbol = ast.parse(ruta.read_text(encoding="utf-8"))
            salta = any(
                texto.startswith(comienzo) and problemas(texto, visible=visible) for _, texto, visible in _textos(arbol)
            )
            assert salta, f"la excepción ({archivo}, {comienzo!r}) ya no hace falta: quítala"

    def test_los_archivos_excluidos_existen(self) -> None:
        for relativa in ARCHIVOS_FUERA:
            assert (_APP / relativa).exists(), f"{relativa} ya no existe: quítalo de ARCHIVOS_FUERA"


# Los catorce mensajes que estaban en inglés, y los dos que estaban en español sin tildes. El panel de Configuración
# los muestra tal cual cuando una petición llega con un valor que no vale (422): `config_router` quita el
# «INVALID_VALUE: » y deja el resto. El ratchet de arriba no ve el inglés —«debe ser una lista» y «must be a list»
# son frases igual de bien escritas—, así que estos se fijan uno por uno.
MENSAJES_DE_VALIDACION: tuple[tuple[str, object, str], ...] = (
    ("sos_hotline_numbers", "no es una lista", "sos_hotline_numbers debe ser una lista"),
    ("sos_hotline_numbers", [1], "entry[0] debe ser un objeto con name y number"),
    ("sos_hotline_numbers", [{"name": " ", "number": "123"}], "entry[0].name debe ser un texto no vacío"),
    ("safety_keywords", "no es una lista", "safety_keywords debe ser una lista"),
    ("safety_keywords", [1], "keyword[0] debe ser un objeto {keyword: texto, critical: booleano}"),
    ("safety_keywords", [{"keyword": "", "critical": True}], "keyword[0].keyword debe ser un texto no vacío"),
    ("safety_keywords", [{"keyword": "Hola", "critical": True}], "keyword[0].keyword debe estar en minúsculas"),
    ("safety_keywords", [{"keyword": "hola", "critical": "sí"}], "keyword[0].critical debe ser un booleano"),
    (
        "safety_keywords",
        [{"keyword": "hola", "critical": True}, {"keyword": "hola", "critical": False}],
        "palabra clave duplicada 'hola'",
    ),
    (
        "safety_keywords",
        [],
        "safety_keywords no puede estar vacía. Debe contener al menos una entrada con critical=true para que la "
        "detección automática de ideación siga activa.",
    ),
    (
        "safety_keywords",
        [{"keyword": "hola", "critical": False}],
        "Debe haber al menos una palabra clave con critical=true. Estas son las que disparan el panel SOS "
        "automáticamente ante ideación (severidad 5).",
    ),
    ("sos_severity_threshold", "3", "sos_severity_threshold debe ser un número entero"),
    ("sos_severity_threshold", 9, "sos_severity_threshold debe estar entre 1 y 5"),
    ("guardrails_enabled", "sí", "guardrails_enabled debe ser un booleano"),
    ("study_lock_enabled", 1, "study_lock_enabled debe ser un booleano"),
    ("clave_que_no_existe", 1, "clave desconocida 'clave_que_no_existe'"),
)


class TestLosMensajesDeValidacionDeLaConfiguracion:
    @pytest.mark.parametrize(("clave", "valor", "esperado"), MENSAJES_DE_VALIDACION)
    def test_el_mensaje_que_llega_al_panel_esta_en_espanol(self, clave: str, valor: object, esperado: str) -> None:
        with pytest.raises(ValueError) as error:
            validate_config_value(clave, valor)
        assert str(error.value) == f"INVALID_VALUE: {esperado}"
