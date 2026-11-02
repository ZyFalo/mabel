## REMOVED Requirements

### Requirement: La comparación pre/post elige la prueba según la normalidad de las diferencias
**Reason**: `_compute_paired_block` (d de Cohen pareada, Shapiro-Wilk, Wilcoxon y t pareada) solo la alimentaba la pestaña «Estudio» de Métricas, que el cambio `retiro-del-estudio` retira junto con las tablas de los instrumentos (decisión 63 del PO). La comparación de los cuestionarios del estudio se hace fuera de la aplicación; con ella sale la dependencia `scipy`.
**Migration**: El análisis de la tesis se hace sobre las respuestas del formulario, fuera del sistema. Los valores de referencia que fijaban las pruebas (el conjunto `sleep` de Student, 1908, con d_z = 1,2846 y Wilcoxon p = 2/2⁹) quedan en el historial de git, en `backend/tests/test_estadistica_de_la_tesis.py`.

### Requirement: No quedan estadísticas muertas con aproximación normal
**Reason**: Fijaba que `_paired_stats` y `_normal_two_tail_p` no volvieran a `metrics_service.py`. El módulo ya no calcula ninguna estadística de comparación: la guarda queda subsumida por la del cambio `retiro-del-estudio`, que impide que el servidor vuelva a nombrar `_compute_paired_block` o a importar `scipy` (requisito «El servidor no guarda ni lee instrumentos del estudio» de `datos-de-investigacion`).
**Migration**: Ninguna.
