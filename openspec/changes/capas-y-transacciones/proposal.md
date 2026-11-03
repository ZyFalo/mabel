## Why

`docs/BACKEND_SERVICES.md` §1 ya dice la regla que el proyecto sostiene: **repositorio obligatorio para escribir y para toda lectura con una regla de privacidad; los agregados analíticos pueden vivir en el servicio**. La escribió `limpieza-previa` (⑧) el 2026-09-26, pero nada impide que el código se aleje más de ella, y hoy se aleja en tres sitios que importan:

- **La regla que decide quién entra en la tesis** (`get_research_eligible_user_ids`) vive en `services/`, y el filtro que la aplica se escribe a mano en 7 sitios de `metrics_service.py` (eran 16 el 2026-09-27; los quitaron el retiro del estudio, decisión 63, y `eventos-sueltos`, decisión 33). El detector de ⑧ sobre `survey_responses` y `empathy_ratings` se retiró con las dos tablas el 2026-10-18. Las superficies de investigación que quedan, sobre `sessions`, `messages` y `session_ratings` (Uso, Bienestar, Técnicas, las series del Resumen y los CSV de Uso y Rendimiento), no tienen ninguna prueba que falle si pierden el filtro: olvidarlo una vez publica en la tesis los datos de quien no consintió.
- **La transacción no tiene dueño.** Cuatro repositorios confirman por su cuenta, contra D-12. Borrar la propia cuenta solo se guarda porque `UserRepository.delete` confirma a escondidas, y la prueba que lo vigila usa un doble que confirma igual, así que no vería que se quitara. `data_control_router.py` tuvo que tocar el ORM desde el router para esquivar el commit de `PreferenceRepository.update`.
- **El router de sesiones escribe en la base.** Las valoraciones de sesión (corazones) se leen y escriben con SQL y ORM dentro del handler, sin ninguna prueba de backend ni e2e.

Además, `core/limites.py` es el único módulo de `core/` que importa FastAPI, y su interfaz de dos pasos (`espera()` + `anotar()`) solo es atómica mientras nadie meta un `await` entre las dos llamadas.

Hallazgos: A-2 (la regla escrita, el trinquete y la extracción), A-3, A-4 y ARQ2-04b, de `docs/AUDITORIA_CODIGO_2026-09-20.md` (§5) y `docs/AUDITORIA_CODIGO_2026-09-24.md` (§4, §5 y §10). Horas, riesgo y validación en `docs/PLAN_DE_MITIGACION_2026-09-24.md` (§5, §6 y §10).

**Esfuerzo: 28-42 h con la validación completa**, más 1-1,5 h de coste fijo del despliegue. El plan decía 21-33 h, y la diferencia sale de tres sitios:
- las valoraciones y las 5 rutas de control de datos no tienen ninguna prueba, y hay que escribirlas antes de tocarlas;
- A-4 incluye esas 5 rutas, que son el síntoma que citaba la auditoría;
- A-2b lleva la prueba semántica que ⑧ dejó para aquí.

Por grupos: verificación 1-1,5 h, trinquete 2-3 h, limitador 4-6 h, valoraciones 3-5 h, transacciones 8-12 h, elegibilidad y `users` 8-12 h, y cierre 2-3 h.

## Estado de los hallazgos (verificado otra vez el 2026-11-03 sobre `ca89dc8`)

Recuentos con el AST de `backend/app/` (el detector de `test_capas.py`), que cuenta llamadas y no ve comentarios ni docstrings.

| ID | Estado el 2026-11-03 | Dónde está hoy |
|---|---|---|
| **A-2a** | **Vigente** | La regla escrita sigue en `BACKEND_SERVICES.md` §1, y el trinquete `backend/tests/test_capas.py` sigue sin existir. Consultas fuera de `repositories/` y `models/`: 31 en `metrics_service` (eran 42; el retiro del estudio quitó la pestaña Estudio y el SUS), 24 en `users_service` (21, más `create_clinical_reviewer` y el listado de E-4), 7 en `history_service`, 5 en `account_service`, 4 en `config_service`, 2 en `consent_eligibility`, 2 en `notas_de_revision` (nuevo, SEG-09b) y 1 en `audit_service`. Escrituras: 4 en `users_service`, 4 en `history_service`, 3 en `config_service` y 1 en `chat_service`. En `routers/`: 4 consultas, 1 escritura y 1 `commit()` en `session_router.py`, 2 consultas en `admin/audit_logs_router.py` y 1 en `admin/users_router.py`. `commit()` en routers: 22 (`admin/audit_logs_router.py` tiene 2 desde E-4, que suelta la conexión en cada lote de la exportación) |
| **A-2b** | **Cambiado** | El filtro se escribe a mano en **7 sitios**: `metrics_service.py:270` (Resumen, valoración media), `:377` (Uso), `:516` (Bienestar), `:569` (Técnicas), `:849` (CSV), `:994` y `:1017` (series del Resumen). Ya no hay lecturas directas de la lista. La caché por petición es un atributo del servicio (`:136-160`). Seguridad dejó de filtrar el 2026-10-13 (`eventos-sueltos`, decisión 33): es operativa, así que la «diferencia entre la tasa y su CSV» que se observó el 27 ya no existe. La regla vive en `services/consent_eligibility.py:76-178`; la importan `metrics_service.py:47` y dos guiones de la tesis (`scripts/checkins_de_la_tesis.py:83` y `scripts/cifras_de_seguridad_de_la_tesis.py:69`), y 12 pruebas la sustituyen con `monkeypatch` por su nombre en el módulo. `AdminStudyImportService` ya no existe. **Consultas de `users`**: 3 en routers (`admin/audit_logs_router.py:116` y `:124`, `admin/users_router.py:128`) y 11 búsquedas por id o por correo en `users_service.py` (`:329`, `:495`, `:506`, `:550`, `:594`, `:652`, `:732`, `:802`, `:880`, `:1004` y `:1072`; la de `:732` es del alta de revisión clínica, del 2026-10-17) |
| **A-3** | **Vigente** | `session_router.py:443-476` (GET) y `:478-558` (PUT), con las importaciones dentro de la función, 4 `select` crudos (`:459`, `:467`, `:508` y `:516`), la propiedad comprobada en el router, `db.add` en `:531` y el commit en `:556`. Los textos ya llevan tilde («Sesión no encontrada», C-2). No existe `session_rating_repository.py` ni ninguna prueba de backend de las valoraciones |
| **A-4** | **Vigente** | Los mismos 4 `commit()` en repositorios: `preference_repository.py:20` y `:27`, `password_reset_repository.py:17` y `user_repository.py:65`. Sus llamadores: `preference_service.py:51` y `:54`, `auth_service.py:224` y `account_service.py:86`. El atajo sigue en `data_control_router.py:79-82` y `:119-122`. Los dobles siguen igual (`test_bitacora_tras_eliminar_cuenta.py:86-92` confirma; `test_correo_de_recuperacion.py:62-73` no tiene sesión). De las 5 rutas de control de datos, solo `DELETE /users/me/messages` tiene prueba por HTTP (`test_supresion_del_historial.py`, del 2026-10-17) |
| **ARQ2-04b** | **Vigente** | `core/limites.py:62` importa `HTTPException` y `status`; `espera()` en `:97`, `anotar()` en `:105`, `demasiados()` en `:145` y `comprobar_llamada_al_modelo()` en `:164`. Las llamadas, en `auth_router.py:75-85` (inicio de sesión), `:171-177` (recuperación) y `:258-263` (cambio de contraseña), con `olvidar()` en `:151`, `:239`, `:266` y `:291`; y en `session_router.py:333` (saludo) y `:394` (mensaje). `RECORDATORIO_DEL_SOS` también lo usa `chat_service.py:17` |

La tabla de abajo es la del 2026-09-27 y se conserva como historia.

| ID | Estado | Dónde está hoy |
|---|---|---|
| **A-2a** | **Cambiado** | La regla escrita ya está: ⑧ reescribió `BACKEND_SERVICES.md:12-19` en `6e89305`. Falta el trinquete `backend/tests/test_capas.py`, que el propio §1 da por pendiente (`:19`). Hoy hay 84 `select(` en `services/` (42 en `metrics_service`, 21 en `users_service`, 7 en `history_service`, 5 en `account_service`, 4 en `study_import_service`, 2 en `config_service`, 2 en `consent_eligibility` y 1 en `audit_service`), más 5 `update(`, 2 `delete(`, 2 `text(` y 7 escrituras con la sesión (`add`/`delete`). En `routers/` hay 7 `select(` y 1 `db.add`. El 24 eran 85 `select(` en servicios |
| **A-2b** | **Cambiado** | El filtro se aplica a mano en **16 sitios**, no en 12. Son 14 llamadas a `research_user_id_filter` (`metrics_service.py:409`, `:525`, `:634`, `:858`, `:942`, `:1103`, `:1269-1271`, `:1459`, `:1502`, `:1536`, `:1592` y `:1617`) y 2 lecturas directas de la lista (`:1099` y `:1211`). La caché por petición es un atributo del servicio (`:284-307`). La regla vive en `services/consent_eligibility.py:66-160`, una lectura con regla de privacidad fuera de `repositories/`; `study_import_service.py:518` y `:670` la llaman sin caché. ⑧ ya vigila `survey_responses` y `empathy_ratings` (`tests/test_datos_de_investigacion.py`); `sessions`, `messages` y `session_ratings` no los vigila nada. **Consultas de `users`**: 3 en routers (`admin/audit_logs_router.py:124` y `:132`, `admin/users_router.py:103`) y 10 búsquedas por id o por correo en `users_service.py` (`:248`, `:418`, `:430`, `:476`, `:520`, `:578`, `:643`, `:720`, `:845` y `:913`). En `services/admin/` hay 26 importaciones de `app.models` frente a 4 de `app.repositories`; el 20 eran 20 y 5 |
| **A-3** | **Vigente** | `session_router.py:341-373` (GET) y `:376-456` (PUT). Importan dentro de la función (`:351-354` y `:397-403`), hacen 4 `select` crudos (`:357`, `:365`, `:406` y `:414`), comprueban la propiedad en el router, escriben con `db.add` (`:429`) y confirman en `:454`. No existe `session_rating_repository.py`. **Ninguna prueba de backend ni e2e** cubre las valoraciones |
| **A-4** | **Vigente** | Los mismos 4 `commit()` en repositorios: `preference_repository.py:20` (`create`) y `:27` (`update`), `password_reset_repository.py:17` (`create`) y `user_repository.py:48` (`delete`). El atajo sigue en `data_control_router.py:73-77` y `:113-117`. `AccountService.delete_account` depende del commit escondido (`account_service.py:51-53` y `:79`), y `AuthService._enviar_enlace_de_recuperacion` da el token por persistido (`auth_service.py:216-223`). El doble `RepoDeUsuarios.delete` (`tests/test_bitacora_tras_eliminar_cuenta.py:84-91`) confirma como el repositorio, así que `test_el_borrado_y_la_limpieza_viajan_en_la_misma_transaccion` pasaría aunque nadie confirmara. Las 5 rutas de `data_control_router.py` no tienen pruebas. Hay `commit()` en 21 sitios de routers, 36 de servicios y 4 de repositorios; el 20 eran 20, 31 y 4 |
| **ARQ2-04b** | **Vigente** | `core/limites.py:62` importa `HTTPException` y `status` de FastAPI. `demasiados()` (`:145-151`) y `comprobar_llamada_al_modelo()` (`:157-176`) levantan el 429 desde `core/`. La interfaz de dos pasos es `espera()` (`:97-103`) + `anotar()` (`:105-115`), y se usa en `auth_router.py:75-85` (inicio de sesión), `:171-177` (recuperación) y `:257-262` (cambio de contraseña), con `olvidar()` en `:151`, `:241`, `:265` y `:284`. En `session_router.py:197` (saludo) y `:240` (mensaje) se usa a través de `comprobar_llamada_al_modelo`. Solo el inicio de sesión tiene prueba en paralelo (`test_limites_de_intentos.py:182`) |
| ARQ2-04a | Obsoleto | Lo resolvió ③ `capacidad-bajo-carga`: el aviso de varios procesos está en `main.py:50` y se llama en `:104` |

## What Changes

- **A-2a, el trinquete**: `backend/tests/test_capas.py` cuenta con el AST, archivo por archivo, el SQL que se construye y lo que se escribe con la sesión fuera de `repositories/`, y los `commit()` de routers y repositorios. Falla si un recuento sube, si baja sin que se baje su techo o si un archivo nuevo trae SQL. Vigila también que `app/core/` no importe la capa HTTP. Es el primer grupo, para que cada grupo siguiente baje sus techos.
- **ARQ2-04b, el limitador detrás de un puerto**: `AlmacenDeLimites(Protocol)` en `core/limites.py`, con una operación que comprueba y anota a la vez (`admitir`) y otra que olvida. La traducción a 429 (mensajes, `Retry-After` y el recordatorio del SOS) pasa a `app/middleware/limites_http.py`, y `core/` deja de importar FastAPI. El comportamiento no cambia: mismos umbrales, textos, claves y excepciones. Siguen en memoria y por cuenta.
- **A-3, las valoraciones por un servicio**: `SessionRatingRepository` (solo `flush`) y `SessionRatingService` (propiedad, bitácora solo si cambia el valor, un único commit). Si ⑪ llegó antes, los dos métodos van en su `SessionService`. El router solo traduce errores, y sigue devolviendo los mismos 404 y 403 con los mismos textos. Antes se escriben las pruebas que hoy no existen, backend y e2e.
- **A-4, una transacción con un solo dueño**: los repositorios solo hacen `flush`. Borrar la cuenta y guardar las preferencias confirman en su servicio. La recuperación confirma el token en el servicio antes de enviar el correo. Las 5 rutas de control de datos delegan en `HistoryService`, que hace la acción, la preferencia (por su repositorio), la bitácora y el único commit. Antes se corrigen los dobles que imitan el commit del repositorio.
- **A-2b, la regla de elegibilidad en un repositorio**:
  - `services/consent_eligibility.py` pasa a `repositories/research_eligibility_repository.py` (`ResearchEligibilityRepository`), con la misma consulta, la caché por petición y el mismo nombre `research_user_id_filter`. Métricas lo recibe por el constructor, y los dos guiones de la tesis lo construyen sobre su sesión.
  - Las 3 consultas de `users` de los routers y las 11 búsquedas de `users_service` pasan a `UserRepository`. Así, **ningún router construye SQL**.
  - Una prueba semántica en dos piezas, que ⑧ dejó para aquí. En el CI, cada sentencia de las superficies de investigación lleva, en su `WHERE`, la columna de la persona restringida a los elegibles. Contra PostgreSQL, cada superficie da lo mismo con y sin quien no consintió, y las cifras operativas (Seguridad incluida, desde la decisión 33) siguen contándolo.
  - Un volcado de todas las superficies y exportaciones antes y después, comparado byte a byte.

## Capabilities

### New Capabilities
- `capas-del-backend`: qué capa puede construir SQL y escribir con la sesión, quién confirma cada escritura, y los trinquetes que impiden que retroceda.
- `valoracion-de-sesiones`: quién puede valorar una conversación y cómo queda cada valoración en la base y en la bitácora.

### Modified Capabilities
- `limites-de-intentos`: cada límite se comprueba y se anota en una sola operación, y el 429 conserva su contrato fuera de `core/`. Se añaden requisitos; ninguno existente cambia.
- `datos-de-investigacion`: la crea ⑧, que se archiva cuando entre su grupo 7. Se añaden tres requisitos: dónde vive la regla de elegibilidad, la prueba semántica de cada superficie y que las cifras operativas siguen contando a todos.

## Impact

- **Backend, código**:
  - `app/core/limites.py`, `app/middleware/limites_http.py` (nuevo), `app/routers/auth_router.py`, `app/routers/session_router.py`, `app/routers/data_control_router.py`, `app/routers/admin/audit_logs_router.py` y `app/routers/admin/users_router.py`;
  - `app/repositories/` (`preference_repository.py`, `password_reset_repository.py`, `user_repository.py`, y los nuevos `session_rating_repository.py` y `research_eligibility_repository.py`);
  - `app/services/` (`account_service.py`, `auth_service.py`, `preference_service.py`, `history_service.py`, el nuevo `session_rating_service.py` (o el `SessionService` de ⑪, si llegó antes), `admin/metrics_service.py` y `admin/users_service.py`), y sale `services/consent_eligibility.py`. Desde el 2026-11-03 ya no hay `admin/study_import_service.py`; en su lugar, los guiones `scripts/checkins_de_la_tesis.py` y `scripts/cifras_de_seguridad_de_la_tesis.py`, que leen la regla.
  - Los `commit()` que quedan en routers son 16 y no 15: la exportación de la bitácora confirma en cada lote desde E-4, para soltar la conexión mientras el navegador descarga.
- **Pruebas**: `tests/test_capas.py`, `tests/test_valoracion_de_sesiones.py`, `tests/test_control_de_datos.py`, `tests/test_transacciones_de_escritura.py`, `tests/test_superficies_de_investigacion.py`, `tests/postgres/test_transacciones_en_postgres.py` y `tests/postgres/test_superficies_de_investigacion_en_postgres.py`. Se amplían `test_limites_de_intentos.py` y `test_correo_de_recuperacion.py`, y se corrigen los dobles de `test_bitacora_tras_eliminar_cuenta.py`. Una e2e nueva, `frontend/e2e/valoracion-de-sesion.spec.ts`.
- **Guion nuevo**: `backend/scripts/volcar_superficies_de_investigacion.py`, que solo corre a mano contra una base local desechable y queda fuera de la imagen por la lista de permitidos del `.dockerignore`.
- **Documentación**: `docs/BACKEND_SERVICES.md` (§1, §2, §5, §7 y §9), `docs/API_REFERENCE.md` (la regla de D-12 de `:25`, el control de datos de `:417` y las valoraciones), `docs/TESTING_STRATEGY.md`, `docs/ADMIN_PANEL.md` y `docs/DB_SCHEMA.md` (donde citan `consent_eligibility`), `docs/DEPLOY_RUNBOOK.md` y `CLAUDE.md` (límites, elegibilidad, recuentos).
- **Sin migraciones, sin cambios de API y sin cambios en el frontend**, salvo la e2e nueva.

## Ventana y orden

**Actualización del 2026-11-03 (decisión 88)**: los refactors de la segunda tanda se hacen ya, con producción congelada en la 1.0.0. Este cambio se integra en `release/testing` y sale después del piloto, como 1.1.0, así que no hay paso a `master` ni comprobación en producción hasta entonces. ⑨ `contratos-en-las-fronteras` se trabaja en paralelo (decoradores y modelos de respuesta de los routers, `schemas/` y el cliente) y ⑪ `archivos-grandes` va después (partirá `chat_service.py`, y podrá absorber `SessionRatingService` en su `SessionService`). De ⑮ ya entró E-4 (el listado de usuarios y las exportaciones por clave), y ⑫ ya corre `tests/postgres` en el CI. Lo que sigue de esta sección es el orden que se pensó el 2026-09-27.

**Ventana C**, después de la recogida de datos. Lo que se puede adelantar es el grupo 2, el trinquete: son solo pruebas y cabe en la ventana B si el PO quiere (tarea 2.4). El resto no:
- A-2b cambia el código que lee los datos de la tesis;
- A-3 y A-4 cambian cómo se escriben la valoración, `save_history` y los borrados;
- ARQ2-04b toca el inicio de sesión y el cupo de mensajes.

Orden respecto de los otros siete cambios de arquitectura:
- **Antes, recomendado**: ⑫ `ci-completo`, para que las pruebas contra PostgreSQL de este cambio corran también en el CI (Q-3). Y el commit de formato de ⑯ `convenciones-y-herramientas` (C-5), para que los diffs de este cambio no se mezclen con 50 archivos reformateados.
- **Después**: ⑮ `rendimiento`. E-4 reescribe `list_users` y sus ayudantes, que este cambio deja a propósito, y ⑮ ya lo pone detrás de ⑩ para escribir sus consultas agregadas en el repositorio.
- **En cualquier orden, con una adaptación**: ⑪ `archivos-grandes`.
  - ⑪ propone ir antes, y es razonable. Ya no toca `metrics_service.py` («su parte de A-7 es A-2b de ⑩»), y trae un `SessionService`.
  - Si entra antes, A-3 pone `get_rating` y `rate` en ese `SessionService` y no crea `SessionRatingService`.
  - Si entra después, puede absorberlo.
  - Comparten `session_router.py`; `chat_service.py` no lo toca este cambio.
- **Sin dependencia dura**:
  - ⑨ `contratos-en-las-fronteras`: comparte `session_router.py` (A-1 frente a A-3) y las rutas de métricas (T-2). El segundo en llegar rebasa.
  - ⑭ `sesion-y-cabeceras`: comparte `account_service.py`, `auth_service.py` y `user_repository.py` (SEG-07 y R-1 residual). El segundo en llegar rebasa. Si ⑭ entra antes, su versión del token sigue sin confirmar en el repositorio, que es justo lo que A-4 exige.
  - ⑬ `coherencia-del-panel`: no comparte archivos.
- **Base**: un `master` con el grupo 7 de ⑧ ya integrado (toca `audit_service.py` y `BACKEND_SERVICES.md`), y ⑧ archivado, porque este cambio añade requisitos a `datos-de-investigacion`, que crea ⑧.

Depende de `red-de-pruebas-y-ci` (①), desplegado y archivado.

## Decisiones del PO que aplica

- **Decisión 88 (2026-11-03)**: los refactors de la segunda tanda, ahora y sin ninguna regresión; producción congelada en la 1.0.0.
- **Decisión 63 (2026-10-18)**: el estudio se mide fuera de la aplicación. Se retiraron `survey_responses`, `empathy_ratings`, `AdminStudyImportService` y la pestaña Estudio, así que la regla de elegibilidad y su prueba semántica se recortan a lo que queda.
- **Decisión 33 (2026-10-13, `eventos-sueltos`)**: la pestaña Seguridad y su CSV son operativos y cuentan todos los eventos. Pasan de las superficies de investigación a las cifras que cuentan a todos.
- **2026-09-25**: formalizar la mitigación en OpenSpec. Este cambio es del ciclo posterior al estudio, y A-2a se puede adelantar a la ventana B.
- **2026-09-23 (R-4)**: límites por cuenta, no por IP, y en la memoria del proceso; los mensajes con señales de riesgo pasan siempre y no cuentan. El puerto del limitador conserva todo eso: no mueve el limitador a Redis ni a PostgreSQL.
- **2026-09-26**: en Railway, ni `WEB_CONCURRENCY` ni réplicas. Un solo proceso, que es lo que hace válido un almacén en memoria.
- **2026-09-22**: la regla de idioma de los identificadores. Lo nuevo sigue el módulo donde vive, y no se renombra nada solo por idioma.
- **D-12 (2026-05-23)**: la acción auditable y su fila de bitácora, en una sola transacción. Es la regla que A-4 hace cumplir.
- **D-29 (2026-09-14) y R2-1 (2026-09-25)**: no se re-discuten. Mover consultas de `users` no cambia qué ve cada rol, y Seguridad sigue sin filtro por grupo.

## Qué NO se hace

- **No reescribir `metrics_service.py`**: sale la regla de elegibilidad y se quedan los agregados, con sus 42 consultas y el mismo SQL. Descartadas las bases prefiltradas (subconsultas de sesiones elegibles sobre las que agregar): reescribirían los números de la tesis.
- **No sacar `anonimizacion.py`, `enmascarado.py` ni `firma_de_turnos.py` de `core/`**: su sitio está justificado, y el único fuera de lugar es la parte HTTP de `limites.py`.
- **No llevar el limitador a Redis ni a PostgreSQL**, ni con la interfaz de dos pasos ni con la nueva. El puerto es síncrono y en memoria (decisión del PO).
- **No mover a servicios los 15 `commit()` que quedarán en routers**:
  - 5 del inicio de sesión, la recuperación y el cambio de contraseña;
  - 5 de la configuración del panel;
  - 3 de las exportaciones de la bitácora, de Métricas y de los datos propios;
  - 1 de `/api/v1/safety-events`;
  - 1 de `/llm/health`, que suelta la conexión antes de esperar al proveedor (R2-5).

  Son atómicos (D-12), el trinquete impide que crezcan, y moverlos no lo pide ningún hallazgo.
- **No tocar `list_users` ni sus ayudantes** (`_get_latest_consent`, `_get_session_stats`, `_get_active_version`): son el N+1 de E-4, en ⑮.
- **No cambiar ningún texto que lee el estudiante o el panel**. Las tildes que faltan en «Sesion no encontrada» o «Credenciales invalidas» son C-2, de ⑯.
- **No corregir de paso lo observado al verificar**:
  - el `actor_role` fijo de la recuperación de contraseña (`auth_router.py:181-186`), que cambiaría datos de la bitácora;
  - la carrera de dos `PUT` a la vez en la primera valoración;
  - el valor inerte `uso_investigacion` de `history_service.py:60`;
  - la diferencia entre la tasa de Seguridad y su CSV en los eventos anónimos, que va al PO (diseño, preguntas abiertas).
- **No renombrar `research_user_id_filter`**: el detector de ⑧ lo reconoce por el nombre. Lo que cambia de nombre lo hace porque cambia de forma, no por idioma (regla del PO del 2026-09-22):
  - el módulo pasa de `services/` a `repositories/` y toma el nombre de sus vecinos, `*_repository.py`;
  - la función `get_research_eligible_user_ids(db)` pasa a ser el método `eligible_user_ids()` de un repositorio con caché.

  La consulta es la misma.
