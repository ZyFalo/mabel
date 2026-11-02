## Context

Verificado el 2026-09-27 sobre `eb92db2` (`release/testing`), con las versiones fijadas del backend (SQLAlchemy 2.1.1, Alembic 1.20.0, asyncpg 0.31.0, FastAPI 0.141.1) y Playwright 1.63.

**El CI** (`.github/workflows/ci.yml`) tiene tres jobs:
- `backend` (`:21-80`, Python 3.11 y 3.14): no declara `services:`; su `DATABASE_URL` es ficticia (`:39-41`) y el comentario lo dice: «ninguna prueba abre una conexión».
- `frontend` (`:82-121`).
- `documentacion` (`:123-137`): corre `scripts/verify_docs.py` con `continue-on-error: true` (`:136`), sin instalar nada.

El workflow ya admite `workflow_dispatch` (`:12`) y cancela la corrida anterior de la misma rama (`:16-18`). `backend/tests/test_dependencias_fijadas.py:139-151` exige que todo `pip install` del CI salga de `requirements-dev.lock` con `--require-hashes`.

**Lo que ya hay para PostgreSQL**:
- `backend/tests/postgres/`, de `flujo-del-estudiante`, con 3 pruebas marcadas `postgres`. Se saltan sin `PRUEBAS_POSTGRES_URL`, o si el nombre de la base no contiene «prueba» o «test» (`conftest.py:28-50`), y crean las tablas con `create_all` si faltan (`:60-62`).
- `backend/scripts/medir_pool_bajo_carga.py`, que `capacidad-bajo-carga` dejó manual «hasta que llegue Q-3» (decisión 9 de su diseño).

**Medido hoy** en una base desechable propia, `mabel_ci_completo_prueba`, creada y borrada en el PostgreSQL 18.1 local; la de desarrollo no se tocó:

| Paso | Resultado |
|---|---|
| `alembic upgrade head` | las 12 migraciones, en 0,68 s |
| `alembic check` | «No new upgrade operations detected» |
| `alembic downgrade base` | limpio; solo queda `alembic_version` |
| `upgrade head` y `check` otra vez | limpios |
| `pytest tests/postgres` sobre el esquema migrado | 3 pasan en 0,74 s |

La ronda 2 lo comprobó a mano el 24 con SQLAlchemy 2.0.48. Desde entonces no ha cambiado ningún modelo ni ninguna migración (`git log --since=2026-09-23` vacío en los dos directorios), pero sí la versión del comparador, así que había que repetirlo.

**El cron L2** (`backend/scripts/redact_old_message_ids.py`, igual desde `8adbb54`) es un `UPDATE` que quita la clave `message_id` del `payload` de los eventos de más de 30 días (`:80-87`). Ninguna prueba lo ejecuta; `test_despliegue.py` solo lo nombra en la lista de permitidos. El escritor está en `backend/app/services/guardrails_service.py`: el prefiltro guarda `None` (`:76`) y el posfiltro, el id del mensaje (`:148`). Medido hoy contra la base desechable, con seis eventos sembrados:

| Evento | Tras el cron |
|---|---|
| 31 días, con `message_id` | redactado |
| 29 días, con `message_id` | intacto |
| 40 días, sin la clave | intacto |
| 31 días, `message_id: null` (como lo escribe el prefiltro) | redactado |
| 45 días, `payload` nulo | intacto |
| 35 días, con la clave renombrada a `mensaje_id` | **intacto, y el cron sale con 0** |

- La primera pasada imprime «redacted message_id from 2» y sale con 0; la segunda, 0 y 0.
- Con `payload` convertido a `json`, el operador `?` no existe y el cron sale con 1. Con la base inalcanzable, también.
- **Corrección a la auditoría**: el `except Exception` (`:115-117`) no falla en silencio. Imprime el error y sale con 1, y Railway marca la corrida como fallida.
- Lo silencioso es un `UPDATE` que no casa nada, como en la última fila de la tabla.

**Los e2e** (`frontend/e2e/`) son 138 pruebas en 20 archivos (`npx playwright test --list`), no las 121 de la auditoría.
- **La cuenta**: 17 archivos declaran su propio valor por defecto, `estudiante@est.umb.edu.co` / `Estudiante2026`. La auditoría contaba 14; `contraste-del-estudiante`, `espera-en-frio` y `saludo-sin-historial` nacieron el 26 con la misma cuenta. El registro de hoy rechaza las dos cosas, comprobado con `RegisterRequest`:
  - el dominio (`backend/app/schemas/auth.py:51-55`);
  - la contraseña, que no tiene carácter especial (`:93-102`).

  Solo funcionan contra una cuenta local anterior a esas reglas.
- **No hay siembra.** El personal entra con `backend/scripts/token_de_prueba.py`, que firma un token para «la primera cuenta activa del rol» (`:67-76`). Tiene dos guardas: base local y `CANONICAL_HOST` vacío.
- **El veredicto depende de los datos**:
  - Si la base no tiene reportes, filas de bitácora o eventos, se saltan 4 pruebas: `panel-estados.spec.ts:211` (dos, Reportes y Bitácora), `:225` y `:270`. Sin cuentas de personal, las del panel ni siquiera entran (`token_de_prueba.py:75`).
  - `abrirFicha` abre la primera fila del listado (`:28-35`), de la que dependen los casos de la ficha (`:150-174`).
  - Los «cuatro fallos por orden» de la auditoría no los reproduje: exigen correr la suite.
- **Depende del volumen**: `anillo-de-foco.spec.ts` da 14 y 12 pasos de tabulador fijos (`:50`, `:64`). Con muchas conversaciones en la barra lateral, nunca llega al campo del mensaje y pasa sin medirlo.
- **Escriben en la base**: una cuenta nueva por corrida (`objetivos-tactiles.spec.ts:53-58`), una conversación por prueba (`apoyo.ts:229-236`) y filas de bitácora. `TESTING_STRATEGY.md` lo dice desde el 26 (`:227`).
- **Q-6**: cinco reversiones de preferencias van al final del cuerpo de la prueba, en tres archivos: `autoguardado.spec.ts:41`, `:100` y `:171`, `aviso-sobre-ajustes.spec.ts:92` y `objetivos-tactiles.spec.ts:135`. La suite corre en serie (`playwright.config.ts:21-22`). El patrón correcto ya existe en `ajustes-estructura.spec.ts:30-45` y `voz-y-silencio.spec.ts:39-50`.
- **La pila**: Playwright solo arranca el modelo falso (`playwright.config.ts:37-42`); el backend y Vite se levantan a mano.
- **El límite de R-4**: varias pruebas abren el chat sin interceptar el saludo, así que llaman al modelo falso y cuentan en el límite de llamadas. Ese límite va por id de usuario (`backend/app/core/limites.py:164`) y vive en la memoria del proceso.

**El verificador** (`scripts/verify_docs.py`) da hoy 50 violaciones con PyYAML y **65 sin él**, que es como corre en el CI: cada uno de los 15 agentes suma un `yaml-skip` (`:350-354`). Las 50, por tipo:

| Tipo | Cuántas | Por qué |
|---|---|---|
| Ruta relativa que existe (`admin/metrics_router.py`…) | 25 | El resolvedor prueba una lista fija de prefijos (`:143-160`), sin `backend/app/services/` ni `backend/app/routers/`. Todas están en `API_REFERENCE.md` |
| Id de revisión de Alembic tomado por un commit (`08b6189ffc35`…) | 6 | `COMMIT_RE` (`:65`) solo los salta si les sigue `_` |
| Cita deliberada de un archivo retirado o eliminado | 7 | Las marcas (`:168-193`) no incluyen «retirado», «eliminado» ni «deprecación» |
| Archivo planeado (fase 9, fase 10, propuestas de la auditoría) | 7 | Una de ellas es `backend/scripts/sembrar_e2e.py`, de este cambio |
| **Ruta muerta de verdad** | **5** | `CLAUDE.md:97` y `docs/BACKEND_SERVICES.md:649` apuntan a `openspec/changes/<cambio>/design.md`, que el archivado de esta mañana (`ef68825`) movió. `docs/API_REFERENCE.md:1118` cita `api/admin.ts`, que no existe (existe `types/admin.ts`). `docs/INTERFACES_MVP.md:332-335` presenta como vigente la página de empatía, retirada el 13 |

Además, las marcas ocultan hoy 16 citas a archivos que no existen, porque su línea dice «pendiente», «propuesto» o algo parecido. La mayoría son deliberadas, pero el mecanismo no distingue unas de otras.

**Restricciones de las herramientas**, consultadas con Context7:
- `workflow_dispatch` solo dispara workflows que existen en la rama por defecto: un archivo nuevo no se podría lanzar sobre `release/testing` hasta el merge.
- Playwright arranca los `webServer` antes del `globalSetup`.
- El `.dockerignore` trata `backend/scripts/` como lista de permitidos: un guion nuevo queda fuera de la imagen sin tocar nada, y `test_despliegue.py` lo vigila recorriendo los archivos reales.

## Verificado de nuevo el 2026-10-17 (tareas 1.1 a 1.4)

Sobre `545620e` (`release/testing`), con las mismas versiones fijadas (SQLAlchemy 2.1.1, Alembic 1.20.0, asyncpg 0.31.0, FastAPI 0.141.1) y PostgreSQL 18.1 en esta máquina. Desde el 27 de septiembre entraron 58 commits (A4, B1, B2, B3, C1); estos son los que tocan lo que el diseño da por cierto. **Lo que no se menciona aquí sigue como dice el diseño.**

**El CI no cambió.** `ci.yml` es el mismo (`8838b2a`): `backend` en `:21`, `frontend` en `:82`, `documentacion` en `:123` y su `continue-on-error` en `:136`. Sigue sin `services:`, y su `DATABASE_URL` ficticia está en `:41`.

**PostgreSQL**
- `backend/tests/postgres/` pasó de 3 pruebas a **37, en 11 archivos**. Todas las que existen hoy tienen que correr en el job: la versión de sesión de la 015 (`test_version_de_sesion_en_postgres.py`), las notas de revisión del cron (`test_retencion_de_notas.py`), el resumen diario (`test_resumen_diario_en_postgres.py`), las cifras de la tesis, el vocabulario definitivo y las demás. `tests/postgres/conftest.py` no cambió (`:28-50` y `:60-62`), salvo que su docstring aún dice que «el CI todavía no tiene PostgreSQL».
- **Versión mínima, 16.** `NOTE_CANDIDATES_SQL` del cron (SEG-09b) usa `pg_input_is_valid`, que es de PostgreSQL 16 en adelante. El servicio del CI es `postgres:18`, como producción (18.6); con `postgres:15` las pruebas del cron de las notas fallarían, y eso se diría en el CI y no en el despliegue. La compose de desarrollo (`postgres:16`) llega justo.
- **Migraciones: 13, no 12.** Entró la `015_users_token_version`. Medido hoy en una base desechable propia, `mabel_ci_completo_prueba`, de este árbol: `upgrade head` 1,27 s; `check`, «No new upgrade operations detected», 0,82 s; `downgrade base` limpio, 0,78 s; `upgrade head` 0,86 s; `check` limpio, 0,78 s (cada paso arranca un proceso de Python y vale casi todo el tiempo). `pytest tests/postgres` sobre ese esquema migrado: **37 pasan en 3,5 s**.
- El usuario de la base local es superusuario, como lo será el del servicio: `pg_stat_activity` deja ver las sesiones ajenas (grupo 6).

**El cron L2** (`backend/scripts/redact_old_message_ids.py`) ya no es el de `8adbb54`. Desde SEG-09b (`f7e22ae`, `969efcd`) hace **dos cosas en la misma transacción**: quita `message_id` de los eventos de más de 30 días (`REDACT_SQL`, `:125`) y retira el texto de las notas de revisión de más de 180 días, en sus dos copias. El `except Exception` está en `:292` y devuelve 1 en `:294`. `railway.cron.toml` lleva la orden en `:79`, no en `:63` (`alembic upgrade head && python -m scripts.redact_old_message_ids`).
- La parte de las notas ya tiene sus pruebas contra PostgreSQL (`test_retencion_de_notas.py`, 11 funciones), que llaman a la función del guion dentro del proceso de la prueba. Este cambio añade lo que falta del `message_id` y la orden real (subproceso), no repite las de las notas. Una de las suyas, `test_la_misma_corrida_sigue_quitando_el_message_id`, ya toca el caso básico del `message_id` y no se duplica: el grupo 4 cubre el límite de 30 días, los valores nulos, la segunda pasada, el evento de la detección real y la salida.
- **Un servicio cron nuevo**, `railway.resumen-diario.toml` (B3, a las 12:00 UTC, `python -m scripts.resumen_diario_al_revisor`). Tiene su prueba de PostgreSQL (`test_resumen_diario_en_postgres.py`), que ya entra en el job. No es el cron L2 y no cambia nada de este cambio.
- El escritor del `message_id` está en `guardrails_service.py:158` (posfiltro, con el id) y en `:86` y `:217` (prefiltro y filtro de derivación, con `None`), no en `:76` y `:148`. El filtro de derivación (decisión 21 del PO) es nuevo: también escribe `message_id: None`, así que la prueba del escritor real sigue siendo la del posfiltro.

**El registro** (`schemas/auth.py`): el dominio institucional se comprueba en `:45-47` y el tope de longitud en `:51-52`; la contraseña sin carácter especial, en `:93-94`. Hay además `validar_correo` (sin dominio) para el alta de revisión clínica (decisión 36 del PO). Para las e2e no cambia nada: la cuenta vieja sigue sin pasar el registro.

**Las e2e** (no son de este encargo, pero el grupo 7 parte de aquí):
- **166 pruebas en 25 archivos** (`npx playwright test --list`), no 138 en 20.
- **20 archivos** declaran la cuenta vieja `estudiante@est.umb.edu.co` / `Estudiante2026`, no 17. Los tres nuevos desde el 27: `contrasena-actual-incorrecta`, `politica-de-contenido` y `sos-por-derivacion`.
- Los tres `test.skip` de `panel-estados.spec.ts` (cuatro pruebas) siguen y están en `:318`, `:334` y `:422`; `abrirFicha` en `:29-36`.
- `playwright.config.ts` tiene ahora **un proyecto más**, `build` (`E2E_BUILD=1`, SEG-08b): el build de producción servido por FastAPI en el 8000, con la política de contenido. El `webServer` sigue siendo uno solo, el modelo falso; no hay `globalSetup`. El grupo 8 tiene que tener en cuenta que el proyecto `build` va contra el 8000 y no contra Vite.

**El verificador** da hoy **48 violaciones con PyYAML y 63 sin él** (los 15 `yaml-skip` de los agentes). Por tipo:

| Tipo | Cuántas | Cambio frente al 27 de septiembre |
|---|---|---|
| Ruta relativa que existe (`admin/*_router.py`, `admin/*_service.py`), todas en `API_REFERENCE.md` | 25 | igual |
| Id de revisión de Alembic tomado por un commit | 6 | igual |
| Cita deliberada de un archivo retirado | 7 | igual: página y router de empatía (`ADMIN_PANEL.md`, `API_REFERENCE.md`), los dos documentos eliminados de `DB_SCHEMA.md` y la nota de `DECISIONES.md` |
| Archivo planeado | 7 | igual: `sembrar_e2e.py` y `tests/test_capas.py` (`AUDITORIA_CODIGO_2026-09-24.md`), `.github/workflows/test.yml` (fase 10) y los cuatro de `avatar3d/` (fase 9) |
| Ruta muerta de verdad | **3**, no 5 | `CLAUDE.md` y `BACKEND_SERVICES.md` ya apuntan a `openspec/changes/archive/` (alguien los corrigió tras el archivado); quedan `api/admin.ts` (`API_REFERENCE.md:1220`, el archivo es `types/admin.ts`) y la entrada #44 de `INTERFACES_MVP.md` (`:334-335`), que presenta como vigente la página de empatía retirada el 13 |

Los resolvedores y las marcas están donde dice el diseño: `COMMIT_RE` en `:65`, el resolvedor en `:143-160`, las marcas en `:168-193` y los `yaml-skip` en `:350-354`. Sigue sin haber excepciones declaradas.

**La cuenta local de las e2e** (tarea 1.4, solo lectura de `mabel_ia`; la lista de datos mínimos de la siembra sale de aquí):
- **Cuenta** `estudiante@est.umb.edu.co`: rol `student`, activa, sin grupo (`cohort` nulo), 79 estudiantes en total, ninguno con grupo.
- **Consentimiento**: tres filas, de las versiones 1.0 y 2.0 (archivadas, alcances `uso_mejora_anon` y `solo_uso`) y la **3.0 activa, `uso_mejora_anon`, sin revocar**. La siembra solo necesita la última.
- **Preferencias** (esto es el «onboarding»: `OnboardingGuard` solo mira que exista la fila): `save_history = true`, `checkin_enabled = false`, `ui_language = es`, `preferred_chat_mode = chat`, `tts_voice` nulo y `accessibility = {subtitles, tts_enabled, voice_enabled, voice_mode_enabled}` todo a `true`.
- **Conversaciones**: 2.976, de las que 2.967 tienen `checkin_payload`, ninguna oculta y una sin terminar; 345 mensajes. Ese volumen es el que hacía pasar `anillo-de-foco` sin medir: la siembra pone pocas.
- **Panel**: una cuenta `admin` y una `clinical_reviewer`, ambas activas. 317 eventos de seguridad, todos con estudiante (290 `redirect_shown`, 22 `risk_detected` activos, 2 `risk_detected` revisados y 3 `user_report`); 3 reportes (2 abiertos, 1 resuelto); 9.367 filas de bitácora (la mayoría `user_login`), sin grupos. Las pruebas del panel necesitan: una fila de Reportes y una de Bitácora desplegables (`panel-estados.spec.ts:318`), un evento con grupo de conversación visible (`:334`) y un evento con estudiante para la ficha del revisor (`:422`).
- **Configuración** (`system_config`): las siete claves que siembran las migraciones (`guardrails_enabled`, `llm_last_test`, `llm_provider_active`, `safety_keywords`, `sos_hotline_numbers`, `sos_severity_threshold`, `study_lock_enabled`) y la versión de consentimiento 3.0 activa: lo pone la migración, la siembra no tiene que crearlo.

## Verificado de nuevo el 2026-11-02 (grupos 7 a 12, decisión 75 del PO)

Sobre `2820d0c` (`release/testing`, ya desplegado: rediseño D1 del panel y del estudiante, retiro del estudio, la institución en un sitio y el rendimiento). Los grupos 1 a 6 estaban integrados; esto es lo que el rediseño cambió de lo que el diseño daba por cierto **sobre las e2e**. Lo que no se menciona sigue como dice el diseño (y la sección del 2026-10-17).

- **Recuento**: `npx playwright test --list` da **298 pruebas en 30 archivos** en el proyecto `chromium` (Vite) y **199** en el proyecto `build` (`E2E_BUILD=1`: el build de producción servido por FastAPI con la política de contenido). No son las 166 del 17 de octubre ni las 138 de la auditoría. Las 199 no eran el proyecto entero: el `build` sin filtro lista 314; las 199 salían de excluir por la línea de órdenes las dos matrices de tamaños (`panel-responsive.spec.ts` y `responsive-del-estudiante.spec.ts`, 17 tamaños cada una, que miden la maquetación y no cambian entre Vite y el build). Ahora el filtro es `testIgnore` del proyecto en `playwright.config.ts`, para que `--project=build` sea siempre la misma serie y el job de CI no la repita.
- **La cuenta vieja la declaraban 24 archivos**, no 17 ni 20: cada uno con `const CORREO = process.env.E2E_EMAIL ?? 'estudiante@est.umb.edu.co'` y la clave `Estudiante2026`. Todos importan ahora `CORREO` y `CLAVE` de `apoyo.ts`, que las lee de `cuenta-de-pruebas.json`. Tres comentarios nombraban `E2E_EMAIL` y se corrigieron.
- **Las cuentas que registra la propia suite tienen tres prefijos**, no uno: `e2e.tactil.*` (`objetivos-tactiles`), `e2e.cambio.*` (`cambio-de-contrasena`) y `e2e.supresion.*` (`supresion-del-historial`). Por eso la siembra no borra «las cuentas `e2e.tactil.*`» sino **toda cuenta cuyo correo empieza por `e2e.`**, y las cuentas que siembra llevan ese prefijo (`e2e.estudiante@…`, `e2e.segundo@…`, `e2e.administracion@…`, `e2e.revision@…`, `e2e.relleno.NNN@…`). Una cuenta que no empieza por `e2e.` no se toca. Se descartó «borrar todas las cuentas de la base»: la guarda de nombre de base evita lo grave, pero borrar lo que no se creó es un destrozo evitable.
- **Lo que la siembra borra de más** (no estaba en el diseño): `audit_logs.actor_id` y `safety_events.user_id` son `ON DELETE SET NULL`, así que al borrar una cuenta sus filas de bitácora y sus eventos se quedan huérfanos y se acumularían una tanda más en cada siembra, y la segunda siembra ya no dejaría el mismo estado. En una base desechable no le sirven a nadie: se borran las que quedan con el actor o el usuario a `NULL`.
- **Los saltos de datos son 9 llamadas a `test.skip`, no 3**: siete en `panel-estados.spec.ts` (reportes, filas desplegadas, un grupo, el primer evento del móvil, la ficha del revisor y dos del interruptor de apagar la detección, que dependían del estado de `system_config` de la base local) y dos en `panel-responsive.spec.ts` (nuevas con la matriz de 17 tamaños). Todas pasan a aserciones con el mensaje de qué dato falta. El interruptor de la detección también se afirma: las migraciones lo dejan encendido y sin el bloqueo del estudio.
- **Abrir «la primera fila» está en más sitios**: `abrirFicha` y otros cuatro lugares (tres en `panel-estados.spec.ts`, uno en `panel-responsive.spec.ts`). Todos pasan por `botonDeLaFichaDelSegundoEstudiante` (`apoyo-panel.ts`), que busca por el correo de la siembra en el cuadro de búsqueda del listado. No se puede elegir por el correo enmascarado del botón: el listado solo enseña la inicial (`e***@academia.umb.edu.co`) y todas las cuentas `e2e.` empiezan igual. El listado va por fecha de alta descendente, de modo que con relleno la primera fila es una cuenta de personal de relleno, y una ficha de personal no tiene las acciones de un estudiante.
- **`anillo-de-foco.spec.ts` ya estaba medio arreglado** (`pulido-del-estudiante`, 2026-10-18): la marca la mide en la parada o en su contenedor, y una tercera prueba llega al cuadro siempre. Lo que faltaba es lo que pedía el diseño: las 12 paradas fijas del chat pasan a un tope (150) con llegada exigida («no llegó al campo del mensaje»), con el saludo interceptado para que el cuadro esté habilitado.
- **Q-6, las cinco reversiones siguen donde estaban**: `autoguardado.spec.ts` (3), `aviso-sobre-ajustes.spec.ts` (1) y `objetivos-tactiles.spec.ts` (1). El ayudante es `conservarLasPreferencias(test)` en `apoyo.ts`.
- **La cuenta sembrada no lleva las preferencias retiradas**: la 017 quitó `contrast`, `font_size` y `subtitles` de `accessibility`, y el servidor ya no las guarda. Quedan `voice_enabled`, `voice_mode_enabled` y `tts_enabled`. Tampoco hay tablas del estudio (016): la siembra no tiene que sembrar instrumentos. La base recién migrada solo trae la versión 1.0 del consentimiento (activa); la 3.0 de la base de desarrollo es de otra historia, y la siembra acepta la que esté activa.
- **Las migraciones son 18** (hasta `018_lineas_de_la_semilla`) y el bloque de `system_config` que siembran son seis claves (`guardrails_enabled`, `llm_provider_active`, `safety_keywords`, `sos_hotline_numbers`, `sos_severity_threshold`, `study_lock_enabled`); `llm_last_test` ya no se siembra.
- **La pila la arranca Playwright, con tres `webServer`**: el modelo falso, el backend (`uvicorn`, con el modelo falso, claves ficticias y el correo apagado en su entorno aunque el `.env` de quien corre tenga las de verdad) y Vite. `E2E_DATABASE_URL` se vuelve `DATABASE_URL` de todo lo que arranca la orden: el backend, la siembra y `token_de_prueba.py` (que lee la base del entorno). Playwright arranca los `webServer` antes del `globalSetup`, y el backend arranca bien con la base vacía: su `lifespan` no la toca (comprobado).
- **Vite se cae a veces al arrancar en este macOS** (`abort` en `uv_set_process_title`): el `webServer` de Playwright lo da por fallo. Las corridas de esta máquina arrancan Vite antes, con reintentos, y Playwright lo reutiliza (fuera del CI se reutiliza lo que ya esté levantado). No es un problema del CI.
- **El job `e2e` corre también el proyecto `build`**, como segundo paso que corre aunque falle el primero. No estaba en el diseño, que decía «las e2e»: `politica-de-contenido.spec.ts` solo existe en ese proyecto y sin él la política de contenido no se mediría nunca en el CI. Cuesta unos minutos más en una corrida que ya es a demanda. `--output` y `PLAYWRIGHT_HTML_REPORT` distintos para que el segundo no pise el informe del primero.
- **Context7 no se pudo consultar** (la herramienta pide autenticación y no hay sesión): las opciones de Playwright (`webServer` como lista, `globalSetup`, `testIgnore` por proyecto, `PLAYWRIGHT_HTML_REPORT`, `--output`) y de Actions (`upload-artifact@v4`, `retention-days`) se tomaron de la documentación vigente que ya recogía este diseño y de ejecutarlas.

## Goals / Non-Goals

**Goals:**
- Que cada push compruebe contra PostgreSQL que las migraciones suben, bajan y coinciden con los modelos, y que corran, sin saltarse, las pruebas que solo PostgreSQL puede demostrar.
- Que el cron L2 tenga prueba contra PostgreSQL, incluida la que caería si el escritor cambiara la clave.
- Que las e2e se reproduzcan desde una base vacía, en cualquier máquina y en el CI. Su veredicto no debe depender del orden ni del volumen de los datos, ni de lo que dejó la prueba anterior.
- Que el CI corra las e2e a demanda.
- Que una referencia muerta en la documentación haga fallar el CI, sin falsos positivos que enseñen a ignorarlo.

**Non-Goals:**
- Cambiar el producto (`backend/app/`, `frontend/src/`). Si una prueba nueva destapa un defecto, se para y se decide con el PO.
- Probar cada repositorio contra PostgreSQL, correr las e2e en cada push o en otros navegadores.
- Optimizar el cron o la suite. El formato (C-5) y `openapi.json` (⑨) en el CI son de otros cambios.

## Decisions

1. **Un job `postgres` aparte, en cada push, con PostgreSQL 18 y Python 3.11.** 18 es la versión mayor de producción (18.6); 3.11, la de producción.
   - *Descartado*: meter el servicio en el job `backend`. Sus dos patas cargarían una base cada una, y dejaría de cumplirse el requisito vigente de que ese job corre sin conexión, con variables ficticias.
   - *Descartado*: una matriz 16 + 18, que duplica el job por una diferencia que `CLAUDE.md` ya registra entre desarrollo y producción.
   - *Descartado*: PostgreSQL 16, el de la compose de desarrollo: probaría lo que no se despliega.
   - **Piso de la versión (2026-10-17)**: el cron de las notas de revisión usa `pg_input_is_valid` (`NOTE_CANDIDATES_SQL`), que existe desde PostgreSQL 16. Un servicio anterior haría fallar sus pruebas por una función que no existe, y no por un defecto del código. Con `postgres:18` no hay problema; si alguien baja la imagen, `test_el_job_postgres_migra_revierte_y_compara` lo ve (exige la 18) y el motivo queda aquí.
2. **Las migraciones son pasos del job, antes de pytest**: `upgrade head` → `check` → `downgrade base` → `upgrade head` → `check`. La vuelta atrás es la que documentan `DB_SCHEMA.md` §7 y `LOCAL_DEV_SETUP.md` para deshacer una migración, y ⑭ traerá una (SEG-07).
   - *Descartado*: una prueba de pytest que migre. Compartiría la base con las demás pruebas `postgres`, y un `downgrade base` a mitad de la corrida les borraría las tablas.
   - *Limitación conocida*: `alembic check` no compara las CHECK ni el predicado de los índices parciales (`LOCAL_DEV_SETUP.md:230-233`). Además, migrar una base vacía no ejercita con filas las migraciones de datos (007, 010 y 013). Las CHECK que importan se prueban aparte (decisión 4).
3. **En el job, una prueba `postgres` que se salta es un fallo.** Con `PRUEBAS_POSTGRES_OBLIGATORIAS=1`, el motivo de salto de `tests/postgres/conftest.py` se convierte en un error de recolección. Sin esto, quitar una variable del job lo dejaría en verde sin haber probado nada, que es R2-2 con otra forma. En local, sin la variable, se siguen saltando como hoy.
   - **Como se hizo (2026-10-17)**: `pytest_collection_modifyitems` de `tests/postgres/conftest.py` lanza `pytest.UsageError`, y pytest sale con el código 4 y `ERROR: PRUEBAS_POSTGRES_OBLIGATORIAS está activa y 37 pruebas `postgres` se saltarían: <motivo>`. La variable vale si no está vacía ni es `0`, `false` o `no` (un `=0` puesto a mano para apagarla no la enciende). `test_pruebas_postgres_obligatorias.py` lanza un pytest hijo sobre `tests/postgres` con el entorno de cada caso, sin ninguna variable de PostgreSQL heredada; son cuatro casos (sin base, base que no es desechable, sin la variable y con ella en 0), unos 10 s en total.
   - *Descartado*: contar los saltos en la salida, que es frágil.
   - *Descartado*: `-m postgres`, que no impide saltar.
4. **Contra PostgreSQL, lo que los dobles emulan y lo que `alembic check` no ve**, en `tests/postgres/test_restricciones_en_postgres.py`:
   - **Borrar un estudiante**: sus sesiones, mensajes, consentimientos y preferencias se van en cascada. Sus eventos de seguridad y sus filas de bitácora quedan con el usuario a `NULL`. Son D-14 y el `ON DELETE SET NULL` de `audit_logs.actor_id` que emula `support.py:288-296`, del que depende el orden de la limpieza de R-1.
   - **Los roles**: la base admite `student`, `admin` y `clinical_reviewer` en `users.role` y `audit_logs.actor_role`, y rechaza cualquier otro. Son las dos CHECK que ensanchó la 014, el caso concreto de Q-3.
   - *Descartado*: probar las 20 claves ajenas y las 17 CHECK. Solo se prueban las que sostienen una garantía de privacidad o un rol.
5. **El cron se prueba por su orden real y por lo que importa, no por el nombre de la clave.**
   - La prueba lanza `python -m scripts.redact_old_message_ids`, la orden de `railway.cron.toml:63`, como subproceso contra la base desechable, y comprueba la salida, el código y las filas.
   - La prueba del escritor escribe el evento con `GuardrailsService.post_filter` y el repositorio real, lo envejece y exige que **el id del mensaje no aparezca en ninguna parte del `payload`** tras la pasada, con cualquier nombre de clave.
   - *Descartado*: ejecutar solo la sentencia SQL, que no cubre `main()` ni el código de salida.
   - *Descartado*: comprobar solo que desaparece `message_id`. Un renombrado pasaría, como la última fila de la medición.
   - *Descartado*: una constante compartida entre el escritor y el cron. Toca dos módulos de producción y no cubre que alguien anide la clave.
   - Cada prueba marca sus filas y solo mira esas: el cron actúa sobre toda la tabla y la base es compartida.
   - **Desde SEG-09b (2026-10-17) el cron hace también la retención de las notas**, en la misma transacción, y esa parte ya tiene sus pruebas (`test_retencion_de_notas.py`). Las de este cambio miran solo el `message_id` y la orden real. Como la orden real recorre las dos retenciones, la prueba del subproceso comprueba también que la salida trae las tres líneas de registro (`[redact_message_ids]` y las dos de `[redact_review_notes]`) y que sale con 0.
   - El número de eventos que dice la primera pasada se compara con el que cuenta la propia prueba justo antes sobre toda la tabla (eventos de más de 30 días con la clave), y no con «3»: así una fila perdida de una corrida anterior en una base local no la rompe, y en el CI, con la base nueva, es exacto igual.
   - El fallo ruidoso (sale con 1) se prueba sin base, con una URL inalcanzable, en el job `backend`.
6. **El compromiso de ③, en versión corta y determinista**, en `tests/postgres/test_conexiones_en_postgres.py`:
   - Monta la app real a nivel ASGI, como `test_saludo_con_la_pila_real.py`, con el motor y el pool reales de `app.core.database`.
   - Sustituye el proveedor por uno que se queda esperando un evento, y lanza 5 mensajes a la vez de 5 estudiantes, con historial y sin él.
   - Cuando los cinco están generando, mira `pg_stat_activity`: ninguna conexión del backend puede estar `idle in transaction`.
   - Después suelta el evento y exige que los cinco terminen.
   - *Descartado*: llevar al CI la medición de 20 peticiones con un modelo de 30 s. Pasa de 35 s por push y depende del reloj.
   - *Descartado*: dejarlo manual. Una subida de FastAPI o de SQLAlchemy puede cambiar cuándo se cierra la sesión de la dependencia, que es el riesgo que ③ solo podía descartar midiendo.
   - **Como se hizo (2026-10-17)**: se sustituyen dos dependencias de la app y nada más. `_get_chat_service`, para dar un `ChatService` con los repositorios reales sobre el `get_db` real y el proveedor que espera un evento; y `require_consent`, por una función que lee al estudiante de una cabecera (`x-prueba-usuario`), porque cinco peticiones simultáneas no pueden compartir una variable. La autenticación y el consentimiento no se miden aquí: lo que se mide es cuándo cierra FastAPI la sesión de la base. Cada petición es una tarea que llama a `app(scope, receive, send)`; el `receive` entrega el cuerpo y luego espera el cierre del cliente.
   - **Lo que exige del entorno**: si `DATABASE_URL` no apunta a la misma base que `PRUEBAS_POSTGRES_URL`, la prueba se salta, y con `PRUEBAS_POSTGRES_OBLIGATORIAS=1`, falla (así el job no puede dejarla en verde sin correrla). Antes de contar, comprueba que el usuario ve el estado de las demás sesiones (`rolsuper` o `pg_monitor`): con otro rol `pg_stat_activity` las oculta y un resultado vacío no probaría nada. Se repitió seis veces seguidas sin un fallo (de 0,8 a 5 s).
   - Exige que `DATABASE_URL` apunte a la misma base desechable, y en el job lo hace. El motor se crea al importar y pytest-asyncio da un bucle a cada prueba, así que la prueba hace `dispose()` al empezar y al terminar.
7. **La siembra, `backend/scripts/sembrar_e2e.py`.**
   - Antes de escribir nada comprueba tres guardas: base en esta máquina, `CANONICAL_HOST` vacío (las dos de `token_de_prueba.py`, reutilizadas) y nombre de base desechable, con «prueba» o «test», la regla de `tests/postgres/conftest.py`. Crea cuentas con contraseña conocida, así que no puede tocar la base de desarrollo ni, por descuido, ninguna otra.
   - Migra la base (`alembic upgrade head`) y la deja en un estado conocido:
     - borra y vuelve a crear sus cuentas, y con ellas, en cascada, todo lo que la suite les dejó;
     - borra las cuentas que registra la suite (`e2e.tactil.*`).
   - Lo que tiene regla (el consentimiento, la bitácora) lo crea con los servicios reales; lo demás, con el ORM.
   - El personal (una cuenta `admin` y otra `clinical_reviewer`) recibe una contraseña aleatoria que se descarta. Sigue sin haber contraseña de administrador en el repositorio, y el personal entra con `token_de_prueba.py`.
   - Datos mínimos:
     - la cuenta de las e2e, con el consentimiento y las preferencias con que hoy pasan en local (se leen de la cuenta local en la tarea 1.4);
     - unas pocas conversaciones;
     - un segundo estudiante con un evento de seguridad;
     - un reporte y un grupo;
     - y lo que pida la primera corrida completa.
   - `--relleno N` añade N estudiantes, cuentas de personal, conversaciones de la cuenta de pruebas, eventos y reportes, con fechas anteriores y posteriores a las sembradas. Solo sirve para validar que el veredicto no cambia.
   - Recrear la cuenta le da un id nuevo, y con él un cupo nuevo en el límite de llamadas al modelo, que va por id. Varias corridas seguidas contra el mismo backend no lo agotan.
   - *Descartado*: un volcado SQL. Se desfasa con cada migración y se salta bcrypt y los servicios.
   - *Descartado*: sembrar por la API. No puede crear personal, y el registro y los límites la complican.
   - *Descartado*: actualizar en vez de recrear. Habría que limpiar tabla por tabla, y cualquier olvido deja residuos entre corridas.
   - *Descartado*: sembrar la base de desarrollo, que arrastra su historia y, con ella, el orden y el volumen.
8. **Una sola cuenta de pruebas, en `frontend/e2e/cuenta-de-pruebas.json`**, que leen la siembra y `e2e/apoyo.ts`. `E2E_EMAIL` y `E2E_PASSWORD` todavía pueden sustituirla, pero ningún archivo de prueba declara la suya. Es el mismo recurso que la tabla de casos en JSON que recorren pytest y vitest (`TestReglaMarcable`).
   - *Descartado*: una constante en cada lado y una prueba que las compare, porque son dos copias.
   - *Descartado*: solo variables de entorno, porque los valores por defecto seguirían repartidos.
9. **Playwright arranca la pila entera y prepara la base antes de la primera prueba.**
   - `webServer` tiene tres entradas: el modelo falso, el backend conectado a él y Vite. Reutiliza lo que ya esté levantado, salvo en el CI.
   - Un `globalSetup` (`e2e/preparar-la-base.ts`) corre la siembra con `E2E_PYTHON` y comprueba que el backend de `:8000` acepta la cuenta sembrada. Si no la acepta, porque la base no es la sembrada o porque el backend que ya corría usa otra, la corrida se detiene con un mensaje que dice qué hacer.
   - El navegador usa la zona horaria y el idioma de los estudiantes (`America/Bogota`, `es-CO`), porque el CI está en UTC y esta máquina, en Bogotá.
   - `retries: 0`, y `forbidOnly` en el CI: un reintento escondería justo la dependencia del orden.
   - *Descartado*: levantar cada servidor en pasos del workflow. Serían dos recetas para lo mismo.
   - *Descartado*: un proyecto de preparación en vez del `globalSetup`. Se informaría como una prueba más, y aquí no hace falta ninguna de sus ventajas.
10. **Sin saltos, sin orden y sin volumen.**
    - Los tres `test.skip` que dependen de los datos pasan a ser aserciones con mensaje: en una base sembrada, que falte un dato es un fallo.
    - Las pruebas que abren una ficha o un evento eligen el sembrado por su correo o su texto, no por ser la primera fila.
    - `anillo-de-foco` tabula hasta llegar al campo del mensaje, con un tope, y exige haber llegado. En el campo acepta la marca de su contenedor, que es donde el diseño la pone. La auditoría pide no arreglarlo poniéndole contorno al campo (§6).
    - La prueba de todo esto es la suite completa sobre la siembra y sobre la siembra con relleno.
11. **Q-6 con una instantánea de las preferencias**: un ayudante de `apoyo.ts` las lee por la API en `beforeEach` y las devuelve en `afterEach`, pase o falle la prueba.
    - *Descartado*: devolverlas a los valores de la siembra, porque habría que copiarlos al TypeScript.
    - *Descartado*: un `try/finally` en cada prueba, que son cinco sitios en vez de tres ganchos.
12. **El job `e2e` va dentro de `ci.yml` y solo corre a demanda** (`if: github.event_name == 'workflow_dispatch'`).
    - Va en `ci.yml` y no en un workflow nuevo porque `workflow_dispatch` solo dispara archivos que existen en `master`. Así se puede lanzar sobre `release/testing` antes del merge.
    - El grupo de concurrencia incluye el evento. Hoy, un push a la misma rama cancelaría una corrida manual en curso.
    - Usa su propia base (`mabel_e2e_prueba`, en el servicio), el modelo falso, una `LLM_API_KEY` ficticia y ningún `secrets.*`. Aunque algo se configure mal, no puede llegar a Modal ni a Gemini.
    - Si falla, sube el informe y las trazas como artefacto, durante 7 días. Solo contienen datos sembrados.
    - *Descartado*: correrlo en cada push. Son de 21 a 25 minutos por corrida completa (15 a 16 el proyecto `chromium`, unos 6 el `build`; el «unos 12» del primer diseño estaba mal, se midió el 2026-11-02) contra la cuota de un repositorio privado, y un rojo ajeno al código enseñaría a ignorar el CI, como advierte la auditoría.
    - *Descartado*: programarlo cada noche. Nadie lo leería, porque el estado solo se ve desde el navegador del PO.
13. **El verificador bloquea, y los falsos positivos se resuelven por mecanismo, no con más palabras.**
    - Las rutas relativas se resuelven por sufijo sobre `git ls-files`, sin lista de prefijos.
      - **Como se hizo (2026-10-17)**: una ruta existe si está como se escribe, relativa al documento (`../`), o si algún archivo acaba en `/<ruta>`, alineada con los directorios (`api/admin.ts` no es `types/admin.ts`, ni `pes/admin.ts` lo es por acabar en las mismas letras). «Los archivos» son los de `git ls-files --cached --others --exclude-standard` y no los del disco, para que el veredicto sea el mismo aquí y en el CI (sin `node_modules` ni builds). Con varios archivos que acaban igual, la ruta existe pero no se mide la línea citada (no se sabe contra cuál). Dar por buenos los dos casos es lo que se leyó de «sufijo único»: lo que hace falta evitar es el falso positivo, no elegir entre dos archivos.
      - **El checkout del job es completo** (`fetch-depth: 0`). No estaba en el diseño: el verificador comprueba cada commit citado con `git cat-file -e`, y el checkout por defecto de Actions es superficial (un solo commit), así que con `continue-on-error` quitado habría puesto en rojo todo documento que cite un commit que no fuera el último. `test_el_job_de_documentacion_bloquea` lo exige.
      - **Salida 2 también con `--report-only`**: un entorno al que le falta PyYAML o `git` no es una violación, y el gancho de pre-commit (informativo) lo avisa y no bloquea el commit; `scripts/install_pre_commit_hook.sh` ya no deja que un 2 aborte el `commit`.
    - Los ids de revisión se leen de `backend/alembic/versions/` y no se tratan como commits.
    - Las citas deliberadas y los archivos planeados van en un archivo de excepciones, `scripts/verify_docs_excepciones.txt`, con el documento, la ruta y el motivo (`documento | ruta tal como el documento la escribe | motivo`, motivo obligatorio; una línea mal formada es una violación y su cita sigue contando). Una excepción que ya no hace falta (el archivo existe, o la cita desapareció) es a su vez una violación, así que la lista no puede crecer en silencio. La de `sembrar_e2e.py` cae en el grupo que lo crea.
    - Sin PyYAML, el verificador sale con 2, un error del entorno, en vez de sumar quince violaciones. El job instala `requirements-dev.lock` con hashes, como exige `test_dependencias_fijadas.py`.
    - Se corrigen las 5 rutas muertas de verdad y se quita `continue-on-error`.
    - **Las marcas se retiraron el 2026-10-17, tras la segunda revisión de código** (se había decidido conservarlas). `is_line_intentional` saltaba toda ruta citada en una línea, o en la anterior, que contuviera «pendiente», «modificaciones», «wave», «eliminar»…: palabras corrientes, y el verificador bloquea el CI, así que una ruta muerta en una línea que dijera «pendiente» no fallaba nunca. Retirarlas destapó 14 citas (nunca fueron 16 sin duplicados): una era una afirmación obsoleta en `INTERFACES_MVP.md` (el catálogo antiguo se eliminó el 2026-05-24) y se corrigió; las 13 restantes eran deliberadas y se declararon en el archivo de excepciones, cada una con su motivo. Lo intencional es explícito o no es: el archivo de excepciones. No hay marca en línea (no hizo falta, y una marca es otro sitio donde esconder una ruta).
    - **Sin documentos no hay veredicto**: en el modo completo, que un patrón de `DOC_GLOBS` (`docs/*.md`, `CLAUDE.md`, `.claude/agents/AGENT_*.md`) no encuentre ningún archivo sale con 2, no con 0. Con `--staged` sin nada en el índice sigue siendo «nada que verificar» y 0. El gancho de pre-commit local sigue siendo informativo: el CI es la puerta.
    - *Descartado*: añadir prefijos a la lista, que se rompería con la siguiente carpeta.
    - *Descartado*: añadir palabras de marca, que ya ocultan 16 citas.
    - *Descartado*: un umbral de avisos, que se convierte en cupo, como el techo de ESLint.
14. **Pruebas estructurales del CI** (`backend/tests/test_integracion_continua.py`). Leen `ci.yml` y fallan en cualquiera de estos casos:
    - el job `postgres` pierde un paso de migración o sus variables;
    - el job `e2e` pasa a correr en cada push, usa un secreto o apunta a un modelo real;
    - `documentacion` vuelve a `continue-on-error`.

    Es el mismo recurso que `test_dependencias_fijadas.py`, que ya lee `ci.yml`.

## Risks / Trade-offs

- **[El servicio de PostgreSQL tarda en arrancar]** → `--health-cmd pg_isready` con reintentos, como indica la documentación de GitHub Actions.
- **[Una versión nueva de Alembic o de SQLAlchemy cambia lo que compara `alembic check` y da una diferencia espuria]** → Es justo lo que ese paso tiene que avisar. Se ajusta la configuración del comparador o el modelo en el mismo commit que sube la versión.
- **[El job de base de datos da falsos verdes]**: `alembic check` no ve las CHECK ni los predicados de los índices parciales, y migrar una base vacía no ejercita las migraciones de datos → Las CHECK de los roles se prueban aparte (decisión 4). `TESTING_STRATEGY.md` dirá que toda migración de datos futura trae su prueba con filas en `tests/postgres/`.
- **[Las pruebas que comparten una base se pisan]** → Cada prueba crea lo suyo y lo borra, como ya hacen las de `flujo-del-estudiante`, y la del cron solo mira las filas que marca.
- **[`pg_stat_activity` no deja ver el estado de las sesiones ajenas]** → El usuario del servicio del CI es superusuario, y el de esta máquina también. `TESTING_STRATEGY.md` lo dirá para quien lo corra con otro rol: es el mismo tropiezo que tuvo ③ en producción con el usuario `readonly`.
- **[El límite de 20 llamadas al modelo por minuto y cuenta corta la suite en un CI más rápido que esta máquina]** → La primera corrida lo mide. Si aparece un 429, la siembra reparte cuentas por archivo de pruebas. Nunca un interruptor en el código de producción (decisión del PO del 2026-09-23).
- **[La suite da otro resultado en el CI por la zona horaria, las fuentes o la velocidad]** → Zona e idioma fijados, y las trazas como artefacto. Lo que falle se arregla en la prueba, no con reintentos.
- **[Exigir una base desechable estorba al desarrollador]** → Se crea una sola vez (`createdb mabel_e2e_prueba`) y el `globalSetup` hace el resto. Si el backend que ya corre usa otra base, la corrida se detiene y lo dice.
- **[El archivo de excepciones se vuelve un cajón de sastre]** → Cada entrada lleva su motivo y caduca sola, y la revisión de código mira las nuevas.
- **[Archivar un cambio de OpenSpec rompe las citas a `openspec/changes/<cambio>/`]**, como pasó esta mañana → Con el verificador bloqueante, el commit del archivado falla hasta corregirlas. `TESTING_STRATEGY.md` §5 lo anota.
- **[Los minutos de Actions]** → El job `postgres` suma un par de minutos por push (se mide en la tarea 3.3). Las e2e solo corren a demanda.
- **[Un push durante una corrida manual la cancela]** → El grupo de concurrencia incluye el evento (decisión 12).

## Plan de validación

**Protocolo.** Cada mutación se aplica y se comprueba que cae la prueba o el paso nombrado, con el mensaje esperado. Después se restaura y se comprueba con `cmp` que el archivo es idéntico al original.
- Las del backend se prueban con la suite completa: `PYTHONDONTWRITEBYTECODE=1 python -B -m pytest`, con `PRUEBAS_POSTGRES_URL` apuntando a una base desechable.
- Las de base de datos se aplican con `ALTER` en esa base, y se deshacen borrándola y migrándola de nuevo.
- Las de `ci.yml` se comprueban con su prueba estructural y, cuando cambian un paso, reproduciendo el job en local.
- Las de las e2e se prueban corriendo el archivo afectado contra una base sembrada.

| # | Mutación | Debe fallar |
|---|---|---|
| MQ1 | Una columna nueva en un modelo, sin migración | el paso `alembic check` del job, reproducido en local |
| MQ2 | El `downgrade()` de la 014 lanza una excepción | el paso `alembic downgrade base` |
| MQ3 | Quitar o reordenar un paso de migración del job, o cambiar la imagen de PostgreSQL | `test_integracion_continua.py::test_el_job_postgres_migra_revierte_y_compara` |
| MQ4 | Quitar de `tests/postgres/conftest.py` la comprobación de las pruebas obligatorias | `test_pruebas_postgres_obligatorias.py::test_obligatorias_y_sin_base_falla_la_recoleccion` |
| MQ5 | Quitar del job `PRUEBAS_POSTGRES_OBLIGATORIAS` o `PRUEBAS_POSTGRES_URL` | `test_integracion_continua.py::test_el_job_postgres_exige_sus_pruebas` |
| MB1 | La clave ajena de `safety_events.user_id` pasa a `CASCADE` | `test_restricciones_en_postgres.py::test_borrar_un_estudiante_hace_lo_que_emulan_los_dobles` |
| MB2 | La clave ajena de `audit_logs.actor_id` pierde su `SET NULL` | la misma |
| MB3 | Quitar la CHECK de roles de `users` o de `audit_logs`, o dejarla sin `clinical_reviewer` | `test_restricciones_en_postgres.py::test_la_base_admite_los_tres_roles_y_ninguno_mas` |
| MC1 | El `except` del cron devuelve 0 | `test_cron_l2.py::test_un_fallo_de_conexion_sale_con_1_y_lo_dice` |
| MC2 | Invertir la comparación de fechas, o `RETENTION_DAYS = 3` | `test_cron_l2_en_postgres.py::test_redacta_solo_los_eventos_viejos_con_message_id` |
| MC3 | Quitar `AND payload ? 'message_id'` | `test_cron_l2_en_postgres.py::test_una_segunda_pasada_no_toca_nada` |
| MC4 | El cron quita otra clave | `test_redacta_solo_los_eventos_viejos_con_message_id` y `test_un_evento_de_la_deteccion_real_no_conserva_el_id_del_mensaje` |
| MC5 | El posfiltro guarda el id como `mensaje_id` (`guardrails_service.py:148`) | `test_un_evento_de_la_deteccion_real_no_conserva_el_id_del_mensaje` |
| MR1 | Quitar el `commit()` previo a `generate_stream` en `send_message` | `test_conexiones_en_postgres.py::test_ninguna_conexion_queda_en_transaccion_mientras_el_modelo_genera`, los dos casos |
| MR2 | Devolver ese `commit()` dentro de `if save_history:` | la misma, solo `sin-historial` |
| ME1–ME3 | Quitar de `main()` de la siembra la guarda de base local, la de dominio público o la de base desechable | `test_sembrar_e2e.py::test_main_se_niega_con_base_remota`, `::test_main_se_niega_con_dominio_publico` y `::test_main_se_niega_con_una_base_que_no_es_desechable` |
| ME4 | La cuenta del JSON sin carácter especial, o con `est.umb.edu.co` | `test_sembrar_e2e.py::test_la_cuenta_de_pruebas_cumple_la_politica_vigente` |
| ME5 | Un archivo e2e vuelve a declarar `E2E_EMAIL ?? '…'` | `test_sembrar_e2e.py::test_ningun_e2e_declara_su_propia_cuenta` |
| ME6 | El personal sembrado con una contraseña fija | `test_sembrar_e2e_en_postgres.py::test_el_personal_sembrado_no_tiene_contrasena_conocida` |
| ME7 | La siembra actualiza en vez de recrear, o no borra las cuentas `e2e.tactil.*` | `test_sembrar_e2e_en_postgres.py::test_la_siembra_es_idempotente` o `::test_la_siembra_borra_lo_que_deja_la_suite` |
| ME8 | La siembra sin el evento del segundo estudiante; o un `test.skip(` que dependa de los datos | el caso «la ficha del estudiante, vista por revisión clínica», diciendo qué falta (antes se saltaba); `test_sembrar_e2e.py::test_ningun_e2e_se_salta_por_falta_de_datos` |
| ME9 | `abrirFicha` vuelve a `.first()`, con relleno | los casos de la ficha de `panel-estados.spec.ts` |
| ME10 | `anillo-de-foco` con 12 paradas fijas, con relleno | «en el chat, cada parada del tabulador se ve», con «no llegó al campo del mensaje» |
| MQ6 | Quitar el `afterEach` de uno de los tres archivos, con un fallo provocado | la prueba siguiente, o la comparación de la instantánea de preferencias |
| MCI1 | El job `e2e` sin su `if` (correría en cada push) | `test_integracion_continua.py::test_el_job_e2e_solo_corre_a_demanda` |
| MCI2 | Un `secrets.*` en el job `e2e`, o `LLM_BASE_URL` apuntando a Modal | `test_integracion_continua.py::test_el_job_e2e_no_usa_secretos_ni_un_modelo_real` |
| MCI3 | El grupo de concurrencia sin el evento | `test_integracion_continua.py::test_un_push_no_cancela_una_corrida_manual` |
| MV1 | `continue-on-error: true` de vuelta en `documentacion` | `test_integracion_continua.py::test_el_job_de_documentacion_bloquea` |
| MV2 | Sin la resolución por sufijo | `test_verificador_de_documentacion.py::test_una_ruta_relativa_que_existe_no_es_violacion` |
| MV3 | Sin el salto de los ids de Alembic | `test_verificador_de_documentacion.py::test_un_id_de_revision_de_alembic_no_es_un_commit` |
| MV4 | El verificador ignora el archivo de excepciones | `test_verificador_de_documentacion.py::test_una_cita_declarada_no_es_violacion` |
| MV5 | Las excepciones no caducan | `test_verificador_de_documentacion.py::test_una_excepcion_que_ya_no_aplica_es_violacion` |
| MV6 | Sin PyYAML vuelve a sumar violaciones | `test_verificador_de_documentacion.py::test_sin_pyyaml_sale_con_2` |

**Mediciones**:
- Duración del job `postgres` y del job `e2e`.
- La suite e2e completa, tres veces: dos sobre la siembra (el `globalSetup` resiembra entre corridas) y una sobre la siembra con relleno. Se esperaban las 138 en verde las tres veces, sin ninguna saltada. **Medido el 2026-11-02** (las 298 del proyecto `chromium`): 298 pasan y ninguna se salta sobre una base recién creada (15,0 min), sobre la siembra otra vez (14,9 min) y sobre la siembra con `--relleno 40` (15,3 min con la primera versión del relleno y 15,8 min con la final, ver ME9); el proyecto `build` (199) pasa en 6,1 min. No hubo ningún fallo «por orden», ni un 429 del límite de R-4, ni nada que anotar para el grupo 10: el arreglo ya estaba hecho en las pruebas que el diseño decía arreglar (la tarea 8.3 no destapó nada).

**Resultado de las mutaciones de las e2e y de la siembra (2026-11-02)**, todas restauradas con `cmp`:

| # | Resultado |
|---|---|
| ME1, ME2, ME3 | caen `test_main_se_niega_con_base_remota`, `…_con_dominio_publico` y `…_con_una_base_que_no_es_desechable` (esta, en sus cuatro bases), con «la siembra llegó a migrar» |
| ME4 | cae `test_la_cuenta_de_pruebas_cumple_la_politica_vigente` con la contraseña sin carácter especial (ME4a) y con `est.umb.edu.co` (ME4b) |
| ME5 | la cuenta vieja o un `E2E_EMAIL ?? '…'` en cualquier spec hace caer `test_ningun_e2e_declara_su_propia_cuenta` (antes de los grupos 8 y 10 caía por las 24 specs: es el control del paso 8.1) |
| ME6 | el personal con una contraseña fija: cae `test_el_personal_sembrado_no_tiene_contrasena_conocida` con «acepta una contraseña que está en el repositorio» |
| ME7 | sin borrar: caen 6 pruebas de `test_sembrar_e2e_en_postgres.py` (la siembra falla por correo duplicado, ME7a); sin borrar `e2e.tactil.*`: cae `test_la_siembra_borra_lo_que_deja_la_suite` (ME7b) |
| ME8 | la siembra sin el evento ni el reporte del segundo estudiante: «la ficha del estudiante, vista por revisión clínica» falla con «la cola no tiene ningún evento de seguridad…» (el reporte hay que quitarlo también: crea su propio evento `user_report`, con estudiante). Un `test.skip(` que dependa de los datos hace caer `test_ningun_e2e_se_salta_por_falta_de_datos` (los tres de esa lista, por las 9 llamadas de hoy, antes de los cambios del grupo 10) |
| ME9 | `abrirFicha` de vuelta a `.first()`: caen los casos de la ficha **con y sin relleno**. Sin relleno, la primera fila del listado ya es la cuenta de revisión clínica (la última en crearse), no un estudiante; con el relleno de la primera versión no caía, porque la primera fila era un estudiante de relleno con fecha de alta futura. El relleno fecha ahora su personal después de todo lo demás, de modo que la primera fila es personal también con relleno: caen 4 casos (Cambiar correo, Deshabilitar cuenta, Eliminar permanentemente y «un dominio de fuera no deja enviar») |
| ME10 | el tope del tabulador del chat en 12: falla «en el chat, cada parada del tabulador se ve» con «no llegó al campo del mensaje en 12 paradas», **con y sin relleno** (en la siembra sola ya no alcanzan 12: barra lateral, tres conversaciones, menú, colapsar, renombrar y SOS van antes del cuadro) |
| MQ6 | sin el `afterEach` de `autoguardado.spec.ts` y con el fallo provocado, `zz-q6-comprobacion` ve `voice_enabled: false` (la comparación de la instantánea) |
| 9.2 | con el fallo provocado tras confirmar «Preferencias guardadas» en los cinco sitios (autoguardado ×3, aviso-sobre-ajustes, objetivos-tactiles) fallan exactamente esas cinco; las otras seis pruebas pasan y la cuenta, leída por la API, vuelve a la siembra |
| MCI1 a MCI3 | caen `test_el_job_e2e_solo_corre_a_demanda`, `test_el_job_e2e_no_usa_secretos_ni_un_modelo_real` (con un `secrets.*` y con un `LLM_BASE_URL` de Modal) y `test_un_push_no_cancela_una_corrida_manual`; más dos del diseño que añadí: sin instalar el navegador y con el artefacto a 90 días, `test_el_job_e2e_monta_la_pila_y_guarda_lo_que_falla` |

**Lo que se apartó del diseño al validar**: (1) la prueba de la tarea 8.3 con «el backend de desarrollo levantado contra `mabel_ia`» se hizo con otro backend en el 8000 conectado a **otra base desechable**, porque `mabel_ia` no se toca ni para leer: el mecanismo es el mismo (el inicio de sesión de la cuenta sembrada da 401) y la corrida se detuvo a los 2 s con el mensaje; (2) la tarea 9.2 se comprobó con un spec temporal (`zz-q6-comprobacion.spec.ts`, no se queda en el repositorio) que lee las preferencias por la API tras las cinco pruebas fallidas; (3) las mutaciones de las e2e se hicieron con los archivos de hoy, y ME9 y ME10 se midieron sin relleno además de con él.
- `verify_docs.py`: 0 violaciones con PyYAML, y salida 2 sin él.

**En GitHub Actions** (lo lee el PO en el navegador):
- en `release/testing`, en verde los jobs de siempre y `postgres`;
- una corrida manual del job `e2e`, en verde;
- de forma opcional, una rama desechable `feat/ci-completo-mutacion` con MQ1 muestra el job `postgres` en rojo; después se borra.

**En producción** no cambia nada del producto. Tras el merge: `/api/v1/health` responde 200, los jobs están en verde en `master` y la siguiente corrida nocturna del cron deja en Railway su línea de siempre.

## Revisión de código de los grupos 7 a 12 (2026-11-02)

La hizo un equipo aparte (tarea 12.3) sobre `9173cd6`: diez hallazgos, ninguno bloqueante del producto y todos sobre las guardas y la fiabilidad de las e2e. Se resolvieron en un solo commit, cada uno con su prueba, vista en rojo antes del arreglo y con una mutación por guarda nueva que cae. Lo decidido, por hallazgo:

| # | Hallazgo | Qué se hizo |
|---|---|---|
| H1 | Las guardas miraban la URL, y asyncpg toma `host`, `port` y `database` de la query string, que **pisan** a los de la URL: `…@localhost/mabel_test?database=mabel_ia` pasaba las tres y conectaba a `mabel_ia`; con `?host=<remoto>&port=6543`, a una base remota. | `destino_de_la_conexion` (en `token_de_prueba.py`, que ya importaba la siembra) lee a dónde conectará **de verdad** la URL —los argumentos que el dialecto de SQLAlchemy le da a asyncpg: `create_connect_args()`— y además **rechaza** cualquier URL con `host`, `hostaddr`, `port`, `database`, `dbname`, `service` en la query, sin distinguir mayúsculas. Lo usan las tres guardas de la siembra y las dos de `token_de_prueba`. No dice la URL (lleva la clave), solo qué parámetros sobran. |
| H2 | El borrado de «lo huérfano» borraba **toda** fila de `audit_logs` con `actor_id` NULL y **todo** `safety_events` con `user_id` NULL: las filas `system` y los eventos anónimos que la D-14 conserva, que son datos de la tesis. | Se reúnen los ids de las cuentas `e2e.%` antes de borrarlas; se borran por ellos los `safety_events` (`user_id`) y las filas de `audit_logs` (`actor_id` o `target_id`); solo entonces las cuentas. De las claves ajenas a `users.id` sin CASCADE (`audit_logs.actor_id`, `safety_events.user_id`, `system_config.updated_by`, `consent_versions.created_by`, todas `SET NULL`) solo las dos primeras dejaban filas; las otras dos no tienen nada que borrar. Nada sin autor y ajeno a esas cuentas se toca. |
| H3 | El workflow no declaraba `permissions:`. | `permissions: contents: read` a nivel de workflow. Ningún job usa el token para otra cosa (checkout, instalación, pruebas y un artefacto que sube por el servicio de Actions), así que ninguno necesita más. `test_el_workflow_solo_puede_leer_el_repositorio` lo exige y rechaza que un job pida `write`. |
| H4 | La comprobación de arranque usaba `CORREO`/`CLAVE`, que `E2E_EMAIL`/`E2E_PASSWORD` sustituyen: un backend de desarrollo con esa otra cuenta pasaba. | Entra con `CUENTA.email`/`CUENTA.password` (la sembrada, la del JSON) y contra `API_DE_LAS_E2E`, la URL que usan las pruebas (`apoyo.ts` la exporta y la usa en lugar de tres literales). Ya no lee `E2E_API`; los dos sitios que sí lo leen (`apoyo-panel.ts` y la matriz de tamaños del estudiante) siguen siendo para medir contra otro backend mientras se escribe una prueba. |
| H5 | Fuera del CI se reutilizaba un backend ya levantado, sin el entorno de las pruebas (modelo falso, Resend vacío…): el modelo real podría despertarse. | `reuseExistingServer: false` en el `webServer` del backend; el modelo falso y Vite siguen pudiendo reutilizarse. Si el 8000 está ocupado, Playwright se detiene con su error («already used») antes de sembrar. **Consecuencia para quien lanza las e2e: ya no se levanta el backend a mano** (los protocolos que lo hacían, como el de `reglas-comunes.md` del cierre, tienen que dejar el 8000 libre y dejar que Playwright arranque el suyo). Documentado en `playwright.config.ts`, `docs/LOCAL_DEV_SETUP.md` §9.ter y `docs/TESTING_STRATEGY.md` §4.4. La comprobación de H4 queda como segunda red. |
| H6 | `conservarLasPreferencias` restauraba con la página viva: un autoguardado pendiente (700 ms) podía pisar la restauración. | `afterEach` cierra la página (`page.close()`) antes de restaurar, y `beforeEach` vacía `instantanea` antes de leer, para que una lectura fallida no devuelva la de la prueba anterior. Se descartó esperar a que no queden peticiones: no hay una señal fiable de «nada pendiente» y el temporizador del autoguardado muere con la página. |
| H7 | La siembra no devolvía `system_config` a como lo dejan las migraciones, y `panel-estados` da por sentados la detección encendida y el bloqueo de estudio quitado (y el chat, el motor activo: con `gemini` iría a Google con una clave ficticia). | `CONFIGURACION_DE_LAS_MIGRACIONES` reescribe las seis claves que siembran las migraciones —`guardrails_enabled` y `sos_severity_threshold` (`a1b2c3d4e5f6`), `safety_keywords` (`a1b2c3d4e5f6`, que `010` deja igual), `sos_hotline_numbers` (`018`, que reemplaza las de `a1b2c3d4e5f6`), `llm_provider_active` (`013`) y `study_lock_enabled` (`006`)—, cada una con la migración que la siembra citada en un comentario, y pone `updated_by` a NULL. La prueba de PostgreSQL toma de referencia **una base recién migrada** (la plantilla), estropea **todas** las claves y exige que la siembra deje la base idéntica a ella: una migración nueva que siembre otra clave hace fallar la prueba hasta que alguien decida si la suite la da por sentada. Se leyó cada spec que toca la configuración (`panel-estados`, `motores-declarados` —que ya devuelve el motor en un `finally`—, `sos-por-derivacion`, las del panel): ninguna otra clave se da por sentada de más. |
| H8 | «En el chat, cada parada del tabulador se ve» dejaba de tabular al llegar a «Mensaje para Mabel». | `recorrerConTeclado` tabula, tras llegar al cuadro, hasta 30 paradas más o hasta que el foco da la vuelta (vuelve a una ya vista, o no se mueve) o sale del documento, y juzga cada una; la prueba exige al menos una parada de después. Comprobado el ayudante en Chromium sobre una página sintética (corta en el cuadro como antes con `despues = 0`; con 30, ve «Hablar con Mabel», «Voz activa» y la que no tiene anillo; el foco sale al cuerpo tras la última). **No se corrió contra la aplicación** (la serie la corre quien integra): si esas paradas del compositor no dibujan su marca de foco, el hallazgo es real, no un fallo de la prueba. |
| H9 | El personal de relleno se fechaba en `ahora + 1 h`; con `--relleno` de 61 o más había alumnos más nuevos. | Se fecha en `ahora + (relleno + 60)` minutos, después del alumno más nuevo (`ahora + relleno` min). La prueba de PostgreSQL siembra 70 y exige que el personal de relleno sea más nuevo que todo estudiante y que la primera fila del listado no sea un estudiante. |
| H10 | `ci.yml` y `TESTING_STRATEGY.md` §5 decían «unos 12 minutos» por corrida del job `e2e`. | De 15 a 16 minutos el proyecto `chromium`, unos 6 el `build` y la instalación: de **21 a 25 minutos** por corrida completa. Corregido en `ci.yml`, `TESTING_STRATEGY.md` §5, `proposal.md`, este diseño y la docstring de la prueba. |

**Extensiones propias.** (1) La lista de H1 lleva también `dsn`, que trae host, puerto y base en una sola cadena (`asyncpg.connect(dsn=…)`), y la prueba verifica que otros parámetros (`ssl`, `statement_cache_size`, `application_name`) **no** se rechazan: una guarda que niega de más se desactiva. (2) Sin host en la URL tampoco vale: asyncpg tomaría `PGHOST` o el socket local, y no se sabe a dónde iría. (3) H2 borra también las filas que **nombran** a las cuentas (`target_id`), no solo las que escribieron. (4) La comprobación de H4 usa una constante exportada en vez de repetir el literal del 8000.

**Lo que queda sin cubrir, y por qué.** Una cuenta de la suite que se borra a sí misma (`cambio-de-contrasena` y `supresion-del-historial` terminan con `DELETE /users/me`) deja, si tuvo eventos de seguridad, filas anónimas (D-14) que la siguiente siembra ya no puede atribuirle: no tiene su id. Hoy ninguna de las dos genera eventos, y la bitácora de esas cuentas la limpia el propio borrado. Es el precio de no borrar lo que no es suyo; si una spec nueva borra una cuenta con eventos, tendrá que limpiarlos ella.

**Pruebas nuevas** (33 que corren siempre, 4 de PostgreSQL): `test_token_de_prueba.py` +18 (las once formas de URL que cambian el destino, las tres que no, la lectura del dialecto con la lista vacía, la URL sin host y `main()` con dos formas); `test_sembrar_e2e.py` +14 (`main()` con nueve formas, una URL con `ssl` que pasa, la base desechable leída del dialecto, y las lecturas del código de `preparar-la-base.ts`, `playwright.config.ts` y `apoyo.ts` para H4, H5 y H6); `test_integracion_continua.py` +1 (los permisos); `tests/postgres/test_sembrar_e2e_en_postgres.py` +4 (lo que no es de la suite se conserva, lo que sí es se va, `system_config`, el relleno grande). Cada una se vio **en rojo** antes del arreglo: las nueve URL de H1 llegaban a migrar («la siembra llegó a migrar»); las de PostgreSQL fallaban con la fila `system` borrada, `guardrails_enabled` en «estropeado por una corrida» y «hay un estudiante más nuevo… que el personal de relleno».

**Mutaciones** (21; todas caen y quedan restauradas idénticas, `cmp`):

| # | Mutación | Cae |
|---|---|---|
| H1a | sin el rechazo de parámetros (`if False and pisados`) | las 11 formas de `token_de_prueba` y las 9 de `main()` (22 en total) |
| H1b | el destino leído de la URL y no del dialecto | `test_el_destino_es_el_que_el_dialecto_le_dara_a_la_conexion` y `test_la_base_desechable_es_la_que_usara_la_conexion` |
| H1c | `database` fuera de la lista | las formas `database=` y `DATABASE=` (5 casos) |
| H1d | `exigir_base_local` mirando la URL | 14 (las 11 formas, la del dialecto y dos de `main()`) |
| H1e | `exigir_base_desechable` mirando el camino | `test_la_base_desechable_es_la_que_usara_la_conexion` |
| H2a | el borrado ciego de huérfanos de vuelta | `test_la_siembra_no_toca_las_filas_sin_autor_que_no_son_de_sus_cuentas` |
| H2b, H2c | sin borrar la bitácora, o los eventos, de sus cuentas | esa misma y `test_la_siembra_borra_lo_que_las_cuentas_e2e_dejaron_en_bitacora_y_eventos` |
| H3a, H3b | sin `permissions`, o un job con `contents: write` | `test_el_workflow_solo_puede_leer_el_repositorio` |
| H4a, H4b | la comprobación con `CORREO`/`CLAVE`, o contra `E2E_API` | `test_la_comprobacion_del_backend_usa_la_cuenta_sembrada_y_no_la_sustituible` |
| H5 | `reuseExistingServer: !EN_EL_CI` en el backend | `test_el_backend_de_las_pruebas_no_se_reutiliza_nunca` |
| H6a, H6b, H6c | sin cerrar la página; sin vaciar la instantánea; cerrando después de restaurar | `test_las_preferencias_se_devuelven_con_la_pagina_cerrada_y_sin_una_instantanea_vieja` |
| H7a a H7d | sin la detección; el motor `gemini`; el bloqueo de estudio puesto; sin limpiar `updated_by` (guardado por una cuenta que no es de las e2e) | `test_la_siembra_devuelve_system_config_a_como_lo_dejan_las_migraciones` |
| H9 | el personal de relleno a `ahora + 1 h` | `test_con_mucho_relleno_la_primera_fila_del_listado_sigue_siendo_personal` |

H8 (el recorrido del tabulador), H10 (la cifra) y la parte de H5 que solo Playwright puede ejercer (el error «already used») no tienen mutación propia: se verifican con el ayudante en Chromium (H8), con el texto (H10) y al lanzar la serie (H5).

**Suites tras los arreglos** (sin tocar `src/`): pytest 6722 pasan, 111 saltadas (las de PostgreSQL) y 29 fallos esperados; `tests/postgres` contra PostgreSQL, 109 pasan y 2 saltadas (las dos de conexiones, que exigen que `DATABASE_URL` sea la misma base); ruff limpio sobre `app tests scripts`; vitest 1239; `tsc --noEmit` sin errores; ESLint 18 avisos (techo 20); `verify_docs.py`, 0 violaciones; `openspec validate ci-completo --strict`, válido. **Las e2e no se corrieron**: la serie la corre quien integra. Specs e2e tocadas: `anillo-de-foco.spec.ts` (H8); `apoyo.ts` (H4, H6), `preparar-la-base.ts` (H4) y `playwright.config.ts` (H5) son su infraestructura. Tres specs (`autoguardado`, `aviso-sobre-ajustes`, `objetivos-tactiles`) usan `conservarLasPreferencias` y cambian de comportamiento con H6 sin cambiar su código.

## Migration Plan

- Sin migraciones ni escrituras en producción. La siembra se niega fuera de una base local desechable.
- Un commit por grupo de tareas, cada uno con su documentación. El del verificador (grupo 2) y el de Q-6 (grupo 9) pueden ir antes, en la ventana B.
- Se integra cuando el PO pida el merge. El despliegue solo lleva a Railway la imagen de siempre, porque la siembra queda fuera por la lista de permitidos.
- Marcha atrás: revertir el commit del grupo que dé problemas. Los grupos son independientes. El job `e2e` solo corre a demanda y no puede bloquear nada. Si el job `postgres` diera rojos ajenos al código, se revierte su commit sin tocar las pruebas.

## Open Questions

Ninguna bloquea el cambio. Quedan tres puntos para el PO, sin prisa:
- **La regla de uso del job `e2e`** (tarea 12.6). Se recomienda que el orquestador lo lance sobre `release/testing` antes de pedir cada merge que toque `frontend/` o `backend/app/`, y que el PO lo vea en verde.
- **El anillo de foco del compositor**, a 1,38:1 (auditoría §6). Este cambio no lo toca, porque las pruebas vigilan que haya marca de foco, no su contraste. Si el PO quiere 3:1, es un cambio de diseño aparte.
- **La cuota de minutos de Actions.** La cifra real del job `postgres` sale de la tarea 3.3.
