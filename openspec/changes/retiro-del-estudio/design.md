## Context

Verificado el 2026-10-18 sobre `618a71d` (`release/testing`). Para el esquema: una base PostgreSQL 18.1 desechable creada solo con las migraciones hasta la `015_users_token_version`, medida con `pg_catalog` (no `information_schema`: ver `CLAUDE.md`, Database).

**Quién toca las dos tablas**
- `survey_responses` (9 columnas, 2 FK a `users` con `ON DELETE SET NULL`, 2 CHECK, 1 UNIQUE y 2 índices propios, uno parcial): la escribe `AdminStudyImportService` y la leen `_sus_scores`, `_wellbeing_pair_data` y el CSV de «Estudio». Nada más.
- `empathy_ratings` (7 columnas, FK a `messages` con `CASCADE` y a `users` con `SET NULL`, 1 CHECK, 1 UNIQUE y 2 índices): la escribe `AdminStudyImportService` y la lee `EmpathyRatingRepository.stats()`, que solo llama `metrics_study`. La interfaz y las rutas de calificación se retiraron el 2026-09-13.
- Ninguna otra tabla tiene una clave foránea hacia ellas (`pg_constraint.confrelid`), así que borrarlas no arrastra nada. Las eliminaciones de cuenta no las nombran: la base resuelve sus FK.

**Qué cambia en los recuentos del esquema** (015 → 016, medido en la base desechable): de 16 a 14 tablas (13 del modelo y `alembic_version`), de 124 a 108 columnas, de 16 a 14 PRIMARY KEY, de 20 a 16 FOREIGN KEY, de 18 a 15 CHECK, de 7 a 5 UNIQUE y de 51 a 43 índices. La medición definitiva, después de aplicar la migración, está en `docs/DB_SCHEMA.md` §1.

**La migración y el CI**: el job de CI corre `alembic upgrade head`, `alembic check`, `alembic downgrade base`, `alembic upgrade head` y `alembic check` (`test_integracion_continua.py`). La bajada de la 016 tiene que dejar la base como la 015 la dejó, porque `downgrade base` sigue bajando por 009 (`DROP COLUMN empathy_ratings.updated_at`), 007 (convierte las columnas temporales de las dos tablas) y 006 y la inicial (`DROP TABLE`).

## Goals / Non-Goals

**Goals:**
- Que el servidor no tenga ninguna ruta, ninguna consulta, ningún modelo ni ninguna acción de bitácora ligados a los instrumentos del estudio.
- Que desplegarlo no pueda dejar el servicio colgado esperando un bloqueo, ni dejar la base en un estado del que `alembic downgrade` no sepa volver.
- Que la limpieza de los datos de prueba siga abortando por las mismas guardas, sobre las 13 tablas que quedan.
- Que nada quede huérfano: ni código, ni pruebas, ni dependencias, ni documentos que describan lo que ya no existe.

**Non-Goals:**
- Tocar el cliente (D1-panel), los grupos de cuentas, la Satisfacción o el bloqueo del estudio.
- Conservar los datos de las dos tablas: son de prueba (PO), y la copia previa a la limpieza (§7.bis) los cubre si alguien los quisiera.
- Reutilizar el detector de lecturas de investigación para otras tablas.

## Decisions

### D1. La importación se borra entera, no se deja sin ruta

`study_imports_router.py`, `study_import_service.py` (930 líneas), `StudyImportRowResult` y `StudyImportReport` (`schemas/admin.py:618-661`) y el registro en `main.py` salen juntos. Dejar el servicio sin ruta lo dejaría con 930 líneas que nadie ejecuta y que escriben en tablas que ya no existen. `tests/test_role_guards.py` y `tests/test_admin_no_message_content.py` recorren los módulos de `/admin/*` por nombre: pierden `study_imports_router` de su lista.

### D2. `/admin/metrics/study` desaparece; `export.csv?tab=study` responde 422

La ruta JSON se borra (404). El CSV usa el mismo camino que `tab=wellbeing` desde `alcances-del-admin`: `tab` es un `Literal` y FastAPI responde 422 antes de la ruta, sin fila `export_data` en la bitácora. **No se usa un 410 ni un aviso**: la única que llamaba era la pestaña, que D1-panel retira; un 410 pediría mantener código solo para decir que ya no existe.

### D3. `sus_avg` sale del Resumen sin dejar una clave nula

La clave no llega, ni nula. Un campo `sus_avg: null` obligaría al cliente a decidir qué pinta, y la tarjeta se retira. `dashboard_kpis` pierde la consulta de `survey_responses`, así que el Resumen hace una consulta menos.

### D4. La estadística pre/post se retira entera, y `scipy` con ella

`_compute_paired_block` (d de Cohen, Shapiro-Wilk, Wilcoxon y t pareada), `_bucket_score` y `_safe_mean` solo las alimentaba la pestaña «Estudio». La comparación pre/post de la tesis se hace fuera (decisión 63), con los datos del formulario, así que dejar la función sería código que calcula cifras de la tesis desde una tabla vacía. Con ella sale `scipy` de `requirements.txt` y de los bloqueos. **`numpy` se queda**: `metrics_usage` usa `np.mean` para los mensajes por sesión (`:576`).

Se retiran también las dos exigencias de `estadistica-de-la-tesis` que la describían y se queda «Los días del estudio se cuentan en hora de Bogotá» (`_bogota_today`), que usa el Resumen. El archivo `test_estadistica_de_la_tesis.py` conserva su prueba del día de Bogotá y pierde las cinco de la comparación y sus valores de referencia (el conjunto `sleep` de Student, los doce pares normales).

### D5. `study_import` sale de `ALLOWED_ACTIONS`; las filas viejas se leen igual

`test_vocabulario_de_la_bitacora.py` exige que cada acción del vocabulario tenga quien la escriba (MUE2-05). Sin el servicio, `study_import` no lo tiene, y dejarla haría que el filtro «Acción» de la Bitácora ofreciera una opción que sale vacía. La bitácora no valida al leer: una fila antigua con `action = 'study_import'` se sigue mostrando como texto (el cliente ya cae a la cadena cruda cuando no conoce la acción: `ACTION_LABELS[action] ?? action`). La limpieza de los datos de prueba borra de todos modos la bitácora del periodo de pruebas.

**Contrato con D1-panel**: `AuditLogs.tsx` ofrece `<option value="study_import">`; su prueba de vitest lee `ALLOWED_ACTIONS` y fallará mientras la opción exista. Es de D1-panel quitarla.

### D6. El tope de cuerpo de la importación sale; queda el del chat

`TOPES_DEL_CUERPO` (`main.py`) pasa de dos entradas a una (`POST /sessions/{id}/messages`, 1 MiB). `MAX_UPLOAD_BYTES` y la importación de `KIB` en `main.py` salen. Las tres pruebas de la importación en `test_tope_del_cuerpo.py` y su helper `multipart` se retiran; `test_cada_tope_propio_apunta_a_una_ruta_que_existe` ya recorre `TOPES_DEL_CUERPO` y sigue valiendo para la que queda. El diseño D16 de `sesion-y-cabeceras` menciona la segunda entrada: ver «Impacto en otros cambios abiertos».

### D7. El detector de lecturas de investigación se retira, y su requisito con él

`test_datos_de_investigacion.py` (731 líneas) solo mira `SurveyResponse` y `EmpathyRating`. Sin lecturas de esas tablas, `test_toda_lectura_analitica_aplica_el_filtro` fallaría por su propia premisa («el recorrido no vio las lecturas de hoy»), y el resto son formas sintéticas de ese mismo detector. **No se reorienta a otras tablas** (Non-Goal): hacerlo es A-2b de `capas-y-transacciones`, con sus excepciones (Seguridad cuenta los eventos anónimos a propósito, D-14), y `sessions`, `messages` y `session_ratings` no tenían esta vigilancia antes, así que no se pierde ninguna. El código del detector queda en el historial de git (`git log -- backend/tests/test_datos_de_investigacion.py`).

El requisito de `datos-de-investigacion` se retira (**REMOVED**) y nace otro que dice lo contrario y se puede comprobar sin ejecutar nada: el servidor no nombra las tablas, los modelos, la ruta, la pestaña ni la acción.

### D8. La migración `016_retiro_del_estudio`

```
upgrade():   SET LOCAL lock_timeout = '10s'
             DROP TABLE survey_responses
             DROP TABLE empathy_ratings
downgrade(): SET LOCAL lock_timeout = '10s'
             CREATE TABLE empathy_ratings (…)  + 2 índices
             CREATE TABLE survey_responses (…) + 2 índices
```

- **`DROP TABLE` sin `CASCADE`.** No hay nada que dependa de ellas (D1 del contexto); si apareciera algo (una vista creada a mano), la migración aborta en vez de borrarlo en silencio. Sus índices, restricciones y claves foráneas salen con cada tabla.
- **`SET LOCAL lock_timeout = '10s'`.** Medido en PostgreSQL 18.1: borrar las dos tablas toma `ACCESS EXCLUSIVE` sobre `users` y sobre `messages`, las dos tablas a las que apuntan sus FK (hay que quitarles los disparadores de integridad referencial). Si una transacción larga tuviera abierta una de ellas, el `DROP` esperaría, y todas las lecturas que llegaran después (cada petición autenticada lee `users`) se pondrían en cola detrás de él: el servicio entero parado por una migración. Con el plazo, el `DROP` aborta a los 10 s, el contenedor nuevo no arranca y Railway conserva el viejo; basta redesplegar. Cuando consigue los bloqueos, el `DROP` dura milisegundos. Es `SET LOCAL`: acaba con la transacción de Alembic. En la bajada también (crear las FK de vuelta pide `SHARE ROW EXCLUSIVE` sobre las mismas dos tablas).
- **La bajada recrea las tablas vacías, idénticas a las de la 015**: mismas columnas y tipos (`TIMESTAMPTZ`, `NUMERIC(5,2)`, `JSONB`), mismos valores por defecto (`gen_random_uuid()`, `CURRENT_TIMESTAMP`), mismos CHECK, UNIQUE e índices con sus nombres (incluido el parcial `idx_survey_user … WHERE user_id IS NOT NULL`), mismas FK con sus `ON DELETE`. Se comprueba con un `pg_dump -s` antes de la subida y después de bajarla: sin diferencias. **No devuelve los datos**: la cabecera de la migración lo dice.
- **Por qué recrearlas y no dejar la bajada vacía.** El CI baja hasta `base`, y las bajadas de la 009 (`DROP COLUMN updated_at`), la 007 y la 006 operan sobre esas tablas. Sin ellas, `downgrade base` fallaría.
- **Orden de despliegue** (lo que va en `docs/DEPLOY_RUNBOOK.md`):
  1. La copia de la base (§7.bis) es la red: la migración borra tablas.
  2. El despliegue ejecuta `alembic upgrade head`, que aplica la 016. Mientras Railway cambia de contenedor, el viejo sigue sirviendo; lo único suyo que toca las tablas es la pestaña «Estudio» y la importación, que fallarían con un 500 esos segundos. Nadie más las nombra.
  3. La limpieza de los datos de prueba va **después**: sus guardas esperan las 13 tablas. Si se ejecutara antes de la migración, aborta nombrando las dos que no conoce («La base tiene tablas que este bloque no conoce») y no guarda nada.
- **Marcha atrás del servicio.** Una imagen anterior a la 016 no arranca contra una base en la 016 (`alembic upgrade head` no encuentra la revisión de `alembic_version`). Para volver a ella se baja primero: `alembic downgrade 015_users_token_version`, que devuelve las tablas vacías. No hay datos que recuperar de otro modo.

### D9. La limpieza de los datos de prueba

`tablas` y `vaciadas` de `limpieza_de_datos_de_prueba.sql` pierden `empathy_ratings` y `survey_responses`; el resto de la lista y los pasos 1 a 9 no cambian, ni sus guardas. Las pruebas de la limpieza ya comparan las tablas del modelo con las del SQL en los dos sentidos (`test_la_limpieza_decide_sobre_cada_tabla_del_modelo`: «sin decidir» y «sobran»), así que esa es la guarda de que SQL y modelo coinciden y no hace falta una nueva. La prueba con PostgreSQL pierde sus dos tablas en `CIFRAS` y en `_sembrar`. **Conserva** su fila de bitácora `study_import`: la acción ya no existe en el vocabulario, pero las filas viejas siguen en la bitácora de producción, y la limpieza tiene que borrarlas como cualquier otra que no documente la configuración ni los roles del personal; el escenario lo sigue comprobando.

### D10. Dependencias

`scipy` y `python-multipart` salen de `requirements.txt` y se regeneran los dos bloqueos con `uv pip compile … --universal --python-version 3.11 --generate-hashes --no-strip-extras` (`docs/LOCAL_DEV_SETUP.md` §4.1.bis). `uv` conserva las versiones fijadas y solo quita lo que sobra: el diff de los bloqueos son los tres paquetes (`python-multipart`, y `scipy` en sus dos versiones por marcador de Python). Va en **su propio commit**, para poder soltarlo sin tocar el resto. El comentario de `requirements.txt` sobre `numpy` («llegaba de rebote con scipy») se reescribe.

### D11. Tres commits, y por qué ese orden

1. `openspec/changes/retiro-del-estudio/`.
2. **El código del servidor**: ruta, servicio, métricas, bitácora, tope, pruebas, y las dos dependencias. La base y los modelos siguen como estaban: es el estado intermedio que el despliegue de dos pasos tendría, y la suite está verde.
3. **El esquema**: modelos, migración 016, SQL de limpieza y sus pruebas, y los documentos del esquema. Los modelos y la lista del SQL no se pueden separar (una prueba sin base compara una con otra).

### D12. Contrato con D1-panel

El cliente tiene que saber, de este cambio:
- `GET /admin/metrics/study` y `POST /admin/study-imports` ya no existen (404). `export.csv` con `tab=study` es 422.
- `GET /admin/dashboard` no trae `sus_avg`.
- `study_import` ya no está en `ALLOWED_ACTIONS` (el filtro «Acción» no puede ofrecerla).
- El resto de Métricas no cambia de forma: `usage`, `wellbeing`, `technical` y `safety` responden como ayer.

## Impacto en otros cambios abiertos

No se editan aquí; los dueños de cada uno deciden. Lo que dejan de ser ciertos:

| Cambio abierto | Qué da por hecho que ya no existe |
|---|---|
| `capas-y-transacciones` (⑩) | A-2b da por vigente `test_datos_de_investigacion.py` y que «⑧ ya vigila `survey_responses` y `empathy_ratings`». Su delta de `datos-de-investigacion` MODIFIED un requisito que este cambio REMOVED: al archivar los dos, hay que reescribir el suyo como ADDED. `AdminStudyImportService` ya no existe (el repositorio de elegibilidad sólo lo recibirá `AdminMetricsService`), y la tarea 6.3 cita `study_import_service.py:63`, `:518` y `:670` |
| `archivos-grandes` | Cuenta `study_import_service` (930 líneas) y `StudyImports.tsx` entre los archivos grandes que no se parten. El primero desaparece; el segundo, con D1-panel. `metrics_service.py` baja de las 1417 líneas a 1151 |
| `sesion-y-cabeceras` (D16) | Su tabla de topes cita `POST /admin/study-imports` con `MAX_UPLOAD_BYTES + 64 KiB`. Sale; queda el del chat |
| `contratos-en-las-fronteras` | La tarea 9.5 cubre `importaciones.ts`; el cliente de esa ruta desaparece con D1-panel |
| `coherencia-del-panel` / ⑬ | Nombra `StudyImports.tsx` entre las páginas del panel |

## Risks / Trade-offs

- **[Migración que borra datos]** → La copia de la base de §7.bis antes de desplegar, `DROP TABLE` sin `CASCADE`, `lock_timeout` y una bajada probada que devuelve las tablas, vacías. El PO confirmó que producción solo tiene datos de prueba.
- **[Imagen anterior no arranca contra la 016]** → Está escrito en el runbook (`alembic downgrade 015_users_token_version` primero). Es la misma situación de cualquier migración de Alembic.
- **[El cliente sigue llamando lo retirado hasta que entre D1-panel]** → Se integran juntos. Si llegara primero este cambio: la pestaña «Estudio» recibe un 404, la tarjeta del SUS se queda sin valor y la importación da un 404. Solo el administrador lo vería, y el estudio no empieza hasta después de la limpieza.
- **[Se pierde el filtro de consentimiento sobre dos tablas]** → Las tablas ya no existen, y con ellas lo que el filtro protegía. El requisito nuevo impide que vuelvan sin una decisión.
- **[Quitar `python-multipart` rompe una ruta con formulario]** → Se comprobó con `grep` (`UploadFile`, `Form(`, `File(`): solo la importación los usaba. FastAPI se niega a arrancar una ruta con formulario sin ese paquete, así que la suite lo vería al importar `app.main`.
- **[La acción `study_import` queda en filas viejas de la bitácora]** → Se leen como texto. La limpieza borra la bitácora del periodo de pruebas.

## Mutaciones

Cada guarda nueva se prueba revirtiendo su arreglo, viendo caer la prueba nombrada, restaurando y comprobando con `cmp` que el archivo es idéntico. Los resultados quedan en `tasks.md`.

| Id | Qué se revierte | Debe caer |
|---|---|---|
| RE-M1 | `tab: Literal[…, "study"]` vuelve en `export_metrics_csv` | `test_retiro_del_estudio.py::TestElCsvDeEstudio` |
| RE-M2 | `GET /admin/metrics/study` vuelve a existir (un endpoint con ese camino) | `::TestLaPestanaEstudio::test_la_ruta_json_ya_no_existe` |
| RE-M3 | `sus_avg` vuelve al diccionario del Resumen | `::TestElResumen::test_no_lleva_sus_avg` |
| RE-M4 | `study_import` vuelve a `ALLOWED_ACTIONS` | `::test_study_import_ya_no_es_una_accion_de_la_bitacora` y `test_vocabulario_de_la_bitacora.py` |
| RE-M5 | `metrics_service.py` vuelve a definir `metrics_study` | `::TestLoQueYaNoExiste` (los nombres retirados) |
| RE-M6 | `main.py` vuelve a registrar un router bajo `/admin/study-imports` | `::TestLaImportacion` |
| RE-M7 | un módulo de `app/` nombra `SurveyResponse` (una importación) | `::TestLoQueYaNoExiste` |
| RE-M7b | un módulo de `app/` nombra `SurveyResponse` (una cadena, tras el paso del esquema) | `::TestLoQueYaNoExiste` |
| RE-M8 | `scipy` vuelve a importarse en `app/` | `::TestLoQueYaNoExiste` |
| RE-M9 | `models/__init__.py` vuelve a exportar `EmpathyRating` (con su archivo) | `::TestElEsquema::test_el_modelo_no_define_las_tablas` |
| RE-M9b | `app.models.__all__` vuelve a exportar `EmpathyRating` | `::TestElEsquema::test_el_paquete_de_modelos_no_los_exporta` |
| RE-M10 | la 016 no borra `empathy_ratings` | `::TestLaMigracion` |
| RE-M11 | la 016 apunta a otra `down_revision` | `::TestLaMigracion` |
| RE-M12 | la bajada de la 016 no recrea `survey_responses` | `::TestLaMigracion` |
| RE-M12b | la bajada no recrea `empathy_ratings.updated_at` (Evo 009) | `::TestLaMigracion::test_la_bajada_devuelve_updated_at_de_empatia` |
| RE-M12c | la bajada recrea `idx_survey_user` sin su `WHERE` (índice parcial) | `::TestLaMigracion` |
| RE-M13 | la 016 usa `CASCADE` en el `DROP` | `::TestLaMigracion` |
| RE-M14 | la 016 quita el `lock_timeout` | `::TestLaMigracion` |
| RE-M14b | la bajada pierde el `lock_timeout` | `::TestLaMigracion::test_fija_un_plazo_de_bloqueo_antes_de_tocar_las_tablas[downgrade]` |
| RE-M14c | la subida usa `SET lock_timeout` en vez de `SET LOCAL` | el mismo, `[upgrade]` |
| RE-M14d | la subida no anota cuántas filas borra | `::TestLaMigracion::test_anota_cuantas_filas_borra` |
| RE-M15 | `limpieza_de_datos_de_prueba.sql` vuelve a nombrar `survey_responses` en `tablas` | `test_limpieza_de_datos_de_prueba.py::test_la_limpieza_decide_sobre_cada_tabla_del_modelo` |
| RE-M15b | `limpieza_de_datos_de_prueba.sql` vacía una tabla que no está en `tablas` | `test_cada_tabla_de_la_limpieza_tiene_su_destino` |
| RE-M16 | `limpieza_de_datos_de_prueba.sql` deja de nombrar `session_ratings` | el mismo (la guarda en el otro sentido) |
| RE-M17 | `TOPES_DEL_CUERPO` vuelve a tener una entrada hacia `/admin/study-imports` | `test_tope_del_cuerpo.py::test_cada_tope_propio_apunta_a_una_ruta_que_existe` |
