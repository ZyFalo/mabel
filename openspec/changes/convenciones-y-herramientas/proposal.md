## Why

Las herramientas todavía no hacen cumplir las convenciones que el proyecto declara, y lo que no vigila una herramienta retrocede.

- **Formato.** 48 archivos de Python y 24 del frontend siguen sin formato. `CLAUDE.md` tiene que decir «nunca sobre carpetas» para que nadie lance el formateador.
- **Textos sin tildes.** 59 textos que lee el estudiante o el personal llegan sin tildes, como «Sesion no encontrada» o «Credenciales invalidas».
- **Duplicados y centinelas.** `_client_ip` está definida nueve veces y copiada ocho. Diecisiete comparaciones casan los centinelas de error por subcadena.
- **Imports sin uso.** Un patrón de ESLint silencia los imports sin uso que empiezan por mayúscula, y hoy esconde diez.
- **Idioma.** La regla de idioma tiene dos cláusulas que chocan.

Cambios anteriores dejaron aquí tres encargos:

- el trinquete de avisos de ESLint (①);
- sacar `ruff` de la imagen de producción (①b);
- centralizar el vocabulario de roles del backend (②).

Hallazgos de `docs/AUDITORIA_CODIGO_2026-09-24.md` (§4 y §5, detalle en `docs/AUDITORIA_CODIGO_2026-09-20.md` §6 y §7): C-2 con CON-05, C-5, C-6, CON2-02, CON2-03, MUE2-04, A-8 y Muerto-4. Horas, riesgo y validación, en `docs/PLAN_DE_MITIGACION_2026-09-24.md` (§5, §6 y §10).

## Hallazgos, verificados contra el código el 2026-09-27 (`eb92db2`)

| ID | Estado | Dónde está hoy |
|---|---|---|
| **C-2** | Vigente, y más amplio de lo que contó la auditoría | Los mismos 36 `detail=` sin tildes, en 9 archivos y con 20 textos distintos (`session_router.py` ×9, `consent_router.py` ×8, `config_router.py` ×5, `auth_router.py` ×5, `middleware/auth.py:33`, `:37`, `:43`…). La auditoría no contó otros 23 sitios que el usuario también lee: el stream del chat (`session_router.py:54`, `:58`; `chat_service.py:941`, `:945`, `:950`, `:953`), dos `message` (`auth_router.py:242`, `:279`), la respuesta de recuperación (`auth_service.py:181`, `:211`), las validaciones de contraseña (`schemas/auth.py`, 12) y un 422 del panel (`config_service.py:120`). En total, 59 sitios con 31 textos. |
| **CON-05** | Vigente | `validate_password_strength` sigue triplicado en `schemas/auth.py:92-103`, `:163-174` y `:181-192`, en el mismo archivo que ya extrajo `validar_correo_institucional`. |
| **C-5** | Cambiado | El comando de `CLAUDE.md` ya no se corta, porque ① lo cambió a `ruff check app tests scripts` (`CLAUDE.md:48-49`). Pero lo cambió por un rodeo: «nunca sobre carpetas». Siguen sin formato 48 archivos, no 50: 8 en `alembic/` y 40 fuera. `ruff check .` da 37 errores, todos en `alembic/`, y el CI no comprueba el formato. |
| **C-6** | Vigente | Nueve definiciones idénticas de `_client_ip`: siete routers del panel, `consent_router.py:25` y `data_control_router.py:38`. Ocho copias en línea: `auth_router.py:54`, `:70`, `:179`, `:235` y `:276`, `session_router.py:451` y `routers/users_router.py:39` y `:97`. |
| **CON2-02** | Vigente; las cifras, sin comprobar | `CLAUDE.md:192` mantiene las dos cláusulas («dominio nuevo en español» y «sigue el módulo»). El ejemplo de R-4 sigue en `auth_router.py:75` (`segundos` dentro de `login()`). El clasificador de la auditoría no está en el repositorio, así que las cifras de 29→39 y 35→58 funciones que mezclan idiomas no se pueden reproducir. |
| **CON2-03** | La parte de `scripts/`, obsoleta; la de Prettier, cambiada | ① ya puso `scripts/` en el CI (`ci.yml:68`). ESLint no activa Prettier en TypeScript (`eslint.config.js:43-47`) con un motivo que ya no es cierto: ningún archivo del panel falla. Los que fallan son 24, no 3. |
| **MUE2-04** | Vigente | `varsIgnorePattern: '^[A-Z_]'` en los dos bloques (`eslint.config.js:31`, `:68`). Con `'^_'` afloran 10 en TypeScript: `RoleGuard.tsx:8`, `Chat.tsx:3`, `:7`, `:30`, `Settings.tsx:2`, `:23` y `:918`. En el bloque JS el patrón sí tiene motivo: ESLint 9 no sigue el JSX de `src/main.jsx`. |
| **A-8** | Vigente, y latente | Diecisiete comparaciones por subcadena: `report_router.py:44-50` y trece en `session_router.py`. Tres rutas devuelven 403 ante cualquier `ValueError` que no reconocen (`session_router.py:141`, `:207`, `:335`). Hoy no se alcanza ningún mal casado. |
| **Muerto-4** (tokens) | Vigente | Los mismos 42 tokens sin uso, todos en `src/index.css`. 24 son familias sin ningún uso (`--gray-*`, `--border-*`, `--container-*`, `--weight-*` y `--sidebar-width: 280px`); los otros 18 son escalones de escalas vivas. |
| **Muerto-4** (`AttachmentRepository`) | Vigente | `app/repositories/attachment_repository.py`, 28 líneas que nadie importa. El modelo y la tabla se quedan. |
| **Muerto-4** (voz en servidor) | Cambiado | La regla PWA de `/tts\|/asr\|/voice` la retira el grupo 7 de ⑧, en curso. Quedan `backend/uploads` en `.gitignore:50-51` y `.dockerignore:12`, y tres citas en la documentación (`DB_SCHEMA.md:299`, `:839`; `BACKEND_SERVICES.md:733`). |
| **Encargo de ①** | Vigente | El comentario de `ci.yml:106-111` deja a este cambio el trinquete de avisos de ESLint. Hoy es un techo de 20 avisos, con hueco para un intercambio. |
| **Encargo de ①b** | Vigente | `ruff` está en `requirements.txt:24` y, por tanto, en la imagen (`requirements.lock:1388`). `requirements-dev.txt:23-26` lo anota como pendiente. |
| **Encargo de ②** | Vigente | Tarea 9.3.10 de `privacidad-y-auditoria`. Hay once comparaciones con literales de rol en ocho archivos. El conjunto de personal está en `users_service.py:56` y en `middleware/auth.py:124`, y `ActorRole` en `audit_logs_router.py:66` y `audit_service.py:96`. |

## What Changes

**Hito 1 · Herramientas.** Sin cambio de comportamiento.

- **C-5**:
  - `per-file-ignores` y `format.exclude` para `alembic/versions/`;
  - el formato de los 40 archivos en un commit aislado, con el AST idéntico archivo por archivo;
  - `ruff check .` y `ruff format --check .` en el CI;
  - los comandos de `CLAUDE.md` y `LOCAL_DEV_SETUP.md`.
- **ruff fuera de la imagen** (①b): `ruff` pasa a `requirements-dev.txt` y se regeneran los dos bloqueos. Una prueba impide que vuelva.
- **CON2-03**:
  - los 24 archivos, formateados en un commit aislado, con el build idéntico byte a byte;
  - `prettier --check .` en el CI;
  - se retira `eslint-plugin-prettier`: sus dos avisos los cubre `prettier --check`.
- **Trinquete de avisos de ESLint** (①): una línea base por huella (archivo, regla y mensaje) sustituye a `--max-warnings`. Falla con un aviso nuevo y con uno que desaparece sin bajar la línea base.
- **MUE2-04**:
  - `'^_'` en el bloque de TypeScript;
  - se retiran los imports sin uso que afloren;
  - `AccesibilidadSection` pasa a `_AccesibilidadSection`, la marca que el propio archivo usa para lo latente.

**Hito 2 · Convenciones.** Cambia textos que se ven y un código de error.

- **C-2 + CON-05**:
  - los 31 textos con sus tildes, solo la ortografía;
  - `validar_contrasena` extraído;
  - una prueba que recorre todo texto en español del backend, salvo los prompts del modelo y los patrones de detección.
- **A-8**:
  - cada centinela se compara por igualdad y tiene su texto;
  - lo desconocido se relanza (500) en vez de disfrazarse de 403;
  - una prueba estructural cubre todos los routers.
- **C-6**: una sola `client_ip`, que sigue leyendo la conexión y no cabeceras que escribe el cliente.
- **Muerto-4**:
  - se retiran los 24 tokens de familias sin uso y `AttachmentRepository`;
  - quedan fuera los restos de `backend/uploads`;
  - dos guardas impiden que vuelvan tokens y repositorios sin uso.
- **Vocabulario de roles** (②): una sola definición de los roles, del conjunto de personal y de `ActorRole`, y ninguna comparación con un rol escrito a mano.
- **CON2-02**: la precedencia de la regla de idioma **(PO)** y un trinquete, en pytest y en vitest, para que las funciones que mezclan idiomas no aumenten.

## Capabilities

### New Capabilities
- `convenciones-de-codigo`: las convenciones que las herramientas hacen cumplir en el código.
  - Textos para el usuario con tildes.
  - Una sola regla de contraseña.
  - Centinelas por igualdad.
  - Una sola lectura de la IP.
  - Un vocabulario de roles.
  - Ni imports, ni tokens, ni repositorios sin uso.
  - El trinquete de idioma.

### Modified Capabilities
- `integracion-continua`:
  - el lint del CI cubre todo el backend y pasa de techo a trinquete (MODIFIED);
  - el CI comprueba el formato de los dos lados (ADDED).
- `backend-scaffold`: «Ruff configuration» declara sus exenciones (MODIFIED).
- `despliegue`: la imagen no lleva herramientas de desarrollo (ADDED).
- `auth-backend`: «JWT authentication middleware», con «Token inválido» (MODIFIED).
  - Otros siete requisitos de marzo citan textos que este cambio corrige y no se modifican. El motivo está en el diseño, D16.

## Impact

- **Backend**:
  - `pyproject.toml`, `alembic/env.py` y 40 archivos, solo por formato;
  - `requirements.txt`, `requirements-dev.txt` y los dos bloqueos;
  - los routers con textos o centinelas (`session_router`, `report_router`, `auth_router`, `consent_router`, `config_router`, `data_control_router` y cuatro del panel);
  - `middleware/auth.py`, `schemas/auth.py`, `auth_service.py`, `chat_service.py` y `config_service.py`;
  - un módulo `routers/client_ip.py` y el vocabulario de roles en `schemas/vocabularios.py`;
  - se borra `repositories/attachment_repository.py`.
- **Frontend**:
  - `eslint.config.js`, `package.json` y su bloqueo;
  - 24 archivos, solo por formato;
  - `src/index.css`, `RoleGuard.tsx`, `Chat.tsx` y `Settings.tsx`;
  - un guion `scripts/trinquete-de-avisos.mjs` con su línea base.
- **Repositorio**: `.github/workflows/ci.yml`, `.gitignore`, `.dockerignore` y un `.git-blame-ignore-revs` nuevo.
- **Pruebas nuevas**: siete de backend y cinco de vitest, listadas en el diseño.
- **Documentación**: `CLAUDE.md`, `LOCAL_DEV_SETUP.md`, `TESTING_STRATEGY.md`, `API_REFERENCE.md`, `BACKEND_SERVICES.md`, `DB_SCHEMA.md`, `FRONTEND_COMPONENTS.md` y `TECH_STACK.md`.
- **Sin migraciones y sin escrituras en producción.** La API solo cambia en dos cosas:
  - los textos de error, con tildes;
  - el 500, en vez del 403, ante un error desconocido en tres rutas de sesiones.

## Ventana y orden

**Ventana C**, después de la recogida de datos, como pidió el usuario para los cambios ⑨ a ⑯.

- **Hito 2**: nunca en la ventana B, porque cambia textos que ve el estudiante y un código de error.
- **Hito 1**: no cambia comportamiento. El plan lo marca adelantable a la ventana B **(PO)**, pero no lo recomiendo. Reformatea 40 archivos, entre ellos las métricas de la tesis, la elegibilidad, el cron de retención y el detector de riesgo. Aunque el AST quede idéntico, chocaría con cualquier arreglo de la congelación que esté en curso.

**Orden respecto de los otros siete cambios de arquitectura:**

- **Después del grupo 7 de ⑧ `limpieza-previa`**, que se hace ahora en otra rama. Toca los mismos archivos:
  - `Settings.tsx`, donde retira `Card`;
  - `vite.config.js`, con la regla PWA de voz y `VITE_APP_VERSION`;
  - `index.css`, con `@keyframes bar-pulse`;
  - `email_templates.py`, con `ROJO_OSCURO`;
  - `requirements.txt` y los dos bloqueos, donde declara `numpy`.
- **El hito 1, lo primero de la ventana C**, antes de ⑨-⑮.
  - ⑩ lo pide para que sus diffs no se mezclen con el formato.
  - Así todos parten de archivos formateados y de un CI que comprueba formato, lint y avisos.
- **El hito 2, inmediatamente después.** Sus guardas protegen el código que escriben los demás:
  - la de textos y la de centinelas, a ⑭, que ya escribe con tildes, y a la A-3 de ⑩;
  - la de la IP, a ⑩;
  - la de roles, a ⑨.

  Si ⑨ entra antes, este hito actualiza sus casetes del sobre SSE en el mismo commit, como ⑨ espera.
- **En serie sobre `ci.yml`** con ⑨ y ⑫.
- **Con ⑪**: A-10 mueve `Settings.tsx`, y quien llegue segundo sigue la ruta del primero.
- **Con ⑬**: su CON2-04 usará los escalones de escala que este cambio conserva.
- **Con ⑭**: SEG-07 volverá a modificar «JWT authentication middleware» sobre la redacción de aquí.
- **El vocabulario de roles** va en `schemas/vocabularios.py`, el módulo que ⑨ crea para ARQ2-05. El que llegue primero lo crea.
- **El trinquete de idioma** espera la decisión del PO. Si no llega, pasa al final sin bloquear lo demás.

## Decisiones del PO que aplica

- **2026-05-22**: los controles latentes de accesibilidad y voz se conservan, así que `AccesibilidadSection` se marca con el guion bajo y no se borra.
- **2026-09-22**: los identificadores siguen el idioma de su módulo, y no se renombra nada solo por idioma.
- **2026-09-23**: límites por cuenta y no por IP. `client_ip` sigue leyendo la conexión, que es la IP del proxy.
- **2026-09-25**:
  - formalizar en OpenSpec, con requisitos ADDED en capacidades con nombre propio;
  - no reconstruir los specs viejos;
  - desplegar cada cambio por separado. Aquí, por hitos: cada merge lo pide el PO.
- **Pendiente**: la precedencia de la regla de idioma (CON2-02, plan §9). Solo bloquea el grupo 13.
  - La redacción de `openspec/config.yaml` («siguen el idioma del módulo donde viven») y la lectura de ⑨ apuntan a la del módulo.
  - Falta que el PO la confirme en una frase.

## Qué NO se hace

- **No se renombran identificadores ni pruebas solo por idioma** (regla del PO). `_AccesibilidadSection` no es un cambio de idioma: es la marca de lo latente.
- **No se reformatea `alembic/versions/`**: las migraciones aplicadas no se tocan, y su sitio es `per-file-ignores` y `format.exclude`.
- **No se tocan los prompts del modelo** (`services/llm/prompts.py` y `_VOICE_SUFFIX` de `chat_service.py:33`) ni los patrones de detección, que buscan a propósito formas sin tilde (`vigilancia.py:388`). Cambiar un prompt mueve el comportamiento del fine-tune.
- **No se cambian las palabras de los textos**, solo tildes y eñes. Tampoco los valores que se guardan en la base (`corte = "degeneracion"`, los centinelas).
- **`client_ip` no lee `X-Forwarded-For` ni `CF-Connecting-IP`.** Cambiaría la IP que guarda la bitácora, la podría escribir el cliente y reabriría la decisión de límites por cuenta.
- **No se convierten los centinelas en clases de excepción**: el patrón `ValueError("CENTINELA")` está en 65 sitios. Se corrigen las comparaciones.
- **No se activa `prettier/prettier` en ESLint para TypeScript**: Prettier lo desaconseja, y el formato lo comprueba `prettier --check .`.
- **El bloque JS conserva `'^[A-Z_]'`** mientras el proyecto use ESLint 9.
- **No se retiran los 18 escalones de escalas vivas** (`--space-*`, `--text-*`, `--r-*`, `--leading-*`, `--ease-in-out`, `--mabel-900`): los documenta `CLAUDE.md` y los necesita ⑬.
- **No se tocan el modelo ni la tabla `attachments`, ni la columna `messages.asr_latency_ms`**: retirarlos es una migración.
- **No se toca `asr_enabled` de la ficha**, que siempre llega nulo y la ficha pinta «No»: es contrato de la ficha y pantalla del panel.
- **No se toca lo que retira el grupo 7 de ⑧.**
- **No se reescriben los requisitos de marzo** que ya mentían en otras cosas (D16 del diseño).
- **No se rota `JWT_SECRET`, no se vuelve a R-3 y no se pasan los límites a por IP.**
