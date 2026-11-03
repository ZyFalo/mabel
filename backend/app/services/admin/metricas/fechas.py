"""El día de Bogotá de las métricas, y su reloj.

Las cotas y el día de cada agregado del panel. Se movieron tal cual desde
`metrics_service.py` el 2026-11-03 (cambio `archivos-grandes`). Las superficies
leen `_utc_now` y `_bogota_today` a través de este módulo, y `_date_range` y
`_bogota_window_start` los llaman desde aquí: las pruebas que necesitan un día fijo
sustituyen las dos funciones en este módulo y paran todas las superficies a la vez.
"""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from typing import Any

from sqlalchemy import func

from app.core.fechas import (
    BOGOTA,
    ZONA_DE_BOGOTA,
    dia_de_bogota_sql,
    fin_del_dia_en_bogota,
    inicio_del_dia_en_bogota,
)

# Pilot study runs in Bogotá. All admin "today / last 30 days / per-day bucket"
# semantics MUST be anchored to America/Bogota — anchoring to UTC produces a
# 5-hour cutoff bug: events created between 19:00–23:59 hora Bogotá (= 00:00–
# 04:59 UTC next day) get classified into the wrong day, and the "hoy" filter
# loses the last 5 hours of activity. Per the cohort coordinator decision
# this is the canonical timezone for every aggregation surfaced in the
# admin panel.
# La zona es una sola para todo el servidor y vive en `core/fechas.py`: con una
# copia en cada módulo, el día que se ve en la cola, el día que la ordena y el
# día que la filtra podían dejar de ser el mismo sin que nada fallara.
BOGOTA_TZ = BOGOTA
BOGOTA_TZ_NAME = ZONA_DE_BOGOTA


def _utc_now() -> datetime:
    return datetime.now(UTC)


def _bogota_today() -> date:
    """Calendar date 'today' in America/Bogota.

    Using `date.today()` would read the server clock in its local timezone
    (UTC inside Docker / Railway), which is wrong: a request issued at 21:00
    hora Bogotá would set `today` to the NEXT day, losing 5 hours of
    aggregated activity.
    """
    return datetime.now(BOGOTA_TZ).date()


def _date_range(from_date: date | None, to_date: date | None) -> tuple[date, date]:
    """Normalize from/to. Default last 30 days inclusive (Bogotá-anchored)."""
    today = _bogota_today()
    to_d = to_date or today
    from_d = from_date or (to_d - timedelta(days=30))
    if from_d > to_d:
        from_d, to_d = to_d, from_d
    return from_d, to_d


def _to_dt(d: date, end: bool = False) -> datetime:
    """Convert a calendar date to a Bogotá-aware bound for TIMESTAMPTZ queries.

    Before the TZ fix this anchored the bound to UTC, so the "to" bound for
    "today" was 23:59:59 UTC = 18:59:59 hora Bogotá: events between 19:00 and
    23:59 hora Bogotá were silently filtered out.

    Las dos cotas son las de `app/core/fechas.py`, las mismas que usan los
    filtros de la cola, Reportes, Usuarios y la Bitácora: esta función tenía
    su propia copia (hallazgo 6 de la revisión de código de la rama
    `repaso-del-panel`), y la vigila `tests/test_un_solo_corte_del_dia.py`.
    """
    cota = fin_del_dia_en_bogota(d) if end else inicio_del_dia_en_bogota(d)
    assert cota is not None  # `d` nunca es nulo aquí
    return cota


def _bogota_day_trunc(col):
    """`date_trunc('day', col AT TIME ZONE 'America/Bogota')` for daily bucketing.

    Postgres `date_trunc('day', tstz_col)` truncates by UTC day. To get
    Bogotá-aligned daily buckets (so 21:00 hora Bogotá doesn't roll into the
    next day) we shift to local time first. The result is a naive timestamp
    representing the Bogotá-local start-of-day, which `_date_str` formats
    as YYYY-MM-DD without further conversion.

    La expresión vive en `core/fechas.py`: es la misma con la que el
    repositorio ordena la cola de eventos.
    """
    return dia_de_bogota_sql(col)


def _bogota_date_of(col):
    """`(col AT TIME ZONE 'America/Bogota')::date` — for equality with a date.

    Used by KPIs that compare against `_bogota_today()` (e.g. "sessions today").
    Without this, `func.date(SessionModel.started_at)` would extract the UTC
    calendar date and mis-bucket evening Bogotá traffic into tomorrow.
    """
    return func.date(func.timezone(BOGOTA_TZ_NAME, col))


def _date_str(d: Any) -> str:
    """Format a datetime/date from date_trunc as YYYY-MM-DD.

    `_bogota_day_trunc` returns a naive timestamp (Postgres `timezone(tz, col)`
    drops the offset after converting), so the wall-clock day is already the
    Bogotá day — no extra conversion required.
    """
    if d is None:
        return ""
    if isinstance(d, datetime):
        return d.date().isoformat()
    if isinstance(d, date):
        return d.isoformat()
    return str(d)


def _bogota_date_str(dt: datetime | None) -> str:
    """Format an aware UTC datetime as the Bogotá-local YYYY-MM-DD.

    Used by CSV export rows that aggregate by calendar day from raw
    TIMESTAMPTZ columns: asyncpg returns those as `datetime` with
    `tzinfo=UTC`, so a naive `.date()` would silently use the UTC date.
    """
    if dt is None:
        return ""
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    return dt.astimezone(BOGOTA_TZ).date().isoformat()


def _bogota_iso_str(dt: datetime | None) -> str:
    """Format an aware datetime as an ISO 8601 string in America/Bogota.

    The CSV export emits both a calendar `date` column (Bogotá-local, via
    `_bogota_date_str`) AND raw start/end ISO timestamps. Before this helper
    those raw timestamps were emitted as `.isoformat()` straight from asyncpg
    (which returns TIMESTAMPTZ with `tzinfo=UTC`), so a session started at
    2026-05-23T03:30:00+00:00 would show up alongside `date=2026-05-22` —
    same instant, different calendar day, looking like a corrupt export to
    researchers reconciling the columns in Excel. We now render both
    sides of the row in the same timezone so the `date` column matches
    the wall-clock displayed in `started_at`/`ended_at`.
    """
    if dt is None:
        return ""
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    return dt.astimezone(BOGOTA_TZ).isoformat()


def _bogota_window_start(days: int) -> datetime:
    """Aware-Bogotá datetime for the start of the day `days` ago.

    The dashboard KPIs feed rolling windows into series that bucket by
    `_bogota_day_trunc`. Anchoring the WHERE bound to `datetime.now(UTC)`
    while the GROUP BY uses Bogotá midnight creates partial-day buckets at
    the edges (0–5 h short), so the leftmost daily bar silently undercounts
    whenever the request fires before 05:00 UTC (= midnight Bogotá). Using
    Bogotá midnight as the window edge keeps the bucket and the window
    aligned, so the leftmost bar always covers a full Bogotá day.
    """
    return _to_dt(_bogota_today() - timedelta(days=days))
