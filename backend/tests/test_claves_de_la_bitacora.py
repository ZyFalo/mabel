"""Cada clave que se escribe en la bitácora está clasificada (R-1 residual, D12).

Qué protege. Al borrar una cuenta, `anonimizar_bitacora` quita de sus filas las
claves de `_CLAVES_IDENTIFICADORAS`, y nada más. Esa lista se mantenía a mano:
el 2026-09-27 las llamadas a `audit_log_action` escribían 53 claves distintas y
la lista cubría 5. Las otras 48 no estaban clasificadas en ningún sitio, así
que una clave nueva con un dato personal sobrevivía al borrado sin que nada
avisara, que es justo el defecto que la lista vino a cerrar (2026-09-17).

Ahora `audit_service.py` tiene tres listas, y cada clave escrita va en
exactamente una:

- `_CLAVES_IDENTIFICADORAS`: dicen quién es el actor, y se borran con su cuenta;
- `_CLAVES_SIN_DATOS_PERSONALES`: estados, recuentos, filtros, formatos,
  versiones y referencias a filas;
- `_CLAVES_DE_TEXTO_LIBRE`: lo que el personal escribe sobre otra persona. Su
  regla es la retención, no el borrado del actor.

Qué cuenta como escribir una clave, leído del AST de `app/` y `scripts/`: las
claves de un `details` literal (un diccionario, las dos ramas de un
`a if c else b`, o `None`). Un `details` que no es literal tiene que estar en
`_LLAMADAS_REVISADAS`, con las claves que puede escribir; y donde se pueden
leer del código —un parámetro que llega literal desde quien llama, o un nombre
que se arma en la misma función—, se comprueba que la lista no se queda corta.

Lo que no ve: el SQL escrito a mano. `scripts/lineas_de_crisis_de_produccion.sql`
inserta un `change_config` con `key`, `old_value` y `new_value`, las mismas
claves que `config_router.py`.
"""

from __future__ import annotations

import ast
from dataclasses import dataclass

from app.services import audit_service
from tests.test_vocabulario_de_la_bitacora import (
    _FUNCIONES,
    BACKEND,
    CARPETAS_QUE_ESCRIBEN,
    ESCRITOR,
    _argumento,
    _nodos_propios,
    _nombre_llamado,
)

LISTAS = ("_CLAVES_IDENTIFICADORAS", "_CLAVES_SIN_DATOS_PERSONALES", "_CLAVES_DE_TEXTO_LIBRE")


def _lista(nombre: str) -> frozenset[str]:
    # Con `getattr` y no importando el nombre: antes de que existieran las dos
    # listas nuevas, la prueba tenía que caer diciendo qué claves faltaban, no
    # con un error de importación.
    return frozenset(getattr(audit_service, nombre, ()))


def _revisadas() -> dict[str, frozenset[str]]:
    return dict(getattr(audit_service, "_LLAMADAS_REVISADAS", {}))


@dataclass
class Llamada:
    ruta: str
    funcion: ast.FunctionDef | ast.AsyncFunctionDef
    linea: int
    details: ast.expr | None

    @property
    def donde(self) -> str:
        return f"{self.ruta}:{self.linea}"

    @property
    def nombre(self) -> str:
        """`ruta::función`, como se identifica en `_LLAMADAS_REVISADAS` (las líneas se mueven)."""
        return f"{self.ruta}::{self.funcion.name}"


def _funciones() -> list[tuple[str, ast.FunctionDef | ast.AsyncFunctionDef]]:
    return [
        (archivo.relative_to(BACKEND).as_posix(), nodo)
        for carpeta in CARPETAS_QUE_ESCRIBEN
        for archivo in sorted((BACKEND / carpeta).rglob("*.py"))
        for nodo in ast.walk(ast.parse(archivo.read_text(encoding="utf-8")))
        if isinstance(nodo, _FUNCIONES)
    ]


def _llamadas() -> list[Llamada]:
    return [
        Llamada(ruta, funcion, nodo.lineno, _argumento(nodo, "details"))
        for ruta, funcion in _funciones()
        for nodo in _nodos_propios(funcion)
        if isinstance(nodo, ast.Call) and _nombre_llamado(nodo) == ESCRITOR
    ]


def _claves_literales(nodo: ast.expr | None) -> set[str] | None:
    """Las claves de un `details` literal, o `None` si no lo es."""
    if nodo is None or (isinstance(nodo, ast.Constant) and nodo.value is None):
        return set()
    if isinstance(nodo, ast.Dict):
        # `**otro` (clave `None`) o una clave calculada: ya no es literal.
        if not all(isinstance(k, ast.Constant) and isinstance(k.value, str) for k in nodo.keys):
            return None
        return {k.value for k in nodo.keys}
    if isinstance(nodo, ast.IfExp):
        rama, otra = _claves_literales(nodo.body), _claves_literales(nodo.orelse)
        return None if rama is None or otra is None else rama | otra
    return None


def _claves_leidas_del_codigo(llamada: Llamada, funciones) -> set[str] | None:
    """Las claves de un `details` no literal, cuando se pueden leer del código; si no, `None`."""
    valor = llamada.details
    if not isinstance(valor, ast.Name):
        return None
    argumentos = llamada.funcion.args
    parametros = {a.arg for a in (*argumentos.posonlyargs, *argumentos.args, *argumentos.kwonlyargs)}
    claves: set[str] = set()
    if valor.id in parametros:
        # Un ayudante que pasa `details` (`ConsentService._audit_consent_change`):
        # cuentan los `details=` de quienes lo llaman.
        for _, funcion in funciones:
            for nodo in _nodos_propios(funcion):
                if isinstance(nodo, ast.Call) and _nombre_llamado(nodo) == llamada.funcion.name:
                    literales = _claves_literales(_argumento(nodo, valor.id))
                    if literales is None:
                        return None
                    claves |= literales
        return claves
    # Un nombre que se arma en la misma función (`patch_admin_config`).
    for nodo in _nodos_propios(llamada.funcion):
        destinos = (
            nodo.targets if isinstance(nodo, ast.Assign) else [nodo.target] if isinstance(nodo, ast.AnnAssign) else []
        )
        for destino in destinos:
            if isinstance(destino, ast.Name) and destino.id == valor.id:
                literales = _claves_literales(nodo.value)
                if literales is None:
                    return None
                claves |= literales
            elif (
                isinstance(destino, ast.Subscript)
                and isinstance(destino.value, ast.Name)
                and destino.value.id == valor.id
            ):
                if not (isinstance(destino.slice, ast.Constant) and isinstance(destino.slice.value, str)):
                    return None
                claves.add(destino.slice.value)
    return claves


def _claves_escritas() -> dict[str, list[str]]:
    """Cada clave escrita → dónde se escribe (`archivo:línea`)."""
    revisadas = _revisadas()
    escritas: dict[str, list[str]] = {}
    for llamada in _llamadas():
        claves = _claves_literales(llamada.details)
        if claves is None:
            claves = set(revisadas.get(llamada.nombre, ()))
        for clave in claves:
            escritas.setdefault(clave, []).append(llamada.donde)
    return escritas


def test_toda_clave_escrita_esta_clasificada():
    clasificadas = frozenset().union(*(_lista(nombre) for nombre in LISTAS))
    sin_clasificar = {clave: donde for clave, donde in _claves_escritas().items() if clave not in clasificadas}

    assert not sin_clasificar, (
        f"{len(sin_clasificar)} claves de la bitácora sin clasificar. Cada una va en una de las tres listas de "
        "`app/services/audit_service.py` (quién es el actor, sin datos personales o texto libre del personal):\n"
        + "\n".join(f"  - {clave}: {', '.join(donde)}" for clave, donde in sorted(sin_clasificar.items()))
    )


def test_ninguna_clave_esta_en_dos_listas():
    repetidas = {
        clave: [nombre for nombre in LISTAS if clave in _lista(nombre)]
        for clave in frozenset().union(*(_lista(nombre) for nombre in LISTAS))
    }
    repetidas = {clave: listas for clave, listas in repetidas.items() if len(listas) > 1}

    assert not repetidas, (
        "Claves en más de una lista; cada una dice qué le pasa a la clave al borrar una cuenta, y solo puede "
        f"pasarle una cosa: {repetidas}"
    )


def test_las_llamadas_no_literales_son_las_revisadas():
    revisadas = _revisadas()
    funciones = _funciones()
    no_literales = {ll.nombre: ll for ll in _llamadas() if _claves_literales(ll.details) is None}

    nuevas = sorted(f"{ll.donde} ({nombre})" for nombre, ll in no_literales.items() if nombre not in revisadas)
    assert not nuevas, (
        "Llamadas a `audit_log_action` con un `details` que no es un literal y que nadie ha revisado. Escríbelo "
        "literal o añádelas a `_LLAMADAS_REVISADAS` con las claves que pueden escribir: " + ", ".join(nuevas)
    )
    sobran = sorted(set(revisadas) - set(no_literales))
    assert not sobran, f"`_LLAMADAS_REVISADAS` nombra llamadas que ya no existen o ya son literales: {sobran}"

    for nombre, llamada in no_literales.items():
        leidas = _claves_leidas_del_codigo(llamada, funciones)
        if leidas is not None:
            de_mas = sorted(leidas - revisadas[nombre])
            assert not de_mas, (
                f"{llamada.donde} puede escribir {de_mas}, y `_LLAMADAS_REVISADAS` no lo dice: "
                "esas claves escaparían a la clasificación"
            )


def test_la_prueba_ve_las_llamadas_de_hoy():
    """Que el recorrido no se haya quedado ciego: si no encontrara llamadas, las otras pasarían solas."""
    llamadas = _llamadas()
    escritas = _claves_escritas()

    assert len(llamadas) >= 40, f"solo encontró {len(llamadas)} llamadas a `audit_log_action`"
    assert {"notes", "email_masked", "reason", "status"} <= set(escritas), sorted(escritas)
    assert any(ll.ruta.startswith("scripts/") for ll in llamadas), "no recorre `scripts/` (seed_admin escribe allí)"
