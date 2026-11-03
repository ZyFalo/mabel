## Context

### Actualización del 2026-11-03, sobre `ca89dc8` (decisión 88)

El cambio se implementa ahora, con producción congelada en la 1.0.0. Lo que cambió en el código desde el 2026-09-27, y cómo se adapta cada decisión (el resto de la sección conserva la verificación del 27 como historia):

- **El retiro del estudio** (decisión 63, 2026-10-18) quitó `survey_responses`, `empathy_ratings`, `AdminStudyImportService`, la pestaña Estudio, el SUS del Resumen y el detector de ⑧ (`test_datos_de_investigacion.py`). `alcances-del-admin` (decisión 35) quitó el check-in del panel: Bienestar es solo la Satisfacción, y no hay CSV de Bienestar. Las superficies de investigación que quedan son **Uso, Bienestar, Técnicas, las tres series del Resumen (la valoración media de 30 días, las sesiones por día y la latencia por día) y los CSV de Uso y Rendimiento**, sobre `sessions`, `messages` y `session_ratings`. El filtro se escribe a mano en 7 sitios, sin lecturas directas de la lista.
- **Seguridad es operativa** desde `eventos-sueltos` (decisión 33, 2026-10-13): la tasa de infracciones, las palabras clave, los eventos por día y por tipo y su CSV cuentan todos los eventos. La «diferencia entre la tasa y su CSV» que se observó el 27 ya no existe, y la pregunta abierta al PO se cae. Seguridad pasa a las cifras que cuentan a todos (decisión 4, pieza de PostgreSQL).
- **La regla de elegibilidad la usan también dos guiones de la tesis** (`scripts/checkins_de_la_tesis.py` y `scripts/cifras_de_seguridad_de_la_tesis.py`), y 12 pruebas la sustituyen con `monkeypatch` por su nombre en el módulo. Decisión 3: los guiones construyen el repositorio sobre su sesión, y las pruebas sustituyen el método `ResearchEligibilityRepository.eligible_user_ids` (sus dobles ya ignoran el argumento, así que sirven tal cual).
- **Los recuentos** (el detector de la decisión 1): consultas fuera de las capas de datos en 11 archivos (31 en `metrics_service`, 24 en `users_service`, 7 en `history_service`, 5 en `account_service`, 4 en `config_service`, 4 en `session_router`, 2 en `audit_logs_router`, 2 en `consent_eligibility`, 2 en `notas_de_revision`, 1 en `audit_service` y 1 en el `users_router` del panel); escrituras en 5 (4 en `users_service`, 4 en `history_service`, 3 en `config_service`, 1 en `chat_service` y 1 en `session_router`); 22 `commit()` en routers y 4 en repositorios; 1 import HTTP en `core/`. Decisión 2: los routers bajan de 22 a **16** `commit()`, no a 15, porque la exportación de la bitácora confirma en cada lote desde E-4 (suelta la conexión mientras el navegador descarga, como R2-5).
- **Las búsquedas de `users` en `users_service` son 11**: la del alta de revisión clínica (`create_clinical_reviewer`, 2026-10-17) busca el correo sin excluir a nadie. Decisión 6: `UserRepository` gana `get_by_ids`, `get_by_email_excluding` (el cambio de correo, con `scalar_one_or_none` como hoy), `list_by_email_lower` (el alta de revisión clínica, que hoy lee la lista entera: así un correo repetido con otras mayúsculas sigue respondiendo lo mismo en los dos caminos), `find_ids_by_email_fragment`, `get_emails_by_ids` y `list_distinct_cohorts`, cada uno con la sentencia de hoy; las búsquedas por un id usan el `get_by_id` que ya existe, que construye la misma sentencia. `list_users` ya lo reescribió E-4 (⑮), y se queda en el servicio con su techo: decisión 6 no lo movía.
- **Los textos ya llevan tilde** («Sesión no encontrada», C-2): el spec de las valoraciones se corrige.
- **El limitador**: `RECORDATORIO_DEL_SOS` se queda en `core/limites.py`, porque `chat_service.py` también lo usa para cerrar un turno sin respuesta, y un servicio no importa de `middleware/`. Es un texto, no HTTP. `limites_http.py` lo importa de ahí.
- **⑪ no ha entrado**: las valoraciones van en un `SessionRatingService` nuevo (decisión 7), que ⑪ podrá absorber.
- **La red de contratos** (`backend/tests/test_red_de_contratos.py`, la foto de `app.openapi()`, y `backend/tests/postgres/oro/`, las respuestas de referencia de las 74 rutas con lo que cada petición escribe en la base) llegó a `release/testing` en `6d96d36` y el cambio se rebasó sobre ella. Pilló una diferencia que la suite no veía: FastAPI publica el docstring de cada ruta como su `description` en OpenAPI, y los de cinco rutas tocadas (las dos de valoraciones, ocultar, apagar el historial y borrar todo) se habían retocado. Se devolvieron palabra por palabra, y la nota nueva va en un comentario. Con eso, la red pasa en cada grupo sin regenerar ninguna referencia.
- **Ocultar lo que ya está oculto** confirma como antes: un commit sin escrituras, porque la ruta siempre confirmaba. Quitarlo no cambia nada en la base y sí una costumbre que la red no puede ver; el escenario del spec queda en «no escribe bitácora».

Todo lo de esta sección se comprobó el 2026-09-27 sobre `ef68825`, con las versiones de `requirements.lock` (FastAPI 0.141.1, Starlette 1.7.0, SQLAlchemy 2.1.1, pydantic 2.13.5) y pytest-asyncio 1.4.0 (del lock de desarrollo). `pytest --collect-only` recoge 2 295 pruebas. Los recuentos son del AST de `backend/app/`: cuentan llamadas, no texto. El `grep` de esta máquina es ugrep, así que las búsquedas de texto se hicieron con `git grep`.

**La regla y cuánto se aparta el código de ella.** `docs/BACKEND_SERVICES.md` §1 (`:12-19`, reescrito por ⑧ en `6e89305`) dice: repositorio obligatorio para escribir y para toda lectura con una regla de privacidad; los agregados analíticos pueden vivir en el servicio. Fuera de `repositories/` y `models/` hay hoy:

| Archivo | Consultas (`select`, `text`) | Escrituras (`update`, `delete`, `insert`; `add`, `delete` y `merge` sobre la sesión) | `commit()` |
|---|---|---|---|
| `services/admin/metrics_service.py` | 42 | 0 | 0 |
| `services/admin/users_service.py` | 21 | 2 | 9 |
| `services/history_service.py` | 7 | 4 | 0 |
| `services/account_service.py` | 5 | 0 | 1 |
| `services/admin/study_import_service.py` | 4 | 4 | 1 |
| `services/admin/config_service.py` | 4 | 3 | 0 |
| `services/consent_eligibility.py` | 2 | 0 | 0 |
| `services/audit_service.py` | 1 | 0 | 0 |
| `services/chat_service.py` | 0 | 1 | 14 |
| `routers/session_router.py` | 4 | 1 | 1 |
| `routers/admin/audit_logs_router.py` | 2 | 0 | 1 |
| `routers/admin/users_router.py` | 1 | 0 | 0 |
| `routers/auth_router.py`, `routers/admin/config_router.py`, `routers/data_control_router.py` | 0 | 0 | 5 cada uno |
| `routers/admin/metrics_router.py`, `routers/llm_health_router.py`, `routers/safety_event_router.py`, `routers/users_router.py` | 0 | 0 | 1 cada uno |

En `repositories/` hay 4 `commit()`. `core/` y `middleware/` no construyen SQL, pero `core/limites.py:62` importa FastAPI.

**La elegibilidad para investigación.**
- `get_research_eligible_user_ids(db)` (`services/consent_eligibility.py:66-160`) es una sola consulta: el último consentimiento no revocado de cada persona, con alcance `uso_mejora_anon` y rol `student`. La regla la prueba `tests/test_research_eligibility.py`, que compila la sentencia y la ejecuta en SQLite. Que se aplique en las lecturas lo vigila el detector AST de ⑧, `tests/test_datos_de_investigacion.py`.
- El detector cubre solo `survey_responses` y `empathy_ratings`, y reconoce el filtro por el nombre `research_user_id_filter` o por una lista cuyo nombre empieza por `eligible`.
- `AdminMetricsService` guarda la lista en un atributo por petición (`metrics_service.py:284-297`) y expone `research_user_id_filter(col)` (`:299-307`). El filtro se escribe a mano en 16 sitios: 14 llamadas y 2 lecturas directas de la lista (`:1099` y `:1211`).
- Las superficies sobre `sessions`, `messages` y `session_ratings` no tienen ninguna prueba que falle si pierden el filtro: Uso, Bienestar, Técnicas, las series del Resumen y las pestañas del CSV.
- **Observado**: la tasa de infracciones y las palabras clave de Seguridad cuentan los eventos anónimos (`IN (elegibles) OR user_id IS NULL`, `:1099-1102`), y el CSV de Seguridad no (`IN (elegibles)`, `:1270` y `:1389-1394`), aunque su fila prevé `user_id` nulo. Es la misma regla escrita de dos formas.

**Las consultas de `users`.**
- En los routers: `_resolve_actor_filter` y `_resolve_actor_emails` (`admin/audit_logs_router.py:124` y `:132`) y `list_distinct_cohorts` (`admin/users_router.py:103`).
- En `users_service.py`, 10 búsquedas por id o por correo en los métodos que cambian una cuenta (`:248`, `:418`, `:430`, `:476`, `:520`, `:578`, `:643`, `:720`, `:845` y `:913`).
- `list_users` y sus ayudantes (`_get_active_version`, `_get_latest_consent` y `_get_session_stats`) son el N+1 que ⑮ reescribe (E-4).

**Las valoraciones.**
- El `GET` (`session_router.py:341-373`) y el `PUT` (`:376-456`) cargan la sesión sin filtrar las ocultas, y comprueban la propiedad en el router.
- El `PUT` escribe con `db.add` o mutando la fila, audita `session_rated` con `{rating, previous_rating}` solo si el valor cambia, y confirma una vez.
- `SessionRepository.get_by_id` excluye las ocultas por defecto (`session_repository.py:22-32`): usarlo sin `include_hidden=True` cambiaría el comportamiento.
- Ninguna prueba de backend ni e2e toca estas rutas. `session_ratings` alimenta `rating_avg_30d` del Resumen y la distribución de Bienestar, ambas filtradas por elegibilidad.

**Las transacciones.**
- `UserRepository.delete` (`:46-49`) confirma, y es el único commit de `AccountService.delete_account`: bitácora, limpieza y borrado (`account_service.py:51-53` y `:79`).
- `PasswordResetRepository.create` (`:14-19`) confirma el token antes de que `AuthService.forgot_password` envíe el correo (`auth_service.py:190-207`). `_enviar_enlace_de_recuperacion` lo da por persistido (`:216-223`), y el router escribe después su bitácora en otra transacción (`auth_router.py:180-198`).
- `PreferenceRepository.create` y `.update` (`:17-29`) confirman, y `PreferenceService.upsert_preferences` no tiene sesión propia.
- Las dos rutas del historial en `data_control_router.py` mutan `pref.save_history` a mano y hacen `flush()` (`:73-77` y `:113-117`) para no usar ese `update`. Las cinco rutas del archivo escriben la bitácora y confirman en el router. Ninguna tiene pruebas, salvo la rama interna de `apply_history_toggle_off`, que prueba ① (`tests/test_puerta_de_consentimiento.py`, mutaciones M14 y M15).
- **Dobles que esconden quién confirma**:
  - `RepoDeUsuarios.delete` (`tests/test_bitacora_tras_eliminar_cuenta.py:84-91`) confirma, así que `TestAtomicidad` seguiría en verde si nadie confirmara;
  - `FakePasswordResetRepository` (`tests/test_correo_de_recuperacion.py:63-73`) no tiene sesión, así que nada comprueba cuándo se confirma el token.
- De los 36 `commit()` de servicios, varios sueltan la conexión antes de esperar al modelo (R2-5, spec `capacidad-del-backend`), igual que el de `/llm/health` en su router (`llm_health_router.py:199`). No son escrituras y no se tocan.

**El limitador.**
- `Limite` expone `espera(clave)` y `anotar(clave)`. Son síncronos, así que el par es atómico mientras quien los llama no meta un `await` entre ellos.
- Lo usan `auth_router.py` (inicio de sesión, recuperación y cambio de contraseña) y, por `comprobar_llamada_al_modelo`, `session_router.py` (el mensaje y el gancho síncrono `antes_del_modelo` del saludo, `chat_service.py:1221` y `:1362-1363`).
- `tests/conftest.py:35-50` vacía los cuatro límites entre pruebas.
- De las 43 pruebas de `test_limites_de_intentos.py`, solo una prueba el paralelo: la del inicio de sesión (`:182`).

**Los dobles y la base.**
- `FakeAsyncSession` (`tests/support.py:213`) registra `commit_count`, `flush_count` y si hay una transacción abierta, pero no deshace nada.
- `tests/postgres/` (marca `postgres`, `PRUEBAS_POSTGRES_URL` con «prueba» o «test» en el nombre) ya prueba contra PostgreSQL. El CI no lo tiene hasta Q-3 (⑫).

## Goals / Non-Goals

**Goals:**
- Que el SQL fuera de los repositorios solo pueda bajar, archivo por archivo, y que ningún router lo construya.
- Que ningún repositorio confirme, y que cada escritura que este cambio toca se confirme una sola vez, después de su fila de bitácora, en el servicio que la orquesta.
- Que la regla de quién entra en la tesis viva en un repositorio y se consulte una vez por petición, y que cada superficie de investigación tenga una prueba que falle si deja entrar a quien no consintió o si deja fuera de las cifras operativas a alguien.
- Que ningún número de la tesis cambie: mismo SQL en los agregados, comprobado con un volcado antes y después.
- Que cada límite se compruebe y se anote en una sola operación, y que `core/` no dependa de la capa HTTP.
- Que las valoraciones tengan pruebas antes de moverlas.

**Non-Goals:**
- Reescribir los agregados de `metrics_service.py` o partir el archivo. Tampoco lo hace ⑪, que deja a este cambio la parte de A-7 con regla de privacidad.
- Mover a servicios los `commit()` que quedan en routers, o introducir una unidad de trabajo explícita.
- Tocar `list_users` y sus ayudantes (E-4, ⑮), los textos visibles (C-2, ⑯) o la forma de comparar centinelas en el código que no se toca (A-8, ⑯).
- Llevar el limitador fuera de la memoria del proceso.
- Unificar el tratamiento de los eventos anónimos entre la tasa de Seguridad y su CSV (pregunta abierta al PO).

## Decisions

1. **El trinquete cuenta con el AST, por archivo, y en los dos sentidos.** `tests/test_capas.py` recorre `app/` salvo `repositories/` y `models/`. Por archivo cuenta:
   - las **consultas**: llamadas a `select` y `text`, también como `sa.` o `sqlalchemy.`;
   - las **escrituras**: `update`, `delete` e `insert`, y `add`, `add_all`, `delete` y `merge` sobre un receptor `db` o `*.db`;
   - los **`commit()`**, en routers y en repositorios.

   Cada categoría tiene un mapa de techos por archivo, y un archivo ausente vale 0. La prueba falla si un recuento pasa de su techo, con el mensaje «muévela a un repositorio (BACKEND_SERVICES §1)». También falla si queda por debajo sin bajar el techo, con «baja el techo a N»: así el mapa siempre dice la verdad y no se puede volver a subir en silencio.
   - *Descartado*: contar con `git grep`. Ve comentarios y docstrings, y no distingue `dict.update` de `update(`.
   - *Descartado*: un total global. Esconde que una consulta se mude de un repositorio a un servicio.
   - *Descartado*: prohibir ya el SQL en los servicios. Obligaría a reescribir 86 consultas, entre ellas los agregados de la tesis, contra la propia regla.
   - *Limitación conocida*: una escritura por atributo (`user.disabled_at = …` y `flush()`) no se ve desde el AST. El trinquete vigila construcciones, no el ORM entero.

2. **Tres invariantes estrictas al cerrar, y techos para el resto.**
   - **Ningún router construye SQL ni escribe con la sesión.** Se llega con A-3 y las 3 consultas de `users`, y se escribe como prueba propia, con su mensaje.
   - **Ningún repositorio confirma**, con A-4.
   - **`app/core/` no importa `fastapi` ni `starlette`**, con ARQ2-04b.
   - Los `commit()` de los routers bajan de 21 a 15 y conservan techo por archivo, como las consultas de los servicios.
   - *Descartado*: dejar también techos para las tres primeras. Son baratas de alcanzar, y una regla nítida («un router no toca la base») se revisa mejor que un número.

3. **La regla de elegibilidad pasa a `repositories/research_eligibility_repository.py`.** `ResearchEligibilityRepository(db)` tiene tres piezas:
   - `eligible_user_ids()`: la misma sentencia, que se ejecuta una vez por instancia y se guarda;
   - `research_user_id_filter(col)`: el mismo nombre, para que el detector de ⑧ lo siga reconociendo;
   - la constante `RESEARCH_SCOPE`.

   `AdminMetricsService(db, eligibility=None)` y `AdminStudyImportService` la reciben por el constructor, y la construyen sobre su sesión si no llega. Las 16 llamadas pasan a `self.eligibility.…` sin tocar el resto de cada consulta. `services/consent_eligibility.py` desaparece, y sus importadores y su documentación se corrigen en el mismo commit.
   - *Descartado*: dejarla en `services/` y mover solo la caché. Es la lectura con regla de privacidad más importante del backend, y la regla de §1 dice dónde va.
   - *Descartado*: bases prefiltradas (subconsultas de sesiones y mensajes elegibles sobre las que agregar). Harían el olvido imposible por tipo, pero reescribirían las 42 consultas y el SQL de los números de la tesis. La prueba semántica (decisión 4) protege igual sin tocarlas.
   - *Descartado*: Row Level Security en PostgreSQL. Cambia el esquema, el rol de conexión y las migraciones, fuera de alcance.
   - *Descartado*: dejar en el servicio un delegado `research_user_id_filter`. Serían dos nombres para una regla.

4. **La prueba semántica tiene dos piezas, y ninguna exige que el código cambie para existir.**
   - **En el CI, sin base** (`tests/test_superficies_de_investigacion.py`):
     - una sesión anota cada sentencia de Uso, Bienestar, Técnicas, Estudio, las series de investigación del Resumen y cada pestaña del CSV salvo Seguridad, con la elegibilidad fijada a un id centinela;
     - cada sentencia que lee `sessions`, `messages`, `session_ratings`, `survey_responses` o `empathy_ratings` tiene que llevar, en su `WHERE`, un `IN` sobre la columna de la persona (`sessions.user_id`, `session_ratings.user_id` o `survey_responses.user_id`, con la unión a `sessions` en mensajes y empatía) cuyo valor es el centinela;
     - ese `IN` tiene que ser alcanzable solo por conjunciones. Se comprueba recorriendo la expresión de SQLAlchemy, no el texto compilado: es la prueba que ⑧ dejó para aquí (su diseño, «Correcciones tras la validación»).
   - **Contra PostgreSQL** (`tests/postgres/test_superficies_de_investigacion_en_postgres.py`):
     - la siembra tiene un estudiante elegible E, uno con `solo_uso` N, uno que bajó a `solo_uso` después de aceptar la investigación B y un revisor clínico con consentimiento R, todos con sesiones, mensajes, check-ins, valoraciones, encuestas, empatía y eventos;
     - cada superficie de investigación da lo mismo con todos que tras borrar a N, B y R;
     - las cifras operativas (usuarios, sesiones de hoy, eventos de seguridad, reportes pendientes, latencia media, eventos por tipo y por día) sí cambian al borrarlos.
   - *Descartado*: solo el AST. No ejecuta: no ve un filtro que se construye y no llega a la sentencia.
   - *Descartado*: solo PostgreSQL. No corre en el CI hasta Q-3.
   - *Descartado*: una instantánea dorada permanente. Es frágil ante cualquier cambio legítimo; la comparación dorada se hace una vez (decisión 5).
   - Seguridad queda fuera de la pieza del CI porque su numerador usa `OR user_id IS NULL` a propósito (D-14). La cubre la pieza de PostgreSQL con su forma de hoy.

5. **Un volcado antes y después, de una vez.** `backend/scripts/volcar_superficies_de_investigacion.py` siembra una base local desechable con la misma siembra que la prueba de PostgreSQL. Después vuelca, con un reloj y una clave de seudónimos fijos, cada método de métricas en JSON y cada pestaña del CSV. Se niega a correr si la base no es local o si su nombre no lleva «prueba» o «test». ~~(…o si su nombre no lleva «prueba» o «test»)~~ **Revisado el 2026-11-03** (hallazgo 6 de la revisión de código): el nombre tiene que empezar o acabar por la marca (`prueba_`, `test_`, `_prueba`, `_test` y plurales), porque `mabel_latest` contiene «test»; y si falta la carpeta `tests/` (de donde importa la siembra) falla diciéndolo.
   - Se ejecuta antes del grupo 6 y después de cada tarea que toque consultas, y los volcados se comparan con `cmp`.
   - Queda fuera de la imagen por la lista de permitidos del `.dockerignore` (spec `despliegue`).
   - Sirve después a cualquier cambio que toque las consultas de la tesis, como la paginación de E-4 (⑮) o una futura partición de `metrics_service.py`.
   - *Descartado*: comparar contra producción. Es de solo lectura para el agente y sus datos se mueven; la comprobación del PO en producción es otra (plan de validación).

6. **Las consultas de `users` pasan a `UserRepository`, con la misma sentencia.**
   - Métodos nuevos, en inglés como su módulo: `get_by_ids(ids)`, `get_by_email_excluding(email_lower, user_id)`, `find_ids_by_email_fragment(texto)`, `get_emails_by_ids(ids)` y `list_distinct_cohorts()`.
   - La forma de cada sentencia no cambia, así que `FakeAsyncSession`, que resuelve por los UUID y los correos atados, sigue sirviendo a las pruebas de `users_service`.
   - *Descartado*: mover también `list_users`. Es lo que E-4 reescribe entero para quitar el N+1, y moverlo dos veces es trabajo tirado.
   - *Descartado*: dejar las tres de los routers. Sin ellas no hay invariante «ningún router construye SQL».

7. **Las valoraciones: `SessionRatingRepository` y `SessionRatingService`, en inglés, como `SessionRating` y sus esquemas.**
   - **El repositorio** (`get_for_user(session_id, user_id)` y `upsert(session_id, user_id, rating)`) no confirma. ~~`create(...)` y `update_rating(row, rating)`~~ **Revisado el 2026-11-03** (hallazgo 2 de la revisión de código): `upsert` es un solo `INSERT … ON CONFLICT (session_id, user_id) DO UPDATE … RETURNING`, porque «leer y, si no hay, insertar» daba un 500 con dos primeras valoraciones simultáneas.
   - **El servicio** carga la sesión con `SessionRepository.get_by_id(session_id, include_hidden=True)`, como hoy (sin filtro de ocultas). Después comprueba la propiedad con los centinelas `SESSION_NOT_FOUND` y `ACCESS_DENIED`, escribe la bitácora solo si el valor cambia y confirma una vez.
   - **El router** traduce los centinelas por igualdad, en la línea de A-8, a los mismos 404 y 403 con los mismos textos, y responde con el mismo `SessionRatingResponse`.
   - **Si ⑪ `archivos-grandes` entró antes**, `get_rating` y `rate` van en su `SessionService` y no se crea `SessionRatingService`. El repositorio, las pruebas y el contrato no cambian.
   - *Descartado*: meterlo en `ChatService`, que pasa de 1 400 líneas y es lo que ⑪ va a partir.
   - *Descartado*: `INSERT … ON CONFLICT DO UPDATE`. Cambiaría la respuesta ante dos `PUT` simultáneos y perdería el valor anterior que la bitácora guarda. Esa carrera, posible y no medida, queda como está.

8. **La transacción: una regla y cuatro flujos.** La regla: un repositorio nunca confirma, y cada escritura se confirma una vez, en el servicio que la orquesta, después de su fila de bitácora. Un router solo confirma en dos casos:
   - para soltar la conexión antes de una espera externa (R2-5, `/llm/health`);
   - en los flujos heredados que conservan su techo en el trinquete: inicio de sesión, recuperación, cambio de contraseña, configuración del panel, exportaciones y `/api/v1/safety-events`.

   Las piezas nuevas confirman en el servicio.

   Los cuatro flujos:
   - **Borrar la propia cuenta**: `UserRepository.delete` hace `flush`, y `AccountService.delete_account` confirma tras el borrado. Es una transacción: bitácora, limpieza y `DELETE`.
   - **Recuperar la contraseña**: `PasswordResetRepository.create` hace `flush`, y `AuthService.forgot_password` confirma el token **antes** de enviar el correo, para que ningún enlace salga con un token que no existe. ~~El router conserva su bitácora y su commit: dos transacciones, como hoy.~~ **Revisado el 2026-11-03** (hallazgo 3 de la revisión de código): el servicio escribe también la fila `password_reset_requested` y confirma el token y la fila con un solo `commit()`, antes de enviar el correo; `forgot_password(email, *, ip=None)` ya no devuelve la cuenta y la ruta ya no confirma ni recibe la sesión (su techo de `commit()` en `test_capas.py` baja de 5 a 4).
   - **Preferencias**: `PreferenceRepository.create` y `.update` hacen `flush` y `refresh`, y `PreferenceService.upsert_preferences` confirma, con `self.repo.db`, como ya hace `AuthService.register`.
   - **Control de datos**: `HistoryService` gana cinco métodos de flujo (`turn_history_off`, `turn_history_on`, `hide`, `delete_session` y `delete_all_sessions`, con `ip` por palabra clave). Cada uno llama al método de acción que ya existe, pone `save_history` con `PreferenceRepository.update` en las dos del historial, escribe la bitácora y confirma una vez. El router solo traduce errores y responde lo mismo. Los métodos de acción no cambian, porque los prueban ① y sus mutaciones. Sale el `_ = Preference` del final del router: el modelo lo registra `app/models/__init__.py`.

   - *Descartado*: mover también los 15 `commit()` que quedan en routers. Son unas 10-15 h más, tocan el inicio de sesión y la configuración del panel, no los pide ningún hallazgo, y son atómicos.
   - *Descartado*: una unidad de trabajo explícita (`UnidadDeTrabajo.confirmar()`). Es una abstracción nueva para 36 commits de servicios que ya funcionan.
   - *Descartado*: un commit automático al final de cada petición. Rompe R2-5 y el saludo, que confirman a mitad a propósito, y esconde el commit.
   - *Descartado*: dejar los cuatro y documentarlos. Es lo de hoy, y ya empujó el ORM a un router.

9. **Primero se corrigen los dobles.**
   - `RepoDeUsuarios.delete` deja de confirmar.
   - El doble de la recuperación gana una sesión que anota el orden de `flush`, `commit` y el envío.
   - Los dobles nuevos de preferencias y de control de datos no confirman.

   Con eso, las pruebas de los flujos caen hoy por la razón correcta, que nadie confirma, y pasan cuando confirma el servicio.

10. **El limitador: un puerto síncrono con una operación que comprueba y anota.**
    - `core/limites.py` define `AlmacenDeLimites(Protocol)`:
      - `admitir(clave) -> int | None`: anota si cabe y devuelve `None`; si no cabe, no anota y devuelve los segundos de espera;
      - `olvidar(clave) -> None`.
      - *Añadido el 2026-11-03 por la revisión de código (hallazgo 4)*: `cabe(clave) -> int | None`, que responde lo mismo que `admitir` sin anotar, y la función `admitir_todos(almacenes, clave)`, que compone varios almacenes solo con el puerto. Sin ellas, `admitir_llamada_al_modelo` llamaba a `Limite._espera` y `Limite._anotar`, los pasos que esta decisión había hecho privados.
    - `Limite` lo implementa en memoria, con el mismo barrido y el mismo tope de claves, y conserva `vaciar()` para `conftest.py`.
    - `admitir_llamada_al_modelo(usuario_id)` comprueba el día y el minuto, en ese orden, y solo si caben los dos anota los dos (con `admitir_todos`, desde la revisión). Devuelve cuál frenó y cuánto falta.
    - La traducción a HTTP pasa a `app/middleware/limites_http.py`: `demasiados()`, `cuanto()`, los cinco mensajes, el recordatorio del SOS y `comprobar_llamada_al_modelo(usuario_id)`, con la misma firma para `session_router.py`. Los routers llaman a `admitir` en el mismo punto donde hoy llaman a `espera` y `anotar`.
    - *Descartado*: un puerto asíncrono, pensado para un almacén externo. Obligaría a volver asíncrono el gancho `antes_del_modelo` de `ChatService` sin necesidad, y el PO decidió memoria y un proceso. Si algún día el almacén sale del proceso, el puerto pasa a asíncrono y su `admitir` tendrá que ser atómico en el almacén (un `INCR` con caducidad o un `UPDATE … RETURNING`).
    - *Descartado*: una dependencia de FastAPI por ruta. El inicio de sesión necesita el correo del cuerpo y anotar antes de mirar la contraseña.
    - *Descartado*: dejar la parte HTTP en `core/`. Es el hallazgo.

11. **Orden de los grupos, del menor riesgo al mayor, un commit por grupo.**
    - El trinquete va primero, para que cada grupo baje sus techos en su propio commit.
    - Después el limitador, las valoraciones y las transacciones. Las valoraciones van antes que las transacciones porque su commit nace ya en el servicio.
    - La elegibilidad va al final, porque toca los números de la tesis y necesita el volcado previo.

    Cada grupo se puede revertir solo.

## Risks / Trade-offs

- **[Un flujo se queda sin commit al quitarlo del repositorio, y la escritura se pierde en silencio: la cuenta no se borra, la preferencia no se guarda, el token no existe]**
  - Pruebas por flujo con dobles que ya no confirman: caen hoy.
  - La prueba contra PostgreSQL del borrado de la cuenta, en éxito y con un fallo a mitad.
  - Las e2e que guardan preferencias (`autoguardado.spec.ts`, `ajustes-estructura.spec.ts`, `saludo-sin-historial.spec.ts`, `voz-y-silencio.spec.ts`).
  - La invariante «ningún repositorio confirma».
- **[El correo de recuperación sale antes de confirmar el token]** → Una prueba de orden: el envío llega con el token ya confirmado (mutación M16).
- **[Un número de la tesis cambia al mover la elegibilidad o las consultas de `users`]** → El volcado antes y después, byte a byte; la invariancia en PostgreSQL; el detector de ⑧, que sigue reconociendo el nombre; y las pruebas de `test_research_eligibility.py`, que solo cambian su importación.
- **[Una superficie filtra de más y saca a alguien de las cifras operativas, o de los eventos de seguridad, que por protocolo incluyen a todos]** → La prueba de PostgreSQL exige que esas cifras cambien al borrar a N (mutación M25).
- **[Una conversación oculta deja de poder valorarse]** → `include_hidden=True` y la prueba `test_una_conversacion_oculta_se_puede_valorar` (mutación M13).
- **[Se reescriben las pruebas de la ventana del limitador y pierden fuerza]** → Conservan cada aserción, solo cambian `espera` y `anotar` por `admitir`. Las mutaciones de R-4 cuyo código se mueve se repiten en su sitio nuevo.
- **[Las pruebas con dobles no ven transacciones de verdad]** → Las piezas de PostgreSQL (invariancia y atomicidad del borrado) corren en local con `PRUEBAS_POSTGRES_URL`, y en el CI cuando llegue Q-3.
- **[El trinquete estorba a un arreglo urgente]** → Subir un techo es cambiar un número en un mapa, a la vista en la revisión. Si el PO adelanta el grupo 2 a la ventana B, lo verá quien arregle algo durante el estudio.
- **[Choques de fusión con los otros cambios de arquitectura]** → El orden de la propuesta y un commit por grupo:
  - ⑨ A-1 en `session_router.py`;
  - ⑪, su `SessionService`, en `session_router.py`;
  - ⑭ en `account_service.py`, `auth_service.py` y `user_repository.py`;
  - ⑮ en `users_service.py`;
  - ⑯ C-5, C-6 y A-8 en las mismas rutas.
- **[El doble de ① para el historial no conoce las preferencias ni la bitácora]** → Los métodos de acción no cambian, y los de flujo tienen su propio doble. Las mutaciones M14 y M15 de ① se repiten.
- **[Mover `consent_eligibility.py` deja referencias muertas]** → Se buscan con `git grep` en `app/`, `tests/`, `docs/` y `CLAUDE.md`, en el mismo commit, y `scripts/verify_docs.py` no puede dar más avisos que antes.

## Plan de validación

**Protocolo de cada mutación**:
1. Se aplica sobre el código.
2. Se corre la suite con `PYTHONDONTWRITEBYTECODE=1 python -B -m pytest`, con `PRUEBAS_POSTGRES_URL` cuando la prueba es de la marca `postgres`.
3. Se comprueba que falla la prueba nombrada, con el mensaje esperado.
4. Se restaura y se comprueba con `cmp` que el archivo es idéntico al original.

| # | Mutación | Debe fallar |
|---|---|---|
| M1 | Añadir un `select(User)` a un servicio | `test_capas.py::test_el_sql_fuera_de_los_repositorios_no_crece`, nombrando el archivo |
| M2 | Añadir un `db.add(...)` a un servicio que no escribía | la misma, en escrituras |
| M3 | Quitar una consulta sin bajar su techo | la misma, con «baja el techo» |
| M3b | Añadir un `commit()` a un router que no lo tenía, o a `data_control_router.py` tras el grupo 5 | `test_capas.py::test_los_routers_no_ganan_commits` |
| M4 | Añadir un `select` a un router (tras el grupo 6) | `test_ningun_router_construye_sql_ni_escribe_con_el_orm` |
| M5 | En la recuperación, admitir después de `await service.forgot_password(...)` | `test_limites_de_intentos.py::TestRecuperacion::test_en_paralelo_no_se_salta_el_limite` |
| M6 | En el cambio de contraseña, admitir después de `await service.change_password(...)` | `TestCambioDeContrasena::test_en_paralelo_no_se_salta_el_limite` |
| M7 | Que `admitir` anote también cuando frena | `TestUnaSolaOperacion::test_un_intento_frenado_no_cuenta` |
| M8 | Que `admitir_llamada_al_modelo` anote el minuto antes de comprobar el día | `TestLlamadasAlModelo::test_frenar_por_el_dia_no_gasta_el_minuto` |
| M9 | Volver a importar `HTTPException` en `core/limites.py` | `test_capas.py::test_el_nucleo_no_importa_la_capa_http` |
| M9b | Quitar `Retry-After`, o el recordatorio del SOS, en `limites_http.py` | `TestInicioDeSesion::test_al_decimo_fallo_frena_sin_mirar_la_contrasena` o `TestLlamadasAlModelo::test_el_aviso_recuerda_el_boton_sos` (existentes) |
| M10 | Quitar la comprobación de propiedad en el servicio de las valoraciones | `test_valoracion_de_sesiones.py::test_una_conversacion_ajena_da_403` (GET y PUT) |
| M11 | Auditar aunque el valor no cambie | `::test_repetir_el_mismo_valor_no_escribe_bitacora` |
| M12 | Quitar el `commit()` del servicio de valoraciones | `::test_valorar_confirma_una_vez_con_su_bitacora` |
| M13 | Cargar la sesión sin `include_hidden=True` | `::test_una_conversacion_oculta_se_puede_valorar` |
| M14 | Anotar `previous_rating` siempre nulo | `::test_cambiar_el_valor_anota_el_anterior` |
| M15 | Quitar el `commit()` de `AccountService.delete_account` | `test_bitacora_tras_eliminar_cuenta.py::TestAtomicidad::test_el_borrado_y_la_limpieza_viajan_en_la_misma_transaccion` (con el doble corregido) y `postgres/test_transacciones_en_postgres.py::test_borrar_la_cuenta_persiste` |
| M15b | Confirmar en `delete_account` antes de `anonimizar_bitacora` | `postgres/test_transacciones_en_postgres.py::test_un_fallo_a_mitad_no_deja_nada` |
| M16 | Confirmar el token después de enviar el correo | `test_correo_de_recuperacion.py::TestLaTransaccion::test_el_token_y_la_bitacora_se_confirman_antes_de_enviar_el_correo` |
| M17 | Quitar el `commit()` de `PreferenceService.upsert_preferences` | `test_transacciones_de_escritura.py::test_guardar_preferencias_confirma_una_vez` (crear y actualizar) |
| M18 | Devolver un `commit()` a cualquier repositorio | `test_capas.py::test_los_repositorios_no_confirman` |
| M19 | En `turn_history_off`, confirmar antes de la bitácora | `test_control_de_datos.py::test_apagar_el_historial_confirma_una_vez_tras_la_bitacora` |
| M20 | En `turn_history_off`, no poner `save_history` | `::test_apagar_el_historial_guarda_la_preferencia` |
| M21 | En `hide`, auditar aunque ya estuviera oculta | `::test_ocultar_una_sesion_ya_oculta_no_escribe_bitacora` |
| M22 | Quitar el filtro de `per_user_stmt` en `metrics_usage` | `test_superficies_de_investigacion.py::test_cada_consulta_de_investigacion_lleva_el_filtro[uso]` y `postgres/…::test_quien_no_consintio_no_cambia_ninguna_superficie[uso]` |
| M23 | Quitar el filtro de `_session_rating_summary` | los mismos, en `[bienestar]` |
| M24 | Quitar el `.where(eligible_user_filter)` de `_apply_msg_cohort` en Técnicas | los mismos, en `[tecnicas]` |
| M24b | Meter el filtro de Uso bajo un `or_` | `test_cada_consulta_de_investigacion_lleva_el_filtro[uso]` |
| M25 | Aplicar la elegibilidad a `sessions_today` del Resumen | `postgres/…::test_las_cifras_operativas_cuentan_a_todos` |
| M26 | Que `eligible_user_ids()` consulte en cada llamada | `test_superficies_de_investigacion.py::test_la_elegibilidad_se_consulta_una_vez_por_peticion` |
| M27 | En el repositorio nuevo, `role != 'admin'` en vez de `role == 'student'` | `test_research_eligibility.py::TestEstructuraDeLaConsulta::test_exige_el_rol_estudiante_y_no_una_exclusion_de_administradores` (existente) |
| M28 | Que `UserRepository.get_by_ids` ignore los ids | ~~`test_staff_account_protection.py::…` (existentes)~~: no caía, porque las acciones masivas indexan por el id pedido y traer de más no cambia lo que hacen. Desde el 2026-11-03, `test_consultas_de_cuentas.py::test_get_by_ids_devuelve_solo_las_cuentas_pedidas` y `::test_cada_busqueda_es_la_sentencia_de_antes[get_by_ids]` |

**Se repiten sobre el código movido** (2026-11-03: las M9a y M9c de ⑧ ya no aplican, porque su detector y las superficies que vigilaba se retiraron el 2026-10-18; la M25 se comprueba también sin base, en el caso `resumen` de `test_superficies_de_investigacion.py`, que exige que las cifras del Resumen sin serie diaria no lleven el filtro):
- ~~las mutaciones M9a y M9c de ⑧ (el filtro fuera de `_sus_scores` y de la pestaña Estudio del CSV), contra su detector~~;
- M14 y M15 de ① (el cableado de `_scope_allows_retention`);
- las de R-4 que tocan el código movido: anotar al volver del servicio en el inicio de sesión, no olvidar al acertar, la clave sin normalizar y el mensaje sin el SOS.

**Medición**. `volcar_superficies_de_investigacion.py` antes del grupo 6 y después de cada tarea que toque consultas. Tiene que dar volcados idénticos con `cmp`: los métodos de Resumen, Uso, Bienestar, Técnicas, Seguridad y Estudio, con y sin grupo donde se admite, y las cinco pestañas del CSV. Los volcados y su `sha256` se guardan en la carpeta del equipo y se citan en `tasks.md`.

**En producción**, tras el despliegue que pida el PO:
- **El PO**:
  - descarga el CSV de cada pestaña de Métricas, con el mismo rango, justo antes y justo después del despliegue, y los compara;
  - valora una conversación suya de prueba y ve el valor al recargar;
  - cambia una preferencia y la ve al recargar;
  - pide la recuperación de contraseña para una cuenta de prueba y entra con el enlace;
  - borra una cuenta de prueba desde Ajustes.
- **El orquestador**, con el usuario de solo lectura, comprueba solo acciones y fechas en `audit_logs`: `session_rated`, `password_reset_requested` y `user_delete`. Comprueba también que la cuenta borrada ya no está, contando por su id sin leer datos personales.

Ninguna escritura en producción la hace el agente, y este cambio no necesita SQL.

## Migration Plan

- Sin migraciones, sin cambios de API y sin datos que convertir.
- Un solo despliegue cuando el PO pida el merge, con un commit por grupo para poder revertir por partes. La comprobación en producción es la de arriba.
- **Antes del despliegue (PO)**: descargar las exportaciones definitivas del estudio, con `EXPORT_PSEUDONYM_KEY` ya fijada. Así los números de la tesis salen del código que corrió durante el estudio, y el volcado antes/después es una segunda garantía, no la única.
- **Marcha atrás**: revertir el commit del grupo afectado.
  - El trinquete, el limitador y las valoraciones son independientes.
  - Las transacciones y la elegibilidad bajan techos del trinquete: revertirlas exige devolver esos techos, y el propio trinquete lo dice.

## Open Questions

Ninguna bloquea la implementación. Una bloquea el merge:
- **¿Se descargan las exportaciones definitivas del estudio antes de desplegar este cambio?** Recomendado: sí (Migration Plan). Si no, los números de la tesis salen del código nuevo, con el volcado antes/después como garantía.

~~Para el PO, sin bloquear: la tasa de Seguridad cuenta los eventos anónimos (cuentas borradas o eventos del sistema) y el CSV de Seguridad no.~~ Resuelta el 2026-10-13 por `eventos-sueltos` (decisión 33): la tasa y el CSV cuentan todos los eventos, y las cifras de la tesis salen de `scripts/cifras_de_seguridad_de_la_tesis.py`.

Con producción congelada (decisión 88), la pregunta que bloqueaba el merge se aplaza a la salida de la 1.1.0, después del piloto.
