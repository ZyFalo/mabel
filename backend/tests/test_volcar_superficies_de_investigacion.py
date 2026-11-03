"""El volcado de las superficies de investigación solo corre contra una base que dice ser desechable (hallazgo 6).

Qué protege. El guion crea y borra bases en el servidor de `PRUEBAS_POSTGRES_URL`, y para fiarse
de que es uno de desarrollo exigía que el nombre de la base de la URL contuviera «prueba» o «test»
como subcadena. Pasaba `mabel_latest` («la última»), `mabel_contest` o `attestation`. Ahora el
nombre tiene que EMPEZAR o ACABAR por una marca explícita (`prueba_`, `test_`, `_prueba`, `_test`,
y sus plurales). Además el guion importa la siembra de `tests/postgres/`, que no viaja en la
imagen: sin esa carpeta falla diciéndolo, en vez de con un `ModuleNotFoundError` sin contexto.

El guion es una herramienta de desarrollo (queda fuera de la imagen por la lista de permitidos del
`.dockerignore`, `tests/test_despliegue.py`); estas pruebas solo ejercitan su guarda.
"""

from __future__ import annotations

import importlib
import sys

import pytest

from scripts import volcar_superficies_de_investigacion as guion

SERVIDOR = "postgresql+asyncpg://localhost:5432/"


@pytest.mark.parametrize(
    "nombre",
    [
        "prueba",
        "test",
        "prueba_volcado_1a2b3c",
        "pruebas_mabel",
        "test_mabel",
        "tests_mabel",
        "mabel_prueba",
        "mabel_pruebas",
        "mabel_flujo_pruebas",
        "mabel_test",
        "mabel_tests",
    ],
)
def test_una_base_con_marca_explicita_se_acepta(monkeypatch, nombre):
    monkeypatch.setenv("PRUEBAS_POSTGRES_URL", SERVIDOR + nombre)

    assert guion._url_comprobada().endswith("/" + nombre)


@pytest.mark.parametrize(
    "nombre",
    [
        "mabel_latest",
        "mabel_contest",
        "attestation",
        "latest",
        "mabel",
        "mabel_dev",
        "railway",
        "mabel_pruebas_prod",
        "test2",
        "contest_mabel",
        "mabelprueba",
    ],
)
def test_una_base_que_solo_contiene_la_palabra_se_rechaza(monkeypatch, nombre):
    monkeypatch.setenv("PRUEBAS_POSTGRES_URL", SERVIDOR + nombre)

    with pytest.raises(SystemExit) as salida:
        guion._url_comprobada()

    assert "no parece desechable" in str(salida.value)
    assert nombre in str(salida.value)


def test_un_servidor_ajeno_se_rechaza_aunque_la_base_se_llame_test(monkeypatch):
    monkeypatch.setenv("PRUEBAS_POSTGRES_URL", "postgresql+asyncpg://db.ejemplo.com:5432/prueba_mabel")

    with pytest.raises(SystemExit) as salida:
        guion._url_comprobada()

    assert "no es local" in str(salida.value)


def test_sin_la_variable_dice_que_falta(monkeypatch):
    monkeypatch.delenv("PRUEBAS_POSTGRES_URL", raising=False)

    with pytest.raises(SystemExit) as salida:
        guion._url_comprobada()

    assert "PRUEBAS_POSTGRES_URL" in str(salida.value)


def test_sin_la_carpeta_de_pruebas_falla_diciendo_por_que(monkeypatch):
    """La imagen no lleva `tests/`: el guion lo dice en vez de reventar con un `ModuleNotFoundError`."""
    monkeypatch.delitem(sys.modules, "scripts.volcar_superficies_de_investigacion", raising=False)
    monkeypatch.setitem(sys.modules, "tests.postgres.siembra_de_investigacion", None)

    with pytest.raises(SystemExit) as salida:
        importlib.import_module("scripts.volcar_superficies_de_investigacion")

    mensaje = str(salida.value)
    assert "tests/" in mensaje and "repositorio" in mensaje, mensaje
