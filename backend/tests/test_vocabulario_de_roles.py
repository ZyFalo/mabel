"""Qué cuentas son de personal se declara una sola vez en el servidor (cambio `archivos-grandes`, 2026-11-03).

Qué protege. «Personal» son `admin` y `clinical_reviewer` (D-29): no pasan por el
consentimiento del estudiante, quedan fuera de deshabilitar, eliminar y la cohorte,
y no entran en la investigación. Hasta esta fecha la lista estaba escrita en cuatro
sitios del servidor (`_STAFF_ROLES` en el servicio de usuarios, dos veces en el
middleware y en el guion del token de pruebas), y el día que se añadiera un rol de
personal, una copia olvidada lo trataría como a un estudiante: la puerta del
consentimiento lo rebotaría, o una acción masiva lo deshabilitaría.

Ahora la lista es `RolDelPersonal` (y `ROLES_DEL_PERSONAL`) en
`app/schemas/vocabularios.py`, junto a `Rol`, y todos la importan. El cliente la
repite en `STAFF_ROLES`, y su prueba (`frontend/src/constants/__pruebas__/roles.test.ts`)
la lee de ese archivo.

Cómo mira las copias: con el AST de `backend/app` y `backend/scripts`, cualquier
tupla, lista, conjunto, subíndice, llamada o unión de conjuntos
(`{"admin"} | {"clinical_reviewer"}`) que escriba a la vez `"admin"` y
`"clinical_reviewer"` como textos sueltos, y cualquier `and`/`or` que los compare uno
por uno (`role == "admin" or role == "clinical_reviewer"`). Los CHECK de los modelos no
cuentan: son un solo texto SQL, la copia de la base, y `tests/test_vocabularios.py` ya
los ata a su alias.

La guarda `require_admin_or_reviewer` nombra sus dos roles a propósito (es una lista de
acceso, no el concepto), y su prueba mira a quién deja pasar de verdad, no una constante.
"""

from __future__ import annotations

import ast
import inspect
from pathlib import Path
from types import SimpleNamespace
from typing import get_args

from fastapi import HTTPException

from app.middleware.auth import require_admin_or_reviewer, require_roles
from app.schemas import vocabularios as v

BACKEND = Path(__file__).resolve().parents[1]
DONDE_SE_DECLARA = BACKEND / "app" / "schemas" / "vocabularios.py"
PERSONAL = {"admin", "clinical_reviewer"}


_CONSTRUCTORES = {"frozenset", "set", "tuple", "list", "sorted"}


def _textos(nodo: ast.AST, raiz: bool = True) -> set[str]:
    """Los textos sueltos que una expresión junta: los de su contenedor, los de las dos mitades de una
    unión de conjuntos (`a | b`, `a + b`) y los de lo que se le pasa a una llamada (`frozenset({...})`).

    Una llamada a otra función, metida dentro de un contenedor, no cuenta
    (`[alta("admin"), alta("clinical_reviewer")]` son dos altas, no una lista de roles); la que
    está en la raíz sí, con lo que lleva por argumentos.
    """
    if isinstance(nodo, ast.Constant):
        return {nodo.value} if isinstance(nodo.value, str) else set()
    if isinstance(nodo, ast.Tuple | ast.List | ast.Set):
        return set().union(*(_textos(e, False) for e in nodo.elts))
    if isinstance(nodo, ast.BinOp) and isinstance(nodo.op, ast.BitOr | ast.Add):
        return _textos(nodo.left, False) | _textos(nodo.right, False)
    if isinstance(nodo, ast.Call) and (raiz or getattr(nodo.func, "id", None) in _CONSTRUCTORES):
        return set().union(*(_textos(a, False) for a in nodo.args))
    return set()


def _comparados(nodo: ast.AST) -> set[str]:
    """Los textos con que un `and`/`or` compara, uno por uno: `role == "admin" or role == "clinical_reviewer"`."""
    if isinstance(nodo, ast.Compare):
        return _textos(nodo.left, False).union(*(_textos(c, False) for c in nodo.comparators))
    if isinstance(nodo, ast.BoolOp):
        return set().union(*(_comparados(valor) for valor in nodo.values))
    return set()


def _copias(codigo: str) -> list[int]:
    """Las líneas donde un mismo nodo escribe los dos roles del personal como textos."""
    lineas = set()
    for nodo in ast.walk(ast.parse(codigo)):
        if isinstance(nodo, ast.Tuple | ast.List | ast.Set | ast.Call | ast.BinOp):
            textos = _textos(nodo)
        elif isinstance(nodo, ast.BoolOp):
            textos = _comparados(nodo)
        else:
            continue
        if PERSONAL <= textos:
            lineas.add(nodo.lineno)
    return sorted(lineas)


def test_nadie_escribe_su_propia_lista_de_personal():
    copias = [
        f"{ruta.relative_to(BACKEND).as_posix()}:{linea}"
        for carpeta in ("app", "scripts")
        for ruta in sorted((BACKEND / carpeta).rglob("*.py"))
        if ruta != DONDE_SE_DECLARA
        for linea in _copias(ruta.read_text(encoding="utf-8"))
    ]
    assert not copias, (
        "estos sitios escriben su propia lista de personal; importa `ROLES_DEL_PERSONAL` de "
        "app/schemas/vocabularios.py:\n" + "\n".join(copias)
    )


def test_la_lista_es_la_del_personal():
    assert set(get_args(v.RolDelPersonal)) == PERSONAL
    assert v.ROLES_DEL_PERSONAL == frozenset(PERSONAL)
    assert v.ROLES_DEL_PERSONAL < set(get_args(v.Rol)), "el personal tiene que ser un subconjunto de los roles"
    assert "student" not in v.ROLES_DEL_PERSONAL


def _roles_de_la_guarda(guarda) -> frozenset[str]:
    """Los roles que una guarda de `require_roles` lleva dentro (`allowed`, su cerradura)."""
    return frozenset(inspect.getclosurevars(guarda).nonlocals["allowed"])


async def _roles_que_deja_pasar(guarda) -> set[str]:
    """A quién deja pasar de verdad: se le presenta cada rol que existe y uno que nadie declara."""
    pasan = set()
    for rol in (*get_args(v.Rol), "rol_que_nadie_declara"):
        try:
            await guarda(current_user=SimpleNamespace(role=rol))
        except HTTPException as error:
            assert error.status_code == 403
        else:
            pasan.add(rol)
    return pasan


async def test_las_rutas_compartidas_nombran_a_todo_el_personal():
    """`require_admin_or_reviewer` nombra sus dos roles a propósito: es una lista de acceso, no el concepto.

    Si mañana hubiera un rol de personal nuevo, no debería entrar solo en la cola de
    crisis ni en la ficha del estudiante (D-29). Esta prueba obliga a decidirlo: falla
    hasta que alguien diga si el rol nuevo entra en esas cuatro rutas.

    Mira la guarda misma, en los dos sentidos: los roles que lleva dentro (también uno
    que `Rol` aún no declara) y a quién deja pasar cuando se la llama. Comparar dos
    constantes, como hacía esta prueba antes, no la miraba.
    """
    assert _roles_de_la_guarda(require_admin_or_reviewer) == v.ROLES_DEL_PERSONAL, (
        "la guarda `require_admin_or_reviewer` y `ROLES_DEL_PERSONAL` ya no coinciden: decide si el rol "
        "que cambió entra en la cola de crisis y en la ficha del estudiante (D-29) y ajusta el que corresponda"
    )
    assert await _roles_que_deja_pasar(require_admin_or_reviewer) == v.ROLES_DEL_PERSONAL


async def test_la_prueba_de_la_guarda_distingue_a_quien_deja_pasar():
    """Contraprueba: con una guarda que admite de más o de menos, el recorrido lo ve."""
    assert await _roles_que_deja_pasar(require_roles("admin", "clinical_reviewer")) == PERSONAL
    assert await _roles_que_deja_pasar(require_roles("admin", "clinical_reviewer", "student")) == PERSONAL | {"student"}
    assert await _roles_que_deja_pasar(require_roles("admin")) == {"admin"}
    assert _roles_de_la_guarda(require_roles("admin", "auditor")) == {"admin", "auditor"}


def test_el_detector_ve_lo_que_tiene_que_ver():
    assert _copias('ROLES = ("admin", "clinical_reviewer")\n') == [1]
    assert _copias('x = frozenset({"clinical_reviewer", "admin"})\n') == [1]
    assert _copias('f("admin", "clinical_reviewer")\n') == [1]
    assert _copias('x: Literal["admin", "student", "system", "clinical_reviewer"]\n') == [1]
    # Lo que antes se le escapaba: comparar uno por uno y juntar dos conjuntos.
    assert _copias('ok = role == "admin" or role == "clinical_reviewer"\n') == [1]
    assert _copias('ok = role != "admin" and role != "clinical_reviewer"\n') == [1]
    assert _copias('ok = x == "admin" or y or role == "clinical_reviewer"\n') == [1]
    assert _copias('ok = role in {"admin"} or role in ("clinical_reviewer",)\n') == [1]
    assert _copias('x = {"admin"} | {"clinical_reviewer"}\n') == [1]
    assert _copias('x = frozenset({"admin"}) | frozenset({"clinical_reviewer"})\n') == [1]
    assert _copias('x = ("admin",) + ("clinical_reviewer",)\n') == [1]
    # Y lo que no es una copia de la lista.
    assert _copias('ok = role == "admin"\n') == []
    assert _copias('ok = role == "admin" or other == "student"\n') == []
    assert _copias('x = {"admin"} | {"student"}\n') == []
    assert _copias('x = [alta("admin", 1), alta("clinical_reviewer", 2)]\n') == []
    assert _copias('if role == "admin":\n    pass\nelif role == "clinical_reviewer":\n    pass\n') == []
    assert _copias("CheckConstraint(\"role IN ('student', 'admin', 'clinical_reviewer')\")\n") == []
