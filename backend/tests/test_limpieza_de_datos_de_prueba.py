"""Los SQL que el PO ejecuta a mano, leídos sin base de datos (decisión 5 del PO).

Qué protege. Los bloques de `backend/scripts/*.sql` los ejecuta el PO en DBeaver,
sobre producción, de una vez (Alt+X). Lo que se puede comprobar sin PostgreSQL:

- DBeaver puede tomar el operador de interrogación de JSONB por un parámetro, y
  las clases de caracteres entre dos puntos por otra cosa. Se mira el archivo
  entero, comentarios incluidos, porque DBeaver también los lee. Hasta el
  2026-10-18 solo se vigilaba el del vocabulario.
- Cada uno es un solo bloque `DO` (todo o nada) y empieza en ensayo: guardar es
  un cambio a mano, después de leer las cifras.
- La limpieza de los datos de prueba (`limpieza_de_datos_de_prueba.sql`) decide
  qué pasa con cada tabla. Su lista tiene que ser la del modelo: una tabla nueva
  que el bloque no nombrara se quedaría con sus datos de prueba sin que nadie lo
  hubiera decidido (en producción el bloque aborta si encuentra una que no
  conoce; esta prueba avisa antes, al añadir el modelo). Cada tabla de la lista
  se vacía entera, se conserva entera o tiene su propio DELETE, y las que se
  vacían van antes que aquello de lo que cuelgan, para que ninguna fila se vaya
  por una cascada sin contarse.
- La fila que la limpieza deja en la bitácora la firma una persona con rol de
  administración y solo lleva claves sin datos personales.

Lo que hace cada bloque contra una base de verdad lo prueban sus pruebas de
`tests/postgres/` (la de la limpieza, `test_limpieza_de_datos_de_prueba_en_postgres.py`).
"""

from __future__ import annotations

import re
from pathlib import Path

import pytest

# Del paquete y no de `app.models.base`: el paquete importa todos los modelos, y
# `Base.metadata` solo conoce las tablas de los que se han importado.
from app.models import Base
from app.services.audit_service import _CLAVES_SIN_DATOS_PERSONALES
from tests.test_claves_de_la_bitacora import claves_de_un_insert
from tests.test_vocabulario_de_la_bitacora import inserciones_sql, literal_sql

SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"
SQL_DEL_PO = sorted(SCRIPTS.glob("*.sql"))
LIMPIEZA = SCRIPTS / "limpieza_de_datos_de_prueba.sql"


def test_estan_los_cuatro_sql_del_po():
    assert {ruta.name for ruta in SQL_DEL_PO} >= {
        "enmascarar_correos_de_la_bitacora.sql",
        "limpieza_de_datos_de_prueba.sql",
        "lineas_de_crisis_de_produccion.sql",
        "vocabulario_de_riesgo_definitivo.sql",
    }


@pytest.mark.parametrize("ruta", SQL_DEL_PO, ids=lambda ruta: ruta.name)
def test_se_puede_ejecutar_en_dbeaver(ruta):
    texto = ruta.read_text(encoding="utf-8")

    assert "?" not in texto, "el bloque usa «?», que DBeaver puede tomar por un parámetro"
    assert "[[:" not in texto, "el bloque usa una clase de caracteres entre dos puntos"
    assert texto.count("DO $$") == 1, "tiene que ser un solo bloque DO: todo o nada"
    assert re.search(r"ensayo\s+CONSTANT\s+boolean\s*:=\s*true;", texto), "el bloque no empieza en ensayo"


def _sin_comentarios(texto: str) -> str:
    return re.sub(r"--[^\n]*", "", texto)


def _lista_del_bloque(texto: str, nombre: str) -> list[str]:
    """Las tablas de una constante `nombre CONSTANT text[] := ARRAY[...]` del bloque."""
    encontrada = re.search(rf"\b{nombre}\s+CONSTANT text\[\] := ARRAY\[(.*?)\];", texto, re.DOTALL)
    assert encontrada, f"no encontré la lista `{nombre}` del bloque"
    return re.findall(r"'([a-z_]+)'", encontrada.group(1))


def test_la_limpieza_decide_sobre_cada_tabla_del_modelo():
    texto = _sin_comentarios(LIMPIEZA.read_text(encoding="utf-8"))
    tablas = _lista_del_bloque(texto, "tablas")

    assert len(tablas) == len(set(tablas)), f"una tabla aparece dos veces: {tablas}"
    sin_decidir = sorted(set(Base.metadata.tables) - set(tablas))
    assert not sin_decidir, (
        f"La limpieza no nombra {sin_decidir}: sus filas de prueba se quedarían en producción. Añádelas a "
        "`tablas` en `scripts/limpieza_de_datos_de_prueba.sql` y decide qué se borra de ellas."
    )
    sobran = sorted(set(tablas) - set(Base.metadata.tables))
    assert not sobran, f"La limpieza nombra tablas que el modelo ya no tiene: {sobran}"


def test_cada_tabla_de_la_limpieza_tiene_su_destino():
    """Se vacía entera, se conserva entera o tiene su propio DELETE: ninguna se queda sin decidir."""
    texto = _sin_comentarios(LIMPIEZA.read_text(encoding="utf-8"))
    tablas, vaciadas, intactas = (_lista_del_bloque(texto, nombre) for nombre in ("tablas", "vaciadas", "intactas"))
    con_su_delete = set(re.findall(r"DELETE FROM ([a-z_]+)", texto))

    assert set(vaciadas) <= set(tablas) and set(intactas) <= set(tablas), (
        "`vaciadas` e `intactas` son partes de `tablas`"
    )
    assert not set(vaciadas) & set(intactas), "una tabla no se puede vaciar y conservar a la vez"
    assert not set(intactas) & con_su_delete, (
        f"se borra de una tabla que se conserva entera: {set(intactas) & con_su_delete}"
    )
    sin_destino = sorted(set(tablas) - set(vaciadas) - set(intactas) - con_su_delete)
    assert not sin_destino, f"La limpieza no dice qué se borra de {sin_destino}"


def test_las_vaciadas_van_antes_que_aquello_de_lo_que_cuelgan():
    """Si una tabla se vaciara después de su madre, sus filas se irían por la cascada sin contarse."""
    vaciadas = _lista_del_bloque(_sin_comentarios(LIMPIEZA.read_text(encoding="utf-8")), "vaciadas")
    posicion = {tabla: i for i, tabla in enumerate(vaciadas)}

    al_reves = [
        f"{tabla} cuelga de {clave.column.table.name}"
        for tabla in vaciadas
        for clave in Base.metadata.tables[tabla].foreign_keys
        if posicion.get(clave.column.table.name, len(vaciadas)) < posicion[tabla]
    ]
    assert not al_reves, f"Se vacían en un orden que deja actuar a las cascadas: {al_reves}"


def test_la_fila_de_la_limpieza_la_firma_administracion_y_no_lleva_datos_personales():
    """Firmada por una persona con rol de administración, como los otros SQL del PO, y solo con recuentos."""
    filas = [i for i in inserciones_sql() if i.ruta == "scripts/limpieza_de_datos_de_prueba.sql"]
    assert len(filas) == 1, f"la limpieza tiene que escribir una fila en la bitácora, y escribe {len(filas)}"
    fila = filas[0].valores

    assert literal_sql(fila["action"]) == "limpieza_de_datos_de_prueba"
    assert literal_sql(fila["actor_role"]) == "admin", "la firma una persona con rol de administración"
    assert fila["actor_id"] == "actor", "el actor tiene que ser la cuenta que firma, no nadie"
    assert (fila["target_type"], fila["target_id"], fila["ip_address"]) == ("NULL", "NULL", "NULL")
    claves = claves_de_un_insert(filas[0])
    assert claves, "no pude leer las claves del `detail`"
    con_datos_personales = sorted(claves - set(_CLAVES_SIN_DATOS_PERSONALES))
    assert not con_datos_personales, (
        f"La fila de la limpieza escribe {con_datos_personales}, que no están entre las claves sin datos personales "
        "de `audit_service.py`: tiene que llevar solo los recuentos de lo borrado."
    )
