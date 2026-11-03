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
tupla, lista, conjunto, subíndice o llamada que escriba a la vez `"admin"` y
`"clinical_reviewer"` como textos sueltos. Los CHECK de los modelos no cuentan: son
un solo texto SQL, la copia de la base, y `tests/test_vocabularios.py` ya los ata a
su alias.
"""

from __future__ import annotations

import ast
from pathlib import Path
from typing import get_args

from app.middleware.auth import ADMIN_ROLE, REVIEWER_ROLE
from app.schemas import vocabularios as v

BACKEND = Path(__file__).resolve().parents[1]
DONDE_SE_DECLARA = BACKEND / "app" / "schemas" / "vocabularios.py"
PERSONAL = {"admin", "clinical_reviewer"}


def _copias(codigo: str) -> list[int]:
    """Las líneas donde un mismo nodo escribe los dos roles del personal como textos."""
    lineas = []
    for nodo in ast.walk(ast.parse(codigo)):
        if isinstance(nodo, ast.Tuple | ast.List | ast.Set):
            elementos = nodo.elts
        elif isinstance(nodo, ast.Call):
            elementos = nodo.args
        else:
            continue
        textos = {e.value for e in elementos if isinstance(e, ast.Constant) and isinstance(e.value, str)}
        if PERSONAL <= textos:
            lineas.append(nodo.lineno)
    return lineas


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


def test_las_rutas_compartidas_nombran_a_todo_el_personal():
    """`require_admin_or_reviewer` nombra sus dos roles a propósito: es una lista de acceso, no el concepto.

    Si mañana hubiera un rol de personal nuevo, no debería entrar solo en la cola de
    crisis ni en la ficha del estudiante (D-29). Esta prueba obliga a decidirlo: falla
    hasta que alguien diga si el rol nuevo entra en esas cuatro rutas.
    """
    assert frozenset({ADMIN_ROLE, REVIEWER_ROLE}) == v.ROLES_DEL_PERSONAL


def test_el_detector_ve_lo_que_tiene_que_ver():
    assert _copias('ROLES = ("admin", "clinical_reviewer")\n') == [1]
    assert _copias('x = frozenset({"clinical_reviewer", "admin"})\n') == [1]
    assert _copias('f("admin", "clinical_reviewer")\n') == [1]
    assert _copias('x: Literal["admin", "student", "system", "clinical_reviewer"]\n') == [1]
    assert _copias('ok = role == "admin" or role == "clinical_reviewer"\n') == []
    assert _copias("CheckConstraint(\"role IN ('student', 'admin', 'clinical_reviewer')\")\n") == []
