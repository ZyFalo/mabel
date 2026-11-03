"""La institución del servidor: su archivo, sus usos y que todo lo que la nombra la lee (`institucion-en-un-sitio`).

- el archivo describe la institución de hoy, y una declaración mala impide arrancar;
- los textos que reciben el modelo y las personas no cambian (decisión 38: el prompt fijo de Mabel v1 es el
  mismo, byte a byte);
- sustituir la institución cambia TODOS los textos que la nombraban, en un proceso aparte;
- el respaldo de las líneas de crisis sale de la institución y la guarda de números no cambia (decisión 68).

Sin red ni base de datos.
"""

from __future__ import annotations

import html
import json
import os
import subprocess
import sys
import textwrap
from dataclasses import replace

import pytest

from app.core.institucion import INSTITUCION, Institucion, LineaDeCrisis
from tests.datos.textos_de_la_institucion import textos_que_nombran_a_la_universidad
from tests.vigilante_de_la_institucion import BACKEND, DATOS, _nombra_a_la_universidad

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
        assert INSTITUCION.de_la_corta == "de la UMB"
        assert INSTITUCION.de_la_larga == "de la Universidad Manuela Beltrán"
        assert INSTITUCION.nombre_corto_plegado == "umb"

        con_el = replace(
            INSTITUCION, articulo="el", nombre_corto="ITM", nombre_largo="Instituto Tecnológico Metropolitano"
        )
        assert con_el.de_la_corta == "del ITM", "«de» + «el» es «del», nunca «de el»"
        assert con_el.de_la_larga == "del Instituto Tecnológico Metropolitano"

        con_tilde = replace(INSTITUCION, nombre_corto="ÚÑAL")
        assert con_tilde.nombre_corto_plegado == "unal", "el plegado quita tildes y pasa a minúsculas, como el filtro"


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
            "`tests/datos/prompt_fijo_mabel_v1.txt` con `python -m scripts.regenerar_textos_de_la_institucion` "
            "(docs/COMO_ADAPTAR_A_OTRA_UNIVERSIDAD.md §6)."
        )

    def test_el_prompt_generico_es_el_de_hoy(self):
        from app.services.llm.prompts import MABEL_GENERICO_SYSTEM_PROMPT

        esperado = (DATOS / "prompt_generico.txt").read_bytes()
        assert MABEL_GENERICO_SYSTEM_PROMPT.encode("utf-8") == esperado, (
            "el prompt genérico cambió. Está medido con el banco de prompts: lo que se mide es lo que se despliega. "
            "Si cambiaste la institución a propósito, regenera `tests/datos/prompt_generico.txt` con "
            "`python -m scripts.regenerar_textos_de_la_institucion`."
        )

    def test_la_frase_de_identidad_es_la_de_hoy(self):
        from app.services.llm.vigilancia import FRASE_DE_IDENTIDAD

        esperado = json.loads((DATOS / "textos_de_hoy.json").read_text("utf-8"))["frase_de_identidad"]
        assert (
            FRASE_DE_IDENTIDAD
            == esperado
            == "Soy Mabel, la asistente de bienestar de la UMB. Cuéntame, ¿cómo estás hoy?"
        )

    def test_el_sufijo_del_modo_voz_es_el_de_hoy(self):
        from app.services.chat.entrada_del_modelo import _voice_mode_system_suffix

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
        lineas = tuple(institucion.LineaDeCrisis(*l) for l in otra["lineas_de_respaldo"])
        institucion.INSTITUCION = replace(institucion.INSTITUCION, **{{**otra, "lineas_de_respaldo": lineas}})

        from app.core.config import Settings
        from app.services import derivacion, email_templates
        from app.services.chat.lineas_de_crisis import _LINEAS_DE_CRISIS_POR_DEFECTO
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
            "respaldo": _LINEAS_DE_CRISIS_POR_DEFECTO,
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


@pytest.fixture(scope="module")
def salida():
    return _correr_con_otra_institucion()


def _en_una_linea(texto: str) -> str:
    """El texto plano de un correo se corta a 72 columnas: con un nombre más largo, en otro sitio."""
    return " ".join(texto.split())


class TestUnaInstitucionDistinta:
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
            assert "Universidad Nacional de Colombia" in _en_una_linea(textos[f"{correo}/texto"]), correo
            assert "Universidad Nacional de Colombia" in html.unescape(textos[f"{correo}/html"]), correo
        assert "de la Universidad Nacional de Colombia actualizó el correo" in _en_una_linea(
            textos["cambio_de_correo_al_nuevo/texto"]
        )

    def test_los_valores_que_no_son_texto_tambien_leen_el_archivo(self, salida):
        assert salida["dominio_por_defecto"] == "unal.edu.co"
        assert salida["rojo_de_los_correos"] == "#123456"
        assert salida["respaldo"] == [{"name": "Línea 192 — Apoyo en salud mental", "number": "192"}]

    def test_la_segunda_capa_y_el_filtro_de_identidad_leen_la_sigla_del_archivo(self, salida):
        assert salida["pide_un_recurso_de_la_nueva"], "preguntar por el teléfono de la UNAL no es pedir un recurso"
        assert not salida["pide_un_recurso_de_la_vieja"], "la segunda capa sigue reconociendo la sigla de la UMB"
        assert salida["identidad_de_la_nueva"], "el filtro de identidad no corta «adaptada por el equipo de la UNAL»"
        assert not salida["identidad_de_la_vieja"], "el filtro de identidad sigue leyendo la sigla de la UMB"

    def test_con_articulo_el_tambien_leen_la_contraccion(self):
        """«del ITM» y «en el ITM»: con la primera institución en masculino se perdían en silencio."""
        guion = textwrap.dedent(
            """
            import json
            from dataclasses import replace

            import app.core.institucion as institucion

            institucion.INSTITUCION = replace(
                institucion.INSTITUCION,
                nombre_corto="ITM",
                articulo="el",
                nombre_largo="Instituto Tecnológico Metropolitano",
            )

            from app.services import derivacion
            from app.services.llm import vigilancia

            def corta(texto):
                salida = vigilancia._Salida()
                salida.recibir(texto)
                return salida.buscar_identidad(final=True) is not None

            print(json.dumps({
                "identidad": {
                    t: corta(t)
                    for t in (
                        "Fui adaptada por el equipo del ITM a partir de Gemma 4.",
                        "Fui adaptada por el ITM a partir de Gemma 4.",
                    )
                },
                "pregunta": {
                    t: derivacion.es_pregunta_informativa(t, [])
                    for t in (
                        "¿Cuál es el teléfono del ITM?",
                        "¿Cuál es el número de el ITM?",
                        "¿Hay algún psicólogo del ITM?",
                        "¿Hay alguna psicóloga en el ITM?",
                    )
                },
            }))
            """
        )
        entorno = dict(os.environ)
        entorno.pop("INSTITUTIONAL_EMAIL_DOMAINS", None)
        resultado = subprocess.run(
            [sys.executable, "-c", guion], cwd=BACKEND, env=entorno, capture_output=True, text=True, timeout=120
        )
        assert resultado.returncode == 0, resultado.stderr[-3000:]
        salida = json.loads(resultado.stdout.strip().splitlines()[-1])
        sin_cortar = [t for t, cortado in salida["identidad"].items() if not cortado]
        assert not sin_cortar, f"el filtro de identidad no corta: {sin_cortar}"
        sin_exencion = [t for t, exenta in salida["pregunta"].items() if not exenta]
        assert not sin_exencion, f"no cuentan como pregunta informativa: {sin_exencion}"

    def test_con_la_institucion_de_hoy_se_comportan_como_siempre(self):
        from app.services import derivacion
        from app.services.llm import vigilancia

        assert derivacion.es_pregunta_informativa("¿Cuál es el teléfono de la UMB?", [])

        salida = vigilancia._Salida()
        salida.recibir("Fui adaptada por el equipo de la UMB a partir de Gemma 4.")
        assert salida.buscar_identidad(final=True) is not None


class TestLasLineasDeRespaldo:
    def test_el_chat_toma_su_respaldo_de_la_institucion(self):
        from app.services.chat.lineas_de_crisis import _LINEAS_DE_CRISIS_POR_DEFECTO, _lineas_reconocidas

        assert _LINEAS_DE_CRISIS_POR_DEFECTO == [
            {"name": linea.nombre, "number": linea.numero} for linea in INSTITUCION.lineas_de_respaldo
        ]
        assert [linea["number"] for linea in _LINEAS_DE_CRISIS_POR_DEFECTO] == ["106", "123", "155"]
        assert _lineas_reconocidas([]) == _LINEAS_DE_CRISIS_POR_DEFECTO

    def test_la_guarda_de_numeros_sigue_dejando_pasar_la_106_la_123_y_la_155(self):
        """Decisión 68: las configuradas más las tres del prompt fijo, aunque el panel no las tenga."""
        from app.services.chat.lineas_de_crisis import _lineas_reconocidas

        configuradas = [{"name": "Bienestar UMB", "number": "6015460600"}]
        reconocidas = {linea["number"] for linea in _lineas_reconocidas(configuradas)}

        assert reconocidas == {"6015460600", "106", "123", "155"}

    def test_el_respaldo_no_es_una_lista_que_el_chat_pueda_estropear(self):
        """El chat guarda copias: cambiar una no cambia la declaración de la institución."""
        from app.services.chat.lineas_de_crisis import _LINEAS_DE_CRISIS_POR_DEFECTO

        _LINEAS_DE_CRISIS_POR_DEFECTO[0]["name"] = "tocada"
        try:
            assert INSTITUCION.lineas_de_respaldo[0].nombre == "Línea 106 — Apoyo psicológico"
        finally:
            _LINEAS_DE_CRISIS_POR_DEFECTO[0]["name"] = INSTITUCION.lineas_de_respaldo[0].nombre


def test_la_institucion_es_una_instancia_de_la_clase_declarada():
    assert isinstance(INSTITUCION, Institucion)
