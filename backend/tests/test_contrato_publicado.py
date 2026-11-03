"""El contrato de la API está publicado, y toda ruta JSON lo declara (cambio `contratos-en-las-fronteras`).

Qué protege. Lo que cruza entre el servidor y el cliente no estaba declarado en
ningún sitio que se comprobara, y la deriva costó al menos seis defectos: el
`aviso` que viajaba como `error` y borraba una respuesta que el estudiante leía,
`sessions_per_user_distribution.map is not a function`, la tasa de infracciones
cien veces más pequeña… Aquí se vigilan dos cosas:

- **El contrato publicado es el que sirve la aplicación** (D1). El documento
  OpenAPI vive en `frontend/src/api/generado/openapi.json`, de donde el cliente
  genera sus tipos. Si un cambio de la API no lo vuelve a exportar, esta prueba
  cae y dice cómo regenerarlo; así cada commit que cambia la API enseña su diff.
- **Toda ruta JSON declara su contrato** (T-2, T-2b; D5). Una ruta sin modelo de
  respuesta publica `{}` o un objeto con `additionalProperties`: el cliente tendría
  que tiparla a mano, que es la copia sin verificar que la auditoría desaconseja.
  Las únicas exentas son las que no devuelven JSON, cada una con su motivo, y
  añadir una exige editar la lista.
"""

from __future__ import annotations

import json
import typing
from pathlib import Path

from fastapi.routing import APIRoute
from pydantic import BaseModel

from app.main import app
from app.schemas.contrato import Respuesta, RespuestaConClavesOpcionales
from scripts.exportar_openapi import DESTINO, documento

RAIZ = Path(__file__).resolve().parents[2]

COMO_REGENERAR = "desde backend/: python -m scripts.exportar_openapi (y revisa el diff del contrato antes de commitear)"

# Las rutas que no devuelven JSON y por eso no tienen un modelo de respuesta. Cada
# una con su motivo; una ruta nueva que no devuelva JSON se añade aquí a propósito.
EXENTAS: dict[tuple[str, str], str] = {
    ("GET", "/api/v1/admin/logs/export.csv"): "un archivo CSV que se descarga",
    ("GET", "/api/v1/admin/metrics/export.csv"): "un archivo CSV que se descarga",
    ("GET", "/api/v1/admin/reports/export.csv"): "un archivo CSV que se descarga",
    ("GET", "/api/v1/admin/safety-events/export.csv"): "un archivo CSV que se descarga",
    ("GET", "/api/v1/users/me/export"): (
        "la exportación ARCO: un archivo que se descarga, en JSON o en CSV, no una respuesta que el cliente lea"
    ),
    ("DELETE", "/api/v1/admin/consent-versions/{version_id}"): "responde 204, sin cuerpo",
    ("DELETE", "/api/v1/sessions/{session_id}"): "responde 204, sin cuerpo",
}

_METODOS = ("get", "post", "put", "patch", "delete")


def _es_contrato(esquema: dict) -> bool:
    """Si el esquema JSON de una respuesta declara su forma.

    Vale una referencia a un modelo, una lista de referencias o de escalares, y
    una unión de referencias con `null` (un modelo que puede faltar). No vale el
    esquema vacío ni un objeto genérico (`additionalProperties`), que es lo que
    FastAPI publica cuando la ruta no declara modelo o lo infiere de `-> dict`.
    """
    if "$ref" in esquema:
        return True
    if esquema.get("type") == "array":
        elementos = esquema.get("items", {})
        return "$ref" in elementos or elementos.get("type") in ("string", "integer", "number", "boolean")
    if "anyOf" in esquema:
        return all("$ref" in parte or parte.get("type") == "null" for parte in esquema["anyOf"]) and any(
            "$ref" in parte for parte in esquema["anyOf"]
        )
    return False


def _sin_contrato(doc: dict) -> set[tuple[str, str]]:
    """Las operaciones cuya respuesta de éxito no declara su forma."""
    faltan: set[tuple[str, str]] = set()
    for ruta, operaciones in doc["paths"].items():
        for metodo, operacion in operaciones.items():
            if metodo not in _METODOS:
                continue
            exitos = {codigo: r for codigo, r in operacion["responses"].items() if codigo.startswith("2")}
            declarada = False
            for respuesta in exitos.values():
                contenido = respuesta.get("content", {})
                if "application/json" in contenido and _es_contrato(contenido["application/json"].get("schema", {})):
                    declarada = True
                # Un stream de eventos con el contrato de cada evento (OpenAPI 3.2).
                if "itemSchema" in contenido.get("text/event-stream", {}):
                    declarada = True
            if not declarada:
                faltan.add((metodo.upper(), ruta))
    return faltan


def test_el_contrato_publicado_coincide_con_la_aplicacion():
    assert DESTINO.exists(), f"falta el contrato publicado {DESTINO.relative_to(RAIZ)}: {COMO_REGENERAR}"
    publicado = DESTINO.read_text(encoding="utf-8")
    assert publicado == documento(), (
        f"{DESTINO.relative_to(RAIZ)} no es el contrato que sirve la aplicación: {COMO_REGENERAR}"
    )


def test_el_documento_publicado_no_depende_del_entorno(monkeypatch):
    """Lo que genera el documento no lee la configuración del despliegue.

    Si una descripción saliera de una variable (los dominios del correo, el host),
    el archivo cambiaría según quién lo exporte, y la prueba de arriba caería en
    el CI o en otra máquina sin que nadie tocara la API.
    """
    from app.core.config import settings

    antes = json.dumps(app.openapi(), ensure_ascii=False)
    monkeypatch.setattr(settings, "INSTITUTIONAL_EMAIL_DOMAINS", "otra.edu.co", raising=False)
    monkeypatch.setattr(settings, "CANONICAL_HOST", "otro.example", raising=False)
    monkeypatch.setattr(settings, "CORS_ORIGINS", "https://otro.example", raising=False)
    monkeypatch.setattr(app, "openapi_schema", None)
    despues = json.dumps(app.openapi(), ensure_ascii=False)
    assert antes == despues, "el documento OpenAPI cambia con la configuración del despliegue"


def test_toda_ruta_json_declara_su_contrato():
    doc = app.openapi()
    sin_contrato = _sin_contrato(doc)
    # Hasta el 2026-11-03 había aquí una segunda lista, la de las 18 rutas JSON sin
    # contrato de entonces, que solo podía bajar; T-2 y T-2b la vaciaron.
    permitidas = set(EXENTAS)

    nuevas = sorted(sin_contrato - permitidas)
    assert not nuevas, (
        f"estas rutas devuelven JSON sin declarar su contrato (response_model): {nuevas}. "
        "Declara su modelo; si no devuelven JSON, añádelas a EXENTAS con su motivo"
    )
    ya_declaradas = sorted(permitidas - sin_contrato)
    assert not ya_declaradas, (
        f"estas rutas ya declaran su contrato y siguen en la lista de exentas: {ya_declaradas}. "
        "Quítalas de la lista: una exenta es una ruta que no devuelve JSON"
    )


def test_las_exentas_existen_y_tienen_motivo():
    doc = app.openapi()
    operaciones = {(m.upper(), r) for r, ops in doc["paths"].items() for m in ops if m in _METODOS}
    for clave, motivo in EXENTAS.items():
        assert clave in operaciones, f"{clave} está en EXENTAS y ya no existe"
        assert motivo.strip(), f"{clave} está en EXENTAS sin motivo"


# --- D3: «requerido» significa «llega siempre» ---


def _rutas(router=app.router):
    """Las rutas de la API. Desde FastAPI 0.141 `app.routes` no aplana los routers incluidos."""
    for ruta in router.routes:
        if isinstance(ruta, APIRoute):
            yield ruta
        elif hasattr(ruta, "original_router"):
            yield from _rutas(ruta.original_router)


def _modelos(tipo, vistos: set | None = None) -> set[type[BaseModel]]:
    """Los modelos Pydantic que alcanza un tipo de respuesta, con los anidados."""
    vistos = set() if vistos is None else vistos
    if typing.get_origin(tipo) is not None:
        for argumento in typing.get_args(tipo):
            _modelos(argumento, vistos)
    elif isinstance(tipo, type) and issubclass(tipo, BaseModel) and tipo not in vistos:
        vistos.add(tipo)
        for campo in tipo.model_fields.values():
            _modelos(campo.annotation, vistos)
    return vistos


def test_lo_que_llega_siempre_es_requerido():
    """Toda respuesta declara qué llega: o se serializa entera (`Respuesta`) y cada campo se
    publica requerido, o tiene claves que pueden faltar (`RespuestaConClavesOpcionales`)."""
    sin_base, sin_requerir = [], []
    for ruta in _rutas():
        for modelo in _modelos(ruta.response_model):
            if not issubclass(modelo, (Respuesta, RespuestaConClavesOpcionales)):
                sin_base.append(f"{modelo.__name__} ({ruta.path})")
            elif issubclass(modelo, Respuesta):
                esquema = modelo.model_json_schema(mode="serialization")
                faltan = set(esquema.get("properties", {})) - set(esquema.get("required", []))
                if faltan:
                    sin_requerir.append(f"{modelo.__name__}: {sorted(faltan)}")
    assert not sin_base, (
        "estos modelos de respuesta no heredan de una de las dos bases de app/schemas/contrato.py: "
        + ", ".join(sorted(set(sin_base)))
    )
    assert not sin_requerir, "estos campos llegan siempre y el contrato los publica opcionales: " + "; ".join(
        sorted(set(sin_requerir))
    )


def test_las_claves_que_pueden_faltar_se_declaran_opcionales():
    """Una respuesta con claves que pueden faltar viaja con `exclude_unset`, y solo ella.

    Sin `response_model_exclude_unset`, la clave que nadie rellenó viajaría con su valor
    por defecto: `"safety_hidden_for_cohort": false` en el Resumen sin grupo, o
    `"provider": null` en el `/llm/health` del estudiante. Y con él en una respuesta que
    se serializa entera, el contrato diría «requerido» de una clave que puede faltar.
    """
    for ruta in _rutas():
        modelo = ruta.response_model
        con_opcionales = isinstance(modelo, type) and issubclass(modelo, RespuestaConClavesOpcionales)
        assert con_opcionales == bool(ruta.response_model_exclude_unset), (
            f"{sorted(ruta.methods)} {ruta.path}: el modelo {getattr(modelo, '__name__', modelo)} "
            f"{'tiene' if con_opcionales else 'no tiene'} claves que pueden faltar y la ruta "
            f"{'no ' if con_opcionales else ''}declara response_model_exclude_unset=True"
        )


# --- A-5: el CI comprueba que el contrato y los tipos del cliente van juntos ---


def test_el_ci_comprueba_el_contrato_y_los_tipos():
    """El job `frontend` regenera los tipos del contrato y falla si no coinciden (D9, M25).

    Este archivo vigila que el contrato publicado sea el de la aplicación; ese paso, que
    los tipos que el cliente compila salgan de ese contrato. Sin él, un cambio de la API
    podría llegar con el contrato al día y los tipos viejos, y `tsc` daría por buena la
    forma de antes.
    """
    import yaml

    flujo = yaml.safe_load((RAIZ / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8"))
    pasos = flujo["jobs"]["frontend"]["steps"]
    ordenes = [paso.get("run", "") for paso in pasos]
    assert "npm run api:comprobar" in ordenes, f"el job «frontend» no comprueba los tipos del contrato: {ordenes}"
    indice = ordenes.index("npm run api:comprobar")
    paso = pasos[indice]
    assert paso.get("continue-on-error") in (None, False, "false"), "el paso de los tipos no bloquea"
    assert "if" not in paso, f"el paso de los tipos es condicional: {paso['if']!r}"
    assert ordenes.index("npm ci") < indice < ordenes.index("npx tsc --noEmit"), (
        "los tipos se comprueban después de instalar y antes de compilar"
    )

    scripts = json.loads((RAIZ / "frontend" / "package.json").read_text(encoding="utf-8"))["scripts"]
    tipos, comprobar = scripts["api:tipos"], scripts["api:comprobar"]
    assert "src/api/generado/openapi.json" in tipos and "-o src/api/generado/esquema.d.ts" in tipos
    assert comprobar == f"{tipos} --check", f"`api:comprobar` no es `api:tipos` con --check: {comprobar!r}"
    # Sin esto, un campo con valor por defecto que puede faltar (`risk_detected` del
    # cierre, `safety_hidden_for_cohort`) se generaría como si llegara siempre.
    assert "--default-non-nullable false" in tipos
