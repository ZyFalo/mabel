"""El contrato de las métricas del panel (T-2, cambio `contratos-en-las-fronteras`).

Por qué existe. Las cinco rutas de métricas (el Resumen y las pestañas Uso,
Bienestar, Rendimiento y Seguridad) devolvían `dict[str, Any]`: el contrato
publicaba un objeto cualquiera, y la forma real vivía repartida entre el servicio y
las interfaces escritas a mano del panel. Divergieron más de una vez:
`sessions_per_user_distribution.map is not a function` (el servicio mandaba un
diccionario y el panel esperaba una lista), la tasa de infracciones cien veces más
pequeña, la leyenda del donut con un `type` que nadie enviaba.

Cómo se usa. Las rutas declaran `response_model=` con estos modelos, y el servicio
(`services/admin/metrics_service.py`) sigue devolviendo diccionarios: el contrato
va en la ruta y no toca las consultas (D4). Para los mismos datos, la respuesta es
la misma byte a byte que con la anotación `dict[str, Any]`: los campos van en el
orden en que el servicio arma cada diccionario, y los tipos numéricos son los que
produce (`int` para los recuentos, `float` para medias, porcentajes y latencias
medias, que el servicio pasa siempre por `float()` o `round()`). Lo comprueban
`tests/test_contrato_de_metricas.py` y, con filas de verdad,
`tests/postgres/test_contrato_de_metricas_en_postgres.py`.

Dos reglas más:
- **Una clave sin contrato hace fallar la respuesta** (`extra="forbid"`): si el
  servicio añade una clave y nadie la declara aquí, las pruebas caen, en vez de que
  la clave desaparezca en silencio de lo que recibe el panel.
- **El Resumen es la única respuesta con una clave que puede faltar**:
  `safety_hidden_for_cohort` solo viaja con grupo (R2-1), y su ruta declara
  `response_model_exclude_unset=True`. Las cinco cifras de seguridad llegan nulas
  con grupo, presentes: no se usa `exclude_none`.

Los nombres de los campos son los del cable y no se tocan; las clases, de un módulo
de dominio nuevo, en español.
"""

import uuid
from datetime import date
from typing import Literal

from pydantic import ConfigDict

from app.schemas.contrato import Respuesta, RespuestaConClavesOpcionales
from app.schemas.vocabularios import EstadoDeEvento


class _Metrica(Respuesta):
    """Una pieza de una métrica: se serializa entera y no admite claves sin declarar."""

    model_config = ConfigDict(extra="forbid")


# --- Series y piezas compartidas ---


class RecuentoPorDia(_Metrica):
    """Un día (de Bogotá, `YYYY-MM-DD`) y cuántos hubo."""

    # Texto y no fecha: el servicio da "" a un día que la base devolviera nulo.
    date: str
    count: int


class LatenciaMediaPorDia(_Metrica):
    date: str
    avg_ms: int


class EventosPorTipo(_Metrica):
    # Texto libre: `safety_events.event_type` no tiene CHECK (vocabularios, D2).
    event_type: str
    count: int


# --- El Resumen (`GET /admin/dashboard`) ---


class EventoReciente(_Metrica):
    """Uno de los últimos eventos de seguridad, como lo ve el administrador: el día y no la hora."""

    id: uuid.UUID
    event_type: str
    severity: int | None
    status: EstadoDeEvento
    created_on: date | None


class ResumenDelPanel(RespuestaConClavesOpcionales):
    """El Resumen. Con grupo, las cinco cifras de seguridad llegan nulas y `safety_hidden_for_cohort` en `true`."""

    model_config = ConfigDict(extra="forbid")

    total_users: int
    users_new_this_week: int
    sessions_today: int
    safety_events_today: int | None
    safety_events_active: int | None
    reports_pending: int
    # Nula sin respuestas medidas en los 30 días (2026-12-02): era 0, y el panel
    # pintaba «0,00 s» con el punto verde del objetivo sobre «Sin tiempos medidos».
    latency_avg_ms: int | None
    rating_avg_30d: float | None
    rating_count_30d: int
    sessions_per_day_30d: list[RecuentoPorDia]
    latency_per_day_30d: list[LatenciaMediaPorDia]
    safety_events_by_type_30d: list[EventosPorTipo] | None
    guardrails_activations_14d: list[RecuentoPorDia] | None
    last_5_safety_events: list[EventoReciente] | None
    # Solo con grupo (R2-1). Sin grupo no viaja: la ruta serializa con `exclude_unset`.
    safety_hidden_for_cohort: bool = False


# --- Uso (`GET /admin/metrics/usage`) ---


class TramoDeSesiones(_Metrica):
    bucket: Literal["1-2", "3-5", "6-10", "10+"]
    count: int


class MetricasDeUso(_Metrica):
    active_users_per_day: list[RecuentoPorDia]
    sessions_per_user_distribution: list[TramoDeSesiones]
    avg_messages_per_session: float
    avg_session_duration_minutes: float


# --- Bienestar (`GET /admin/metrics/wellbeing`): solo la Satisfacción (decisión 35) ---


class CorazonesPorValor(_Metrica):
    rating: int
    count: int


class ResumenDeCorazones(_Metrica):
    mean: float | None
    count: int
    distribution: list[CorazonesPorValor]


class MetricasDeBienestar(_Metrica):
    session_rating_summary: ResumenDeCorazones


# --- Rendimiento (`GET /admin/metrics/technical`) ---


class PercentilesPorDia(_Metrica):
    date: str
    p50: float | None
    p95: float | None
    p99: float | None


class FichasPorDia(_Metrica):
    date: str
    prompt_tokens: int
    completion_tokens: int


class MetricasTecnicas(_Metrica):
    latency_percentiles_per_day: list[PercentilesPorDia]
    pct_turns_under_20s: float
    tokens_per_day: list[FichasPorDia]


# --- Seguridad (`GET /admin/metrics/safety`) ---


class ClaveFrecuente(_Metrica):
    keyword: str
    count: int
    # Puntos porcentuales (0-100), como `infraction_rate` y `pct_turns_under_20s`.
    percentage: float


class MetricasDeSeguridad(_Metrica):
    safety_events_per_day: list[RecuentoPorDia]
    guardrails_type_distribution: list[EventosPorTipo]
    # Puntos porcentuales; nulo si no hubo ninguna respuesta en el rango.
    infraction_rate: float | None
    top_keywords: list[ClaveFrecuente]
