"""La exportación de la bitácora no retiene una conexión mientras el navegador descarga (E-4).

Qué protege. La transacción que abría la lectura de la bitácora seguía abierta
mientras se emitía el CSV, hasta que terminaba la respuesta: una descarga lenta
—una conexión móvil, un navegador que tarda en vaciar el búfer— mantenía una
conexión del pool (5 + 10) ocupada todo ese rato. Es el principio de
`capacidad-bajo-carga` (R2-5): ninguna transacción abierta mientras se espera algo
de fuera. Aquí lo de fuera es el navegador.

La exportación confirma la transacción tras leer cada lote y antes de emitir sus
filas. Las filas del lote siguen legibles después (`expire_on_commit=False`, como
en `app/core/database.py`), y el archivo sale completo.

La comprobación mira, en el momento en que cada fila sale hacia el navegador, si
la sesión tiene una transacción abierta. `FakeAsyncSession.transaccion_abierta`
imita a la real: una lectura la abre y un `commit()` la cierra.
"""

from __future__ import annotations

import csv
import io
from datetime import UTC, datetime, timedelta

import pytest

from app.core.config import settings
from app.routers.admin import audit_logs_router
from tests.support import make_user, peticion
from tests.test_exportaciones_sin_offset import LOTE, SesionDeLotes, _fila_de_bitacora, _lotes_de


@pytest.fixture(autouse=True)
def _con_clave(monkeypatch):
    monkeypatch.setattr(settings, "EXPORT_PSEUDONYM_KEY", "clave-de-pruebas-no-real")


async def test_la_bitacora_suelta_la_conexion_entre_lotes():
    base = datetime(2026, 9, 1, tzinfo=UTC)
    # Más filas de las que caben en un lote: dos lotes completos y uno corto.
    filas = [_fila_de_bitacora(n, base - timedelta(seconds=n)) for n in range(2 * LOTE + 7)]
    db = SesionDeLotes(_lotes_de(filas))

    respuesta = await audit_logs_router.export_admin_logs_csv(
        request=peticion(),
        actor_id=None,
        actor_role=None,
        action=None,
        from_=None,
        to=None,
        current_user=make_user("admin"),
        db=db,
    )
    emitidos, con_la_conexion_tomada = [], []
    async for trozo in respuesta.body_iterator:
        emitidos.append(trozo)
        if db.transaccion_abierta:
            con_la_conexion_tomada.append(len(emitidos))

    assert not con_la_conexion_tomada, (
        f"se emitieron {len(con_la_conexion_tomada)} trozos del CSV con una transacción abierta "
        f"(el primero, el {con_la_conexion_tomada[0]}): la conexión queda tomada mientras el navegador descarga"
    )
    filas_del_csv = list(csv.reader(io.StringIO("".join(emitidos))))
    assert len(filas_del_csv) == 1 + len(filas), "el CSV no sale completo tras confirmar entre lotes"
    assert [f[0] for f in filas_del_csv[1:]] == [str(f.id) for f in filas]
