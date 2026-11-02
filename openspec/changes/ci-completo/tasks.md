## 1. Verificar los hallazgos contra el código actual

- [x] 1.1 Confirmar las rutas y líneas del diseño sobre el código del día, y anotar lo que haya cambiado desde el 2026-09-27:
  - CI: `ci.yml:21-80`, `:39-41`, `:123-137` y `:136`;
  - PostgreSQL: `tests/postgres/conftest.py:28-50` y `:60-62`;
  - cron: `redact_old_message_ids.py:80-87` y `:115-117`, `guardrails_service.py:76` y `:148`, `railway.cron.toml:63`;
  - registro: `schemas/auth.py:51-55` y `:93-102`;
  - e2e: los 17 archivos con la cuenta vieja; `panel-estados.spec.ts:28-35`, `:150-174`, `:211`, `:225` y `:270`; `anillo-de-foco.spec.ts:50` y `:64`; `objetivos-tactiles.spec.ts:53-58`; `apoyo.ts:229-236`; las cinco reversiones de Q-6; `playwright.config.ts:21-22` y `:37-42`;
  - verificador: `verify_docs.py:65`, `:143-160`, `:168-193` y `:350-354`;
  - límites: `core/limites.py:164`.
  - **Hecho el 2026-10-17.** Lo que cambió desde el 27 de septiembre está en la sección «Verificado de nuevo el 2026-10-17» del diseño: CI sin cambios, 37 pruebas `postgres` en 11 archivos, 13 migraciones, un cron que hace también las notas, 166 e2e en 25 archivos y 20 con la cuenta vieja.
- [x] 1.2 Comprobar que el grupo 7 de `limpieza-previa` está integrado; si no lo está, esperar. Después, volver a medir `python3 scripts/verify_docs.py` con PyYAML y en un entorno sin él, y reclasificar las violaciones por tipo. El 2026-09-27 salieron 50 y 65: 25 rutas relativas, 6 ids de Alembic, 7 citas deliberadas, 7 archivos planeados y 5 rutas muertas de verdad.
  - **Hecho el 2026-10-17.** `limpieza-previa` está archivada. El verificador da 48 violaciones con PyYAML y 63 sin él: 25 rutas relativas, 6 ids de Alembic, 7 citas deliberadas, 7 archivos planeados y 3 rutas muertas de verdad (no 5: `CLAUDE.md` y `BACKEND_SERVICES.md` ya estaban corregidos).
- [x] 1.3 Reproducir contra una base desechable local los pasos del futuro job `postgres` (`upgrade head`, `check`, `downgrade base`, `upgrade head`, `check`) y `pytest tests/postgres` con `PRUEBAS_POSTGRES_URL`, anotando versiones y tiempos. Se hizo al escribir el diseño, el 2026-09-27 (0,68 s, sin diferencias, 3 pasan); hay que repetirlo con el código del momento.
  - **Hecho el 2026-10-17.** Entre 0,8 y 1,3 s por paso, sin diferencias en `alembic check`, y las 37 pruebas de `tests/postgres` pasan en 3,5 s (PostgreSQL 18.1, SQLAlchemy 2.1.1, Alembic 1.20.0).
- [x] 1.4 Leer, solo leer, la cuenta local de las e2e: alcance del consentimiento, preferencias, onboarding y número de conversaciones. Leer también qué otras filas usan las pruebas del panel: cuentas de personal, eventos con estudiante, reportes, grupos y bitácora. De ahí sale la lista de datos mínimos de la siembra.
  - **Hecho el 2026-10-17.** Los datos mínimos de la siembra están en el diseño, en la misma sección.
- [ ] 1.5 Correr la suite e2e completa como hoy, contra la base local de desarrollo, para tener la línea base. Correrla después contra una base desechable migrada y sin sembrar, anotando qué falla y qué se salta. Identificar los «cuatro fallos por orden» de la auditoría.
  - **Sin marcar a propósito (2026-11-02).** La mitad contra la base de desarrollo no se hizo: correría las e2e (que escriben conversaciones y cuentas) sobre `mabel_ia`, que no se toca. Lo que sí se midió es lo que esa línea base quería saber, sobre una base desechable recién creada y sembrada: 298 pasan y ninguna se salta (15,0 min), tres veces seguidas, con y sin relleno. Los «cuatro fallos por orden» de la auditoría no aparecieron.

## 2. El verificador de documentación bloquea (adelantable a la ventana B)

- [x] 2.1 Escribir `backend/tests/test_verificador_de_documentacion.py`, con seis casos: ruta muerta, ruta relativa que existe, id de Alembic, cita declarada, excepción que ya no aplica y salida 2 sin PyYAML. Escribir también `backend/tests/test_integracion_continua.py::test_el_job_de_documentacion_bloquea`. Comprobar que hoy caen todas, salvo la de la ruta muerta, que es el control.
  - **Hecho el 2026-10-17.** `backend/tests/test_verificador_de_documentacion.py` (17 casos: los seis del diseño más el sufijo alineado con los directorios, la línea citada con ruta por sufijo, el sufijo ambiguo, el hash que no es ni commit ni revisión, la excepción que vale solo para su documento, la de un documento inexistente y las líneas mal formadas) y `test_integracion_continua.py::test_el_job_de_documentacion_bloquea`. Antes del arreglo caían 14 de 18; los 4 que pasaban eran el control de la ruta muerta y casos que pasan por no haber nada declarado.
- [x] 2.2 Cambiar `scripts/verify_docs.py`:
  - resolver las rutas por sufijo único sobre `git ls-files`;
  - leer los ids de revisión de `backend/alembic/versions/`;
  - leer el archivo `scripts/verify_docs_excepciones.txt` (documento, ruta y motivo), con la caducidad de cada entrada;
  - salir con 2 cuando falte PyYAML.
  - **Hecho el 2026-10-17.** `scripts/verify_docs.py`: rutas por sufijo sobre `git ls-files` (versionados y sin versionar no ignorados, no el disco), ids de revisión de `backend/alembic/versions/`, excepciones con su caducidad, salida 2 sin PyYAML o fuera de un repositorio. Desviación del diseño, anotada en la decisión 13: el job lleva `fetch-depth: 0`, porque el checkout por defecto es superficial y el verificador comprueba cada commit citado.
- [x] 2.3 Declarar en el archivo de excepciones, cada una con su motivo, las citas deliberadas y los archivos planeados que queden tras la tarea 1.2. Corregir las rutas muertas de verdad:
  - `CLAUDE.md:97` y `docs/BACKEND_SERVICES.md:649`, a su ruta en `openspec/changes/archive/`;
  - `docs/API_REFERENCE.md:1118`, a `frontend/src/types/admin.ts`;
  - `docs/INTERFACES_MVP.md:332-338`, marcada como retirada el 2026-09-13, igual que las demás entradas retiradas del catálogo.
  - **Hecho el 2026-10-17.** `scripts/verify_docs_excepciones.txt` declara 14 citas (7 de archivos retirados y 7 planeados, cada una con su motivo). Las rutas muertas de verdad eran 3 y no 5 (`CLAUDE.md` y `BACKEND_SERVICES.md` ya estaban corregidos): `docs/API_REFERENCE.md` apunta ahora a las interfaces de `frontend/src/pages/admin/Metrics.tsx` y `docs/INTERFACES_MVP.md` marca la entrada #44 y su sección como retiradas el 2026-09-13.
- [x] 2.4 En `ci.yml`, el job `documentacion` instala `backend/requirements-dev.lock` con `--require-hashes` y deja de llevar `continue-on-error`. Ejecutar el verificador en local: 0 violaciones con PyYAML y salida 2 sin él. Suites completas en verde, incluida `test_dependencias_fijadas.py`, que exige instalar desde el bloqueo.
  - **Hecho el 2026-10-17.** El job instala `requirements-dev.lock` con `--require-hashes` (con `working-directory: backend`, para que cuadre con `test_dependencias_fijadas.py`) y ya no lleva `continue-on-error`. `python scripts/verify_docs.py`: 0 violaciones con PyYAML (de 48) y salida 2 sin él. pytest completo: 3088 pasan, 37 saltadas, 25 xfail (línea base 3070).
- [x] 2.5 Mutaciones MV1 a MV6; restaurar y comprobar con `cmp`.
  - **Hecho el 2026-10-17.** MV1 a MV6 caen cada una en su prueba y restauran idénticas (`cmp`). Añadí MV7 (sufijo ambiguo), MV8 (sufijo sin alinear con los directorios), MV9 (checkout superficial), MV10 (`--report-only` en el CI) y MV11 (excepción sin motivo): todas caen.
- [x] 2.6 Documentación, en el mismo commit que el código:
  - `docs/README.md`: el verificador bloquea en el CI, qué es el archivo de excepciones y cómo se declara una cita;
  - `docs/TESTING_STRATEGY.md` §5: el job `documentacion`, y que archivar un cambio de OpenSpec obliga a corregir las citas a `openspec/changes/<cambio>/`;
  - `README.md:28` y `docs/FASES_IMPLEMENTACION.md:269`.
  - **Hecho el 2026-10-17.** `docs/README.md` (verificación automatizada, cómo se declara una cita, archivar un cambio), `docs/TESTING_STRATEGY.md` §5, `README.md` (CI), `docs/FASES_IMPLEMENTACION.md` (CI), `CLAUDE.md` (Development State) y `scripts/install_pre_commit_hook.sh` (un 2 avisa y no bloquea el commit).

## 3. Las migraciones contra PostgreSQL en cada push (Q-3)

- [x] 3.1 Escribir tres pruebas y comprobar que hoy caen las de la variable obligatoria y las dos del job:
  - `backend/tests/test_pruebas_postgres_obligatorias.py`, con dos casos: si son obligatorias y no hay base, la recolección falla; sin la variable, se saltan como hoy (este es el control);
  - `test_integracion_continua.py::test_el_job_postgres_migra_revierte_y_compara`;
  - `test_integracion_continua.py::test_el_job_postgres_exige_sus_pruebas`.
  - **Hecho el 2026-10-17.** `test_pruebas_postgres_obligatorias.py` (4 casos: sin base, base que no es desechable, sin la variable —el control— y con ella en 0) y, en `test_integracion_continua.py`, `test_el_job_postgres_migra_revierte_y_compara` y `test_el_job_postgres_exige_sus_pruebas`. Antes del arreglo caían 4 de 6; los dos que pasaban son los controles.
- [x] 3.2 Añadir `PRUEBAS_POSTGRES_OBLIGATORIAS` a `backend/tests/postgres/conftest.py` y el job `postgres` a `ci.yml`:
  - servicio `postgres:18` con `pg_isready` y reintentos, y la base `mabel_ci_prueba`;
  - variables ficticias a nivel de job y Python 3.11, instalado desde el bloqueo con hashes;
  - los cinco pasos de migración y, después, `pytest tests/postgres`.
  - **Hecho el 2026-10-17.** `tests/postgres/conftest.py` lanza `pytest.UsageError` (pytest sale con 4) cuando hay pruebas `postgres` que se saltarían y `PRUEBAS_POSTGRES_OBLIGATORIAS` está activa. El job `postgres` de `ci.yml`: servicio `postgres:18` con `pg_isready`, base `mabel_ci_prueba`, Python 3.11 desde el bloqueo con hashes, los cinco pasos y `pytest tests/postgres`. `DATABASE_URL` y `PRUEBAS_POSTGRES_URL` apuntan a la misma base (lo necesita el grupo 6). El servicio es `postgres:18` y no la 16: el cron de las notas usa `pg_input_is_valid`, que es de la 16 en adelante (anotado en la decisión 1).
- [x] 3.3 Reproducir el job en local contra una base desechable, con las mismas órdenes y variables, y medir cuánto tarda cada paso. Suites completas en verde.
  - **Hecho el 2026-10-17.** Reproducido contra una base desechable con las mismas órdenes y variables, con Python 3.14 y con 3.11 (`venv-dev-3.11`): cada paso de migración entre 0,5 y 2 s según la carga de la máquina, sin diferencias en `alembic check`, y las 37 pruebas `postgres` pasan en 2,5 s (20 s con la máquina cargada). El job entero en Actions se estima en unos 2 minutos, casi todos de arranque del servicio e instalación de dependencias; la cifra real la da la primera corrida. pytest completo: 3094 pasan, 37 saltadas, 25 xfail sin base; 3131 pasan, 0 saltadas con `PRUEBAS_POSTGRES_URL` y las obligatorias.
- [x] 3.4 Mutaciones MQ1 a MQ5; restaurar y comprobar con `cmp`. Las de base de datos se deshacen borrando la base y migrándola otra vez.
  - **Hecho el 2026-10-17.** MQ1 (columna sin migración: `alembic check` sale con 255 y dice «New upgrade operations detected») y MQ2 (`downgrade()` de la 014 roto: `alembic downgrade base` sale con 1), reproducidas paso a paso en local. MQ3 (paso reordenado, imagen `postgres:16`, sin la bajada), MQ4 (sin la guarda del conftest) y MQ5 (sin `PRUEBAS_POSTGRES_OBLIGATORIAS`, sin la URL, `DATABASE_URL` a otra base, un secreto) caen en su prueba. Añadí MQ4b (la guarda ignora la base no desechable) y MQ4c (obliga aunque la variable no esté): MQ4c aborta toda la suite con el código 4 y, con solo `test_pruebas_postgres_obligatorias.py`, caen los dos casos de control. Todas restauran idénticas.
- [x] 3.5 Documentación, en el mismo commit que el código:
  - `docs/TESTING_STRATEGY.md` §4.4 (la marca `postgres` ya corre en el CI y no se salta) y §5 (el job, y corregir «lo que no hace»);
  - `docs/DB_SCHEMA.md` §7 y `docs/LOCAL_DEV_SETUP.md`: la receta local del job;
  - `CLAUDE.md`, fila de la fase 10: las pruebas de PostgreSQL corren en el CI.
  - **Hecho el 2026-10-17.** `docs/TESTING_STRATEGY.md` §4.4 (la marca `postgres` ya corre en el CI y no se salta; PostgreSQL 16 de piso; toda migración de datos nueva trae su prueba con filas) y §5 (el job, sus tres límites, y «lo que no hace» corregido), `docs/DB_SCHEMA.md` §7, `docs/LOCAL_DEV_SETUP.md` §9.bis (la receta local), `README.md`, `docs/FASES_IMPLEMENTACION.md` y `CLAUDE.md` (fila de la fase 10).

## 4. El cron L2 contra PostgreSQL (Q-2)

- [x] 4.1 Escribir las pruebas del cron:
  - `backend/tests/postgres/test_cron_l2_en_postgres.py`: qué redacta y qué no, con el límite de 30 días; la segunda pasada; y el evento de la detección real, buscando el id en todo el `payload`;
  - `backend/tests/test_cron_l2.py`: con la base inalcanzable, sale con 1 y lo dice.

  Hoy pasan, porque el cron funciona. Antes de seguir, comprobar que cada una cae con su mutación (MC1 a MC5); restaurar y comprobar con `cmp`.
  - **Hecho el 2026-10-17.** `backend/tests/postgres/test_cron_l2_en_postgres.py` (3 pruebas) y `backend/tests/test_cron_l2.py` (1). Todas pasaron a la primera: el cron funciona. Se lanza como Railway, `python -m scripts.redact_old_message_ids`, en un proceso aparte con `DATABASE_URL` apuntando a la base desechable; el número de eventos del registro se compara con el que cuenta la prueba antes sobre toda la tabla. Mutaciones, cada una restaurada idéntica: MC1 cae en `test_cron_l2.py`; MC2 (comparación invertida, y `RETENTION_DAYS = 3`, que además cambia la línea del registro: «el registro no trae una línea»), MC3 (sin `payload ? 'message_id'`) y MC4 (el cron quita otra clave) caen en las de PostgreSQL; MC5 (el posfiltro guarda el id como `mensaje_id`) cae en `test_un_evento_de_la_deteccion_real_no_conserva_el_id_del_mensaje` y en dos de `test_guardrails.py`.
- [x] 4.2 **(PO)** Si alguna prueba destapa un defecto del cron, parar. Arreglarlo cambia qué se conserva de los eventos de seguridad, y lo decide el PO.
  - **Hecho el 2026-10-17.** Ninguna prueba destapó un defecto del cron: no hubo que parar. Dos observaciones, sin arreglar y sin que sean defectos: (1) el cron hace ahora también la retención de las notas (SEG-09b), así que la prueba de la orden real exige las tres líneas de registro; (2) al sustituir `RETENTION_DAYS` el registro dice «older than N days» con ese N, y la prueba lo nota.
- [x] 4.3 Documentación, en el mismo commit que el código, en `docs/DATA_RETENTION_POLICY.md` §10: las pruebas sustituyen al smoke test manual, que además usaba una base y un puerto que ya no son los de desarrollo; un fallo sale con 1 y Railway lo registra.
  - **Hecho el 2026-10-17.** `docs/DATA_RETENTION_POLICY.md` §10 (las pruebas sustituyen al smoke test manual, que usaba `mabel_dev` en el 5433; un fallo sale con 1 y Railway lo registra), `docs/TESTING_STRATEGY.md` §4.4 y `docs/LOCAL_DEV_SETUP.md` §7.

## 5. Lo que los dobles emulan y `alembic check` no ve (Q-3)

- [x] 5.1 Escribir `backend/tests/postgres/test_restricciones_en_postgres.py`: borrar un estudiante, y los tres roles y ninguno más. Hoy pasan: comprobar que caen con MB1, MB2 y MB3 aplicadas en la base desechable, y después borrarla y volver a migrarla.
  - **Hecho el 2026-10-17.** `backend/tests/postgres/test_restricciones_en_postgres.py` (2 pruebas). Pasaron a la primera. Mutaciones sobre la base desechable con un `ALTER` (recreada y migrada de nuevo antes de cada una y al final): MB1 (`safety_events.user_id` a `CASCADE`) cae con «el evento de seguridad desapareció con la cuenta»; MB2 (`audit_logs.actor_id` sin su `SET NULL`) cae porque el borrado ya no se completa, y MB2b (a `CASCADE`) con «la fila de bitácora desapareció con la cuenta»; MB3 (sin la CHECK de `users.role`, sin la de `audit_logs.actor_role`, o cada una sin `clinical_reviewer`) cae en las cuatro variantes.
- [x] 5.2 Documentación, en el mismo commit que el código: el docstring de `backend/tests/support.py` apunta a la prueba que mantiene honesta su emulación del `ON DELETE SET NULL`, y `docs/TESTING_STRATEGY.md` §4.4 la cita.
  - **Hecho el 2026-10-17.** El docstring de `backend/tests/support.py` apunta a la prueba que mantiene honesta su emulación de la cascada y los `SET NULL`, y `docs/TESTING_STRATEGY.md` §4.4 la cita.

## 6. La retención de conexiones contra PostgreSQL (compromiso de `capacidad-bajo-carga`)

- [x] 6.1 Escribir `backend/tests/postgres/test_conexiones_en_postgres.py`, parametrizada con historial y sin él:
  - la app real a nivel ASGI, con el motor real y `dispose()` al empezar y al terminar;
  - cinco estudiantes y un proveedor que espera un evento;
  - la consulta a `pg_stat_activity` cuando los cinco están generando.

  Hoy pasa: comprobar que cae con MR1 en los dos casos y con MR2 solo sin historial; restaurar y comprobar con `cmp`.
  - **Hecho el 2026-10-17.** `backend/tests/postgres/test_conexiones_en_postgres.py`, parametrizada `con-historial` / `sin-historial` (2 casos). La app real a nivel ASGI con el motor y el pool reales de `app.core.database` (`dispose()` al empezar y al terminar), cinco estudiantes, un proveedor que espera un evento y la consulta a `pg_stat_activity` cuando los cinco generan; después suelta el evento y exige 200 y el evento final en los cinco. Pasó a la primera y 6 veces seguidas sin fallar. MR1 (sin el `commit()` previo a `generate_stream`) cae en los dos casos y MR2 (el `commit()` solo dentro de `if save_history:`) solo en `sin-historial`; con las dos caen además las dos pruebas con sesión falsa de `test_conexion_libre_durante_el_modelo.py`. Restauradas idénticas. Si `DATABASE_URL` no apunta a la base de las pruebas, se salta (falla con las obligatorias).
- [x] 6.2 Documentación, en el mismo commit que el código:
  - `docs/BACKEND_SERVICES.md` §7, en `database.py`: la retención se vigila en el CI, y la medición con volumen sigue siendo manual;
  - `docs/TESTING_STRATEGY.md`: qué rol hace falta para ver el estado de las sesiones ajenas.
  - **Hecho el 2026-10-17.** `docs/BACKEND_SERVICES.md` §7 (`database.py`, «En el CI»: la retención se vigila en cada push y la medición con volumen sigue siendo manual) y `docs/TESTING_STRATEGY.md` §4.4 (el rol que hace falta para ver el estado de las sesiones ajenas).

## 7. La siembra de las e2e (CAL2-04)

- [x] 7.1 Escribir las pruebas de la siembra y comprobar que hoy caen, porque la siembra no existe:
  - `backend/tests/test_sembrar_e2e.py`: las tres guardas de `main()`, y que la cuenta del JSON cumple la política vigente;
  - `backend/tests/postgres/test_sembrar_e2e_en_postgres.py`: idempotencia, que borra lo que deja la suite, y que el personal no tiene contraseña conocida.
  - **Hecho el 2026-11-02.** `backend/tests/test_sembrar_e2e.py` (26 casos: las tres guardas con sus negativas y nada escrito, el argumento `--relleno`, la cuenta contra `RegisterRequest`, el prefijo `e2e.`, la cuenta vieja rechazada, y las tres de las e2e como código) y `tests/postgres/test_sembrar_e2e_en_postgres.py` (9: base vacía, la cuenta con su consentimiento y preferencias, el segundo estudiante, idempotencia, dos siembras sin acumular, lo que deja la suite, una cuenta ajena que no se toca, el personal sin contraseña conocida y el relleno). Antes de la siembra caían todas por no existir `scripts/sembrar_e2e.py`; con la siembra, las tres de las e2e como código seguían cayendo hasta los grupos 8 y 10 (control).
- [x] 7.2 Escribir `frontend/e2e/cuenta-de-pruebas.json` (dominio `academia.umb.edu.co` y una contraseña que cumple la política) y `backend/scripts/sembrar_e2e.py`:
  - las tres guardas y la migración;
  - recrear las cuentas y los datos mínimos de la tarea 1.4;
  - borrar lo que deja la suite;
  - la opción `--relleno N`.
  - **Hecho el 2026-11-02.** `frontend/e2e/cuenta-de-pruebas.json` (`e2e.estudiante@academia.umb.edu.co`, una contraseña que cumple la política, y los datos del segundo estudiante) y `backend/scripts/sembrar_e2e.py`: las tres guardas antes de migrar o escribir nada (base local, `CANONICAL_HOST` vacío, nombre con «prueba» o «test»; las dos primeras son las de `token_de_prueba.py`), `alembic upgrade head`, borrado de toda cuenta `e2e.*` (las suyas, las de la suite y las del relleno) con lo que cuelga de ellas y lo que queda huérfano en bitácora y eventos, los datos mínimos con los servicios reales (alta, consentimiento, reporte) y el ORM, y `--relleno N`. Sembrar una base vacía tarda 1,4 s.
- [x] 7.3 Suites completas en verde, incluida `test_despliegue.py`, que comprueba que la siembra queda fuera de la imagen. Mutaciones ME1 a ME4, ME6 y ME7; restaurar y comprobar con `cmp`.
  - **Hecho el 2026-11-02.** pytest 6689 pasan, 107 saltadas (98 + las 9 de PostgreSQL de la siembra) y 29 fallos esperados, contra 6656 pasan, 98 saltadas y 29 fallos esperados al empezar; ruff limpio; `test_despliegue.py` en verde (la siembra queda fuera de la imagen). ME1 a ME4 (a y b), ME6 y ME7 (a y b) caen con su prueba y quedan restaurados idénticos (`cmp`). ME1 a ME3 cayeron en la primera pasada por mi mensaje esperado («DID NOT RAISE»): con una guarda quitada, `main()` llega a la migración, y lo que falla es «la siembra llegó a migrar»; se repitieron con ese mensaje.
- [x] 7.4 Documentación, en el mismo commit que el código:
  - `docs/TESTING_STRATEGY.md` §4.4 y §4.5: la base de las e2e, la siembra, sus guardas y el relleno;
  - `docs/LOCAL_DEV_SETUP.md`: crear una vez `mabel_e2e_prueba`;
  - quitar de `scripts/verify_docs_excepciones.txt` la entrada de `sembrar_e2e.py`, que caduca al crear el archivo.

  - **Hecho el 2026-11-02.** `docs/TESTING_STRATEGY.md` §4.4 (la base, la siembra, sus guardas, el relleno, la cuenta, las preferencias, los saltos) y §5; `docs/LOCAL_DEV_SETUP.md` §9.ter (crear `mabel_e2e_prueba` una vez y la orden); y la entrada de `sembrar_e2e.py` quitada de `scripts/verify_docs_excepciones.txt` (`verify_docs.py`: 0 violaciones).
## 8. Una sola cuenta y la base preparada antes de empezar (CAL2-04)

- [x] 8.1 Escribir `test_sembrar_e2e.py::test_ningun_e2e_declara_su_propia_cuenta` y comprobar que hoy cae, por los 17 archivos.
  - **Hecho el 2026-11-02.** Cae hoy, y por **24 archivos**, no 17 (`E2E_EMAIL ?? 'estudiante@est.umb.edu.co'` y `Estudiante2026`); además de ella, `test_apoyo_lee_la_cuenta_del_archivo_y_no_la_repite`. Mira también el dominio viejo en el código y un correo por defecto escrito a mano.
- [x] 8.2 Cambiar la cuenta y la configuración de Playwright:
  - `frontend/e2e/apoyo.ts` lee la cuenta del JSON, con `E2E_EMAIL` y `E2E_PASSWORD` por encima, y los 17 archivos la importan;
  - en `frontend/playwright.config.ts`, `webServer` levanta el modelo falso, el backend conectado a él y Vite, con `reuseExistingServer` salvo en el CI;
  - el `globalSetup`, en `e2e/preparar-la-base.ts`, siembra con `E2E_PYTHON` y comprueba que el backend acepta la cuenta;
  - `timezoneId: 'America/Bogota'`, `locale: 'es-CO'` y `retries: 0`; en el CI, `forbidOnly` e informe HTML.
  - **Hecho el 2026-11-02.** `apoyo.ts` exporta `CUENTA`, `CORREO` y `CLAVE` (leídos del JSON, con `E2E_EMAIL` y `E2E_PASSWORD` por encima) y los 24 archivos los importan; `playwright.config.ts` tiene tres `webServer` (modelo falso, backend con el modelo falso y la base, y Vite; se reutilizan fuera del CI), `E2E_DATABASE_URL` pasa a ser la `DATABASE_URL` de todo lo que arranca, `globalSetup: e2e/preparar-la-base.ts` (siembra con `E2E_PYTHON` y `E2E_RELLENO`, y comprueba que el backend del 8000 acepta la cuenta), `timezoneId: 'America/Bogota'`, `locale: 'es-CO'`, `retries: 0` y, en el CI, `forbidOnly` e informe HTML. El proyecto `build` ignora ahora las dos matrices de tamaños (199 pruebas).
- [x] 8.3 Correr la suite completa contra una base desechable recién creada. Lanzarla también con el backend de desarrollo levantado contra `mabel_ia`: tiene que detenerse antes de la primera prueba, con el mensaje. Anotar lo que falle, para el grupo 10.
  - **Hecho el 2026-11-02.** Base recién creada y sembrada: **298 pasan, 0 saltadas, 15,0 min** (el proyecto `chromium`); el `build`, **199 pasan, 6,1 min**. No hubo nada que anotar para el grupo 10. Con un backend ya levantado en el 8000 y conectado a otra base la suite se detiene a los 2 s, antes de la primera prueba, con «El backend de … no acepta la cuenta de pruebas … NO usa la base que se acaba de sembrar»: se probó con otra base desechable y no con `mabel_ia`, que no se toca.
- [x] 8.4 tsc, ESLint con techo, vitest y pytest en verde. Mutaciones ME4 y ME5; restaurar y comprobar con `cmp`.
  - **Hecho el 2026-11-02.** `tsc --noEmit` limpio; ESLint, 18 avisos (techo 20); vitest, 1235 pasan en 140 archivos; pytest 6689 pasan, 107 saltadas (98 + las 9 de PostgreSQL de la siembra) y 29 fallos esperados. ME5 (a y b) cae con «la cuenta de pruebas solo se declara en cuenta-de-pruebas.json»; ME4 como en 7.3.
- [x] 8.5 Documentación, en el mismo commit que el código: `docs/TESTING_STRATEGY.md` §4.4 (la cuenta, la base y la orden) y §7.1 (la cuenta de la lista de comprobación visual), y el comentario de `playwright.config.ts`.

  - **Hecho el 2026-11-02.** `docs/TESTING_STRATEGY.md` §4.4 (la cuenta, la base y la orden) y §7.1 (la cuenta de la lista de comprobación visual), el comentario de `playwright.config.ts` y `docs/LOCAL_DEV_SETUP.md` §9.ter.
## 9. Las preferencias vuelven aunque la prueba falle (Q-6; adelantable a la ventana B)

- [x] 9.1 Añadir a `apoyo.ts` un ayudante que lee las preferencias por la API en `beforeEach` y las devuelve en `afterEach`. Lo usan `autoguardado.spec.ts`, `aviso-sobre-ajustes.spec.ts` y `objetivos-tactiles.spec.ts`, que pierden las cinco reversiones del final del cuerpo.
  - **Hecho el 2026-11-02.** `conservarLasPreferencias(test)` en `apoyo.ts` (instantánea por la API en `beforeEach`, devolución en `afterEach`); lo usan `autoguardado.spec.ts` (dentro de su `describe`), `aviso-sobre-ajustes.spec.ts` y `objetivos-tactiles.spec.ts`, que pierden las cinco reversiones del final del cuerpo (en `aviso-sobre-ajustes` desaparece también la variable `antes`, que solo servía a la reversión).
- [x] 9.2 Provocar un fallo justo después del cambio en cada uno de los cinco sitios. Comprobar que las preferencias, leídas por la API, son las de antes y que la prueba siguiente pasa. Repetirlo quitando el `afterEach` (MQ6) y ver que no vuelven; restaurar y comprobar con `cmp`.
  - **Hecho el 2026-11-02.** Con un `throw` tras confirmar «Preferencias guardadas» en los cinco sitios, fallan exactamente esos cinco; las otras seis del lote pasan, y un spec temporal (`zz-q6-comprobacion`, que no queda en el repositorio) lee las preferencias por la API y son las de la siembra. MQ6, sin el `afterEach` de `autoguardado.spec.ts`: ese spec ve `voice_enabled: false` y cae. Archivos restaurados idénticos (`cmp`).
- [x] 9.3 Documentación, en el mismo commit que el código, en `docs/TESTING_STRATEGY.md` §4.4: la suite va en serie porque varias pruebas cambian las preferencias de la misma cuenta, y ahora las devuelven en `afterEach`.

  - **Hecho el 2026-11-02.** §4.4: la suite va en serie porque varias pruebas cambian las preferencias de la misma cuenta, y ahora las devuelven en `afterEach`.
## 10. Sin saltos, sin orden y sin volumen (CAL2-04)

- [x] 10.1 Escribir `test_sembrar_e2e.py::test_ningun_e2e_se_salta_por_falta_de_datos` y comprobar que hoy cae, por los tres `test.skip` de `panel-estados.spec.ts`.
  - **Hecho el 2026-11-02.** Cae hoy por **9 llamadas a `test.skip`**, no 3: siete en `panel-estados.spec.ts` y dos en `panel-responsive.spec.ts` (la matriz de 17 tamaños, que no existía cuando se escribió el diseño).
- [x] 10.2 Cambiar las pruebas, incluido lo que anotó la tarea 8.3:
  - en `panel-estados.spec.ts`, los saltos pasan a ser aserciones que dicen qué dato falta, y la ficha y el evento se eligen por lo que fija la siembra;
  - en `anillo-de-foco.spec.ts`, tabular hasta el campo del mensaje con un tope, aceptar la marca del contenedor del campo y exigir haber llegado.
  - **Hecho el 2026-11-02.** Las nueve se vuelven aserciones que dicen qué falta (incluidas las dos del interruptor de la detección, que dependían de `system_config`); las fichas se abren por el correo del segundo estudiante con `botonDeLaFichaDelSegundoEstudiante` (cinco sitios además de `abrirFicha`); `anillo-de-foco` tabula hasta el cuadro del mensaje con un tope de 150 y exige llegar. Lo que anotó 8.3: nada. Los comentarios de `panel-estados` y `panel-responsive` que decían «se saltan» se corrigieron.
- [x] 10.3 Correr la suite completa tres veces: dos sobre la siembra y una sobre la siembra con relleno (`--relleno 40`). En las tres, todas en verde y ninguna saltada.
  - **Hecho el 2026-11-02.** Tres corridas del proyecto `chromium`: 298 pasan, 0 saltadas, en 15,0 min (base recién creada), 14,9 min (la misma, resembrada) y la del `--relleno 40` (15,3 min con la primera versión del relleno y 15,8 min repetida con la siembra final, ver 10.4); y el `build`, 199 en 6,1 min.
- [x] 10.4 Mutaciones ME8, ME9 y ME10, las dos últimas con relleno; restaurar y comprobar con `cmp`.
  - **Hecho el 2026-11-02.** ME8a (sin el evento ni el reporte del segundo estudiante: el reporte crea su propio evento con estudiante), ME8b y ME8c (un `test.skip(` o un `test.fixme(` que dependa de los datos), ME9 y ME10 caen y quedan restauradas idénticas. ME9 cae también sin relleno (la primera fila de una base sembrada es la cuenta de revisión clínica), y con la primera versión del relleno no caía con él: la primera fila era un estudiante de relleno con fecha de alta futura. Ahora el personal de relleno se fecha después de todo y caen 4 casos. ME10 cae con y sin relleno: 12 paradas no alcanzan el cuadro ni con la siembra sola. Detalle en `design.md`, «Resultado de las mutaciones…».
- [x] 10.5 Documentación, en el mismo commit que el código: `docs/TESTING_STRATEGY.md` §4.4 y §4.5 (ningún salto por datos, y el relleno como prueba de que el veredicto no depende del orden ni del volumen), y `docs/ADMIN_PANEL.md` §13 si cita los saltos de `panel-estados`.

  - **Hecho el 2026-11-02.** `docs/TESTING_STRATEGY.md` §4.4 y §4.5 (ningún salto por datos, las fichas por correo, el recorrido hasta el cuadro, lo medido) y `docs/ADMIN_PANEL.md` §13.2 (las filas desplegadas ya no se saltan).
## 11. El job e2e a demanda (Q-4)

- [x] 11.1 Escribir en `test_integracion_continua.py` tres pruebas y comprobar que hoy caen: `test_el_job_e2e_solo_corre_a_demanda`, `test_un_push_no_cancela_una_corrida_manual` y `test_el_job_e2e_no_usa_secretos_ni_un_modelo_real`.
  - **Hecho el 2026-11-02.** Las tres, más `test_el_job_e2e_monta_la_pila_y_guarda_lo_que_falla` (PostgreSQL 18, Python 3.11 y Node 20, bloqueo con hashes, `npm ci`, el navegador, sin reintentos, el artefacto de 7 días) y `test_los_demas_jobs_corren_como_siempre` (control: ningún otro job lleva `if`, los disparos no cambian). Las cuatro primeras caían; la última es un control y pasa antes y después.
- [x] 11.2 Añadir el job `e2e` a `ci.yml`, y el evento al grupo de concurrencia:
  - solo con `workflow_dispatch`;
  - servicio `postgres:18` con `mabel_e2e_prueba`;
  - Python 3.11 desde el bloqueo con hashes, Node 20, `npm ci` y `npx playwright install --with-deps chromium`;
  - variables ficticias y las del modelo falso;
  - si falla, el informe y las trazas como artefacto, durante 7 días.
  - **Hecho el 2026-11-02.** El job `e2e` (solo con `workflow_dispatch`; `postgres:18` con `mabel_e2e_prueba`; Python 3.11 desde el bloqueo con hashes, Node 20, `npm ci`, `npx playwright install --with-deps chromium`; variables ficticias y las del modelo falso; sin `secrets.*`), con dos pasos de Playwright: el proyecto `chromium` y, aunque falle el primero, el build de producción con `E2E_BUILD=1` (la política de contenido no se mediría nunca en el CI sin él). Si falla sube `playwright-report*` y `test-results*` como artefacto `informe-e2e` siete días. El grupo de concurrencia lleva `github.event_name`. `timeout-minutes: 60`.
- [x] 11.3 Suites completas en verde. Mutaciones MCI1 a MCI3; restaurar y comprobar con `cmp`.
  - **Hecho el 2026-11-02.** pytest 6689 pasan, 107 saltadas (98 + las 9 de PostgreSQL de la siembra) y 29 fallos esperados. MCI1, MCI2 (con un `secrets.*` y con un `LLM_BASE_URL` de Modal) y MCI3 caen con su prueba, más dos que añadí (sin instalar el navegador y con el artefacto a 90 días); restauradas idénticas. **Los pasos de Playwright del job se reprodujeron en local** con los mismos comandos (`npx playwright test --project=chromium`, y `npm run build`, la copia a `backend/static` y `E2E_BUILD=1 npx playwright test --project=build`); `npm ci`, `playwright install --with-deps` y el servicio de PostgreSQL de Actions no se pueden probar desde aquí.
- [ ] 11.4 **(PO)** Tras el push a `release/testing`, lanzar a mano el workflow `CI` sobre esa rama y confirmar el job `e2e` en verde: cuántas pruebas pasan, que no se salta ninguna y cuánto tarda. Si aparece un 429 del límite de R-4, repartir cuentas en la siembra y repetir.
- [x] 11.5 Documentación, en el mismo commit que el código:
  - `docs/TESTING_STRATEGY.md` §5: el job, cómo se lanza y qué sube si falla;
  - `docs/DEPLOY_RUNBOOK.md`: el pendiente 9;
  - `CLAUDE.md`, fila de la fase 10: las e2e corren en el CI a demanda;
  - `README.md:28` y `docs/FASES_IMPLEMENTACION.md:269`.

  - **Hecho el 2026-11-02.** `docs/TESTING_STRATEGY.md` §5 (el job, cómo se lanza, qué sube si falla y qué no se puede probar desde aquí), `docs/DEPLOY_RUNBOOK.md` §10 (el pendiente 9), `CLAUDE.md` (fila de la fase 10, sin tocar los recuentos), `README.md:28` y `docs/FASES_IMPLEMENTACION.md:269`.
## 12. Cierre

- [x] 12.1 Suites completas:
  - pytest sin `PRUEBAS_POSTGRES_URL`, con ella y con `PRUEBAS_POSTGRES_OBLIGATORIAS=1`, y ruff sobre `app tests scripts`;
  - vitest, tsc, ESLint con techo y build;
  - la suite e2e completa sobre la siembra;
  - `verify_docs.py`, con 0 violaciones.
  - **Hecho el 2026-11-02.** pytest 6689 pasan, 107 saltadas (98 + las 9 de PostgreSQL de la siembra) y 29 fallos esperados sin `PRUEBAS_POSTGRES_URL`; las pruebas de PostgreSQL de los archivos tocados (`test_sembrar_e2e_en_postgres.py`, 9) pasan contra una base desechable; ruff 0; vitest 1235; tsc 0; ESLint 18 avisos; build; `verify_docs.py` 0 violaciones; la suite e2e como en 10.3. El resto de `tests/postgres` y `PRUEBAS_POSTGRES_OBLIGATORIAS=1` los corre el job `postgres` del CI.
- [ ] 12.2 Actualizar los recuentos en `docs/TESTING_STRATEGY.md` §4.5 y en `CLAUDE.md`, y la fila ⑫ de `docs/PLAN_DE_MITIGACION_2026-09-24.md` §10; en §11, lo que quede abierto.
  - **Hecho a medias el 2026-11-02.** La fila ⑫ de `docs/PLAN_DE_MITIGACION_2026-09-24.md` §10 y, en §11, la fila de lo que queda abierto (la primera corrida manual del job `e2e`, 11.4) están puestas. Los recuentos de `CLAUDE.md` y los globales de `docs/TESTING_STRATEGY.md` §4.5 los pone quien integra (instrucción del encargo): este cambio añade 26 + 5 pruebas de pytest, 9 de PostgreSQL y ninguna de Playwright (298 y 199 siguen siéndolo).
- [x] 12.3 Revisión de código de alto esfuerzo sobre lo preparado, hecha por un equipo aparte. Cubre corrección y alcance, pruebas y mutaciones, y convenciones y OpenSpec, con un verificador escéptico por dimensión. Resolver sus hallazgos y repetir las suites afectadas.
  - **Hecho el 2026-11-02.** Diez hallazgos (H1 a H10), todos resueltos; el detalle, lo decidido y lo que queda sin cubrir están en `design.md`, «Revisión de código de los grupos 7 a 12». Pruebas nuevas vistas en rojo antes del arreglo (33 que corren siempre y 4 de PostgreSQL) y 21 mutaciones que caen y quedan restauradas idénticas. pytest 6722 pasan, 111 saltadas y 29 fallos esperados; `tests/postgres` 109 pasan y 2 saltadas; ruff limpio; vitest 1239; tsc sin errores; ESLint 18 avisos; `verify_docs.py` con 0 violaciones; `openspec validate ci-completo --strict` válido. **Las e2e no se corrieron** (la serie la corre quien integra); H5 cambia cómo se lanzan: el backend del 8000 ya no se reutiliza, hay que dejar el puerto libre.
- [ ] 12.4 Commit en `release/testing` y push; los hace el orquestador.
- [ ] 12.5 **(PO)** Confirmar en GitHub Actions, sobre `release/testing`, que están en verde `backend` (3.11 y 3.14), `frontend`, `documentacion` y `postgres`, y una corrida manual de `e2e`.
- [ ] 12.6 **(PO)** Decidir si pasa a ser regla lanzar el job `e2e` antes de pedir cada merge que toque `frontend/` o `backend/app/`. Recomendación: sí.
- [ ] 12.7 **(PO)** Pedir el merge a `master` cuando quiera. Tras el despliegue, comprobar que `/api/v1/health` responde 200, que los jobs están en verde en `master` y, al día siguiente, que el cron deja en Railway su línea de siempre.
