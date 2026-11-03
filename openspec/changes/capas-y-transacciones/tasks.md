## 1. Verificar los hallazgos contra el código actual

> **2026-11-03, sobre `ca89dc8`** (decisión 88): verificado otra vez. Los recuentos y las rutas de hoy están en la tabla nueva de `proposal.md` («Estado de los hallazgos») y lo que cambia en cada decisión, en «Actualización del 2026-11-03» de `design.md`. En resumen: el retiro del estudio (decisión 63) quitó `survey_responses`, `empathy_ratings`, `AdminStudyImportService`, la pestaña Estudio y el detector de ⑧; Seguridad es operativa desde la decisión 33; el filtro de elegibilidad se escribe a mano en 7 sitios; las búsquedas de `users` del servicio son 11; los routers tienen 22 `commit()` y quedarán en 16. ⑨ se trabaja en paralelo, ⑪ va después, de ⑮ ya entró E-4 y ⑫ ya corre `tests/postgres` en el CI.

- [x] 1.1 Recontar con el AST, archivo por archivo, las consultas, escrituras y `commit()` fuera de `repositories/` y `models/`, y los `commit()` de `repositories/`, con las mismas categorías de la decisión 1 del diseño. Compararlo con la tabla del diseño (hecha sobre `ef68825`) y confirmar que `docs/BACKEND_SERVICES.md:12-19` sigue diciendo la regla de ⑧. Si algo cambió por el grupo 7 de ⑧, por ⑨, por ⑮ o por el formato de ⑯ (C-5), corregir la tabla y los techos iniciales antes del grupo 2.
- [x] 1.2 Confirmar A-2b:
  - las 14 llamadas de `research_user_id_filter` y las 2 lecturas de la lista (`metrics_service.py:409` … `:1617`, `:1099` y `:1211`), y la caché (`:284-307`);
  - `services/consent_eligibility.py:66-160` y sus importadores (`metrics_service.py:39`, `study_import_service.py:63`, `:518` y `:670`, `tests/test_research_eligibility.py:52`);
  - la diferencia de Seguridad (`:1099-1102` frente a `:1270` y `:1389-1394`);
  - las consultas de `users` (`admin/audit_logs_router.py:124` y `:132`, `admin/users_router.py:103`, y las 10 de `users_service.py`);
  - todas las menciones de `consent_eligibility` en `docs/` y `CLAUDE.md`, con `git grep`.
- [x] 1.3 Confirmar A-3 y A-4:
  - `session_router.py:341-456`;
  - los 4 `commit()` de repositorios (`preference_repository.py:20` y `:27`, `password_reset_repository.py:17`, `user_repository.py:48`) y sus únicos llamadores (`preference_service.py:53` y `:56`, `auth_service.py:190`, `account_service.py:79`);
  - el atajo de `data_control_router.py:73-77` y `:113-117`;
  - los dobles que confirman o no tienen sesión (`test_bitacora_tras_eliminar_cuenta.py:84-91`, `test_correo_de_recuperacion.py:63-73`);
  - que ni las valoraciones ni las 5 rutas de control de datos tienen pruebas.
- [x] 1.4 Confirmar ARQ2-04b: `core/limites.py:62`, `:97-115` y `:145-176`; las llamadas de `auth_router.py` (`:75-85`, `:151`, `:171-177`, `:241` y `:257-284`) y de `session_router.py` (`:197` y `:240`); el gancho síncrono `antes_del_modelo` (`chat_service.py:1221` y `:1362-1363`); y `tests/conftest.py:35-50`.
- [x] 1.5 Confirmar la base:
  - el grupo 7 de ⑧ está en `master` y ⑧ está archivado, así que existe `openspec/specs/datos-de-investigacion/`;
  - qué de ⑨, ⑪, ⑫, ⑮ y ⑯ ya entró, y si el CI tiene PostgreSQL (Q-3);
  - hay una base local desechable para `PRUEBAS_POSTGRES_URL` y una carpeta del equipo para los volcados.

  Si ⑪ o ⑮ llegaron antes, rehacer los techos y el alcance de los grupos 4 a 6 con el orquestador.
- [ ] 1.6 **(PO)** Decidir si las exportaciones definitivas del estudio se descargan antes de desplegar este cambio. Recomendado: sí (diseño, Open Questions). Bloquea el merge, no la implementación. Con producción congelada (decisión 88), se decide antes de la 1.1.0.

## 2. El trinquete de capas (A-2a)

- [x] 2.1 Escribir `backend/tests/test_capas.py`:
  - **el detector AST**: consultas, escrituras, `commit()` e imports de `fastapi` o `starlette` en `core/`;
  - **los mapas de techos**, con los recuentos de 1.1, incluidos los temporales: `commit()` de repositorios `{preference: 2, password_reset: 1, user: 1}`, imports HTTP de `core/limites.py`: 1, y las consultas de los tres routers;
  - **las pruebas** `test_el_sql_fuera_de_los_repositorios_no_crece`, `test_los_routers_no_ganan_commits`, `test_los_repositorios_no_confirman` y `test_el_nucleo_no_importa_la_capa_http`, esas dos últimas por ahora contra su techo temporal;
  - **las formas sintéticas** de `test_el_detector_cuenta_lo_que_debe`.

  Comprobar que todo pasa hoy: el mapa describe el código tal cual.
  **2026-11-03**: 23 pruebas, en verde sobre `ca89dc8` (10 formas que cuentan, 8 que no, y `test_los_techos_nombran_archivos_que_existen`, que impide dejar el techo de un archivo borrado).
- [x] 2.2 Mutaciones M1, M2, M3 y M3b, más un `select` en un router con su techo (la forma temporal de M4); restaurar y comprobar con `cmp`. Suite completa de pytest y `ruff check app tests scripts`. **2026-11-03**: M1, M2, M3, M3b y M4-temporal caen con su mensaje y se restauran idénticos. M3 muestra un límite del detector: `Tabla.__table__.select()` no cuenta (anotado en la prueba como forma que no se vigila).
- [x] 2.3 En el mismo commit, la documentación:
  - `docs/BACKEND_SERVICES.md` §1: el trinquete existe, qué cuenta, cómo se baja un techo y por qué subirlo es una decisión visible; sale «Está pendiente»;
  - `docs/TESTING_STRATEGY.md`: la prueba y los recuentos.

  El grupo va en un commit propio, para poder adelantarlo solo.
- [x] 2.4 ~~**(PO)** Decidir si el grupo 2 se adelanta a la ventana B.~~ Ya no hay ventanas: la decisión 88 hace el cambio entero ahora.

## 3. El limitador detrás de un puerto (ARQ2-04b)

- [x] 3.1 Primero las pruebas:
  - **Caen hoy**: `test_limites_de_intentos.py::TestUnaSolaOperacion::test_un_intento_frenado_no_cuenta`, porque `admitir` no existe; y `test_capas.py::test_el_nucleo_no_importa_la_capa_http`, que pasa a estricta (mapa vacío) y cae con el import de `core/limites.py:62`. Anotar los mensajes de fallo.
  - **Fijan comportamiento, y pasan hoy**, en `test_limites_de_intentos.py`: `TestRecuperacion::test_en_paralelo_no_se_salta_el_limite`, `TestCambioDeContrasena::test_en_paralelo_no_se_salta_el_limite`, `TestLlamadasAlModelo::test_en_paralelo_no_se_salta_el_limite`, `TestLlamadasAlModelo::test_frenar_por_el_dia_no_gasta_el_minuto` y `TestElContratoDelFreno::test_los_textos_no_cambian`, que copia los cinco textos de hoy.
  - **2026-11-03**: caen sobre el código de hoy `TestUnaSolaOperacion` (sus dos pruebas, `'Limite' object has no attribute 'admitir'`) y `test_el_nucleo_no_importa_la_capa_http` («core/limites.py: 1 imports de fastapi o starlette, techo 0»); las otras nueve pasan sobre el código de hoy. Entran por las rutas y con un reloj quieto, así que valen igual después del traslado.
- [x] 3.2 Implementar, siguiendo la decisión 10 del diseño (`RECORDATORIO_DEL_SOS` se queda en `core/`, porque lo usa `chat_service`; `espera` y `anotar` pasan a privados, `_espera` y `_anotar`, para que nadie vuelva al par):
  - `AlmacenDeLimites(Protocol)`, `Limite.admitir` y `admitir_llamada_al_modelo` en `core/limites.py`, sin FastAPI;
  - `app/middleware/limites_http.py`, con `demasiados()`, `cuanto()`, los cinco mensajes, el SOS y `comprobar_llamada_al_modelo`;
  - `auth_router.py` y `session_router.py` llaman a `admitir` donde hoy llaman a `espera` y `anotar`;
  - `TestLaVentana` se reescribe con `admitir` sin quitar ninguna aserción;
  - `conftest.py` sigue vaciando los cuatro límites.
- [x] 3.3 Suite completa de pytest y ruff. Mutaciones M5, M6, M7, M8, M9 y M9b, y las de R-4 cuyo código se movió: anotar al volver del servicio en el inicio de sesión, no olvidar al acertar, la clave sin normalizar y el mensaje sin el SOS. Restaurar y comprobar con `cmp`.
  **2026-11-03**: M5, M6, M7, M8, M9, M9b (sin `Retry-After`, sin el SOS y un texto cambiado) y las de R-4 movidas (anotar al volver del inicio de sesión, no olvidar al acertar) caen con su mensaje y se restauran idénticas. La de la clave sin normalizar no aplica: la normalización está en el esquema (`normalizar_correo`) y en `change_password`, que no se movieron. Pytest 6781 pasan.
- [x] 3.4 En el mismo commit, la documentación:
  - `docs/BACKEND_SERVICES.md` §7: el puerto, `admitir`, y por qué es síncrono;
  - la nueva `middleware/limites_http.py`;
  - `CLAUDE.md`, en «Rate limits»: dónde vive cada pieza;
  - `docs/DEPLOY_RUNBOOK.md` y `docs/API_REFERENCE.md`, donde citan `app/core/limites.py`;
  - `docs/TESTING_STRATEGY.md`.

## 4. Las valoraciones pasan por un servicio (A-3)

- [x] 4.1 Escribir `backend/tests/test_valoracion_de_sesiones.py` con todos los escenarios del spec `valoracion-de-sesiones`. Entran por HTTP, con `dependency_overrides` de `get_db` (un doble que sirve conversaciones y valoraciones y registra la bitácora y los `commit()`) y de la identidad, para que valgan igual antes y después de cambiar la firma de las rutas. Fijan el comportamiento de hoy, así que tienen que pasar contra el router actual: si alguna falla, parar, porque el spec describe mal lo que hay. Escribir `frontend/e2e/valoracion-de-sesion.spec.ts` (valorar en el chat, recargar y cambiar desde el detalle). Las e2e las corre el orquestador al integrar (2026-11-03).
  **2026-11-03**: 12 pruebas, en verde contra el router de entonces; tres mutaciones sobre ese router (sin la propiedad, auditar siempre, `previous_rating` nulo) las hacen caer. La e2e, escrita y sin correr aquí.
- [x] 4.2 Implementar:
  - `repositories/session_rating_repository.py` y `services/session_rating_service.py`, siguiendo la decisión 7 del diseño, con `include_hidden=True`. ⑪ no ha entrado (2026-11-03), así que va un servicio nuevo;
  - el router, que solo traduce `SESSION_NOT_FOUND` y `ACCESS_DENIED` por igualdad, con los mismos textos;
  - en `test_capas.py`, `session_router.py` baja a 0 consultas, 0 escrituras y 0 `commit()`.
- [x] 4.3 Suites completas: pytest, ruff, vitest, tsc, ESLint con techo y build. E2E de chat, detalle de la conversación y la nueva de valoración. Mutaciones M10 a M14; restaurar y comprobar con `cmp`.
  **2026-11-03**: M10 (GET y PUT), M11, M12, M13, M14 y un `db.add` en el router (la forma estricta de M4 para `session_router.py`) caen y se restauran idénticas. Pytest 6793 pasan; PostgreSQL 116; ESLint 17 avisos (el techo); el cliente no cambia, así que vitest, tsc y el build no se tocan.
- [x] 4.4 En el mismo commit, la documentación:
  - `docs/BACKEND_SERVICES.md`: §2, el servicio nuevo; §5, la tabla de repositorios;
  - `docs/API_REFERENCE.md`: el mismo contrato, con el commit ahora en el servicio;
  - `docs/TESTING_STRATEGY.md`.

## 5. Una transacción con un solo dueño (A-4)

- [x] 5.1 Corregir los dobles y escribir las pruebas del contrato nuevo, que **caen hoy** porque nadie confirma en el servicio. Anotar cada mensaje de fallo.
  - `RepoDeUsuarios.delete` deja de confirmar. Con eso, `TestAtomicidad::test_el_borrado_y_la_limpieza_viajan_en_la_misma_transaccion` pasa a exigir además que el `commit()` llegue después del `DELETE`.
  - `test_correo_de_recuperacion.py::TestLaTransaccion`, con una sesión que anota el orden de `flush`, `commit` y el envío.
  - `backend/tests/test_transacciones_de_escritura.py::test_guardar_preferencias_confirma_una_vez`, al crear y al actualizar.
  - En `test_capas.py`, `test_los_repositorios_no_confirman` pasa a estricta (mapa vacío) y cae con los 4, y `data_control_router.py` baja a 0 `commit()` y cae con sus 5.
  - **2026-11-03**, cómo caían sobre el código de antes: `TestAtomicidad` y `test_la_retirada_viaja_en_la_transaccion_del_borrado` (`assert 0 == 1`, nadie confirmaba en el servicio); `TestLaTransaccion` («el orden fue ['token', 'envio']»); las preferencias («el orden fue ['actualizar']»); el trinquete («repositories/password_reset_repository.py: 1 commit(), techo 0» y «routers/data_control_router.py: 5 commit(), techo 0»). También hubo que dar sesión al doble de `test_voice_coercion.py`, que no tenía.
- [x] 5.2 Escribir `backend/tests/test_control_de_datos.py`:
  - por HTTP, con `dependency_overrides` como en 4.1, las 5 rutas, con su respuesta, su fila de bitácora y un único `commit()` tras ella. Pasan hoy: fijan el comportamiento, y siguen valiendo cuando el commit se mude al servicio;
  - a nivel de servicio, los cinco métodos de flujo de `HistoryService`. Caen hoy porque no existen;
  - `test_ocultar_una_sesion_ya_oculta_no_escribe_bitacora` y `test_las_respuestas_no_cambian`.
  - **2026-11-03**: 25 pruebas. Las 18 por HTTP (con las de una sesión ajena o inexistente, que no escriben nada) pasaban contra el router de entonces; las 7 del servicio y del router caían (`'HistoryService' object has no attribute 'delete_all_sessions'`, «el router vuelve a mutar la preferencia a mano»).
- [x] 5.3 Escribir `backend/tests/postgres/test_transacciones_en_postgres.py` (`test_borrar_la_cuenta_persiste`, `test_un_fallo_a_mitad_no_deja_nada` y `test_las_preferencias_persisten`) y pasarlo con `PRUEBAS_POSTGRES_URL` contra la base desechable. Fija el comportamiento de hoy, en el que el commit lo hace el repositorio, así que tiene que pasar antes y después del arreglo. **2026-11-03**: con una cuarta, `test_el_token_de_recuperacion_persiste`; las cuatro pasaron antes y pasan después.
- [x] 5.4 Quitar los 4 `commit()` de los repositorios (`flush` y `refresh` donde ya los había). Confirmar en `AccountService.delete_account` tras el borrado, en `AuthService.forgot_password` antes del envío y en `PreferenceService.upsert_preferences` con `self.repo.db`. Corregir los docstrings que describían el commit escondido (`account_service.py:51-53` y `auth_service.py:216-223`).
- [x] 5.5 En `HistoryService`, los métodos `turn_history_off`, `turn_history_on`, `hide`, `delete_session` y `delete_all_sessions`, con `ip` por palabra clave y la preferencia por `PreferenceRepository.update`. `data_control_router.py` solo delega y traduce errores; salen sus imports de `Preference`, `PreferenceRepository` y `audit_log_action`, y `_ = Preference`. Corregir el docstring del router y el de `HistoryService` («Patron D-12»).
- [x] 5.6 Suites completas, con y sin `PRUEBAS_POSTGRES_URL`, y, contra el backend local, las e2e que guardan preferencias: `autoguardado`, `ajustes-estructura`, `cabecera-comun`, `espera-en-frio`, `saludo-sin-historial` y `voz-y-silencio`. Mutaciones M15, M15b, M16, M17, M18, M19, M20 y M21, y las M14 y M15 de ① sobre `apply_history_toggle_off`; restaurar y comprobar con `cmp`.
  **2026-11-03**: ver el mensaje del commit del grupo; las e2e las corre el orquestador. Con la red de contratos rebasada debajo, también caen en ella el commit quitado de las preferencias y el de apagar el historial («desapareció»).
- [x] 5.7 En el mismo commit, la documentación:
  - `docs/BACKEND_SERVICES.md`: §1, la fila del repositorio sin los cuatro incumplimientos; §5, las notas de cada repositorio; §9, la regla y los flujos heredados que quedan con commit en su router;
  - `docs/API_REFERENCE.md`: `:25`, el patrón de D-12, en vez de «Patrón mixto… seguir el patrón del archivo más cercano»; `:417`, el control de datos, con el commit en el servicio;
  - `docs/DATA_RETENTION_POLICY.md`, si describe dónde se confirman esos flujos;
  - `docs/TESTING_STRATEGY.md`.

## 6. La elegibilidad en un repositorio y las consultas de `users` (A-2b)

- [x] 6.1 Preparar la siembra y el volcado:
  - la siembra determinista, `backend/tests/postgres/siembra_de_investigacion.py`: el elegible y las tres personas no elegibles, con datos en todas las superficies;
  - `backend/scripts/volcar_superficies_de_investigacion.py`, que se niega a correr si la base no es local o su nombre no lleva «prueba» o «test», y usa reloj y clave de seudónimos fijos.

  Volcar **antes**, con el código previo a este grupo, y guardar los volcados y su `sha256` en la carpeta del equipo. Comprobar con `test_despliegue.py` que el guion queda fuera de la imagen.
  **2026-11-03**: la siembra crea su propia base (una plantilla por módulo y una copia por prueba), así que no depende de lo que haya en la base compartida. Dos volcados seguidos de antes, idénticos. `test_despliegue.py` en verde: el guion queda fuera por la lista de permitidos.
- [x] 6.2 Escribir las pruebas semánticas:
  - `backend/tests/test_superficies_de_investigacion.py`, con el recorrido de la expresión `WHERE` por superficie, una consulta por petición y `test_solo_el_repositorio_consulta_la_elegibilidad`. Esta última cae hoy porque `consent_eligibility.py` sigue en `services/`; las demás pasan hoy;
  - `backend/tests/postgres/test_superficies_de_investigacion_en_postgres.py`, con la invariancia y las cifras operativas, que pasan hoy;
  - en `test_capas.py`, `test_ningun_router_construye_sql_ni_escribe_con_el_orm` pasa a estricta y cae con las 3 consultas de `users` de los routers.

  Anotar cuál cae y con qué mensaje.
  **2026-11-03**: sobre el código de antes caían `test_solo_el_repositorio_consulta_la_elegibilidad` («la regla de elegibilidad sigue en services/») y la estricta de los routers («un router construye SQL o escribe con la sesión», con los dos del panel); las 12 de las superficies, la de una consulta por petición y las 14 de PostgreSQL pasaban.
- [x] 6.3 Crear `repositories/research_eligibility_repository.py` como dice la decisión 3 del diseño. Inyectarlo en `AdminMetricsService`, cambiar sus 7 llamadas y que los dos guiones de la tesis lo construyan sobre su sesión (`AdminStudyImportService` ya no existe). Borrar `services/consent_eligibility.py`, corregir sus importadores y quitar su techo de `test_capas.py`. En `test_research_eligibility.py` solo cambian la importación y la forma de llamar; el diff no puede tocar ninguna aserción. Las 12 pruebas que sustituían `get_research_eligible_user_ids` por su nombre pasan a sustituir `ResearchEligibilityRepository.eligible_user_ids`, con los mismos dobles. Volcar **después** y comparar con `cmp`.
- [x] 6.4 Pasar a `UserRepository` las 3 consultas de routers y las 11 de `users_service.py`, con la misma sentencia y los métodos de la decisión 6 (con la adaptación de `design.md`, «Actualización del 2026-11-03»). En `test_capas.py`, `users_service.py` baja a 13 consultas y salen los techos de los routers. Volcar **después** y comparar con `cmp`.
- [x] 6.5 Suites completas, con y sin `PRUEBAS_POSTGRES_URL`. Las e2e del panel (Métricas, Usuarios y Bitácora; Importación ya no existe) las corre el orquestador.
- [x] 6.6 Mutaciones M22 a M28 y las de `test_research_eligibility.py` sobre el repositorio nuevo (las M9a y M9c de ⑧ ya no aplican: su detector se retiró con el estudio). Restaurar y comprobar con `cmp`. Citar en esta tarea los `sha256` de los volcados de antes y de después.
  **2026-11-03**: los tres volcados (antes, tras 6.3 y tras 6.4) son idénticos byte a byte, `sha256` `b88971a5052a6732cf49bdfe0b69987cf400da221db44a067019eb5772794ab6` (8 541 bytes). Las mutaciones, en el mensaje del commit del grupo.
- [x] 6.7 En el mismo commit, la documentación:
  - `docs/BACKEND_SERVICES.md`: §1, los recuentos finales; §3, métricas e importación; §5, el repositorio nuevo y los métodos de `UserRepository`;
  - `docs/ADMIN_PANEL.md` y `docs/DB_SCHEMA.md`, donde citan `consent_eligibility`;
  - `CLAUDE.md`: «`consent_eligibility` asserts `role == "student"`», con la ruta nueva;
  - `docs/TESTING_STRATEGY.md`.

  `python scripts/verify_docs.py` no puede dar más avisos que antes del cambio.

## 7. Cierre

> **2026-11-03** (decisión 88): producción queda congelada en la 1.0.0. Este cambio se commitea en su rama, el orquestador lo integra en `release/testing` y corre las e2e, y sale con la 1.1.0 después del piloto; hasta entonces no hay paso a `master` ni comprobación en producción (7.3 a 7.6).

- [ ] 7.1 Suites completas en el checkout del cambio (**2026-11-03**, rebasado sobre `71bef7d`: pytest 7054 pasan, 207 saltadas y 29 xfail; PostgreSQL 205 pasan y 2 saltadas, con la red de contratos sin regenerar; ruff y su formato limpios; `verify_docs` en 0; cada commit de grupo pasa la suite sin base por sí solo. El cliente no cambia salvo la e2e nueva, y las e2e las corre el orquestador):
  - pytest sin y con `PRUEBAS_POSTGRES_URL` y `ruff check app tests scripts`;
  - vitest, tsc, ESLint con techo de 20 avisos y build;
  - **la serie e2e completa** contra el backend del cambio, porque toca el inicio de sesión que usan todas, las preferencias, las valoraciones y el panel.
- [ ] 7.2 Revisión de código de alto esfuerzo sobre lo preparado, por un equipo aparte, con un verificador escéptico por dimensión: corrección y alcance, pruebas y mutaciones, y convenciones y OpenSpec. Resolver sus hallazgos y anotarlos aquí.
  **Hallazgos de la revisión, resueltos el 2026-11-03** (un commit cada uno, con su prueba vista caer antes, su mutación y la red de respuestas de referencia sin cambios):
  - [x] H1 `UserRepository.get_by_email_excluding` pedía una sola fila con `scalar_one_or_none()` sobre un correo comparado sin distinguir mayúsculas: dos cuentas viejas que solo difieren en ellas daban `MultipleResultsFound` y un 500 en el panel en vez de `EMAIL_ALREADY_EXISTS`. Ahora usa `first()`, y `list_by_email_lower` cuenta igual. Pruebas: `test_consultas_de_cuentas.py::test_dos_cuentas_viejas_que_solo_difieren_en_mayusculas…` y, contra PostgreSQL, `tests/postgres/test_correos_que_solo_difieren_en_mayusculas_en_postgres.py` (2); las tres caían con `MultipleResultsFound`. Mutación: volver a `scalar_one_or_none()` hace caer la unitaria con ese mensaje.
  - [x] H5 `UserRepository.find_ids_by_email_fragment` metía en un `ILIKE` el texto del filtro «Actor» sin escapar `%` ni `_`: con `%` resolvía a todas las cuentas y con `_` casaba cualquier letra. Ahora escapa `\`, `%` y `_` y pasa `escape`. Pruebas: `test_consultas_de_cuentas.py::test_el_fragmento_tecleado_no_hace_de_comodin` (7 formas; la sentencia fijada de `find_ids_by_email_fragment` gana `escape`, el único cambio de su SQL) y `tests/postgres/test_filtro_de_actor_con_comodines_en_postgres.py` (4), que caían antes. Mutaciones: sin `escape`, sin escapar `%`, sin escapar `_` y sin escapar la barra caen, cada una con sus formas.
  - [x] H7 `ResearchEligibilityRepository.eligible_user_ids()` devolvía su lista guardada, que un llamador podía mutar y así cambiar quién entra en la tesis para todo lo que se calcula después en la petición. Ahora guarda una tupla y devuelve una lista nueva en cada llamada (el tipo de retorno no cambia). Prueba: `test_research_eligibility.py::TestValorDeRetorno::test_quien_modifica_la_lista_devuelta_no_cambia_a_los_demas`, que caía antes («la caché cambió… []»). Mutaciones: devolver la caché tal cual, en la primera llamada y en las siguientes, cae.
  - [x] H3 `AuthService.forgot_password` confirmaba el token por su cuenta y la ruta escribía y confirmaba aparte la fila `password_reset_requested`, DESPUÉS de enviar el correo: dos transacciones, y un enlace que podía salir sin su rastro. Ahora `forgot_password(email, *, ip=None)` escribe el token y la fila (con el rol real y el correo enmascarado, sobre `password_reset_repo.db`), confirma **una vez** y solo entonces envía; ya no devuelve la cuenta, la ruta ya no recibe la sesión ni confirma, y `routers/auth_router.py` baja de 5 a 4 `commit()` en `test_capas.py`. Sin cuenta, borrada o deshabilitada no se escribe ni se confirma nada, y la respuesta, el límite de recuperaciones y el 429 no cambian. Pruebas (caían antes: «el orden fue…», `unpack`, «techo 4»): `test_correo_de_recuperacion.py::TestLaTransaccion` (orden `token → bitácora → commit → envío`, un solo commit, la fila por rol, la bitácora que falla no confirma ni envía, sin cuenta no escribe), `test_bitacora_sin_correos_al_escribir.py::TestRecuperacion`, `tests/postgres/test_transacciones_en_postgres.py` (el token y su fila persisten juntos; si la bitácora falla, el token tampoco) y el techo. Mutaciones (todas caen y se restauran idénticas): sin el `commit()` del servicio, un segundo `commit()` tras el envío, rol fijo `student`, correo en claro, sin `ip`, la ruta confirmando otra vez, la cuenta deshabilitada recibiendo enlace y sin el 429 de recuperaciones. Se revisaron en el diseño la decisión de la recuperación y el requisito de la especificación (M16).
  - [x] H4 `admitir_llamada_al_modelo` llamaba a `Limite._espera` y `Limite._anotar` en vez de pasar por el puerto. El puerto gana `cabe(clave)` (sondear sin anotar) y `core/limites.py` gana `admitir_todos(almacenes, clave)`, que sondea todos y solo entonces anota en todos, o en ninguno; `admitir_llamada_al_modelo` es `admitir_todos((LLAMADAS_POR_DIA, LLAMADAS_POR_MINUTO), id)`. Mismo comportamiento: los 429, `Retry-After`, el SOS y que el riesgo pase sin contar los fijan las pruebas que ya entraban por las rutas (`test_limites_de_intentos.py`), que no cambian. Pruebas nuevas (`test_admision_conjunta_de_limites.py`, 11, caían antes con `AttributeError: … no attribute '_espera'` y con la lista de funciones sueltas que miran dentro de `Limite`): un almacén que solo conoce el puerto sirve para el día y el minuto, el orden de lo que se toca, que frenar por el día o por el minuto no gasta el otro cupo, `admitir_todos` con `Limite`s de verdad, y dos vigilantes por AST (ninguna función suelta de `core/limites.py` mira dentro de `Limite`; nadie fuera del módulo llama a `cabe`, `_espera` ni `_anotar`). Mutaciones: anotar en cada almacén según se sondea (la M8 del diseño sobre el código nuevo), no sondear antes de anotar, volver a los pasos privados y devolver siempre `"minuto"`.
  - [x] H6 `scripts/volcar_superficies_de_investigacion.py` comprobaba que la base fuera desechable buscando la subcadena «test» o «prueba», y `mabel_latest` pasaba. Ahora el nombre tiene que empezar o acabar por `prueba_`, `pruebas_`, `test_`, `tests_`, `_prueba`, `_pruebas`, `_test` o `_tests` (o ser uno de esos cuatro nombres solos; la base del equipo, `mabel_flujo_pruebas`, sigue valiendo). Y como importa la siembra de `tests/postgres/`, que no viaja en la imagen, sin esa carpeta falla con un mensaje claro en vez de un `ModuleNotFoundError`. Pruebas (`test_volcar_superficies_de_investigacion.py`, 25: 11 nombres aceptados, 11 rechazados, servidor ajeno, variable ausente y carpeta ausente; 9 caían antes). El volcado sigue dando el mismo `sha256` (`b88971a5…`, 8 541 bytes) contra la base local. Mutaciones: volver a la subcadena, quitar la guarda de la carpeta y aceptar el sufijo en medio caen.
  - [x] H8 el trinquete de `test_capas.py` solo reconocía una sesión llamada `db` y las llamadas de SQLAlchemy con un alias de un nivel, así que un `session.add(...)` o un `sqlalchemy.sql.select(...)` metido en un router pasaba (comprobado: con los dos en `auth_router` la prueba anterior daba 24 en verde). Ahora la sesión es un receptor `db`, `session` o `sesion`, solo o como atributo, y SQLAlchemy se reconoce por cadenas de atributos (`sqlalchemy.sql.select`, `sa.dialects.postgresql.insert`) y por los submódulos importados con `from` (`sql`, `postgresql`…). Sin falsos positivos: los techos de `app/` no cambian (la prueba pasa sin tocar ninguno), y las formas sintéticas fijan lo que no cuenta (`sessions`, `session_repo`, `request.session.update`, `func.select`, un `select` de otro objeto). 17 formas sintéticas nuevas en `test_capas.py` (10 que cuentan y 7 que no; la prueba pasa de 24 a 41). Mutaciones: un `session.add`, un `self.sesion.add_all`, un `sqlalchemy.sql.select` y un `sa.dialects.postgresql.insert` en un router, un `session.add` en un servicio (techo 0), y tres sobre el propio detector (solo `db`, un nivel, `sessions` como sesión) caen.
  - [x] H2 `SessionRatingService.rate` leía la valoración y, si no había, insertaba, sin manejar `uq_session_ratings_session_user`: dos primeras valoraciones simultáneas (un doble clic en los corazones) daban un 500. Ahora `SessionRatingRepository.upsert` escribe con un solo `INSERT … ON CONFLICT (session_id, user_id) DO UPDATE … RETURNING` (con `populate_existing`), y `create` y `update_rating` desaparecen. La respuesta y la fila resultante son las de siempre (`updated_at` se mueve también si el valor es el mismo; la bitácora solo si el valor cambia, y la red de respuestas de referencia no cambia). El valor anterior se sigue leyendo antes, para la bitácora: en la carrera, la segunda ve `previous_rating: null`. Pruebas, vistas caer antes: `tests/postgres/test_valoracion_concurrente_en_postgres.py` (4; la de las dos conexiones caía con `UniqueViolationError`, con un `get_for_user` que espera a que las dos hayan leído, para que la carrera sea la misma cada vez; estable en seis corridas) y, sin base, `test_valoracion_de_sesiones.py::test_la_valoracion_se_escribe_con_un_solo_insert_on_conflict` (el doble ahora aplica el upsert; las otras 12 no cambian). Mutaciones (todas caen y se restauran idénticas, con PostgreSQL y la red): `DO NOTHING` en vez de `DO UPDATE`, sin mover `updated_at`, sin cambiar el valor, el índice único sin la persona, leer el valor anterior después del upsert y auditar aunque el valor no cambie.
- [ ] 7.3 Commit en `release/testing`, uno por grupo para poder revertir por partes, y push.
- [ ] 7.4 **(PO)** Confirmar en GitHub Actions que los jobs están en verde.
- [ ] 7.5 **(PO)** Justo antes del merge, descargar el CSV de cada pestaña de Métricas con un rango fijo y, si se decidió en 1.6, las exportaciones definitivas del estudio.
- [ ] 7.6 **(PO)** Pedir el merge a `master` cuando quiera. Tras el despliegue, comprobar en producción:
  - **el PO**:
    - descarga otra vez los mismos CSV y los compara con los de 7.5;
    - valora una conversación de prueba y la ve al recargar;
    - cambia una preferencia y la ve al recargar;
    - recupera la contraseña de una cuenta de prueba y entra con el enlace;
    - borra una cuenta de prueba desde Ajustes;
  - **el orquestador**, con el usuario de solo lectura, ve solo acciones y fechas de `session_rated`, `password_reset_requested` y `user_delete`, y comprueba que la cuenta borrada ya no está, contando por su id.
- [ ] 7.7 Actualizar la fila ⑩ de `docs/PLAN_DE_MITIGACION_2026-09-24.md` §10 y archivar el cambio. Lo que quede abierto pasa a §11 con su tarea.
