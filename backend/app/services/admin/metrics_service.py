"""Admin Metrics service — Capability 4 (admin-metrics) + Fase 8.1 (research).

Aggregations for dashboard KPIs and 4 metrics tabs (Uso, Bienestar, Tecnicas,
Seguridad). Implements D-11 (raw SQL aggregations, no caching), D-03 (never
serialize messages.content), D-08 (CSV anonymization).

Nada de aquí lee el check-in (cambio `alcances-del-admin`, decisión 35 del
PO, 2026-10-17): con un grupo de una persona, con el CSV de Bienestar unido al
de Uso o con un día de un solo check-in, el administrador llegaba a lo que un
estudiante con nombre había respondido antes de conversar. Bienestar se queda
con la Satisfacción, y los check-ins de la tesis salen de
`scripts/checkins_de_la_tesis.py`, una sola vez, al cierre.

Tampoco hay pestaña «Estudio» (cambio `retiro-del-estudio`, decisión 63 del
PO, 2026-10-18): los cuestionarios del estudio se hacen y se analizan fuera de
la aplicación, así que el servidor ya no guarda ni lee el SUS, el bienestar
antes y después ni la rúbrica de empatía, ni calcula la comparación pre/post de
la tesis. El Resumen tampoco lleva el SUS.
"""

from __future__ import annotations

from app.services.admin.metricas.bienestar import MetricasDeBienestar
from app.services.admin.metricas.exportacion import ExportacionDeMetricas
from app.services.admin.metricas.rendimiento import MetricasDeRendimiento
from app.services.admin.metricas.resumen import MetricasDelResumen
from app.services.admin.metricas.seguridad import MetricasDeSeguridad
from app.services.admin.metricas.uso import MetricasDeUso


class AdminMetricsService(
    MetricasDelResumen,
    MetricasDeUso,
    MetricasDeBienestar,
    MetricasDeRendimiento,
    MetricasDeSeguridad,
    ExportacionDeMetricas,
):
    """El servicio de Métricas del panel: el Resumen, las cuatro pestañas y su exportación.

    Cada superficie vive en su módulo de `services/admin/metricas/` desde el 2026-11-03
    (cambio `archivos-grandes`), con el código tal cual; esta clase las reúne y conserva
    la interfaz de siempre (`AdminMetricsService(db, eligibility=None)` y sus métodos).
    Todas comparten la sesión y la regla de elegibilidad de la petición
    (`SuperficieDeMetricas`): una carga del Resumen que pide el filtro en varias
    superficies hace una sola consulta de elegibilidad.
    """
