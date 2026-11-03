"""El día del estudio se cuenta en hora de Bogotá.

Qué protege (cambio `limpieza-previa`, hallazgo T-3). Todo «hoy», «últimos 30
días» o cubo por día del panel se ancla a America/Bogota. Anclarlo al reloj del
servidor (UTC en Railway) movía cinco horas de actividad al día siguiente: lo que
pasaba entre las 19:00 y las 23:59 de Bogotá caía en el día de mañana.

Este archivo tuvo, hasta el 2026-10-18, las pruebas de la comparación pre/post de
la tesis (d de Cohen, Shapiro-Wilk, Wilcoxon y t pareada, contra el conjunto
`sleep` de Student, 1908). Salieron con la pestaña «Estudio» (cambio
`retiro-del-estudio`, decisión 63 del PO): el análisis de los cuestionarios se
hace fuera de la aplicación. Quedan en el historial de git.
"""

from __future__ import annotations

from datetime import UTC, date, datetime

# El día de Bogotá de las métricas vive en `metricas/fechas.py` desde el 2026-11-03 (cambio `archivos-grandes`).
from app.services.admin.metricas import fechas

INSTANTE = datetime(2026, 10, 2, 3, 0, tzinfo=UTC)  # en Bogotá, 2026-10-01 a las 22:00


class _RelojEnUTC(datetime):
    """El reloj de un servidor en UTC (Railway), parado en `INSTANTE`."""

    @classmethod
    def now(cls, tz=None):
        return INSTANTE.astimezone(tz) if tz is not None else INSTANTE.replace(tzinfo=None)


class _FechaDelServidor(date):
    @classmethod
    def today(cls):
        return INSTANTE.date()


def test_hoy_es_el_dia_de_bogota_a_las_tres_utc(monkeypatch):
    monkeypatch.setattr(fechas, "datetime", _RelojEnUTC)
    monkeypatch.setattr(fechas, "date", _FechaDelServidor)

    assert fechas._bogota_today() == date(2026, 10, 1)
    # Y los últimos 30 días, sin fechas pedidas, terminan ese día.
    assert fechas._date_range(None, None) == (date(2026, 9, 1), date(2026, 10, 1))
