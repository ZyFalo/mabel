"""Las superficies de Métricas, una por módulo (cambio `archivos-grandes`, 2026-11-03).

`services/admin/metrics_service.py` tenía 1 111 líneas con el Resumen, las cuatro
pestañas y la exportación en una sola clase. Se partió moviendo el código tal cual,
con el mismo SQL y las mismas llamadas a `research_user_id_filter`:

- `fechas.py`: el día de Bogotá de las métricas y el reloj (`_utc_now` y
  `_bogota_today`, que las pruebas paran sustituyéndolos en este módulo);
- `base.py`: `SuperficieDeMetricas`, la sesión y la regla de elegibilidad de la
  petición;
- `resumen.py`, `uso.py`, `bienestar.py`, `rendimiento.py`, `seguridad.py` y
  `exportacion.py`: una superficie cada uno.

`AdminMetricsService` reúne las seis y conserva sus métodos públicos.
"""
