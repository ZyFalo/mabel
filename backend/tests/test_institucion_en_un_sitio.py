"""El guardián: la universidad no se escribe fuera de su archivo (cambio `institucion-en-un-sitio`, 2026-10-18).

Qué protege. El PO quiere «una plataforma de salud ... de (por el momento) la Universidad Manuela Beltrán, pero
que sea fácilmente adaptable y ajustable a cualquier universidad en el futuro» (adicional 1 del plan de cierre).
Hasta este cambio la universidad estaba escrita a mano en 15 cadenas de seis archivos del servidor y en 33 líneas
de doce archivos del cliente. Ahora la declara `app/core/institucion.py` (y `frontend/src/constants/institucion.ts`
en el cliente) y esta prueba falla si «UMB», «Manuela» o «Beltrán» vuelven a aparecer fuera de ellos, en
`backend/app`, `frontend/src`, `frontend/index.html`, `frontend/vite.config.js` y `frontend/vite/`.

Lo que NO cuenta, y por qué: los comentarios y los docstrings no los lee nadie que use la aplicación ni deciden
nada (es la regla de la prueba de los motores). Las pruebas y sus datos tampoco: una prueba de correo tiene que
escribir un correo de la universidad. No hay más excepciones: la lista de pendientes de la segunda fase
(`PENDIENTES_DE_LA_FASE_2`) quedó vacía el 2026-11-02 y `test_no_quedan_excepciones_en_el_cliente` exige que siga así.

Lleva su contraprueba: `test_el_guardian_ve_lo_que_tiene_que_ver` y `test_el_guardian_no_ve_lo_que_no_es` fijan lo
que el vigilante reconoce y lo que no. Sin ellas, un vigilante que dejara de ver pasaría siempre.

Lo que el guardián no puede probar —que los usos LEAN el archivo— lo prueba `test_la_institucion_del_servidor.py`
en un proceso aparte, y el cliente se ata al servidor en `constants/__pruebas__/institucion.test.ts`.
"""

from __future__ import annotations

from tests.vigilante_de_la_institucion import (
    _COLOR,
    APP,
    ARCHIVO_DEL_CLIENTE,
    ARCHIVO_DEL_SERVIDOR,
    BACKEND,
    CLIENTE,
    PENDIENTES_DE_LA_FASE_2,
    RAIZ,
    _relativo_al_cliente,
    apariciones_en_el_cliente,
    apariciones_en_el_servidor,
    archivos_del_cliente,
)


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
        assert apariciones_en_el_cliente("const a = 1 // fuera\nconst m = 'Manuela'\n", ".ts") == [
            (2, "const m = 'Manuela'")
        ]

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

        assert not hallados, "el tono de marca está escrito fuera del archivo de la institución:\n" + "\n".join(
            hallados
        )

    def test_no_quedan_excepciones_en_el_cliente(self):
        """La segunda fase pasó los once archivos del estudiante al archivo de la institución: la lista está vacía.

        Mientras duró el rediseño del estudiante (D1-estudiante) hubo once archivos declarados pendientes, cada uno con
        su razón. Ya no hay ninguno, y esta prueba exige que siga así: una excepción nueva significa que la universidad
        vuelve a escribirse fuera de su archivo, y eso se decide en `design.md`, no se añade a una lista.
        """
        assert PENDIENTES_DE_LA_FASE_2 == {}, (
            "el cliente vuelve a tener excepciones al guardián: "
            + ", ".join(sorted(PENDIENTES_DE_LA_FASE_2))
            + ". Pasa lo que nombran a `INSTITUCION` (`frontend/src/constants/institucion.ts`) en vez de exceptuarlos."
        )
