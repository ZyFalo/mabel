"""Cada exportación firma sus seudónimos en el espacio que le toca (R-1).

La regla (`app/core/anonimizacion.py`, «Espacios separados»): ninguna
exportación que el administrador pueda invertir comparte espacio con los
eventos de seguridad. Puede invertir más de las que parece:

- Bitácora y reportes: su listado devuelve el UUID real de la misma fila
  (`actor_id`, `reporter_id`), así que cruzando por `id` sale la tabla
  seudónimo ↔ UUID. Cada uno en su espacio.
- Métricas: la pestaña Estudio casa exacta con el CSV que el propio
  administrador importa (correo, instrumento, fase, puntuación, fecha), y la
  de Uso con el `last_session_at` del listado de usuarios. Se cruzan entre sí
  en `INVESTIGACION`, que es lo que necesita la tesis.
- Eventos de seguridad: en `EVENTOS`, en las dos exportaciones que los sacan
  (la cola de crisis y Métricas → Seguridad). Decisión del PO del 2026-09-22:
  se pierde cruzar los eventos de un participante con sus puntuaciones. Desde
  el 2026-10-13 esas dos exportaciones ya no llevan seudónimo de persona, solo
  el de la conversación y, en Seguridad, el del evento.

Las pruebas de comportamiento miran lo que sale de verdad en el CSV. La
guarda estática del final obliga a que quien añada una exportación nueva
decida en qué espacio escribe: si no está en el mapa, la prueba cae.
"""

from __future__ import annotations

import ast
import pathlib
import uuid
from datetime import UTC, datetime
from types import SimpleNamespace

import pytest
from sqlalchemy import true

from app.core.anonimizacion import EVENTOS, INVESTIGACION, REPORTES, seudonimo
from app.core.config import settings
from app.services.admin import reports_service, safety_events_service
from app.services.admin.metrics_service import AdminMetricsService
from app.services.admin.reports_service import AdminReportsService
from app.services.admin.safety_events_service import AdminSafetyEventsService
from tests.support import FakeResult

APP = pathlib.Path(__file__).resolve().parents[1] / "app"

# Dónde se llama a `seudonimo` y en qué espacios. Añadir una exportación es
# añadir una línea aquí, y eso es lo que se busca: que alguien lo decida.
# Métricas usa dos: `INVESTIGACION` en sus pestañas y `EVENTOS` en la de
# Seguridad; lo que escribe cada pestaña lo comprueban las pruebas de arriba.
# La cola de crisis (`safety_events_service.py`) ya no firma nada desde el
# 2026-10-13 (cambio `eventos-sueltos`): su CSV no lleva ni la persona ni la
# conversación, y el `id` del evento va en claro.
ESPACIOS_DE_CADA_ARCHIVO = {
    "routers/admin/audit_logs_router.py": {"BITACORA"},
    "services/admin/reports_service.py": {"REPORTES"},
    "services/admin/metrics_service.py": {"INVESTIGACION", "EVENTOS"},
}


@pytest.fixture(autouse=True)
def _con_clave(monkeypatch):
    monkeypatch.setattr(settings, "EXPORT_PSEUDONYM_KEY", "clave-de-pruebas-no-real")


class BaseFalsa:
    async def commit(self) -> None:
        pass


class RepoFalso:
    def __init__(self, filas) -> None:
        self.filas = filas

    async def list_with_filters(self, *, page=1, **_):
        return (self.filas, len(self.filas)) if page == 1 else ([], len(self.filas))

    async def list_for_export(self, **_):
        # La exportación de reportes y de la cola lee todas sus filas de una vez
        # (cambio `rendimiento`); el doble ofrece los dos caminos.
        return list(self.filas)


async def sin_auditoria(db, **_):
    return None


async def filas_del_csv(generador) -> list[dict]:
    cabecera, *resto = [fila async for fila in generador]
    return [dict(zip(cabecera, fila, strict=True)) for fila in resto]


def un_evento(estudiante: uuid.UUID, sesion: uuid.UUID) -> SimpleNamespace:
    return SimpleNamespace(
        id=uuid.uuid4(),
        event_type="risk_detected",
        session_id=sesion,
        user_id=estudiante,
        payload={"severity": 5},
        status="active",
        created_at=datetime.now(UTC),
    )


class TestLoQueSaleEnElCsv:
    async def test_la_cola_de_crisis_no_lleva_seudonimos(self, monkeypatch):
        # Desde el 2026-10-13 no lleva ni el de la persona (`eventos-sin-llaves`:
        # era fijo, y con él se juntaban los eventos de alguien) ni el de la
        # conversación (`eventos-sueltos`: se vaciaba al borrarla).
        monkeypatch.setattr(safety_events_service, "audit_log_action", sin_auditoria)
        estudiante, sesion = uuid.uuid4(), uuid.uuid4()
        servicio = AdminSafetyEventsService(BaseFalsa())
        servicio.repo = RepoFalso([un_evento(estudiante, sesion)])

        (fila,) = await filas_del_csv(servicio.export_csv_rows(None, None, None, None, None, admin_id=uuid.uuid4()))

        assert not [columna for columna in fila if columna.endswith("_hash")], list(fila)
        for valor in (estudiante, sesion):
            for espacio in (EVENTOS, INVESTIGACION):
                assert seudonimo(valor, ambito=espacio) not in fila.values()

    async def test_metricas_seguridad_firma_en_eventos(self):
        # La otra salida de los mismos eventos. Si se quedara en el espacio de
        # investigación, la pestaña Estudio la invertiría.
        estudiante, sesion = uuid.uuid4(), uuid.uuid4()
        evento = un_evento(estudiante, sesion)

        class Base:
            async def execute(self, stmt):
                return FakeResult([evento])

        servicio = AdminMetricsService(Base())

        async def todos_elegibles(columna):
            return true()

        servicio.research_user_id_filter = todos_elegibles

        (fila,) = await filas_del_csv(servicio.export_csv("safety", None, None))

        assert fila["event_id_hash"] == seudonimo(evento.id, ambito=EVENTOS)
        assert fila["event_id_hash"] != seudonimo(evento.id, ambito=INVESTIGACION), (
            "los eventos vuelven a compartir espacio con las métricas, que el administrador puede invertir"
        )
        # Ni la persona (`eventos-sin-llaves`) ni la conversación (`eventos-sueltos`).
        assert "user_id_hash" not in fila and "session_id_hash" not in fila

    async def test_reportes_escribe_en_su_propio_espacio(self, monkeypatch):
        monkeypatch.setattr(reports_service, "audit_log_action", sin_auditoria)
        quien = uuid.uuid4()
        reporte = SimpleNamespace(
            id=uuid.uuid4(),
            reporter_id=quien,
            message_id=uuid.uuid4(),
            reason="inapropiado",
            severity=None,
            status="pending",
            created_at=datetime.now(UTC),
            updated_at=None,
        )
        servicio = AdminReportsService(BaseFalsa())
        servicio.repo = RepoFalso([reporte])

        (fila,) = await filas_del_csv(servicio.export_csv_rows(None, None, None, None, None, admin_id=uuid.uuid4()))

        assert fila["reporter_id_hash"] == seudonimo(quien, ambito=REPORTES)
        assert fila["reporter_id_hash"] != seudonimo(quien, ambito=INVESTIGACION), (
            "el CSV de reportes vuelve a servir de tabla inversa para las métricas"
        )


class TestLaRutaDeLaPestanaEstudio:
    def test_lo_que_importa_el_administrador_no_invierte_los_eventos(self):
        """La ruta que encontró la segunda revisión, con lo que el administrador tiene.

        Importa un CSV con `email, instrument, phase, score, administered_at`;
        la pestaña Estudio exporta `user_id_hash, instrument, phase, score,
        administered_at`. Casando por las cuatro columnas comunes sale correo
        ↔ seudónimo de investigación. Hasta el 2026-09-22, los eventos
        compartían ese espacio.
        """
        estudiantes = {f"estudiante{i}@academia.umb.edu.co": uuid.uuid4() for i in range(30)}
        importado = {(correo, "PSS", "pre", float(10 + i)) for i, correo in enumerate(estudiantes)}
        exportado = {
            (seudonimo(estudiantes[correo], ambito=INVESTIGACION), instrumento, fase, puntuacion)
            for correo, instrumento, fase, puntuacion in importado
        }
        # El cruce: misma (instrumento, fase, puntuación) → correo.
        por_datos = {(i, f, p): c for c, i, f, p in importado}
        tabla = {s: por_datos[(i, f, p)] for s, i, f, p in exportado}
        assert len(tabla) == len(estudiantes), "el ataque no reconstruyó la tabla: la prueba no mide nada"

        en_eventos = {seudonimo(u, ambito=EVENTOS) for u in estudiantes.values()}

        assert not en_eventos & set(tabla), "la pestaña Estudio vuelve a reidentificar los eventos de crisis"


def llamadas_a_seudonimo(ruta: pathlib.Path) -> list[str | None]:
    """El `ambito` de cada llamada a `seudonimo` del archivo (None si falta)."""
    espacios = []
    for nodo in ast.walk(ast.parse(ruta.read_text(encoding="utf-8"))):
        if isinstance(nodo, ast.Call) and getattr(nodo.func, "id", None) == "seudonimo":
            ambito = next((k.value for k in nodo.keywords if k.arg == "ambito"), None)
            espacios.append(ambito.id if isinstance(ambito, ast.Name) else None)
    return espacios


class TestLaGuardaEstatica:
    def test_cada_archivo_escribe_en_sus_espacios(self):
        for relativa, esperados in ESPACIOS_DE_CADA_ARCHIVO.items():
            espacios = llamadas_a_seudonimo(APP / relativa)
            assert espacios, f"{relativa} ya no llama a `seudonimo`: actualiza el mapa"
            assert set(espacios) == esperados, f"{relativa} escribe en {set(espacios)}, debería ser {esperados}"

    def test_no_hay_exportaciones_sin_decidir(self):
        con_seudonimos = {
            str(ruta.relative_to(APP))
            for ruta in APP.rglob("*.py")
            if ruta.name != "anonimizacion.py" and llamadas_a_seudonimo(ruta)
        }
        sin_decidir = con_seudonimos - set(ESPACIOS_DE_CADA_ARCHIVO)
        assert not sin_decidir, (
            f"{sorted(sin_decidir)} llama a `seudonimo` y no está en ESPACIOS_DE_CADA_ARCHIVO. "
            "Decide su espacio: si el administrador puede invertir esa exportación, no puede "
            "compartirlo con los eventos de seguridad (ver app/core/anonimizacion.py)."
        )
