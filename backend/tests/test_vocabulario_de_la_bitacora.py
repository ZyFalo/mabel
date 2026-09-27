"""Cada acción del vocabulario de la bitácora tiene quien la escriba.

Qué protege (cambio `limpieza-previa`, MUE2-05, 2026-09-27). `ALLOWED_ACTIONS`
declaraba `update_system_config`, que nada escribió nunca —los cambios de
`system_config` se registran como `change_config`—, y el filtro «Acción» de la
Bitácora la ofrecía junto a «Cambio de config». Quien la elegía veía cero filas
en la pantalla que existe para rendir cuentas. En producción no había ninguna
fila con esa acción (consultado con el usuario de solo lectura el 2026-09-24 y
el 2026-09-27), así que se retiró del vocabulario y del filtro.

Esta prueba vigila un tramo: que toda acción de `ALLOWED_ACTIONS` llegue como
`action=` a `audit_log_action` desde `app/` o `scripts/`. El otro tramo lo
vigila la de vitest `pages/admin/__pruebas__/filtro-de-acciones-de-la-bitacora.test.tsx`:
que el filtro solo ofrezca acciones de este vocabulario. Juntas, ninguna opción
del filtro está condenada a salir vacía.

Qué cuenta como escribir una acción, leído del AST:

- el valor de `action=` en una llamada a `audit_log_action`, si es una cadena,
  una de las dos ramas de un `a if c else b`, o un nombre asignado así en la
  misma función (`change_user_role` elige entre conceder y retirar el rol);
- si ese valor es un parámetro de la función, la función es un ayudante que
  pasa la acción, y cuentan los `action=` de quienes la llaman
  (`ConsentService._audit_consent_change`).

Una cadena suelta no cuenta: `AuditLog.action == "user_login_failed"` lee la
bitácora, no la escribe.
"""

from __future__ import annotations

import ast
from collections.abc import Iterator
from pathlib import Path

from app.services.audit_service import ALLOWED_ACTIONS

BACKEND = Path(__file__).resolve().parents[1]
# Dónde cuenta una escritura. Las pruebas no: que una prueba escriba una
# acción no hace que el sistema la registre.
CARPETAS_QUE_ESCRIBEN = ("app", "scripts")
ESCRITOR = "audit_log_action"
_FUNCIONES = (ast.FunctionDef, ast.AsyncFunctionDef)


def _nombre_llamado(llamada: ast.Call) -> str | None:
    if isinstance(llamada.func, ast.Name):
        return llamada.func.id
    if isinstance(llamada.func, ast.Attribute):
        return llamada.func.attr
    return None


def _argumento(llamada: ast.Call, nombre: str) -> ast.expr | None:
    return next((k.value for k in llamada.keywords if k.arg == nombre), None)


def _nodos_propios(funcion: ast.FunctionDef | ast.AsyncFunctionDef) -> Iterator[ast.AST]:
    """Los nodos del cuerpo de `funcion`, sin entrar en funciones ni clases anidadas.

    Las anidadas se analizan aparte, porque `ast.walk` también las recorre como
    funciones propias. El filtro vale desde el primer nivel del cuerpo: hasta
    la revisión del grupo 7 solo se aplicaba a los hijos, y una función
    definida directamente en el cuerpo sí se recorría.
    """
    pendientes: list[ast.AST] = [
        nodo for nodo in funcion.body if not isinstance(nodo, (*_FUNCIONES, ast.Lambda, ast.ClassDef))
    ]
    while pendientes:
        nodo = pendientes.pop()
        yield nodo
        pendientes.extend(
            hijo for hijo in ast.iter_child_nodes(nodo) if not isinstance(hijo, (*_FUNCIONES, ast.Lambda, ast.ClassDef))
        )


def _asignaciones(funcion: ast.FunctionDef | ast.AsyncFunctionDef) -> dict[str, list[ast.expr]]:
    asignadas: dict[str, list[ast.expr]] = {}
    for nodo in _nodos_propios(funcion):
        if isinstance(nodo, ast.Assign) and len(nodo.targets) == 1 and isinstance(nodo.targets[0], ast.Name):
            asignadas.setdefault(nodo.targets[0].id, []).append(nodo.value)
    return asignadas


def _cadenas(valor: ast.expr | None, asignadas: dict[str, list[ast.expr]]) -> set[str]:
    """Las acciones que puede valer `valor`: una cadena, las ramas de un `if` en línea o un nombre asignado así."""
    if isinstance(valor, ast.Constant) and isinstance(valor.value, str):
        return {valor.value}
    if isinstance(valor, ast.IfExp):
        return _cadenas(valor.body, asignadas) | _cadenas(valor.orelse, asignadas)
    if isinstance(valor, ast.Name):
        # Un solo nivel: el valor asignado se resuelve sin seguir otros nombres.
        return set().union(*(_cadenas(v, {}) for v in asignadas.get(valor.id, [])))
    return set()


def _acciones_escritas() -> set[str]:
    funciones = [
        nodo
        for carpeta in CARPETAS_QUE_ESCRIBEN
        for archivo in sorted((BACKEND / carpeta).rglob("*.py"))
        for nodo in ast.walk(ast.parse(archivo.read_text(encoding="utf-8")))
        if isinstance(nodo, _FUNCIONES)
    ]
    escritas: set[str] = set()
    # Función ayudante → nombre del parámetro con el que recibe la acción.
    ayudantes: dict[str, str] = {}
    for funcion in funciones:
        parametros = {a.arg for a in (*funcion.args.posonlyargs, *funcion.args.args, *funcion.args.kwonlyargs)}
        asignadas = _asignaciones(funcion)
        for nodo in _nodos_propios(funcion):
            if isinstance(nodo, ast.Call) and _nombre_llamado(nodo) == ESCRITOR:
                valor = _argumento(nodo, "action")
                if isinstance(valor, ast.Name) and valor.id in parametros:
                    ayudantes[funcion.name] = valor.id
                else:
                    escritas |= _cadenas(valor, asignadas)
    for funcion in funciones:
        asignadas = _asignaciones(funcion)
        for nodo in _nodos_propios(funcion):
            if isinstance(nodo, ast.Call) and (llamado := _nombre_llamado(nodo)) in ayudantes:
                escritas |= _cadenas(_argumento(nodo, ayudantes[llamado]), asignadas)
    return escritas


def test_cada_accion_del_vocabulario_tiene_quien_la_escriba():
    escritas = _acciones_escritas()
    sin_escritor = sorted(ALLOWED_ACTIONS - escritas)
    assert not sin_escritor, (
        f"Acciones de `ALLOWED_ACTIONS` que nada escribe: {sin_escritor}. El filtro de la Bitácora las "
        f"ofrecería y quien las eligiera vería cero filas: retíralas del vocabulario y del filtro, o escríbelas."
    )


def test_nada_escribe_una_accion_fuera_del_vocabulario():
    """Al revés: toda acción que se escribe está en `ALLOWED_ACTIONS` (revisión del grupo 7, hallazgo 10).

    `audit_log_action` no valida la acción, así que una fuera del vocabulario
    llegaría a la base igual, pero el filtro de la Bitácora no la ofrecería
    nunca.
    """
    fuera = sorted(_acciones_escritas() - ALLOWED_ACTIONS)
    assert not fuera, f"Acciones que se escriben y no están en `ALLOWED_ACTIONS`: {fuera}."
