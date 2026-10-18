Protocolo de cada tarea de código, que no se repite en cada línea:
1. La prueba se escribe primero, y se comprueba que hoy cae con el mensaje esperado.
2. Después, el arreglo.
3. Las suites completas: pytest y ruff (sin caché); con PostgreSQL, la suite de `tests/postgres` con el cerrojo.
4. La mutación del arreglo: revertirlo, ver caer la prueba nombrada, restaurarlo y comprobar con `cmp` que el archivo es idéntico.
5. La documentación en el mismo commit que el código. `python3 scripts/verify_docs.py` en 0.

El esquema se prueba contra una base desechable propia (`retiro_estudio_tmp`, creada y borrada por este cambio) y contra `mabel_flujo_pruebas` (la de las pruebas de PostgreSQL, con el cerrojo `pg.lock`). **La base de desarrollo `mabel_ia` no se toca**: la usan otros agentes con código que todavía nombra las tablas, y la migración la aplica quien integra.

Tres commits (D11 del diseño): este (OpenSpec), el código del servidor, y el esquema.

## 1. Verificar contra el código actual

- [x] 1.1 (2026-10-18) Los llamadores de las dos tablas: `AdminStudyImportService` las escribe; `_sus_scores`, `_wellbeing_pair_data`, el CSV de «Estudio» y `EmpathyRatingRepository.stats()` las leen; nada más (`git grep` de `survey`, `empathy`, `study`, `sus_` y los nombres de los modelos)
- [x] 1.2 (2026-10-18) Ninguna tabla tiene claves foráneas hacia ellas (`pg_constraint.confrelid` en la base desechable en la 015)
- [x] 1.3 (2026-10-18) Recuentos de la 015 en la base desechable (`pg_catalog`): 16 tablas, 124 columnas, 16 PK, 20 FK, 18 CHECK, 7 UNIQUE y 51 índices
- [x] 1.4 (2026-10-18) `DROP TABLE` de las dos toma `ACCESS EXCLUSIVE` sobre `users` y `messages` (medido con `pg_locks` en una transacción deshecha): justifica el `lock_timeout` de la migración
- [x] 1.5 (2026-10-18) Líneas base: `pytest` 3721 pasan, 78 saltadas y 27 xfail; `ruff check --no-cache app tests scripts` limpio
- [x] 1.6 (2026-10-18) `python-multipart` solo lo usa la importación (`UploadFile`, `Form(`, `File(` no aparecen en otro sitio); `scipy` solo la estadística de `metrics_service`; `np.mean` sigue en `metrics_usage`, así que `numpy` se queda. Un `uv pip compile` de prueba con ambas fuera cambia solo esos tres paquetes del bloqueo

## 2. Las pruebas del retiro del servidor, primero

- [x] 2.1 (2026-10-18) `backend/tests/test_retiro_del_estudio.py`: `TestElCsvDeEstudio` (`tab=study` da 422 y no deja fila `export_data`), `TestLaPestanaEstudio` (la ruta JSON no existe y da 404; no está en el OpenAPI), `TestLaImportacion` (ninguna ruta `/admin/study-imports`; el módulo del router no existe), `TestElResumen` (sin `sus_avg`, y ninguna sentencia nombra `survey_responses`), `test_study_import_ya_no_es_una_accion_de_la_bitacora` y `TestLoQueYaNoExiste` (ningún módulo de `app/` nombra los identificadores retirados ni importa `scipy`), más `TestLoQueSeQueda` (los grupos, la Satisfacción, el bloqueo del estudio y las otras pestañas siguen). Antes del retiro caían 17 de 22, cada una con su mensaje (`assert 200 == 422`, `'sus_avg' not in …`, «vuelve a ofrecer la importación»…); las 5 de `TestLoQueSeQueda` pasaban, que es lo que fijan

## 3. El servidor deja de ofrecer la importación y la pestaña

- [x] 3.1 (2026-10-18) Borrar `routers/admin/study_imports_router.py`, `services/admin/study_import_service.py` y `repositories/empathy_rating_repository.py`; los esquemas `StudyImportRowResult` y `StudyImportReport`; el router y el tope de cuerpo de la importación en `main.py` (`MAX_UPLOAD_BYTES`, `KIB`). La acción `study_import` sale de `ALLOWED_ACTIONS`
- [x] 3.2 (2026-10-18) `metrics_router.py`: la ruta `GET /admin/metrics/study` y `"study"` del `Literal` del CSV. `metrics_service.py`: `metrics_study`, el CSV de la pestaña, `_sus_scores`, `_wellbeing_pairs`, `_wellbeing_pair_data`, `_safe_mean`, `_compute_paired_block`, `_bucket_score`, `sus_avg` del Resumen, y las importaciones que queden sin uso (`scipy`, `SurveyResponse`, el repositorio). Los comentarios y docstrings que nombran la pestaña, en `metrics_service.py`, `consent_eligibility.py`, `fechas.py` y `anonimizacion.py`
- [x] 3.3 (2026-10-18) Ajustar las pruebas que nombran lo retirado: `test_tope_del_cuerpo.py` (las tres de la importación y `multipart`), `test_espacios_de_seudonimos.py` (`TestLaRutaDeLaPestanaEstudio`), `test_checkin_fuera_del_panel.py`, `test_exportaciones_sin_clave.py`, `test_role_guards.py` y `test_admin_no_message_content.py`. Acortar `test_estadistica_de_la_tesis.py` a la prueba del día de Bogotá. Borrar `test_datos_de_investigacion.py`. En `test_tope_del_cuerpo.py` nace `test_ninguna_ruta_recibe_multipart`, que avisa si alguna ruta vuelve a recibir archivos (la prueba del 413 manda un cuerpo plano)
- [x] 3.4 (2026-10-18) Dependencias: `scipy` y `python-multipart` fuera de `requirements.txt`; regenerar los dos bloqueos con `uv`; reescribir el comentario de `numpy`. El diff de los bloqueos son tres paquetes (`python-multipart`, y `scipy` en sus dos versiones por marcador de Python); `numpy` queda con una sola razón de ser. Va en el mismo commit que el código del servidor
- [x] 3.5 (2026-10-18) Documentación del servidor: `docs/API_REFERENCE.md`, `docs/BACKEND_SERVICES.md`, `docs/TECH_STACK.md`, `docs/LOCAL_DEV_SETUP.md` si nombra las dependencias, `CLAUDE.md` (Backend Layers y Environment si nombran la importación). **No** `docs/ADMIN_PANEL.md` §6.6, §7 y §8.bis
- [x] 3.6 (2026-10-18) Suites completas (`pytest` 3699 pasan, 78 saltadas y 27 xfail; `ruff check --no-cache` limpio) y mutaciones RE-M1 a RE-M8 y RE-M17: caen las nueve, cada una con su prueba y su mensaje, y los archivos vuelven idénticos (RE-M2 también deja caer dos de `test_role_guards.py` —una ruta de `/admin/*` sin guarda—, RE-M4 la del vocabulario de la bitácora y RE-M17 la de los topes)

## 4. El esquema: modelos, migración 016 y limpieza

- [ ] 4.1 Pruebas primero: en `test_retiro_del_estudio.py`, `TestElEsquema` (el modelo no define las tablas, ninguna FK apunta a ellas, `app.models` no exporta los modelos) y `TestLaMigracion` (la forma de la 016: cabeza única, `down_revision`, `drop_table` de las dos sin `CASCADE`, `lock_timeout`, y la bajada que las crea con sus índices). Comprobar que hoy caen
- [ ] 4.2 Con el skill `database-schema-designer`: `alembic/versions/016_retiro_del_estudio.py`, con la cabecera que dice qué borra, por qué, el orden de despliegue y que la bajada no devuelve los datos. Borrar `models/survey_response.py` y `models/empathy_rating.py` y sus líneas de `models/__init__.py`
- [ ] 4.3 En la base desechable propia: `alembic upgrade head`, `downgrade -1`, `upgrade head`, `alembic check` sin diferencias; el `pg_dump -s` de antes y el de después de bajar, idénticos; y `downgrade base` y `upgrade head` otra vez (el ciclo del CI). Los recuentos nuevos con `pg_catalog`
- [ ] 4.4 `limpieza_de_datos_de_prueba.sql`: `tablas` y `vaciadas` sin las dos tablas, y su cabecera. `test_limpieza_de_datos_de_prueba_en_postgres.py`: `CIFRAS`, `_sembrar` y la fila de bitácora sembrada. Correr la suite de `tests/postgres` con el cerrojo contra `mabel_flujo_pruebas`
- [ ] 4.5 Documentación del esquema: `docs/DB_SCHEMA.md` (Evo 016, los recuentos medidos, el catálogo, los repositorios y el dominio de investigación), `db/schema_postgresql.sql`, `docs/DATA_RETENTION_POLICY.md`, `docs/DEPLOY_RUNBOOK.md` (la 016 en el despliegue, su marcha atrás y el orden con la limpieza), `CLAUDE.md` (Database, Development State), `README.md` si cuenta las tablas
- [ ] 4.6 Suites completas, la de PostgreSQL y mutaciones RE-M9 a RE-M16

## 5. Cierre

- [ ] 5.1 `python3 scripts/verify_docs.py` en 0; `openspec validate retiro-del-estudio --strict`; la base desechable propia borrada
- [ ] 5.2 Informe al orquestador: lo que D1-panel tiene que saber (D12), la migración que no se aplicó a `mabel_ia`, y los cambios abiertos a los que afecta («Impacto en otros cambios abiertos» del diseño). Al archivar el cambio, ajustar el *Purpose* de `estadistica-de-la-tesis` y de `datos-de-investigacion`, que los deltas no pueden cambiar
