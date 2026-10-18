"""Los filtros por fecha del panel cortan el día en Bogotá, no en UTC.

Qué protege. Quien filtra por fechas pide días, y el día que ve en el panel es
el de Bogotá. Hasta el 2026-10-17 los filtros de Reportes, Usuarios y la
Bitácora, con sus CSV, cortaban el día en UTC, que es a las 19:00 de aquí:
pedir el lunes dejaba fuera lo de las 19:00 a las 23:59 del lunes y traía lo
de esas horas del domingo. La cola de eventos lo corta en Bogotá desde el
2026-10-13 (cambio `eventos-sin-llaves`), y allí era además una fuga: a quien
no ve la hora, el administrador, la diferencia entre el día que veía y el día
en que el filtro le devolvía un evento le decía si había sido antes o después
de las 19:00.

Ahora el corte vive en un solo sitio, `app/core/fechas.py`, y estas pruebas
recorren cada salida del panel que filtra por fechas: piden un día y miran las
cotas que la consulta le pone a `created_at`. Pedir el día D trae lo de las
21:00 de D en Bogotá, que en UTC son las 02:00 de D+1, y no lo de las 21:00
del día anterior ni lo del siguiente.

Montaje. Sin base de datos: las rutas y los servicios son los reales, y la
sesión es un doble que compila cada sentencia para PostgreSQL y guarda las
cotas sobre `created_at` con su valor, como
`test_eventos_sin_llaves.py::TestLaHora::test_el_filtro_por_fechas_corta_el_dia_en_bogota`.
"""

from __future__ import annotations

import re
from datetime import UTC, date, datetime

import pytest
from sqlalchemy.dialects import postgresql

from app.core.config import settings
from app.core.fechas import BOGOTA, fin_del_dia_en_bogota, inicio_del_dia_en_bogota
from app.routers.admin import audit_logs_router, reports_router, safety_events_router, users_router
from tests.support import leer_flujo, make_user, peticion

DIA = date(2026, 10, 13)
# Las 21:00 de Bogotá ya son el día siguiente en UTC.
A_LAS_21_DEL_DIA = datetime(2026, 10, 13, 21, 0, tzinfo=BOGOTA)
A_LAS_21_DEL_DIA_ANTERIOR = datetime(2026, 10, 12, 21, 0, tzinfo=BOGOTA)
A_LAS_21_DEL_DIA_SIGUIENTE = datetime(2026, 10, 14, 21, 0, tzinfo=BOGOTA)
ADMIN = make_user("admin")

# Una cota sobre la hora: `tabla.created_at >= %(parametro)s`.
_COTA = re.compile(r"(\w+)\.created_at (>=?|<=?) %\((\w+)\)s")


@pytest.fixture(autouse=True)
def _con_clave(monkeypatch):
    monkeypatch.setattr(settings, "EXPORT_PSEUDONYM_KEY", "clave-de-pruebas-no-real")


class _Vacio:
    """Un resultado sin filas, con lo que leen los listados y las exportaciones."""

    def scalar_one_or_none(self):
        return None

    def scalar_one(self):
        return 0

    def all(self):
        return []

    def scalars(self):
        return self


class _SesionQueRegistra:
    """Guarda las cotas que cada sentencia le pone a `created_at`, con su tabla y su valor."""

    def __init__(self) -> None:
        self.cotas: list[tuple[str, str, datetime]] = []

    async def execute(self, stmt):
        compilada = stmt.compile(dialect=postgresql.dialect())
        for tabla, operador, nombre in _COTA.findall(str(compilada)):
            self.cotas.append((tabla, operador, compilada.params[nombre]))
        return _Vacio()

    # Las exportaciones escriben su fila de auditoría antes de emitir.
    def add(self, obj) -> None:
        pass

    async def flush(self) -> None:
        pass

    async def refresh(self, obj) -> None:
        pass

    async def commit(self) -> None:
        pass


async def _reportes(db) -> None:
    await reports_router.list_admin_reports(
        reason=None,
        severity=None,
        status_filter=None,
        from_=DIA,
        to=DIA,
        page=1,
        page_size=20,
        current_user=ADMIN,
        db=db,
    )


async def _reportes_csv(db) -> None:
    respuesta = await reports_router.export_reports_csv(
        peticion(), reason=None, severity=None, status_filter=None, from_=DIA, to=DIA, current_user=ADMIN, db=db
    )
    await leer_flujo(respuesta)


async def _usuarios(db) -> None:
    await users_router.list_admin_users(
        q=None,
        status_filter=None,
        consent_status=None,
        created_from=DIA,
        created_to=DIA,
        cohort=None,
        page=1,
        page_size=20,
        current_user=ADMIN,
        db=db,
    )


async def _bitacora(db) -> None:
    await audit_logs_router.list_admin_logs(
        actor_id=None,
        actor_role=None,
        action=None,
        from_=DIA,
        to=DIA,
        page=1,
        page_size=20,
        current_user=ADMIN,
        db=db,
    )


async def _bitacora_csv(db) -> None:
    respuesta = await audit_logs_router.export_admin_logs_csv(
        peticion(), actor_id=None, actor_role=None, action=None, from_=DIA, to=DIA, current_user=ADMIN, db=db
    )
    await leer_flujo(respuesta)


async def _cola(db) -> None:
    await safety_events_router.list_admin_safety_events(
        peticion(),
        event_type=None,
        severity=None,
        status_filter=None,
        from_=DIA,
        to=DIA,
        page=1,
        page_size=20,
        current_user=ADMIN,
        db=db,
    )


async def _cola_csv(db) -> None:
    respuesta = await safety_events_router.export_safety_events_csv(
        peticion(), event_type=None, severity=None, status_filter=None, from_=DIA, to=DIA, current_user=ADMIN, db=db
    )
    await leer_flujo(respuesta)


# Cada salida del panel que filtra por fechas, y la tabla cuya hora acota.
SALIDAS = {
    "reportes": (_reportes, "message_reports"),
    "reportes-csv": (_reportes_csv, "message_reports"),
    "usuarios": (_usuarios, "users"),
    "bitacora": (_bitacora, "audit_logs"),
    "bitacora-csv": (_bitacora_csv, "audit_logs"),
    "cola-de-eventos": (_cola, "safety_events"),
    "cola-de-eventos-csv": (_cola_csv, "safety_events"),
}


class TestCadaSalidaCortaElDiaEnBogota:
    @pytest.mark.parametrize("salida", list(SALIDAS))
    async def test_pedir_un_dia_trae_ese_dia_en_bogota(self, salida):
        pedir, tabla = SALIDAS[salida]
        db = _SesionQueRegistra()

        await pedir(db)

        desde = [valor for t, operador, valor in db.cotas if t == tabla and operador == ">="]
        hasta = [valor for t, operador, valor in db.cotas if t == tabla and operador == "<="]
        assert desde and hasta, f"la premisa falló: {salida} no acotó la hora de {tabla} ({db.cotas})"

        def lo_trae(instante: datetime) -> bool:
            return all(d <= instante for d in desde) and all(instante <= h for h in hasta)

        assert lo_trae(A_LAS_21_DEL_DIA), (
            f"{salida}: pedir el {DIA} deja fuera lo de las 21:00 de ese día en Bogotá "
            f"(las 02:00 UTC del día siguiente): el día se corta en UTC, a las 19:00 de aquí"
        )
        assert not lo_trae(A_LAS_21_DEL_DIA_ANTERIOR), (
            f"{salida}: pedir el {DIA} trae lo de las 21:00 del día anterior en Bogotá: el día empieza en UTC"
        )
        assert not lo_trae(A_LAS_21_DEL_DIA_SIGUIENTE), f"{salida}: pedir el {DIA} trae lo del día siguiente"
        # Y las cotas son exactamente el día de Bogotá, del primer microsegundo al último.
        assert set(desde) == {datetime(2026, 10, 13, 0, 0, tzinfo=BOGOTA)}, desde
        assert set(hasta) == {datetime(2026, 10, 13, 23, 59, 59, 999_999, tzinfo=BOGOTA)}, hasta

    def test_las_21_de_bogota_ya_son_el_dia_siguiente_en_utc(self):
        # La premisa de toda la batería: si no, un corte en UTC no se notaría.
        assert A_LAS_21_DEL_DIA.astimezone(UTC).date() == date(2026, 10, 14)


class TestLasDosCotas:
    def test_el_dia_empieza_a_las_cinco_utc_y_acaba_a_las_cinco_utc_del_siguiente(self):
        assert inicio_del_dia_en_bogota(DIA).astimezone(UTC) == datetime(2026, 10, 13, 5, 0, tzinfo=UTC)
        assert fin_del_dia_en_bogota(DIA).astimezone(UTC) == datetime(2026, 10, 14, 4, 59, 59, 999_999, tzinfo=UTC)

    def test_sin_dia_no_hay_cota(self):
        # Los filtros son opcionales: sin `from` o sin `to`, ese lado queda abierto.
        assert inicio_del_dia_en_bogota(None) is None
        assert fin_del_dia_en_bogota(None) is None
