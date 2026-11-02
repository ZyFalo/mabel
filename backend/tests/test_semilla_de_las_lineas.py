"""La semilla de las líneas de crisis (DEF-25, cambio `institucion-en-un-sitio`, D10).

La migración 018 corrige la semilla de `sos_hotline_numbers` solo donde nadie la tocó. Aquí se lee su forma y
sus valores sin ejecutarla; su ejecución, contra PostgreSQL, en
`tests/postgres/test_semilla_de_lineas_en_postgres.py`.
"""

from __future__ import annotations

import importlib.util
import json
import re

import pytest

from app.services.admin.config_service import validate_sos_hotline_numbers
from tests.vigilante_de_la_institucion import BACKEND, DATOS, MIGRACIONES


def _cargar_migracion(nombre: str):
    especificacion = importlib.util.spec_from_file_location(f"migracion_{nombre}", MIGRACIONES / f"{nombre}.py")
    assert especificacion and especificacion.loader
    modulo = importlib.util.module_from_spec(especificacion)
    especificacion.loader.exec_module(modulo)
    return modulo


@pytest.fixture(scope="module")
def migracion():
    return _cargar_migracion("018_lineas_de_la_semilla")


@pytest.fixture(scope="module")
def original():
    return _cargar_migracion("a1b2c3d4e5f6_seed_system_config_operational_keys")


class TestLaSemilla:
    def test_cuelga_de_la_016_y_el_historial_tiene_una_sola_cabeza(self, migracion):
        from alembic.config import Config
        from alembic.script import ScriptDirectory

        config = Config()
        config.set_main_option("script_location", str(BACKEND / "alembic"))
        directorio = ScriptDirectory.from_config(config)

        assert migracion.revision == "018_lineas_de_la_semilla"
        assert migracion.down_revision == "017_preferencias_retiradas"
        assert len(directorio.get_heads()) == 1

    def test_la_semilla_que_busca_es_la_que_sembro_la_original(self, migracion, original):
        """La condición de la 018 es la fila tal como la dejó `a1b2c3d4e5f6`: ni una coma de más."""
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
