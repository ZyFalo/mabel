"""El bloque SQL del vocabulario definitivo, ejecutado de verdad (cambio `deteccion-en-dos-capas`).

Qué protege. El vocabulario de riesgo llega a producción con un solo SQL que
ejecuta el PO, al final (decisión 20). Si el bloque falla en producción, el
estudio empieza con 17 claves; si escribe otra cosa, detecta con una lista que
nadie midió. La prueba sin base (`test_vocabulario_de_riesgo.py`) compara el
texto del bloque con la lista; esta lo ejecuta contra PostgreSQL, como lo
ejecutará el PO, y mira lo que deja:

- en ensayo no guarda nada y dice cuántas claves hay antes y después;
- de verdad escribe la lista medida, en su orden, y la misma fila `change_config`
  que el panel;
- repetido no escribe otra fila;
- con el bloqueo del estudio activo, o sin la cuenta que firma, no escribe.

Lo encontró la primera versión del bloque: `jsonb_build_array` con 233
argumentos no se puede llamar (una función admite 100), y ninguna prueba sin
base lo habría visto.
"""

from __future__ import annotations

import uuid
from pathlib import Path

import pytest
from sqlalchemy import delete, select

from app.models.audit_log import AuditLog
from app.models.system_config import SystemConfig
from app.models.user import User
from tests.datos.vocabulario_aprobado import VOCABULARIO, VOCABULARIO_DE_PRODUCCION_2026_09_26

pytestmark = pytest.mark.postgres

_RUTA = Path(__file__).resolve().parents[2] / "scripts" / "vocabulario_de_riesgo_definitivo.sql"
_CLAVES_TOCADAS = ("safety_keywords", "study_lock_enabled")


def _bloque(administrador: str | None, *, ensayo: bool) -> str:
    sql = _RUTA.read_text(encoding="utf-8")
    if administrador is not None:
        sql = sql.replace("'UUID_DE_LA_CUENTA_DE_ADMINISTRADOR'", f"'{administrador}'")
    if not ensayo:
        sql = sql.replace("ensayo        CONSTANT boolean := true;", "ensayo        CONSTANT boolean := false;")
    return sql


async def _ejecutar(fabrica, sql: str) -> str | None:
    """Ejecuta el bloque en su propia transacción, como en DBeaver. Devuelve el error, si lo hay."""
    async with fabrica() as sesion:
        conexion = await sesion.connection()
        crudo = await conexion.get_raw_connection()
        try:
            await crudo.driver_connection.execute(sql)
        except Exception as e:  # noqa: BLE001 — el error es lo que se mira
            await sesion.rollback()
            return str(e)
        await sesion.commit()
        return None


@pytest.fixture
async def escenario(fabrica):
    """Un administrador, el vocabulario de producción y el bloqueo apagado. Deja todo como estaba."""
    administrador = uuid.uuid4()
    async with fabrica() as sesion:
        previas = {
            fila.key: (fila.value, fila.description)
            for fila in (await sesion.execute(select(SystemConfig).where(SystemConfig.key.in_(_CLAVES_TOCADAS))))
            .scalars()
            .all()
        }
        await sesion.execute(delete(SystemConfig).where(SystemConfig.key.in_(_CLAVES_TOCADAS)))
        sesion.add(
            User(
                id=administrador,
                email=f"admin-vocabulario-{administrador.hex[:8]}@prueba.invalid",
                hashed_password="x",
                role="admin",
            )
        )
        sesion.add(SystemConfig(key="safety_keywords", value=list(VOCABULARIO_DE_PRODUCCION_2026_09_26)))
        sesion.add(SystemConfig(key="study_lock_enabled", value=False))
        await sesion.commit()
    yield fabrica, str(administrador)
    async with fabrica() as sesion:
        await sesion.execute(delete(AuditLog).where(AuditLog.actor_id == administrador))
        await sesion.execute(delete(SystemConfig).where(SystemConfig.key.in_(_CLAVES_TOCADAS)))
        await sesion.execute(delete(User).where(User.id == administrador))
        for clave, (valor, descripcion) in previas.items():
            sesion.add(SystemConfig(key=clave, value=valor, description=descripcion))
        await sesion.commit()


async def _estado(fabrica, administrador: str):
    async with fabrica() as sesion:
        fila = await sesion.get(SystemConfig, "safety_keywords")
        filas = (
            (
                await sesion.execute(
                    select(AuditLog).where(
                        AuditLog.actor_id == uuid.UUID(administrador), AuditLog.action == "change_config"
                    )
                )
            )
            .scalars()
            .all()
        )
        return fila.value, fila.updated_by, filas


async def test_en_ensayo_no_guarda_nada_y_dice_el_antes_y_el_despues(escenario):
    fabrica, administrador = escenario

    error = await _ejecutar(fabrica, _bloque(administrador, ensayo=True))

    assert error and "ENSAYO" in error, error
    assert f"Antes: 17 claves. Después: {len(VOCABULARIO)} claves." in error, error
    assert f"Se añaden {len(VOCABULARIO) - 17}. Se quitan: ninguna." in error, error
    valor, _, filas = await _estado(fabrica, administrador)
    assert valor == list(VOCABULARIO_DE_PRODUCCION_2026_09_26), "el ensayo cambió el vocabulario"
    assert filas == [], "el ensayo dejó una fila en la bitácora"


async def test_de_verdad_escribe_la_lista_medida_y_la_misma_fila_que_el_panel(escenario):
    fabrica, administrador = escenario

    error = await _ejecutar(fabrica, _bloque(administrador, ensayo=False))

    assert error is None, error
    valor, firmado_por, filas = await _estado(fabrica, administrador)
    assert valor == list(VOCABULARIO), "producción no detectaría con la lista medida"
    assert str(firmado_por) == administrador
    assert len(filas) == 1
    assert filas[0].actor_role == "admin"
    assert filas[0].target_type == "system_config"
    assert filas[0].detail == {
        "key": "safety_keywords",
        "old_value": list(VOCABULARIO_DE_PRODUCCION_2026_09_26),
        "new_value": list(VOCABULARIO),
    }


async def test_repetido_no_escribe_otra_fila(escenario):
    fabrica, administrador = escenario

    assert await _ejecutar(fabrica, _bloque(administrador, ensayo=False)) is None
    assert await _ejecutar(fabrica, _bloque(administrador, ensayo=False)) is None

    _, _, filas = await _estado(fabrica, administrador)
    assert len(filas) == 1, "la segunda ejecución volvió a escribir en la bitácora"


async def test_con_el_bloqueo_del_estudio_no_escribe(escenario):
    fabrica, administrador = escenario
    async with fabrica() as sesion:
        (await sesion.get(SystemConfig, "study_lock_enabled")).value = True
        await sesion.commit()

    error = await _ejecutar(fabrica, _bloque(administrador, ensayo=False))

    assert error and "bloqueo del estudio" in error, (
        f"con el bloqueo del estudio activo, el bloque no se detuvo: {error}"
    )
    valor, _, filas = await _estado(fabrica, administrador)
    assert valor == list(VOCABULARIO_DE_PRODUCCION_2026_09_26)
    assert filas == []


async def test_sin_la_cuenta_que_firma_no_escribe(escenario):
    fabrica, administrador = escenario

    error = await _ejecutar(fabrica, _bloque(None, ensayo=False))

    assert error and "Falta la cuenta de administrador" in error, error
    valor, _, filas = await _estado(fabrica, administrador)
    assert valor == list(VOCABULARIO_DE_PRODUCCION_2026_09_26)
    assert filas == []
