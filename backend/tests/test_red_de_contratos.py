"""La red de contratos, la parte que no necesita base: la foto del esquema y el inventario de rutas.

Qué protege. Los refactors de la segunda tanda (decisión 88) no deben cambiar la
API sin que se vea. Dos redes lo comprueban:

- **La foto del esquema**: `app.openapi()` contra `tests/datos/esquema_de_la_api.json`,
  ordenado y con sangría, para que su diff se lea. Un cambio de contrato hecho a
  propósito (⑨, modelos de respuesta en las rutas) actualiza la foto en el mismo
  commit, y el diff se revisa.
- **Las respuestas de referencia** (`tests/postgres/oro/`): lo que cada ruta
  devuelve y escribe sobre una base sembrada. Necesitan PostgreSQL; aquí solo se
  comprueba que cubren todas las rutas con las cuatro identidades y que no sobra
  ninguna referencia.

Cómo regenerar las dos, y cuándo es legítimo: `docs/TESTING_STRATEGY.md`, «La red
de contratos». En corto: `REGENERAR_REFERENCIAS=1` al correr estas pruebas, solo
con un cambio de contrato a propósito y revisado.
"""

from __future__ import annotations

import json
from pathlib import Path

from fastapi.routing import APIRoute

from app.main import app
from tests.postgres.oro.casos import EXCLUIDAS, PUBLICAS, ROL, ROLES, RUTAS, nombre_de_archivo, pide_regenerar

DATOS = Path(__file__).resolve().parent / "datos"
ESQUEMA = DATOS / "esquema_de_la_api.json"
REFERENCIAS = Path(__file__).resolve().parent / "postgres" / "oro" / "referencias"
REGENERAR = pide_regenerar()
PREFIJO = "/api/v1/"


def esquema_actual() -> str:
    return json.dumps(app.openapi(), ensure_ascii=False, indent=2, sort_keys=True) + "\n"


def _operaciones(esquema: dict) -> dict[str, dict]:
    return {f"{m.upper()} {p}": op for p, ops in esquema.get("paths", {}).items() for m, op in ops.items()}


def _que_cambio(antes: dict, ahora: dict) -> list[str]:
    """Qué operaciones y qué esquemas de componentes son distintos, para la primera línea del fallo."""
    lineas = []
    oa, ob = _operaciones(antes), _operaciones(ahora)
    for clave in sorted(oa.keys() | ob.keys()):
        if clave not in ob:
            lineas.append(f"ruta quitada: {clave}")
        elif clave not in oa:
            lineas.append(f"ruta nueva: {clave}")
        elif oa[clave] != ob[clave]:
            lineas.append(f"ruta cambiada: {clave}")
    ca, cb = antes.get("components", {}).get("schemas", {}), ahora.get("components", {}).get("schemas", {})
    for nombre in sorted(ca.keys() | cb.keys()):
        if ca.get(nombre) != cb.get(nombre):
            estado = "quitado" if nombre not in cb else "nuevo" if nombre not in ca else "cambiado"
            lineas.append(f"esquema {estado}: {nombre}")
    resto = {
        k for k in antes.keys() | ahora.keys() if k not in ("paths", "components") and antes.get(k) != ahora.get(k)
    }
    lineas += [f"cambió `{k}`" for k in sorted(resto)]
    return lineas


def test_el_esquema_de_la_api_es_el_de_la_foto():
    actual = esquema_actual()
    if REGENERAR:
        ESQUEMA.write_text(actual, encoding="utf-8")
        return
    guardado = ESQUEMA.read_text(encoding="utf-8")
    if actual != guardado:
        cambios = _que_cambio(json.loads(guardado), json.loads(actual))
        resumen = "; ".join(cambios[:8]) + (f"; y {len(cambios) - 8} más" if len(cambios) > 8 else "")
        raise AssertionError(
            f"El esquema de la API cambió: {resumen}. Si es un cambio de contrato a propósito y revisado, "
            "regenera la foto con REGENERAR_REFERENCIAS=1 y sube su diff en el mismo commit "
            "(docs/TESTING_STRATEGY.md, «La red de contratos»); si no, el cambio rompió el contrato."
        )


def inventario() -> set[str]:
    """Cada operación de `/api/v1` que la aplicación sirve, también las que no salen en el esquema.

    Recorre los routers incluidos sin depender de cómo los guarda FastAPI por dentro
    más que de dos atributos (`original_router` y `include_context.prefix`); si dejan
    de existir, la comparación con el esquema de abajo lo dice.
    """
    encontradas: set[str] = set()

    def recorrer(rutas, prefijo: str) -> None:
        for ruta in rutas:
            if isinstance(ruta, APIRoute):
                encontradas.update(f"{m} {prefijo}{ruta.path}" for m in ruta.methods)
            elif hasattr(ruta, "original_router") and hasattr(ruta, "include_context"):
                recorrer(ruta.original_router.routes, prefijo + ruta.include_context.prefix)

    recorrer(app.router.routes, "")
    return {clave for clave in encontradas if clave.split(" ", 1)[1].startswith(PREFIJO)}


def test_el_inventario_ve_todo_lo_del_esquema():
    del_esquema = set(_operaciones(app.openapi()))
    assert del_esquema <= inventario(), (
        f"el recorrido de los routers no ve {sorted(del_esquema - inventario())}: FastAPI cambió cómo guarda "
        "las rutas incluidas, y `inventario()` tiene que aprenderlo"
    )


def test_cada_ruta_de_la_api_tiene_sus_casos():
    catalogo = {ruta.clave for ruta in RUTAS}
    sin_casos = inventario() - catalogo - set(EXCLUIDAS)
    assert not sin_casos, (
        f"rutas de la API sin casos en la red de contratos: {sorted(sin_casos)}. Añádelas a "
        "tests/postgres/oro/casos.py (con las cuatro identidades) y genera su referencia con REGENERAR_REFERENCIAS=1"
    )
    sobran = catalogo - inventario()
    assert not sobran, f"el catálogo de la red llama a rutas que ya no existen: {sorted(sobran)}"
    for clave, motivo in EXCLUIDAS.items():
        assert motivo.strip(), f"{clave} está excluida de la red sin motivo"


def test_cada_ruta_se_llama_con_cada_identidad():
    faltan = []
    for ruta in RUTAS:
        roles = {ROL[caso.quien] for caso in ruta.casos}
        esperados = {"anónimo"} if ruta.clave in PUBLICAS else set(ROLES)
        if not esperados <= roles:
            faltan.append(f"{ruta.clave}: falta {sorted(esperados - roles)}")
        nombres = [caso.nombre for caso in ruta.casos]
        if len(nombres) != len(set(nombres)):
            faltan.append(f"{ruta.clave}: dos casos con el mismo nombre")
    assert not faltan, "\n".join(faltan)


def test_cada_ruta_tiene_su_referencia_y_no_sobra_ninguna():
    esperados = {nombre_de_archivo(ruta.clave) for ruta in RUTAS}
    presentes = {archivo.name for archivo in REFERENCIAS.glob("*.json")}
    assert esperados <= presentes or REGENERAR, (
        f"rutas sin referencia guardada: {sorted(esperados - presentes)} (se generan con REGENERAR_REFERENCIAS=1 "
        "contra PostgreSQL)"
    )
    assert presentes <= esperados, f"referencias de rutas que el catálogo ya no tiene: {sorted(presentes - esperados)}"
