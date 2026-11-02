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

Y desde el 2026-10-18 cuenta también el SQL que el PO ejecuta a mano: el
`INSERT INTO audit_logs (…) VALUES (…)` de los bloques de `scripts/*.sql`, con su
acción como literal. `limpieza_de_datos_de_prueba` solo la escribe uno
(`scripts/limpieza_de_datos_de_prueba.sql`, decisión 5 del PO): sin esto, la
prueba exigía retirarla del vocabulario.
"""

from __future__ import annotations

import ast
import re
from collections.abc import Iterator
from dataclasses import dataclass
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


_INSERCION_SQL = re.compile(r"INSERT\s+INTO\s+audit_logs\s*\(([^)]*)\)\s*VALUES\s*\(", re.IGNORECASE)


@dataclass(frozen=True)
class InsercionSQL:
    """Un `INSERT INTO audit_logs` de un SQL de `scripts/`: dónde está y qué escribe en cada columna."""

    ruta: str
    linea: int
    valores: dict[str, str]

    @property
    def donde(self) -> str:
        return f"{self.ruta}:{self.linea}"


def argumentos_sql(texto: str, inicio: int) -> list[str]:
    """Los argumentos del paréntesis de SQL que se abre justo antes de `inicio`, tal cual.

    Separa por las comas de su nivel: respeta los paréntesis anidados
    (`jsonb_build_object(…)`) y las cadenas entre comillas simples, con la
    comilla doblada dentro.
    """
    partes: list[str] = []
    actual: list[str] = []
    profundidad = 0
    en_cadena = False
    i = inicio
    while i < len(texto):
        caracter = texto[i]
        if en_cadena:
            actual.append(caracter)
            if caracter == "'":
                if texto[i + 1 : i + 2] == "'":
                    actual.append("'")
                    i += 1
                else:
                    en_cadena = False
        elif caracter == "'":
            en_cadena = True
            actual.append(caracter)
        elif caracter == "(":
            profundidad += 1
            actual.append(caracter)
        elif caracter == ")":
            if profundidad == 0:
                partes.append("".join(actual).strip())
                return partes
            profundidad -= 1
            actual.append(caracter)
        elif caracter == "," and profundidad == 0:
            partes.append("".join(actual).strip())
            actual = []
        else:
            actual.append(caracter)
        i += 1
    raise ValueError(f"paréntesis sin cerrar desde la posición {inicio}")


def literal_sql(expresion: str) -> str | None:
    """El texto de un literal de SQL entre comillas simples, o `None` si la expresión no es uno."""
    encontrado = re.fullmatch(r"'((?:[^']|'')*)'", expresion.strip())
    return encontrado.group(1).replace("''", "'") if encontrado else None


def inserciones_sql() -> list[InsercionSQL]:
    """Los `INSERT INTO audit_logs` de los SQL de `CARPETAS_QUE_ESCRIBEN`, fuera de los comentarios."""
    inserciones = []
    for carpeta in CARPETAS_QUE_ESCRIBEN:
        for archivo in sorted((BACKEND / carpeta).rglob("*.sql")):
            texto = archivo.read_text(encoding="utf-8")
            for encontrado in _INSERCION_SQL.finditer(texto):
                principio_de_linea = texto.rfind("\n", 0, encontrado.start()) + 1
                if "--" in texto[principio_de_linea : encontrado.start()]:
                    continue
                columnas = [columna.strip() for columna in encontrado.group(1).split(",")]
                valores = argumentos_sql(texto, encontrado.end())
                assert len(columnas) == len(valores), f"{archivo.name}: el INSERT tiene {columnas} y {valores}"
                inserciones.append(
                    InsercionSQL(
                        ruta=archivo.relative_to(BACKEND).as_posix(),
                        linea=texto.count("\n", 0, encontrado.start()) + 1,
                        valores=dict(zip(columnas, valores, strict=True)),
                    )
                )
    return inserciones


def _acciones_de_los_sql() -> set[str]:
    return {accion for insercion in inserciones_sql() if (accion := literal_sql(insercion.valores.get("action", "")))}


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
    return escritas | _acciones_de_los_sql()


def test_la_prueba_lee_los_sql_del_po():
    """Que la lectura de los SQL no se haya quedado ciega: cada INSERT con su acción, y los de hoy, vistos."""
    inserciones = inserciones_sql()
    ilegibles = [i.donde for i in inserciones if literal_sql(i.valores.get("action", "")) is None]

    assert not ilegibles, (
        f"INSERT en la bitácora cuya acción no es un literal, y esta prueba no puede leerla: {ilegibles}"
    )
    vistas = _acciones_de_los_sql()
    assert {"change_config", "limpieza_de_datos_de_prueba"} <= vistas, (
        f"la prueba no ve las acciones de los INSERT de los SQL del PO; ve {sorted(vistas)}"
    )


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
