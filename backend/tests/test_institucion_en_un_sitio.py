"""Todo lo propio de la universidad vive en un solo archivo por lado (cambio `institucion-en-un-sitio`, 2026-10-18).

Qué protege. El PO quiere «una plataforma de salud ... de (por el momento) la
Universidad Manuela Beltrán, pero que sea fácilmente adaptable y ajustable a
cualquier universidad en el futuro» (adicional 1 del plan de cierre). Hasta este
cambio la universidad estaba escrita a mano en 15 cadenas de seis archivos del
servidor y en 33 líneas de doce archivos del cliente. Ahora la declara
`app/core/institucion.py` (y `frontend/src/constants/institucion.ts` en el
cliente), y esta batería lo sostiene:

- el archivo del servidor describe la institución de hoy, y una declaración mala
  impide arrancar;
- el guardián: ni «UMB», ni «Manuela», ni «Beltrán» fuera del archivo de la
  institución, en `backend/app`, `frontend/src`, `frontend/index.html`,
  `frontend/vite.config.js` y `frontend/vite/`, con su contraprueba;
- los textos que reciben el modelo y las personas no cambian (decisión 38: el
  prompt fijo de Mabel v1 es el mismo, byte a byte);
- sustituir la institución cambia TODOS los textos que la nombraban, en un
  proceso aparte;
- los dominios de correo: el valor por defecto, la variable que manda y el
  endpoint público que se los da al cliente;
- la semilla de las líneas de crisis (DEF-25) y el respaldo.

El cliente se ata al servidor en `constants/__pruebas__/institucion.test.ts`.
Sin red ni base de datos; la semilla contra PostgreSQL, en
`tests/postgres/test_semilla_de_lineas_en_postgres.py`.
"""

from __future__ import annotations

import ast
import html
import importlib.util
import json
import os
import re
import subprocess
import sys
import textwrap
from dataclasses import replace
from pathlib import Path

import httpx
import pytest

from app.core.config import Settings, settings
from app.core.institucion import INSTITUCION, Institucion, LineaDeCrisis
from app.main import app
from app.services.admin.config_service import validate_sos_hotline_numbers
from tests.datos.textos_de_la_institucion import textos_que_nombran_a_la_universidad
from tests.test_motores_declarados import _sin_comentarios

BACKEND = Path(__file__).resolve().parents[1]
APP = BACKEND / "app"
RAIZ = BACKEND.parent
FRONTEND = RAIZ / "frontend"
CLIENTE = FRONTEND / "src"
DATOS = BACKEND / "tests" / "datos"
ARCHIVO_DEL_SERVIDOR = APP / "core" / "institucion.py"
ARCHIVO_DEL_CLIENTE = CLIENTE / "constants" / "institucion.ts"
MIGRACIONES = BACKEND / "alembic" / "versions"


# ---------------------------------------------------------------------
# 1. El archivo del servidor
# ---------------------------------------------------------------------


class TestElArchivoDelServidor:
    def test_describe_la_institucion_de_hoy(self):
        assert INSTITUCION.nombre_corto == "UMB"
        assert INSTITUCION.nombre_corto_hablado == "u eme b"
        assert INSTITUCION.nombre_largo == "Universidad Manuela Beltrán"
        assert INSTITUCION.articulo == "la"
        assert INSTITUCION.oficina_de_bienestar == "Bienestar UMB"
        assert INSTITUCION.dominios_de_correo == ("academia.umb.edu.co",)
        assert INSTITUCION.color_de_marca == "#a51916"
        assert [(linea.nombre, linea.numero) for linea in INSTITUCION.lineas_de_respaldo] == [
            ("Línea 106 — Apoyo psicológico", "106"),
            ("Línea 123 — Emergencias", "123"),
            ("Línea 155 — Mujeres víctimas de violencia", "155"),
        ]

    @pytest.mark.parametrize(
        ("campo", "valor"),
        [
            ("nombre_corto", ""),
            ("nombre_corto", "   "),
            ("nombre_corto_hablado", ""),
            ("nombre_largo", ""),
            ("oficina_de_bienestar", ""),
            ("articulo", "los"),
            ("articulo", "La"),
            ("articulo", ""),
            ("dominios_de_correo", ()),
            ("dominios_de_correo", ("@academia.umb.edu.co",)),
            ("dominios_de_correo", ("Academia.UMB.edu.co",)),
            ("dominios_de_correo", ("academia umb.edu.co",)),
            ("dominios_de_correo", ("a.edu.co", "a.edu.co")),
            ("color_de_marca", "rojo"),
            ("color_de_marca", "#A51916"),
            ("color_de_marca", "#a519"),
            ("lineas_de_respaldo", ()),
            ("lineas_de_respaldo", (LineaDeCrisis("", "106"),)),
            ("lineas_de_respaldo", (LineaDeCrisis("Línea 1234", "1234"),)),
            ("lineas_de_respaldo", (LineaDeCrisis("Línea", "POR_DEFINIR"),)),
        ],
    )
    def test_una_declaracion_mala_no_arranca(self, campo, valor):
        with pytest.raises(ValueError, match=campo):
            replace(INSTITUCION, **{campo: valor})

    def test_las_formas_con_articulo(self):
        assert INSTITUCION.corta_con_articulo == "la UMB"
        assert INSTITUCION.larga_con_articulo == "la Universidad Manuela Beltrán"
        assert INSTITUCION.de_la_corta == "de la UMB"
        assert INSTITUCION.de_la_larga == "de la Universidad Manuela Beltrán"
        assert INSTITUCION.nombre_corto_plegado == "umb"

        con_el = replace(
            INSTITUCION, articulo="el", nombre_corto="ITM", nombre_largo="Instituto Tecnológico Metropolitano"
        )
        assert con_el.de_la_corta == "del ITM", "«de» + «el» es «del», nunca «de el»"
        assert con_el.de_la_larga == "del Instituto Tecnológico Metropolitano"
        assert con_el.corta_con_articulo == "el ITM"

        con_tilde = replace(INSTITUCION, nombre_corto="ÚÑAL")
        assert con_tilde.nombre_corto_plegado == "unal", "el plegado quita tildes y pasa a minúsculas, como el filtro"


# ---------------------------------------------------------------------
# 2. El guardián
# ---------------------------------------------------------------------

# La palabra «UMB» entera, sin distinguir mayúsculas (`UMB`, `umb`, `Umb`, `academia.umb.edu.co`,
# `umb-shield.png`, `admin@umb`) pero no dentro de otra palabra (`number`, `umbral`, `columna`).
_PALABRA = re.compile(r"(?<![A-Za-z0-9])umb(?![A-Za-z0-9])|manuela|beltr(?:á|a|&aacute;|&#225;)n", re.I)
# La sigla dentro de un identificador: `UmbAvatar`, `esUmb`, `UMBAvatar`. Distingue mayúsculas: `Umbral` no.
_IDENTIFICADOR = re.compile(r"(?<![A-Za-z])Umb(?=[A-Z])|(?<=[a-z])Umb(?![a-z])|(?<![A-Za-z])UMB(?=[A-Z][a-z])")
_COLOR = re.compile(r"#a51916", re.I)


def _nombra_a_la_universidad(texto: str) -> bool:
    return bool(_PALABRA.search(texto) or _IDENTIFICADOR.search(texto))


def _docstrings(arbol: ast.AST) -> set[int]:
    ids: set[int] = set()
    for nodo in ast.walk(arbol):
        if isinstance(nodo, (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)) and nodo.body:
            primero = nodo.body[0]
            if isinstance(primero, ast.Expr) and isinstance(primero.value, ast.Constant):
                ids.add(id(primero.value))
    return ids


def apariciones_en_el_servidor(fuente: str, buscar=_nombra_a_la_universidad) -> list[tuple[int, str]]:
    """Las cadenas de código Python (sin docstrings ni comentarios) que nombran a la universidad."""
    arbol = ast.parse(fuente)
    docstrings = _docstrings(arbol)
    return [
        (nodo.lineno, nodo.value)
        for nodo in ast.walk(arbol)
        if isinstance(nodo, ast.Constant)
        and isinstance(nodo.value, str)
        and id(nodo) not in docstrings
        and buscar(nodo.value)
    ]


def _sin_comentarios_del_cliente(fuente: str, sufijo: str) -> str:
    """El código del cliente sin sus comentarios, conservando los saltos de línea."""

    def saltos(m: re.Match) -> str:
        return "\n" * m.group(0).count("\n")

    if sufijo == ".css":
        return re.sub(r"/\*.*?\*/", saltos, fuente, flags=re.S)
    if sufijo == ".html":
        return re.sub(r"<!--.*?-->", saltos, fuente, flags=re.S)
    return _sin_comentarios(fuente)


def apariciones_en_el_cliente(fuente: str, sufijo: str = ".tsx", buscar=_nombra_a_la_universidad) -> list[tuple[int, str]]:
    """Las líneas del cliente, sin comentarios, que nombran a la universidad."""
    return [
        (numero, linea.strip())
        for numero, linea in enumerate(_sin_comentarios_del_cliente(fuente, sufijo).splitlines(), start=1)
        if buscar(linea)
    ]


def _es_codigo_del_cliente(archivo: Path) -> bool:
    """Los `.ts`, `.tsx`, `.js`, `.jsx`, `.css` y `.html` de `frontend/src` que no son pruebas ni datos de prueba."""
    relativo = archivo.relative_to(CLIENTE)
    return (
        archivo.suffix in (".ts", ".tsx", ".js", ".jsx", ".css", ".html")
        and "__pruebas__" not in relativo.parts
        and relativo.parts[0] != "test"
        and ".test." not in archivo.name
    )


def archivos_del_cliente() -> list[Path]:
    """Todo el código del cliente que el guardián recorre: `src/`, `index.html`, `vite.config.js` y `vite/`."""
    archivos = [a for a in sorted(CLIENTE.rglob("*")) if a.is_file() and _es_codigo_del_cliente(a)]
    archivos += [FRONTEND / "index.html", FRONTEND / "vite.config.js"]
    archivos += sorted((FRONTEND / "vite").glob("*.js")) if (FRONTEND / "vite").is_dir() else []
    return archivos


# Archivos del cliente del estudiante que todavía nombran a la universidad: los rediseña D1-estudiante a la vez,
# y tocarlos aquí produciría conflictos. Se pasan al archivo de la institución en la segunda fase del cambio,
# cuando D1-estudiante entre en la rama base, y esta lista se vacía. Ruta relativa a `frontend/src`.
PENDIENTES_DE_LA_FASE_2: dict[str, str] = {
    "components/auth/AuthShell.tsx": "envoltura de las pantallas de entrada: nombre largo, sigla y escudo",
    "components/chat/SessionHeader.tsx": "importa el escudo (`UmbAvatar`)",
    "components/layout/StudentSidebarV3.tsx": "lateral del estudiante: el escudo y «UMB · Bienestar»",
    "components/ui/UmbAvatar.tsx": "el escudo del estudiante: rutas de las imágenes, texto alternativo y nombre",
    "constants/auth.ts": "dominio del correo del estudiante (registro, inicio de sesión, recuperación y portada)",
    "pages/Chat.tsx": "escudo junto a cada grupo de mensajes de Mabel",
    "pages/CheckIn.tsx": "escudo del check-in",
    "pages/ConsentRejected.tsx": "«institucionales de la UMB»",
    "pages/Home.tsx": "escudo y presentación de Mabel",
    "pages/Landing.tsx": "portada: nombre largo, eslogan y créditos",
    "pages/SessionDetail.tsx": "escudo del detalle de una conversación",
}


def _relativo_al_cliente(archivo: Path) -> str:
    try:
        return archivo.relative_to(CLIENTE).as_posix()
    except ValueError:
        return archivo.relative_to(FRONTEND).as_posix()


class TestElGuardian:
    def test_el_guardian_ve_lo_que_tiene_que_ver(self):
        """Que el vigilante cuente lo que debe: si dejara de ver una forma, las pruebas de abajo pasarían siempre."""
        # Servidor: una cadena de código, una f-string, una entidad HTML, un patrón.
        assert apariciones_en_el_servidor('x = "la UMB"\n')
        assert apariciones_en_el_servidor('x = "Universidad Manuela Beltrán"\n')
        assert apariciones_en_el_servidor('x = "Universidad Manuela Beltr&aacute;n"\n')
        assert apariciones_en_el_servidor('x = f"{a} de la UMB"\n')
        assert apariciones_en_el_servidor('p = r"(?:la\\s)?umb\\s"\n')
        assert apariciones_en_el_servidor('x = "academia.umb.edu.co"\n')
        assert apariciones_en_el_servidor('x = "UMB-2026-1187"\n')
        assert apariciones_en_el_servidor('x = "#A51916"\n', buscar=lambda t: bool(_COLOR.search(t)))
        # Cliente: JSX, atributos, literales, identificadores, rutas, CSS y HTML.
        assert apariciones_en_el_cliente("<p>Universidad Manuela Beltrán</p>\n")
        assert apariciones_en_el_cliente("<UmbAvatar size={32} />\n")
        assert apariciones_en_el_cliente("import UmbAvatar from '../ui/UmbAvatar'\n")
        assert apariciones_en_el_cliente('<input placeholder="admin@umb o uuid" />\n')
        assert apariciones_en_el_cliente("const src = '/brand/umb-shield.png'\n", ".ts")
        assert apariciones_en_el_cliente("const d = 'academia.umb.edu.co'\n", ".ts")
        assert apariciones_en_el_cliente("const esUmb = true\n", ".ts")
        assert apariciones_en_el_cliente('<link rel="icon" href="/brand/umb-shield.png" />\n', ".html")
        assert apariciones_en_el_cliente('<meta content="Universidad Manuela Beltrán" />\n', ".html")
        assert apariciones_en_el_cliente(".x::after { content: 'UMB'; }\n", ".css")
        assert apariciones_en_el_cliente("name: 'Mabel IA — Bienestar UMB',\n", ".js")
        assert apariciones_en_el_cliente("const a = 1 // fuera\nconst m = 'Manuela'\n", ".ts") == [(2, "const m = 'Manuela'")]

    def test_el_guardian_no_ve_lo_que_no_es(self):
        """Ni palabras que solo contienen «umb», ni lo que no llega a nadie: comentarios y docstrings."""
        # `number`, `umbral`, `columna`, `crumb`, `Humberto`, `cumbre`: contienen «umb» sin ser la sigla.
        for palabra in ("number", "numbers", "umbral", "Umbral", "UMBRAL", "columna", "crumb", "Humberto", "cumbre"):
            assert not apariciones_en_el_servidor(f'x = "{palabra}"\n'), palabra
            assert not apariciones_en_el_cliente(f"const x = '{palabra}'\n", ".ts"), palabra
        assert not apariciones_en_el_cliente("const numberOfUsers = 3\n", ".ts")
        assert not apariciones_en_el_cliente("const umbralDeRiesgo = 3\n", ".ts")
        # Un comentario y un docstring explican, no llegan a una pantalla (la regla de la prueba de los motores).
        assert not apariciones_en_el_servidor('def f():\n    """El rojo UMB."""\n# la UMB\n')
        assert not apariciones_en_el_servidor('"""La Universidad Manuela Beltrán."""\nx = 1\n')
        assert not apariciones_en_el_cliente("// el rojo UMB\n/* Manuela\n Beltrán */ const a = 1\n", ".ts")
        assert not apariciones_en_el_cliente("/* Universidad Manuela Beltrán */ .x { color: red; }\n", ".css")
        assert not apariciones_en_el_cliente("<!-- la UMB --><p>hola</p>\n", ".html")
        # Una expresión regular con acentos graves no se traga el comentario siguiente.
        assert not apariciones_en_el_cliente("t.replace(/`([^`]+)`/g, '$1')\n// la UMB\n", ".ts")

    def test_ninguna_institucion_fuera_del_archivo_en_el_servidor(self):
        recorridos, hallados = 0, []
        for archivo in sorted(APP.rglob("*.py")):
            if archivo.resolve() == ARCHIVO_DEL_SERVIDOR.resolve():
                continue
            recorridos += 1
            for linea, valor in apariciones_en_el_servidor(archivo.read_text(encoding="utf-8")):
                hallados.append(f"{archivo.relative_to(BACKEND)}:{linea}: {valor[:90]!r}")

        assert recorridos > 50, f"solo se recorrieron {recorridos} archivos de app/"
        assert not hallados, (
            "la universidad está escrita fuera de su archivo (`app/core/institucion.py`). Lo que necesite decir "
            "de ella, que lo componga con `INSTITUCION`:\n" + "\n".join(hallados)
        )

    def test_ninguna_institucion_fuera_del_archivo_en_el_cliente(self):
        archivos = archivos_del_cliente()
        hallados = []
        for archivo in archivos:
            if archivo.resolve() == ARCHIVO_DEL_CLIENTE.resolve():
                continue
            if _relativo_al_cliente(archivo) in PENDIENTES_DE_LA_FASE_2:
                continue
            for linea, texto in apariciones_en_el_cliente(archivo.read_text(encoding="utf-8"), archivo.suffix):
                hallados.append(f"{archivo.relative_to(RAIZ)}:{linea}: {texto[:100]}")

        assert len(archivos) > 100, f"solo se recorrieron {len(archivos)} archivos del cliente"
        assert not hallados, (
            "el cliente nombra a la universidad fuera de su archivo (`frontend/src/constants/institucion.ts`). "
            "Lo que necesite decir de ella, que lo componga con `INSTITUCION`:\n" + "\n".join(hallados)
        )

    def test_el_color_de_marca_no_se_escribe_fuera(self):
        """El tono de marca se declara una vez; `index.css` lo lleva en su CSS y otra prueba lo ata."""
        hallados = []
        for archivo in sorted(APP.rglob("*.py")):
            if archivo.resolve() == ARCHIVO_DEL_SERVIDOR.resolve():
                continue
            for linea, valor in apariciones_en_el_servidor(
                archivo.read_text(encoding="utf-8"), buscar=lambda t: bool(_COLOR.search(t))
            ):
                hallados.append(f"{archivo.relative_to(BACKEND)}:{linea}: {valor[:60]!r}")
        for archivo in archivos_del_cliente():
            if archivo.resolve() in (ARCHIVO_DEL_CLIENTE.resolve(), (CLIENTE / "index.css").resolve()):
                continue
            for linea, texto in apariciones_en_el_cliente(
                archivo.read_text(encoding="utf-8"), archivo.suffix, buscar=lambda t: bool(_COLOR.search(t))
            ):
                hallados.append(f"{archivo.relative_to(RAIZ)}:{linea}: {texto[:80]}")

        assert not hallados, "el tono de marca está escrito fuera del archivo de la institución:\n" + "\n".join(hallados)

    def test_los_pendientes_de_la_fase_2_son_del_estudiante_y_siguen_pendientes(self):
        """Cada pendiente existe, no es del panel y todavía nombra a la universidad (si no, se quita de la lista)."""
        for ruta, razon in PENDIENTES_DE_LA_FASE_2.items():
            archivo = CLIENTE / ruta
            assert archivo.is_file(), f"el pendiente {ruta} no existe: quítalo de la lista"
            assert "admin" not in ruta.lower(), f"{ruta} es del panel y el panel entra en la fase 1"
            assert razon.strip(), f"el pendiente {ruta} no dice por qué"
            assert apariciones_en_el_cliente(archivo.read_text(encoding="utf-8"), archivo.suffix), (
                f"{ruta} ya no nombra a la universidad: quítalo de PENDIENTES_DE_LA_FASE_2"
            )


# ---------------------------------------------------------------------
# 3. Los textos no cambian
# ---------------------------------------------------------------------

_CORREOS = sorted({k.split("/")[0] for k in json.loads((DATOS / "textos_de_hoy.json").read_text("utf-8")) if "/" in k})


class TestLosTextosNoCambian:
    """Con la institución de hoy, cada texto es el que el servidor producía antes del cambio.

    Los archivos de `tests/datos/` se capturaron del código anterior (los dos prompts en `.txt`, el resto en
    `textos_de_hoy.json`). Son datos de prueba: pueden decir «UMB».
    """

    def test_el_prompt_fijo_de_mabel_v1_es_el_de_hoy(self):
        from app.services.llm.prompts import MABEL_GEMMA4_SYSTEM_PROMPT

        esperado = (DATOS / "prompt_fijo_mabel_v1.txt").read_bytes()
        assert MABEL_GEMMA4_SYSTEM_PROMPT.encode("utf-8") == esperado, (
            "el prompt fijo de Mabel v1 cambió. El fine-tune se entrenó con el texto de la UMB (decisión 38): "
            "no se toca. Si cambiaste la institución a propósito, el modelo recibirá un prompt con el que no se "
            "entrenó; reentrénalo con el nuevo o declara otra ficha con su propio prompt, y regenera "
            "`tests/datos/prompt_fijo_mabel_v1.txt` (docs/COMO_ADAPTAR_A_OTRA_UNIVERSIDAD.md)."
        )

    def test_el_prompt_generico_es_el_de_hoy(self):
        from app.services.llm.prompts import MABEL_GENERICO_SYSTEM_PROMPT

        esperado = (DATOS / "prompt_generico.txt").read_bytes()
        assert MABEL_GENERICO_SYSTEM_PROMPT.encode("utf-8") == esperado, (
            "el prompt genérico cambió. Está medido con el banco de prompts: lo que se mide es lo que se despliega. "
            "Si cambiaste la institución a propósito, regenera `tests/datos/prompt_generico.txt`."
        )

    def test_la_frase_de_identidad_es_la_de_hoy(self):
        from app.services.llm.vigilancia import FRASE_DE_IDENTIDAD

        esperado = json.loads((DATOS / "textos_de_hoy.json").read_text("utf-8"))["frase_de_identidad"]
        assert FRASE_DE_IDENTIDAD == esperado == "Soy Mabel, la asistente de bienestar de la UMB. Cuéntame, ¿cómo estás hoy?"

    def test_el_sufijo_del_modo_voz_es_el_de_hoy(self):
        from app.services.chat_service import _voice_mode_system_suffix

        esperado = json.loads((DATOS / "textos_de_hoy.json").read_text("utf-8"))["sufijo_del_modo_voz"]
        assert _voice_mode_system_suffix() == esperado
        assert '"u eme b"' in esperado and 'no "20" ni "UMB"' in esperado

    @pytest.mark.parametrize("correo", _CORREOS)
    def test_los_correos_dicen_lo_de_hoy(self, correo):
        """Asunto y texto, iguales byte a byte (incluido el corte a 72 columnas del pie); el HTML, con las
        entidades resueltas: el texto es el mismo aunque `Beltr&aacute;n` se escriba ahora `Beltr&#225;n`."""
        esperados = json.loads((DATOS / "textos_de_hoy.json").read_text("utf-8"))
        actuales = textos_que_nombran_a_la_universidad()

        assert actuales[f"{correo}/asunto"] == esperados[f"{correo}/asunto"]
        assert actuales[f"{correo}/texto"] == esperados[f"{correo}/texto"]
        assert html.unescape(actuales[f"{correo}/html"]) == html.unescape(esperados[f"{correo}/html"])


# ---------------------------------------------------------------------
# 4. Otra institución cambia todos los textos
# ---------------------------------------------------------------------

_OTRA = {
    "nombre_corto": "UNAL",
    "nombre_corto_hablado": "u ene a ele",
    "nombre_largo": "Universidad Nacional de Colombia",
    "articulo": "la",
    "oficina_de_bienestar": "Bienestar UNAL",
    "dominios_de_correo": ("unal.edu.co",),
    "color_de_marca": "#123456",
    "lineas_de_respaldo": (("Línea 192 — Apoyo en salud mental", "192"),),
}


def _correr_con_otra_institucion() -> dict:
    """Un proceso aparte donde `INSTITUCION` es otra antes de importar el resto de la aplicación."""
    guion = textwrap.dedent(
        f"""
        import json
        from dataclasses import replace

        import app.core.institucion as institucion

        otra = {_OTRA!r}
        institucion.INSTITUCION = replace(
            institucion.INSTITUCION,
            **{{**otra, "lineas_de_respaldo": tuple(institucion.LineaDeCrisis(*l) for l in otra["lineas_de_respaldo"])}},
        )

        from app.core.config import Settings
        from app.services import chat_service, derivacion, email_templates
        from app.services.llm import vigilancia
        from tests.datos.textos_de_la_institucion import textos_que_nombran_a_la_universidad

        def corta(texto):
            salida = vigilancia._Salida()
            salida.recibir(texto)
            return salida.buscar_identidad(final=True) is not None

        print(json.dumps({{
            "textos": textos_que_nombran_a_la_universidad(),
            "dominio_por_defecto": Settings(_env_file=None).INSTITUTIONAL_EMAIL_DOMAINS,
            "rojo_de_los_correos": email_templates.ROJO,
            "respaldo": chat_service._LINEAS_DE_CRISIS_POR_DEFECTO,
            "pide_un_recurso_de_la_nueva": derivacion.es_pregunta_informativa("¿Cuál es el teléfono de la UNAL?", []),
            "pide_un_recurso_de_la_vieja": derivacion.es_pregunta_informativa("¿Cuál es el teléfono de la UMB?", []),
            "identidad_de_la_nueva": corta("Fui adaptada por el equipo de la UNAL a partir de Gemma 4."),
            "identidad_de_la_vieja": corta("Fui adaptada por el equipo de la UMB a partir de Gemma 4."),
        }}))
        """
    )
    entorno = dict(os.environ)
    entorno.pop("INSTITUTIONAL_EMAIL_DOMAINS", None)
    resultado = subprocess.run(
        [sys.executable, "-c", guion], cwd=BACKEND, env=entorno, capture_output=True, text=True, timeout=120
    )
    assert resultado.returncode == 0, resultado.stderr[-3000:]
    return json.loads(resultado.stdout.strip().splitlines()[-1])


class TestUnaInstitucionDistinta:
    @pytest.fixture(scope="class")
    def salida(self):
        return _correr_con_otra_institucion()

    def test_todo_lo_que_nombra_a_la_universidad_lee_el_archivo(self, salida):
        textos = salida["textos"]
        con_la_vieja = {nombre: texto for nombre, texto in textos.items() if _nombra_a_la_universidad(texto)}
        assert not con_la_vieja, (
            "estos textos siguen nombrando a la UMB con otra institución: no leen `INSTITUCION`:\n"
            + "\n".join(f"- {nombre}" for nombre in sorted(con_la_vieja))
        )

        # Y los que la nombraban nombran a la otra.
        for fijo in ("prompt_fijo_mabel_v1", "prompt_generico"):
            assert "de la UNAL" in textos[fijo], fijo
            assert "Bienestar UNAL" in textos[fijo], fijo
        assert "Soy Mabel, la asistente de bienestar de la UNAL." in textos["frase_de_identidad"]
        assert '"u ene a ele"' in textos["sufijo_del_modo_voz"] and 'no "20" ni "UNAL"' in textos["sufijo_del_modo_voz"]
        for correo in _CORREOS:
            assert "Universidad Nacional de Colombia" in textos[f"{correo}/texto"], correo
            assert "Universidad Nacional de Colombia" in html.unescape(textos[f"{correo}/html"]), correo
        assert "de la Universidad Nacional de Colombia actualizó el correo" in textos["cambio_de_correo_al_nuevo/texto"]

    def test_los_valores_que_no_son_texto_tambien_leen_el_archivo(self, salida):
        assert salida["dominio_por_defecto"] == "unal.edu.co"
        assert salida["rojo_de_los_correos"] == "#123456"
        assert salida["respaldo"] == [{"name": "Línea 192 — Apoyo en salud mental", "number": "192"}]

    def test_la_segunda_capa_y_el_filtro_de_identidad_leen_la_sigla_del_archivo(self, salida):
        assert salida["pide_un_recurso_de_la_nueva"], "preguntar por el teléfono de la UNAL no es pedir un recurso"
        assert not salida["pide_un_recurso_de_la_vieja"], "la segunda capa sigue reconociendo la sigla de la UMB"
        assert salida["identidad_de_la_nueva"], "el filtro de identidad no corta «adaptada por el equipo de la UNAL»"
        assert not salida["identidad_de_la_vieja"], "el filtro de identidad sigue leyendo la sigla de la UMB"

    def test_con_la_institucion_de_hoy_se_comportan_como_siempre(self):
        from app.services import derivacion
        from app.services.llm import vigilancia

        assert derivacion.es_pregunta_informativa("¿Cuál es el teléfono de la UMB?", [])

        salida = vigilancia._Salida()
        salida.recibir("Fui adaptada por el equipo de la UMB a partir de Gemma 4.")
        assert salida.buscar_identidad(final=True) is not None


# ---------------------------------------------------------------------
# 5. Los dominios del correo
# ---------------------------------------------------------------------


class TestLosDominios:
    def test_el_valor_por_defecto_sale_de_la_institucion(self, monkeypatch):
        monkeypatch.delenv("INSTITUTIONAL_EMAIL_DOMAINS", raising=False)
        sin_entorno = Settings(_env_file=None)

        assert sin_entorno.INSTITUTIONAL_EMAIL_DOMAINS == ",".join(INSTITUCION.dominios_de_correo)
        assert sin_entorno.institutional_email_domains_list == list(INSTITUCION.dominios_de_correo)

    def test_la_variable_de_entorno_manda(self, monkeypatch):
        monkeypatch.setenv("INSTITUTIONAL_EMAIL_DOMAINS", "otra.edu.co, Mas.edu.co")
        con_entorno = Settings(_env_file=None)

        assert con_entorno.institutional_email_domains_list == ["otra.edu.co", "mas.edu.co"]

    async def test_el_endpoint_enseña_los_dominios_que_acepta_el_servidor(self, monkeypatch):
        monkeypatch.setattr(settings, "INSTITUTIONAL_EMAIL_DOMAINS", "a.edu.co, B.edu.co")
        transporte = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transporte, base_url="http://prueba") as cliente:
            respuesta = await cliente.get("/api/v1/system-config/institution")

        assert respuesta.status_code == 200
        assert respuesta.json() == {"email_domains": ["a.edu.co", "b.edu.co"]}, (
            "el endpoint tiene que enseñar lo que `Settings` acepta (la variable de entorno puede cambiarlo), "
            "no lo que dice el archivo"
        )

    async def test_el_endpoint_es_publico(self):
        """La pantalla de registro lo pide antes de entrar: ni cabecera de autorización ni cookie."""
        transporte = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transporte, base_url="http://prueba") as cliente:
            respuesta = await cliente.get("/api/v1/system-config/institution")

        assert respuesta.status_code == 200, respuesta.text
        assert respuesta.json() == {"email_domains": list(INSTITUCION.dominios_de_correo)}


# ---------------------------------------------------------------------
# 6. La semilla de las líneas de crisis (DEF-25) y el respaldo
# ---------------------------------------------------------------------


def _cargar_migracion(nombre: str):
    especificacion = importlib.util.spec_from_file_location(f"migracion_{nombre}", MIGRACIONES / f"{nombre}.py")
    assert especificacion and especificacion.loader
    modulo = importlib.util.module_from_spec(especificacion)
    especificacion.loader.exec_module(modulo)
    return modulo


class TestLaSemilla:
    @pytest.fixture(scope="class")
    def migracion(self):
        return _cargar_migracion("017_lineas_de_la_semilla")

    @pytest.fixture(scope="class")
    def original(self):
        return _cargar_migracion("a1b2c3d4e5f6_seed_system_config_operational_keys")

    def test_cuelga_de_la_016_y_el_historial_tiene_una_sola_cabeza(self, migracion):
        from alembic.config import Config
        from alembic.script import ScriptDirectory

        config = Config()
        config.set_main_option("script_location", str(BACKEND / "alembic"))
        directorio = ScriptDirectory.from_config(config)

        assert migracion.revision == "017_lineas_de_la_semilla"
        assert migracion.down_revision == "016_retiro_del_estudio"
        assert len(directorio.get_heads()) == 1

    def test_la_semilla_que_busca_es_la_que_sembro_la_original(self, migracion, original):
        """La condición de la 017 es la fila tal como la dejó `a1b2c3d4e5f6`: ni una coma de más."""
        fila = next(f for f in original.SEED_DATA if f["key"] == "sos_hotline_numbers")

        assert migracion.SEMILLA_ORIGINAL == json.loads(fila["value"])
        assert migracion.DESCRIPCION_ORIGINAL == fila["description"]

    def test_las_lineas_de_la_semilla_son_las_nacionales_con_sus_rotulos(self, migracion):
        corregida = migracion.SEMILLA_CORREGIDA

        assert [linea["number"] for linea in corregida] == ["106", "123", "155"]
        assert [linea["name"] for linea in corregida] == [
            "Línea 106 — Apoyo psicológico",
            "Línea 123 — Emergencias",
            "Línea 155 — Mujeres víctimas de violencia",
        ]
        validate_sos_hotline_numbers(corregida)  # la misma regla que el panel al guardar
        texto = json.dumps(corregida, ensure_ascii=False)
        assert "ICBF" not in texto and "POR_DEFINIR" not in texto and "Linea" not in texto
        assert "Línea" in migracion.DESCRIPCION_CORREGIDA or "Líneas" in migracion.DESCRIPCION_CORREGIDA

    def test_nombra_las_tres_lineas_que_nombra_el_prompt_fijo(self, migracion):
        nombradas = set(re.findall(r"Línea (\d{3})", (DATOS / "prompt_fijo_mabel_v1.txt").read_text("utf-8")))
        sembradas = {linea["number"] for linea in migracion.SEMILLA_CORREGIDA}

        assert nombradas and nombradas <= sembradas, f"el prompt fijo nombra {nombradas} y la semilla trae {sembradas}"

    def test_solo_cambia_una_fila_y_solo_si_sigue_siendo_la_semilla(self, migracion):
        sentencia, parametros = migracion.cambio(
            de=migracion.SEMILLA_ORIGINAL, a=migracion.SEMILLA_CORREGIDA, descripcion=migracion.DESCRIPCION_CORREGIDA
        )
        sql = " ".join(str(sentencia).split())

        assert sql.startswith("UPDATE system_config SET")
        assert "WHERE key = 'sos_hotline_numbers' AND value = CAST(:de AS jsonb)" in sql
        assert json.loads(parametros["de"]) == migracion.SEMILLA_ORIGINAL
        assert json.loads(parametros["a"]) == migracion.SEMILLA_CORREGIDA


class TestLasLineasDeRespaldo:
    def test_el_chat_toma_su_respaldo_de_la_institucion(self):
        from app.services.chat_service import _LINEAS_DE_CRISIS_POR_DEFECTO, _lineas_reconocidas

        assert _LINEAS_DE_CRISIS_POR_DEFECTO == [
            {"name": linea.nombre, "number": linea.numero} for linea in INSTITUCION.lineas_de_respaldo
        ]
        assert [linea["number"] for linea in _LINEAS_DE_CRISIS_POR_DEFECTO] == ["106", "123", "155"]
        assert _lineas_reconocidas([]) == _LINEAS_DE_CRISIS_POR_DEFECTO

    def test_la_guarda_de_numeros_sigue_dejando_pasar_la_106_la_123_y_la_155(self):
        """Decisión 68: las configuradas más las tres del prompt fijo, aunque el panel no las tenga."""
        from app.services.chat_service import _lineas_reconocidas

        configuradas = [{"name": "Bienestar UMB", "number": "6015460600"}]
        reconocidas = {linea["number"] for linea in _lineas_reconocidas(configuradas)}

        assert reconocidas == {"6015460600", "106", "123", "155"}

    def test_el_respaldo_no_es_una_lista_que_el_chat_pueda_estropear(self):
        """El chat guarda copias: cambiar una no cambia la declaración de la institución."""
        from app.services.chat_service import _LINEAS_DE_CRISIS_POR_DEFECTO

        _LINEAS_DE_CRISIS_POR_DEFECTO[0]["name"] = "tocada"
        try:
            assert INSTITUCION.lineas_de_respaldo[0].nombre == "Línea 106 — Apoyo psicológico"
        finally:
            _LINEAS_DE_CRISIS_POR_DEFECTO[0]["name"] = INSTITUCION.lineas_de_respaldo[0].nombre


def test_la_institucion_es_una_instancia_de_la_clase_declarada():
    assert isinstance(INSTITUCION, Institucion)
