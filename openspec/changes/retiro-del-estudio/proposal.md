## Why

El PO decidió (decisión 63, `docs/PLAN_DE_CIERRE_2026-10-13.md` §2) que los cuestionarios del estudio se hacen y se analizan fuera de la aplicación, en Google Forms (decisiones 64 a 66: solo cuestionario final, empatía preguntada a los estudiantes, bienestar con una pregunta retrospectiva). La aplicación dejó de ser el lugar donde se cargan resultados. Y todo lo que existe para cargarlos y analizarlos quedó sin dueño:

- **Una ruta de escritura sin quien la use**: `POST /admin/study-imports` (un CSV de hasta 1 MiB con `multipart`), con su servicio de 930 líneas, sus esquemas, su tope de cuerpo propio en `main.py`, su acción de bitácora `study_import` y su dependencia `python-multipart`.
- **Una pestaña y un número que leen de ella**: la pestaña «Estudio» de Métricas (`GET /admin/metrics/study` y `export.csv?tab=study`), el SUS del Resumen (`sus_avg`) y la estadística pre/post de la tesis (`_compute_paired_block`: d de Cohen, Shapiro-Wilk, Wilcoxon y t pareada, con su dependencia `scipy`).
- **Dos tablas que nada más escribe ni lee**: `survey_responses` (los instrumentos importados) y `empathy_ratings` (la rúbrica de empatía). La rúbrica ya no tiene interfaz desde el 2026-09-13 y su única lectura era la pestaña «Estudio»; la decisión 64 retira además la rúbrica aplicada por el equipo.
- **Un detector de 731 líneas que las vigila**: `backend/tests/test_datos_de_investigacion.py` impide que alguna consulta de esas dos tablas se salte el filtro de consentimiento para investigación. Sin las tablas, no vigila nada.

Dejarlo sería mantener, durante el estudio, una superficie que acepta archivos de un administrador, escribe en tablas de investigación y calcula cifras de la tesis que nadie va a usar: más código que proteger, más cosas que explicar a un jurado y una tabla `survey_responses` que el PO tendría que limpiar a mano con los datos de prueba.

Este cambio es **solo el servidor** (FastAPI, SQLAlchemy, Alembic, PostgreSQL). El cliente (la página «Cargar datos del estudio», la pestaña «Estudio» y la tarjeta del SUS) lo retira el agente «D1-panel» en su propio cambio.

### Lo que se queda

- **Los grupos de cuentas** (`users.cohort`): se asignan desde la ficha del estudiante, filtran Uso, Bienestar, Rendimiento y el Resumen, y no cambian.
- **La valoración al terminar una sesión** (`session_ratings`, la Satisfacción): la pestaña Bienestar y la tarjeta «Satisfacción» del Resumen no cambian.
- **El bloqueo del estudio** (`study_lock_enabled`, que protege el vocabulario de riesgo): es de la configuración, no de los instrumentos.
- **La regla de quién entra en la investigación** (`consent_eligibility`): sigue filtrando Uso, Rendimiento, Bienestar y el Resumen.

### Hallazgos y su estado el 2026-10-18

Verificado sobre `618a71d` (`release/testing`), con una base desechable creada solo con las migraciones hasta la 015.

| Qué | Dónde está hoy | Nota |
|---|---|---|
| Ruta de importación | `routers/admin/study_imports_router.py` (108 líneas), `services/admin/study_import_service.py` (930), `schemas/admin.py:618-661` (`StudyImportRowResult`, `StudyImportReport`), `main.py:25`, `:38`, `:150-162` (su tope de cuerpo) y `:273` | Única vía de escritura hacia las dos tablas. Escribe la acción `study_import` (`audit_service.py:91`) |
| Pestaña «Estudio» | `metrics_router.py:150-157` (`GET /admin/metrics/study`), `:164` (`tab=study` en el CSV); `metrics_service.py`: `metrics_study` (`:960`), el CSV (`:1168`), `_sus_scores` (`:1286`), `_wellbeing_pairs` y `_wellbeing_pair_data` (`:1305-1346`) | `export.csv?tab=wellbeing` ya responde 422 desde `alcances-del-admin`; `study` pasa a lo mismo |
| El SUS del Resumen | `metrics_service.py:388-389` y `:448` (`sus_avg`) | El Resumen lo calcula con `_sus_scores` |
| Estadística pre/post | `metrics_service.py:153-250` (`_safe_mean`, `_compute_paired_block`, `_bucket_score`), `scipy_stats` en `:32` | Solo la usa `metrics_study`. `np.mean` sigue en `metrics_usage` (`:576`), así que `numpy` se queda |
| Repositorio de empatía | `repositories/empathy_rating_repository.py` (116 líneas) | Única lectura de `empathy_ratings`; solo la llama `metrics_study` |
| Modelos | `models/survey_response.py`, `models/empathy_rating.py`, `models/__init__.py` | Ninguna otra tabla tiene claves foráneas hacia ellas (comprobado en `pg_catalog`) |
| El detector | `tests/test_datos_de_investigacion.py` (731 líneas, 29 formas sintéticas) | `capas-y-transacciones` (A-2b) pensaba extenderlo a `sessions`, `messages` y `session_ratings`: ver «Impacto en otros cambios abiertos» en `design.md` |
| Limpieza de los datos de prueba | `scripts/limpieza_de_datos_de_prueba.sql:99,104-105` (`tablas`, `vaciadas`) | Aborta si la base tiene una tabla que no conoce, y también si nombra una que no existe |

Esfuerzo: **6-9 h** con la migración, las pruebas y la documentación.

## What Changes

- **Se retira la importación.** Desaparecen la ruta `/admin/study-imports`, `study_imports_router.py`, `study_import_service.py`, sus esquemas y el tope de cuerpo de `main.py` (queda el del chat, 1 MiB). La acción `study_import` sale de `ALLOWED_ACTIONS`: nada la escribe, y la prueba del vocabulario de la bitácora exige que cada acción tenga quien la escriba. Las filas que ya existan con esa acción se siguen leyendo en la bitácora como texto.
- **Se retira la pestaña «Estudio» del servidor.** `GET /admin/metrics/study` desaparece (404) y `export.csv?tab=study` responde 422, como `tab=wellbeing`. Salen `metrics_study`, el CSV de la pestaña, `_sus_scores`, `_wellbeing_pairs`, `_wellbeing_pair_data`, `_safe_mean`, `_compute_paired_block` y `_bucket_score`, y con ellos `EmpathyRatingRepository`.
- **El Resumen pierde `sus_avg`.** La clave deja de existir en `GET /admin/dashboard` (no llega nula: no está).
- **Se retiran las dos tablas, con una migración reversible.** `016_retiro_del_estudio` hace `DROP TABLE survey_responses` y `DROP TABLE empathy_ratings` (sin `CASCADE`: si algo dependiera de ellas, aborta). Su bajada las recrea **vacías**, con su estructura, sus restricciones y sus índices exactos de la 015, para que `alembic downgrade base` siga funcionando. Los datos no vuelven. Salen `SurveyResponse` y `EmpathyRating`.
- **La limpieza de los datos de prueba deja de nombrarlas.** `tablas` y `vaciadas` de `limpieza_de_datos_de_prueba.sql` pierden las dos tablas, y sus pruebas (`CIFRAS`, `_sembrar`, la que compara las tablas del modelo con las del SQL) con ellas. Las guardas siguen igual. El orden de despliegue queda escrito: primero la migración, después la limpieza.
- **Se retiran las dependencias que solo ellas usaban.** `scipy` (la estadística) y `python-multipart` (el `multipart` de la importación) salen de `requirements.txt` y de los dos bloqueos, regenerados con `uv`. `numpy` se queda: lo usa Uso.
- **Se retira el detector de lecturas de investigación** (`test_datos_de_investigacion.py`) y el requisito de `datos-de-investigacion` que lo sostenía, y nace uno que vigila lo contrario: que el servidor no guarda ni lee instrumentos del estudio.

## Capabilities

### New Capabilities

Ninguna.

### Modified Capabilities

- `datos-de-investigacion`: se retira «Toda lectura analítica de los datos del estudio aplica el filtro de elegibilidad» (sus dos tablas ya no existen) y se añade «El servidor no guarda ni lee instrumentos del estudio».
- `estadistica-de-la-tesis`: se retiran «La comparación pre/post elige la prueba según la normalidad de las diferencias» y «No quedan estadísticas muertas con aproximación normal». Se queda «Los días del estudio se cuentan en hora de Bogotá».
- `exportaciones-csv`: «Ningún CSV lleva datos del check-in» ahora admite solo `usage`, `technical` y `safety`; `study` y `wellbeing` responden 422.
- `privacidad-d29`: «El administrador no recibe datos del check-in» cuenta cuatro pestañas de Métricas y tres CSV.
- `admin-ui`: «Dashboard ejecutivo brand-styled» pasa a seis tarjetas, sin «Usabilidad (SUS)», y «Métricas con tabs A-E brand» a cuatro pestañas. Lo implementa D1-panel; el contrato que lo exige vive aquí porque el servidor deja de enviar `sus_avg`.
- `database-models`: se retiran «Survey responses model (9 columns)», «All 20 explicit indices from DDL» y «All 7 UNIQUE constraints» (enumeran el DDL de la fase 1, con las dos tablas), y se añade «El modelo no define las tablas del estudio».
- `database-migrations`: se añade «La migración 016 retira las tablas del estudio y se puede deshacer».

## Impact

- **Backend**:
  - se borran `routers/admin/study_imports_router.py`, `services/admin/study_import_service.py`, `repositories/empathy_rating_repository.py`, `models/survey_response.py` y `models/empathy_rating.py`;
  - se editan `main.py` (el router, el tope y sus importaciones), `routers/admin/metrics_router.py`, `services/admin/metrics_service.py` (de 1417 a unas 1000 líneas), `schemas/admin.py`, `models/__init__.py`, `services/audit_service.py`, `services/consent_eligibility.py` (la matriz de superficies, solo comentarios) y `core/fechas.py` y `core/anonimizacion.py` (solo comentarios);
  - nueva migración `alembic/versions/016_retiro_del_estudio.py`.
- **Datos**: la migración borra el contenido de `survey_responses` y `empathy_ratings`. En producción es lo que dejaron las pruebas (el PO lo confirmó: todo lo que hay son datos de prueba), y la copia de la base previa a la limpieza (`docs/DEPLOY_RUNBOOK.md` §7.bis) cubre el resto. La bajada no los devuelve.
- **API**: desaparecen `POST /admin/study-imports` y `GET /admin/metrics/study`; `export.csv?tab=study` pasa de 200 a 422; `GET /admin/dashboard` pierde `sus_avg`. Quien llamaba a esas rutas es solo el cliente, que retira D1-panel.
- **Dependencias**: `scipy` y `python-multipart` salen de `requirements.txt`, `requirements.lock` y `requirements-dev.lock`.
- **Pruebas**:
  - nuevas: `backend/tests/test_retiro_del_estudio.py`;
  - se borran: `test_datos_de_investigacion.py`;
  - se acortan: `test_estadistica_de_la_tesis.py`;
  - se ajustan: `test_tope_del_cuerpo.py`, `test_espacios_de_seudonimos.py`, `test_checkin_fuera_del_panel.py`, `test_exportaciones_sin_clave.py`, `test_role_guards.py`, `test_admin_no_message_content.py` y las dos de la limpieza (`test_limpieza_de_datos_de_prueba.py` y su prueba con PostgreSQL).
- **Documentación**: `docs/DB_SCHEMA.md` (Evo 016 y los recuentos), `db/schema_postgresql.sql`, `docs/API_REFERENCE.md`, `docs/BACKEND_SERVICES.md`, `docs/DATA_RETENTION_POLICY.md`, `docs/DEPLOY_RUNBOOK.md`, `docs/TECH_STACK.md`, `docs/LOCAL_DEV_SETUP.md` si nombra las dependencias, y `CLAUDE.md`. `docs/ADMIN_PANEL.md` §6.6, §7 y §8.bis son de D1-panel.
- **Cliente**: ninguno aquí. D1-panel tiene que dejar de pedir `GET /admin/metrics/study`, `sus_avg` y `/admin/study-imports`, y quitar `study_import` del filtro de acciones de `AuditLogs.tsx` (su prueba `filtro-de-acciones-de-la-bitacora.test.tsx` lee `ALLOWED_ACTIONS` y falla mientras la ofrezca).

## Decisiones del PO que aplica

- **Decisión 63**: el estudio sale de la aplicación; se retiran la carga, la pestaña, el SUS y las dos tablas; se quedan los grupos y la valoración de sesión.
- **Decisión 64**: la empatía se mide en la encuesta final preguntando a los estudiantes; ya no hay rúbrica del equipo (de ahí `empathy_ratings`).
- **Decisión 5 (2026-10-13)**: limpieza completa de producción justo antes del estudio. Este cambio la ajusta a las 13 tablas del modelo que quedan.
- **Decisión 27 (2026-10-13)**: cada bloque validado se despliega y se avisa después. Aquí el despliegue lleva una migración que borra tablas: ver el orden en `design.md` (D8).

## Qué NO se hace

- **No se toca el cliente ni `docs/ADMIN_PANEL.md` §6.6, §7 y §8.bis**: son de D1-panel.
- **No se toca `users.cohort`, `session_ratings`, `study_lock_enabled` ni `consent_eligibility`.**
- **No se reemplaza el detector de lecturas de investigación** por uno sobre `sessions`, `messages` y `session_ratings`: era el plan de A-2b de `capas-y-transacciones`, que sigue abierto, y esas tres tablas no tenían vigilancia antes de este cambio (no se pierde ninguna). Su código queda en el historial de git.
- **No se reescribe la tesis ni se exporta nada de las dos tablas antes de borrarlas.** Si alguien quiere conservar lo que haya en producción, es la copia de §7.bis o un `COPY` a mano antes de desplegar: el PO dijo que son datos de prueba.
- **No se aplica la migración a la base de desarrollo local** (`mabel_ia`): la usan otros agentes con código que todavía nombra las tablas. La aplica quien integra.
- **No se sustituye `numpy` por la biblioteca estándar** (se queda por `np.mean` en Uso); no es parte de este retiro.
