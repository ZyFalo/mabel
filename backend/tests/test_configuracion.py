"""La configuración no declara nada inerte, y retirar una variable no rompe el arranque.

Qué protege (cambio `limpieza-previa`, hallazgo Muerto-1). `LLM_FLAVOR`
estuvo meses declarada en `Settings`, documentada como crítica en producción
—`docs/DEPLOY_RUNBOOK.md` mandaba ponerla a `mabel_gemma4`— y sin que nada
la leyera: el prompt lo decide el proveedor activo desde el 2026-05-25. Una
variable que nada lee es peor que código muerto, porque quien opera
producción la ajusta creyendo que hace algo.

Las cuatro pruebas se apoyan en cómo carga `pydantic-settings` (2.15 en
`requirements.lock`), comprobado con su documentación y en este entorno:

- Una clave del **archivo** `.env` que `Settings` no declara hace fallar la
  construcción con `extra_forbidden`, porque `extra='forbid'` es el valor por
  defecto y `model_config` no lo cambia. Por eso la plantilla no puede traer
  una variable retirada: quien la copie no arrancaría.
- Una variable del **entorno del proceso** que `Settings` no declara se
  ignora. Por eso retirar una variable no rompe producción, donde Railway las
  pasa por el entorno y puede conservar la vieja.
"""

from __future__ import annotations

import ast
import re
from pathlib import Path

import pytest
from dotenv import dotenv_values
from pydantic import ValidationError

from app.core.config import Settings, settings
from app.services.llm.openai_adapter import OpenAICompatAdapter

BACKEND = Path(__file__).resolve().parents[1]
CONFIG = BACKEND / "app" / "core" / "config.py"
PLANTILLA = BACKEND.parent / ".env.example"

# Dónde cuenta una lectura. Las pruebas no: que una prueba lea un campo no
# lo convierte en configuración viva.
CARPETAS_QUE_LEEN = ("app", "scripts", "alembic")

URL_DE_PRUEBA = "postgresql+asyncpg://prueba@localhost:5432/prueba"


def _nombres_leidos(arbol: ast.AST) -> set[str]:
    """Atributos que el código lee (`settings.X`, `self.X`), los que pide por nombre con
    `getattr` y los que una ficha de motor declara con `DelEntorno("X")`.

    Solo cuenta la lectura (`ast.Load`): asignar `settings.X = …` no es leer.
    Una cadena suelta tampoco: `{"LLM_FLAVOR": "mabel_gemma4"}` en el entorno
    que un guion le da a otro proceso no hace que nada la lea. `DelEntorno("X")`
    sí: la ficha lee `X` cada vez que se usa (`app/services/llm/motores.py`,
    cambio `motores-declarados`).
    """
    nombres: set[str] = set()
    for nodo in ast.walk(arbol):
        if isinstance(nodo, ast.Attribute) and isinstance(nodo.ctx, ast.Load):
            nombres.add(nodo.attr)
        elif (
            isinstance(nodo, ast.Call)
            and isinstance(nodo.func, ast.Name)
            and nodo.func.id == "getattr"
            and len(nodo.args) >= 2
            and isinstance(nodo.args[1], ast.Constant)
            and isinstance(nodo.args[1].value, str)
        ):
            nombres.add(nodo.args[1].value)
        elif (
            isinstance(nodo, ast.Call)
            and isinstance(nodo.func, ast.Name)
            and nodo.func.id == "DelEntorno"
            and nodo.args
            and isinstance(nodo.args[0], ast.Constant)
            and isinstance(nodo.args[0].value, str)
        ):
            nombres.add(nodo.args[0].value)
    return nombres


def _propiedades_de_settings() -> dict[str, set[str]]:
    """Cada `@property` de `Settings` con los atributos de `self` que lee."""
    arbol = ast.parse(CONFIG.read_text(encoding="utf-8"))
    clase = next(n for n in arbol.body if isinstance(n, ast.ClassDef) and n.name == "Settings")
    propiedades: dict[str, set[str]] = {}
    for nodo in clase.body:
        if isinstance(nodo, ast.FunctionDef) and any(
            isinstance(d, ast.Name) and d.id == "property" for d in nodo.decorator_list
        ):
            propiedades[nodo.name] = {
                n.attr
                for n in ast.walk(nodo)
                if isinstance(n, ast.Attribute)
                and isinstance(n.value, ast.Name)
                and n.value.id == "self"
                and isinstance(n.ctx, ast.Load)
            }
    return propiedades


def _leido_fuera_de_config() -> tuple[set[str], int]:
    """Nombres que se leen fuera de `config.py`, y cuántos archivos se recorrieron."""
    leidos: set[str] = set()
    recorridos = 0
    for carpeta in CARPETAS_QUE_LEEN:
        for archivo in sorted((BACKEND / carpeta).rglob("*.py")):
            if archivo.resolve() == CONFIG.resolve():
                continue
            leidos |= _nombres_leidos(ast.parse(archivo.read_text(encoding="utf-8")))
            recorridos += 1
    return leidos, recorridos


def test_cada_variable_declarada_se_lee():
    leidos, recorridos = _leido_fuera_de_config()
    # Que el recorrido midió de verdad: sin archivos, todo parecería muerto.
    assert recorridos > 50, f"solo se recorrieron {recorridos} archivos de {CARPETAS_QUE_LEEN}"

    # Un campo también está vivo si se lee a través de una propiedad de
    # `Settings` que sí se lee fuera: `LLM_API_KEY` solo se consulta por
    # `effective_llm_api_key`, y `CORS_ORIGINS` por `cors_origins_list`.
    # Se itera hasta el punto fijo por si una propiedad usa otra.
    propiedades = _propiedades_de_settings()
    vivos = set(leidos)
    cambio = True
    while cambio:
        cambio = False
        for propiedad, usa in propiedades.items():
            if propiedad in vivos and not usa <= vivos:
                vivos |= usa
                cambio = True

    sin_lectura = sorted(set(Settings.model_fields) - vivos)
    assert not sin_lectura, (
        f"Campos de `Settings` que nada lee fuera de `config.py`, ni directamente ni por una "
        f"propiedad: {sin_lectura}. Quien opera producción los ajusta creyendo que hacen algo: "
        f"retíralos de `Settings` y de `.env.example`, o haz que se lean."
    )


@pytest.mark.skipif(not PLANTILLA.exists(), reason="sin .env.example: no es un checkout del repositorio")
def test_la_plantilla_de_entorno_solo_declara_variables_existentes():
    # `dotenv_values` es el mismo lector que usa `pydantic-settings`, así que
    # las claves comentadas quedan fuera igual que al arrancar.
    claves = list(dotenv_values(PLANTILLA))
    assert claves, "la plantilla no trae ninguna clave activa: el lector no midió nada"
    campos = {c.upper() for c in Settings.model_fields}
    desconocidas = [c for c in claves if c.upper() not in campos]
    assert not desconocidas, (
        f"`.env.example` trae activas claves que `Settings` no declara: {desconocidas}. "
        f"Quien copie la plantilla como `.env` no podrá arrancar (`extra_forbidden`)."
    )
    # Y la prueba de verdad: la plantilla, tal cual, se carga.
    Settings(_env_file=PLANTILLA)


def test_una_clave_desconocida_en_el_archivo_env_impide_arrancar_nombrandola(tmp_path):
    """Decisión 1 del diseño: `Settings` no pasa a `extra="ignore"`.

    Con `ignore`, una errata en el `.env` (`LLM_TIMOUT_MS=180000`) pasaría en
    silencio y el valor por defecto quedaría en su lugar. Es mejor que el
    arranque falle diciendo qué clave sobra, y esta prueba fija que el error
    la nombra.
    """
    archivo = tmp_path / ".env"
    archivo.write_text(f"DATABASE_URL={URL_DE_PRUEBA}\nLLM_TIMOUT_MS=180000\n", encoding="utf-8")
    with pytest.raises(ValidationError) as error:
        Settings(_env_file=archivo)
    fallos = [(e["type"], e["loc"]) for e in error.value.errors()]
    # `pydantic-settings` pasa a minúsculas las claves del archivo.
    assert ("extra_forbidden", ("llm_timout_ms",)) in fallos, fallos


def test_una_variable_retirada_en_el_entorno_no_rompe_el_arranque(monkeypatch):
    """Railway puede seguir pasando `LLM_FLAVOR` después de retirarla.

    Las variables del entorno del proceso que `Settings` no declara se ignoran,
    así que el despliegue arranca aunque nadie la haya borrado del panel.
    """
    monkeypatch.setenv("DATABASE_URL", URL_DE_PRUEBA)
    monkeypatch.setenv("LLM_FLAVOR", "mabel_gemma4")
    cargada = Settings(_env_file=None)
    assert cargada.DATABASE_URL == URL_DE_PRUEBA


# --- El servidor del modelo (SEG-13, 2026-10-17) -------------------------------------------------------
#
# El servidor de inferencia de Modal NO exige clave: el PO lo decidió el 2026-10-13 (decisión 9 del plan
# de cierre) y es un riesgo aceptado, acotado por `max_containers=2`. Lo que sí se vigila aquí es que el
# repositorio no ayude a un tercero —la plantilla no publica la dirección— y que lo que el runbook
# afirma del adaptador (qué clave envía, y cuándo cae en la de Gemini) sea cierto.

DIRECCION_DE_EJEMPLO = "https://<workspace>--<app>-serve.modal.run/v1"


@pytest.mark.skipif(not PLANTILLA.exists(), reason="sin .env.example: no es un checkout del repositorio")
def test_la_plantilla_no_publica_el_servidor_del_modelo():
    texto = PLANTILLA.read_text(encoding="utf-8")

    # Ninguna dirección de `modal.run` que no sea el marcador, ni siquiera en un comentario.
    reales = [d for d in re.findall(r"https?://[^\s/]*modal\.run[^\s]*", texto) if "<workspace>" not in d]
    assert not reales, f"`.env.example` publica la dirección del servidor del modelo: {reales}"
    assert "not-used" not in texto, (
        "`.env.example` vuelve a sugerir `not-used`: el valor lo documenta el runbook (§4.3)"
    )

    valores = dotenv_values(PLANTILLA)
    assert valores["LLM_BASE_URL"] == DIRECCION_DE_EJEMPLO
    clave = valores["LLM_API_KEY"] or ""
    assert clave.startswith("<") and clave.endswith(">"), f"LLM_API_KEY debe ser un marcador, y es {clave!r}"


def test_el_adaptador_envia_la_clave_configurada(monkeypatch):
    """Si algún día el servidor la exige, el backend ya la manda: no hay nada que cambiar en el código."""
    monkeypatch.setattr(settings, "LLM_API_KEY", "clave-propia")
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "clave-de-google")

    adaptador = OpenAICompatAdapter()

    assert adaptador._client.auth_headers == {"Authorization": "Bearer clave-propia"}


def test_sin_clave_propia_se_usa_la_de_gemini(monkeypatch):
    """La trampa que el runbook avisa (§3.4, §4.3): `LLM_API_KEY` vacía manda la clave de Google a Modal."""
    monkeypatch.setattr(settings, "LLM_API_KEY", "")
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "clave-de-google")

    adaptador = OpenAICompatAdapter()

    assert adaptador._client.auth_headers == {"Authorization": "Bearer clave-de-google"}


def test_con_las_dos_vacias_no_se_envia_ninguna_cabecera_de_autorizacion(monkeypatch):
    monkeypatch.setattr(settings, "LLM_API_KEY", "")
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "")

    adaptador = OpenAICompatAdapter()

    assert adaptador._client.auth_headers == {}
