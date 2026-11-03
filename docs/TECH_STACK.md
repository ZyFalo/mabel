# Stack Tecnológico — Mabel IA

> **Estado**: alineado al 2026-05-24 · commit `4d124e2`
> **Fuente de verdad**: este archivo + `Dockerfile` + `backend/requirements.txt` (rangos pedidos) + `backend/requirements.lock` (versiones instaladas) + `frontend/package.json`
> **Reemplaza**: `TECHSTACK.md` (raíz, deprecated) y Notion "Tech Stack Definitivo — Mabel IA (MVP)" (obsoleta desde 2026-03-01, última revisión #4 — 2026-02-24)

---

## 1. Resumen ejecutivo

Mabel IA es un asistente virtual de psicoeducación en salud mental para estudiantes de la Universidad Manuela Beltrán (Bogotá, Colombia). El stack ha evolucionado desde el planteamiento original "100% local + Gemini directo" hacia una **arquitectura híbrida cloud**:

- **Web service** (FastAPI + SPA empaquetada en un único container) desplegado en **Railway**.
- **Servicio cron** independiente en Railway (`railway.cron.toml`) para retención de datos (L2 redaction).
- **Segundo servicio cron** (`railway.resumen-diario.toml`, desde el 2026-10-17): el resumen diario de eventos sin revisar a la persona de revisión clínica, a las 7:00 de Bogotá (§8.3.bis).
- **LLM serverless** (Mabel-Gemma4-E4B fine-tuneado) en **Modal.com**, expuesto vía OpenAI-compat. Scale-to-zero con arranque en frío de dos a tres minutos (cinco medidos el 2026-09-26: de 139 a 201 s), acompañado por la UX de espera de §9.
- **PostgreSQL 18.6 en producción** (Railway Managed Postgres) y `postgres:16` en Docker local (`:5433`); 16 es el mínimo, por `pg_input_is_valid`.
- **Voz**: Web Speech API en el navegador — `SpeechRecognition` (ASR) + `speechSynthesis` (TTS). Sin componente de servidor desde 2026-09-06 (Whisper/Piper retirados, ADR #15 / D-23).

El stack sigue mantenido por 3 estudiantes y cumple Ley 1581/2012 (datos sensibles), Ley 1616/2013 (salud mental), Resolución 8430/1993 (investigación). El adapter pattern (`LLMProvider`) permite swap entre proveedores cambiando solo 3 env vars; no se reestructura código.

Lo único que sobrevive intacto del plan original: PostgreSQL como motor único, FastAPI + Pydantic + SQLAlchemy 2.0 async, React SPA, JWT stateless con PyJWT, guardrails custom Python, hard DELETE con CASCADE.

---

## 2. Backend

Runtime y framework

**Rangos y versiones instaladas.** Las tablas de esta sección dan el rango que pide `backend/requirements.txt`. Desde el 2026-09-26 (cambio `fijar-dependencias`) la imagen, el CI y el entorno local instalan desde `backend/requirements.lock` y `requirements-dev.lock`: versiones exactas, también las transitivas, con hashes. Las congeladas ese día, que son las de una instalación limpia de entonces: FastAPI 0.141.1, Starlette 1.7.0, Uvicorn 0.54.0, SQLAlchemy 2.1.1, asyncpg 0.31.0, Alembic 1.20.0, Pydantic 2.13.5, pydantic-settings 2.15.0, openai 1.109.1, y en Python 3.11 numpy 2.4.6 y google-api-core 2.33.0 (en 3.14, 2.5.3 y 2.25.2; scipy, que tenía 1.17.1 y 1.18.1, salió el 2026-10-18 con la pestaña «Estudio»: el SDK heredado de Gemini limita `protobuf` a < 6, y las versiones nuevas de google-api-core piden más en 3.14). Cómo se cambian: `docs/LOCAL_DEV_SETUP.md` §4.1.bis.

| Componente | Versión (real) | Origen | Notas |
|---|---|---|---|
| Python | **3.11-slim** | `Dockerfile:28` | Runtime de producción. Antes se documentó 3.12; la imagen final corre 3.11 (estabilidad de wheels en faster-whisper). |
| FastAPI | `>=0.115,<1` | `backend/requirements.txt:7` | ASGI app principal. Lifespan hook valida `JWT_SECRET` no vacío al boot (`app/main.py:52-58`). |
| Uvicorn (`[standard]`) | `>=0.32,<1` | `requirements.txt:8` | Servidor ASGI; `exec uvicorn ...` como PID 1 en Docker para SIGTERM graceful (`Dockerfile:77-79`). |
| Pydantic Settings | `>=2.6,<3` | `requirements.txt:12` | Carga de `.env` desde la raíz del repo (`app/core/config.py:6`). |
| SQLAlchemy `[asyncio]` | `>=2.0,<3` | `requirements.txt:9` | ORM async. Repository pattern. |
| asyncpg | `>=0.30,<1` | `requirements.txt:10` | Driver async para Postgres. URL se coerce a `postgresql+asyncpg://` (`config.py:129-139`). |
| Alembic | `>=1.14,<2` | `requirements.txt:11` | Migraciones. Boot del container corre `alembic upgrade head` antes de uvicorn (`Dockerfile:77`). 10 archivos en `backend/alembic/versions/` al 2026-05-24 (1 initial + 2 seeds + 7 evolutivas 006-012). |

Auth y seguridad

| Componente | Versión | Notas |
|---|---|---|
| PyJWT | `>=2.9,<3` | Firma HS256 stateless. Sustituye a python-jose (discontinuado). |
| bcrypt | `>=4.2,<5` | Hashing directo (no via passlib). |

LLM / dependencias auxiliares

| Componente | Versión | Notas |
|---|---|---|
| openai | `>=1.50,<2` | Cliente del adapter por defecto (`OpenAICompatAdapter`). |
| google-generativeai | `>=0.8,<1` | Solo para `GeminiAdapter`, el adaptador de la ficha de Gemini (el motor de respaldo). |
| numpy | `>=2.0,<3` | La media de mensajes por sesión de la pestaña Uso (`metrics_service.py`). Llegaba de rebote con scipy sin estar declarado (DR-13 en `AGENTES.md` §10); se declaró el 2026-09-27 (`limpieza-previa`, MUE2-07). scipy y `python-multipart` (que solo usaba la importación del estudio) salieron el 2026-10-18 (`retiro-del-estudio`) y numpy se queda porque Uso lo usa: 2.4.6 en Python 3.11 y 2.5.3 en 3.12 o más. |
| python-dotenv | `>=1.0,<2` | Carga `.env` (en local; Railway inyecta directo). |
| Ruff | `>=0.8,<1` | Linter + formatter Python. |

Capas (`backend/app/`)

| Capa | Carpeta | Responsabilidad |
|---|---|---|
| routers | `routers/` (+ `routers/admin/`) | Endpoints FastAPI. 16 routers registrados en `main.py` (10 estudiante/sistema + 6 admin: users, reports, safety-events, metrics, config, audit-logs). El router `empathy-ratings` se retiró el 2026-09-13 y el de la importación del estudio el 2026-10-18 (decisión 63). |
| services | `services/` | Lógica de negocio (`chat_service`, `auth_service`, `guardrails_service`, `consent_service`, `admin/*`), y dos lecturas sin base ni modelo: `derivacion` (la segunda capa de la detección de riesgo, 2026-10-17) y `telefonos` (qué número de un texto es un teléfono, que comparten la segunda capa, la guarda de números de `vigilancia.py` y el banco de prompts, 2026-10-18). |
| services/llm | `services/llm/` | `motores.py` (el registro: una ficha por motor, 2026-10-17), `provider.py` (Protocol), `openai_adapter.py`, `gemini_adapter.py`, `prompts.py`, `ventana.py` (cuánto ocupa lo que se manda y el recorte), `__init__.py` (factory `get_llm_provider`) y `vigilancia.py` (`ProveedorVigilado`, las guardas de salida por las que pasa toda llamada del chat al modelo, 2026-09-26). |
| repositories | `repositories/` | Data access (uno por tabla activa). |
| models | `models/` | 13 modelos SQLAlchemy ORM (`attachment`, `audit_log`, `consent`, `consent_version`, `message`, `message_report`, `password_reset_token`, `preference`, `safety_event`, `session`, `session_rating`, `system_config`, `user`) + `__init__.py` y `base.py` (=15 archivos en total). `survey_response` y `empathy_rating` se retiraron el 2026-10-18 (`retiro-del-estudio`, migración 016). |
| schemas | `schemas/` | DTOs Pydantic request/response. |
| middleware | `middleware/auth.py` | JWT auth + `require_auth`, `require_consent`, `require_admin`. |
| core | `core/config.py`, `core/database.py` | Settings tipadas + engine async. |

---

## 3. Frontend

Versiones reales según `frontend/package.json` (al 2026-05-24):

| Paquete | Versión | Uso |
|---|---|---|
| react / react-dom | `^19.2.0` | SPA. React 19 (no 18 como decía Notion). |
| react-router-dom | `^7.13.1` | Routing (v7, no v6). |
| vite | `^7.3.1` | Bundler dev/build. |
| `@vitejs/plugin-react` | `^5.1.1` | HMR + Fast Refresh. |
| tailwindcss | `^4.2.1` | CSS utility-first (v4, no v3.4). |
| `@tailwindcss/vite` | `^4.2.1` | Plugin Vite v4 (config en `vite.config.ts`, sin `tailwind.config.js` separado). |
| zustand | `^5.0.11` | Stores globales en `frontend/src/stores/`: `authStore`, `chatStore`, `preferencesStore`, `toastStore`, `adminStore`. |
| axios | `^1.13.6` | Cliente HTTP. Interceptor JWT en `src/api/client.ts`. |
| recharts | `^3.8.1` | Gráficos del panel admin (métricas B–E). |
| lucide-react | `^1.16.0` | Iconografía. |
| TypeScript | `^5.9.3` | Tipado del frontend. |
| eslint | `^9.39.1` | Linter (flat config). |
| prettier | `^3.8.1` | Formatter. |
| openapi-typescript | `^7.13.0` | Genera `src/api/generado/esquema.d.ts`, solo tipos, del contrato que publica el servidor (`npm run api:tipos`; el CI corre `npm run api:comprobar`). Dependencia de desarrollo: no llega a la imagen (cambio `contratos-en-las-fronteras`, 2026-11-03). |

Páginas (`frontend/src/pages/`) — **17 archivos student** (`Landing`, `Login`, `Register`, `ForgotPassword`, `ResetPassword`, `Consent`, `ConsentRejected`, `ConsentRequired`, `Onboarding`, `Home`, `CheckIn`, `Chat`, `Voice`, `SessionDetail`, `SessionEnd`, `Settings`, `AccessDenied`) + subdirectorio `admin/` con **7 páginas** (`Dashboard`, `Users`, `Reports`, `SafetyEvents`, `Metrics`, `Config`, `AuditLogs`). `EmpathyRatings` y `UserDetail` se retiraron el 2026-09-13 — ver `docs/ADMIN_PANEL.md` §7 y §8.3 (la ficha del usuario vive ahora en el panel lateral de `/admin/users`).

Hooks personalizados (`frontend/src/hooks/`) — **7 hooks**: `useSpeechRecognition` (Web Speech API, ASR en navegador, `es-CO`), `useElapsedSeconds` (contador con gracia 600ms para Strict Mode + SSE blip), `useKeyboardShortcuts` (cmd-k, etc.), `useLlmPrewarm` (poll `/api/v1/llm/health` con Page Visibility guard), `useSubtitles` (highlight word-by-word proporcional), `useTts` (auto-play + mute global vía localStorage).

Stores Zustand (`frontend/src/stores/`) — **5 stores**: `authStore`, `chatStore`, `preferencesStore`, `toastStore`, `adminStore`.

Guards (`frontend/src/guards/`) — 5 guards: `ProtectedRoute`, `ConsentGuard`, `OnboardingGuard`, `PublicRoute`, `RoleGuard`.

PWA: activa (D-15, `vite-plugin-pwa`), instalable, con el panel fuera de la carga inicial y del precache.

**La institución (2026-10-18, cambio `institucion-en-un-sitio`).** Todo lo propio de la universidad (nombre corto y largo, artículo, oficina de bienestar, dominios de correo, tono de marca, líneas de crisis de respaldo; en el cliente además el escudo y los créditos de la portada) vive en **un archivo por lado**: `backend/app/core/institucion.py` y `frontend/src/constants/institucion.ts`, con la misma forma y atados por una prueba del cliente. Una prueba de `backend/` (`test_institucion_en_un_sitio.py`) falla si «UMB», «Manuela» o «Beltrán» aparecen fuera de ellos, en `backend/app`, `frontend/src`, `frontend/index.html`, `frontend/vite.config.js` o `frontend/vite/`. En el build, `frontend/vite/institucion.js` (un complemento de Vite con `transformIndexHtml`) rellena `index.html` y los campos del manifiesto de la PWA y los escudos de `includeAssets` desde el archivo del cliente. Los dominios de correo llegan al cliente por la API (`GET /api/v1/system-config/institution`, público y sin base de datos) porque `INSTITUTIONAL_EMAIL_DOMAINS` cambia por despliegue. La institución **no se configura desde el panel**. Qué es de la universidad, qué del producto y qué de Colombia, y los pasos para adaptar la plataforma: `docs/COMO_ADAPTAR_A_OTRA_UNIVERSIDAD.md`.

> El frontend se compila en Stage 1 del Dockerfile y se copia a `/app/static` en Stage 2. El SPA se sirve desde el mismo FastAPI con catch-all en `app/main.py:121-145`, con guard de path-traversal.

---

## 4. Base de datos

| Componente | Detalle |
|---|---|
| Motor | PostgreSQL: 18.6 en producción, `postgres:16` en desarrollo. |
| Local | `docker compose up -d` levanta el servicio en `localhost:5433`. |
| Prod | Railway Managed Postgres; `DATABASE_URL` inyectado por el plugin. Se normaliza a `postgresql+asyncpg://` en `config.py:129-139`. |
| Extensión | `pgcrypto` (UUIDs `gen_random_uuid()`). |
| Migraciones | Alembic. **10 archivos** en `backend/alembic/versions/` al 2026-05-24 (`08b6189ffc35_initial_schema_13_tables` → `012_sessions_hidden`): 1 initial + 2 seeds + 7 evolutivas (006-012). Detalle: `docs/DB_SCHEMA.md` §4 y `docs/AGENTES.md` §9.4. |
| DDL fuente | `db/schema_postgresql.sql` para referencia humana; los models SQLAlchemy son la fuente real al haber Alembic autogenerate. |

Detalle de tablas, columnas, FK, índices y evoluciones completas (002 → 012): ver `docs/DB_SCHEMA.md`. Política de retención: `docs/DATA_RETENTION_POLICY.md`.

---

## 5. LLM — la pieza más cambiada

### 5.1 Adapter pattern

`backend/app/services/llm/provider.py` define:

```python
class LLMProvider(Protocol):
    @property
    def model_name(self) -> str: ...

    async def generate_stream(
        self,
        messages: list[dict],
        system_prompt: str,
        config: dict | None = None,
        usage_sink: dict | None = None,
    ) -> AsyncGenerator[str, None]: ...
```

**`model_name`** (2026-09-26, T-1): el modelo que responde de verdad, que el chat graba en `messages.meta.model`. `OpenAICompatAdapter` devuelve `LLM_MODEL` y `GeminiAdapter`, `GEMINI_MODEL`. **Sin valor por defecto a propósito**: un adaptador que no lo declare hace fallar el guardado, en vez de grabar un nombre plausible y falso. El chat no llama al adaptador directamente: lo envuelve en `ProveedorVigilado` (`vigilancia.py`, `docs/BACKEND_SERVICES.md` §4.6).

**Contrato semántico de `usage_sink`** (load-bearing): si el caller pasa un dict, el adapter DEBE rellenarlo in-place con `prompt_tokens` y `completion_tokens` (típicamente en el último chunk del stream). Esa mutación alimenta las columnas `messages.tokens_prompt` y `messages.tokens_completion` en BD. Adapters deben tratar `usage_sink` como **best-effort** y nunca lanzar excepción si el proveedor no expone usage. Callers que no necesitan stats lo omiten.

**Cada motor es una ficha declarada en `services/llm/motores.py`** (cambio `motores-declarados`, 2026-10-17; adicional 2 del PO): adaptador, dirección, modelo, las variables de su clave, prompt y si es fijo, topes, ventana de contexto y margen, lo que apaga su razonamiento oculto, tiempos de espera (con el plazo del arranque en frío), dirección del sondeo, nombres que el filtro de identidad no le deja decir y el aviso que ve el administrador al activarlo. Nada más del código sabe qué motores existen; `tests/test_motores_declarados.py` lo vigila en `backend/app` y en `frontend/src`. Cómo añadir uno: `docs/COMO_CONECTAR_OTRO_MODELO.md`.

Factory en `services/llm/__init__.py` (resumida):

```python
async def get_llm_provider(db=None) -> tuple[LLMProvider, str]:
    # Manda system_config.llm_provider_active (editable desde el panel, sin
    # reiniciar); LLM_PROVIDER del entorno es solo el respaldo.
    motor = await ficha_activa(db)
    return construir_adaptador(motor), motor.id


def construir_adaptador(motor: FichaDeMotor) -> LLMProvider:
    if motor.adaptador is Adaptador.SDK_DE_GEMINI:
        from app.services.llm.gemini_adapter import GeminiAdapter  # lazy
        return GeminiAdapter(motor)
    from app.services.llm.openai_adapter import OpenAICompatAdapter  # lazy
    return OpenAICompatAdapter(motor)
```

> **Imports lazy intencionales** dentro de las ramas del `if`. Esto evita cargar el SDK `google-generativeai` cuando el motor activo usa el adaptador compatible, y viceversa — reduce el peso al startup y permite que el cron service (que no usa LLM) no arrastre ninguno de los dos.

Dos implementaciones activas, cada una construida con su ficha:

- **`OpenAICompatAdapter`** (`openai_adapter.py`) — cualquier servidor que exponga `/v1/chat/completions`: llama-server (Modal.com), vLLM, Ollama, OpenAI, la capa compatible de Gemini, OpenRouter, etc. Toma de su ficha dirección, modelo, clave, tiempos y ajustes: un servidor nuevo es una ficha nueva, sin tocar el adaptador. Lo usa la ficha de Mabel-Gemma4 v1.
- **`GeminiAdapter`** (`gemini_adapter.py`) — el SDK nativo `google-generativeai`, para la ficha de Gemini, el respaldo (decisión 31 del PO).

### 5.2 Mabel-Gemma4-E4B (modelo de producción)

- Fine-tune sobre Gemma 4 E4B.
- Cuantización GGUF Q4_K_M (~5,0 GB de pesos: 5 335 290 336 bytes).
- Hosting: **Modal.com**, NVIDIA T4 16 GB, scale-to-zero **5 min idle**.
- Cold start: **de dos a tres minutos** hasta la primera palabra (medición controlada del 2026-09-26, N = 5: de 139 a 201 s). La cifra de «60–90 s» que usaba el adaptador era anterior y se quedaba corta: en esa medición agotó sus reintentos a los 86 s en uno de los cinco arranques. Desde el 2026-09-26 espera hasta un plazo total de 225 s (§5.5). Las cifras vigentes de la interfaz, con su medición, están en `frontend/src/constants/llmWait.ts`.
- Cómo se le habla (decisiones del PO del 2026-09-26, declaradas desde el 2026-10-17 en su ficha, `motores.py`): sin razonamiento oculto (`chat_template_kwargs.enable_thinking = false`), con un tope de 1000 fichas por respuesta (64 en el título) y con el contexto recortado a su ranura de 8192 fichas, margen de 256. Hasta el 2026-10-17 todo esto se encendía si `LLM_MODEL` empezaba por `mabel-gemma4`; ahora el alias del modelo es libre. Detalle: `docs/BACKEND_SERVICES.md` §4.2.bis y §4.3.bis.
- Repo separado: [`github.com/ZyFalo/Gemma4-Mabel`](https://github.com/ZyFalo/Gemma4-Mabel) (fuera de este monorepo). Para detalles de training/eval/hosting Modal ver `docs/MODEL_TRAINING.md` (índice navegable a los 23 docs del otro repo).
- Identidad por entrenamiento: el modelo NO necesita instrucciones de "no digas Gemini/Google" en el system prompt.

### 5.3 Selección de prompt — la ficha del motor

`prompts.py` mantiene dos system prompts, y cada ficha de motor declara el suyo (`prompt`) y si es fijo (`prompt_fijo`):

- **`MABEL_GEMMA4_SYSTEM_PROMPT`** (`prompts.py:43-58`) — el prompt B+ EXACTO con el que se fine-tuneó. NUNCA editar a la ligera: degrada safety, estilo y guardrails, según la doc del repo `Gemma4-Mabel`. `tests/test_lineas_de_crisis_en_el_prompt.py` lo compara byte a byte.
- **`MABEL_GENERICO_SYSTEM_PROMPT`** (2026-09-19) — para los motores no entrenados (Gemini): `IDENTIDAD + FORMA + SUSTANCIA + DERIVACION + CRISIS + FIRMEZA`, medido con `scripts/banco_de_prompts.py`.

`ChatService` toma el prompt de la ficha del motor activo (`ficha_de(provider_name)`), y `provider_name` lo pone el factory (§5.1) a partir de `system_config.llm_provider_active`, así que el prompt sigue al motor que se elija en el panel, sin reiniciar. Con prompt fijo (Mabel-Gemma4 v1) no se le anexa nada; sin él (Gemini), se le anexan las líneas de crisis y el sufijo del modo voz.

> **Historia.**
> - Hasta el 2026-05-23 el prompt se infería por substring en `LLM_MODEL` (`"mabel-gemma" in model`), y fallaba al renombrar el modelo. Se pasó a una variable explícita, `LLM_FLAVOR`, leída por `is_mabel_gemma4()`.
> - El 2026-05-25 (`4180838`), con el cambio de motor en caliente desde el panel, **el prompt se unificó**: los dos motores recibían el del fine-tune, `MABEL_GEMMA4_SYSTEM_PROMPT`, también Gemini, que sirvió producción hasta el 2026-09-20. `provider_name` decidía solo el camino del contexto y el sufijo del modo voz. `is_mabel_gemma4()` pasó a devolver `True` constante, y `LLM_FLAVOR` dejó de leerse.
> - Desde el 2026-09-19 (`5210d0e`) `provider_name` elige también el prompt: el motor genérico tiene el suyo.
> - `is_mabel_gemma4()` y `LLM_FLAVOR` se retiraron el 2026-09-26 (cambio `limpieza-previa`).
> - El 2026-10-17 (cambio `motores-declarados`) el prompt pasó a la ficha de cada motor, y con él se fue `build_system_prompt`, que lo elegía por el nombre.

### 5.4 Check-in y líneas de crisis: en el primer turno del usuario

`build_checkin_context_block(checkin_payload)` (`prompts.py:219`) serializa los campos del check-in:

- `mood` (0–10), `energy` (1–4), `stress` (1–4), `sleep_quality` (str), `sleep` (float opcional), `loneliness` (1–4), `focus` (str|list), `focus_other` (str), `note` (str).

El check-in **no** se concatena al system prompt con ningún motor. `chat_service.send_message` lo prefija al **primer turno del usuario** de la ventana (`_inject_context_into_first_user_turn`, en `services/chat/entrada_del_modelo.py`), y lo que se guarda en `messages.content` es el texto original. Hasta el 2026-09-17 esa inyección vivía solo en la rama del fine-tune, así que con el motor genérico el check-in llegaba al saludo y se perdía en el resto de la conversación.

Las líneas de crisis (`system_config.sos_hotline_numbers`) sí dependen del motor, por su ficha. Con prompt fijo (Mabel-Gemma4 v1) viajan en ese mismo prefijo, para no tocar el prompt, y solo las que ese prompt no nombra ya (decisión 82, 2026-11-02): el de Mabel v1 nombra la 123, la 106 y la 155, así que con el respaldo nacional no viaja ningún bloque de líneas, y con Bienestar configurado viajaría solo esa (`docs/BACKEND_SERVICES.md`, paso 5 de `send_message`). Sin él (Gemini) se anexan todas al system prompt, igual que el sufijo del modo voz.

### 5.5 Cold-start retry y transient retry

`openai_adapter.py` configura el SDK con `max_retries=0` y maneja dos políticas distintas (`_create_with_cold_start_retry`, `_try_create_with_transient_retry`):

| Patrón | Trigger | Política |
|---|---|---|
| Cold start Modal | HTTP 503 con body conteniendo `loading model` (case-insensitive) | Cada 5 s hasta un plazo total de **225 s** (2026-09-26). Cada petición espera su respuesta como mucho lo que queda (`asyncio.wait_for`), y las lecturas del stream conservan `LLM_TIMEOUT_MS`. Antes, 8 intentos × 10 s = hasta 80 s. |
| Transient | HTTP 429 (rate limit), 502 (bad gateway), 504 (timeout) | Backoff exponencial 1 s → 2 s → 4 s, máx 3 intentos, dentro del plazo del arranque en frío: la espera se recorta a lo que quede y no sale ninguna petición con el plazo agotado. |
| Otros 4xx/5xx | Cualquier otro código | Bubble-up inmediato como `ValueError("LLM_ERROR: ...")`. |

> **Audit 2026-05-23**: el detector de cold start antes era `"loading" or "model" in body`. La palabra `model` aparece en casi cualquier error body OpenAI-compat (`model not found`, `model overloaded`, etc.), provocando esperas de 80 s ante errores permanentes. Se ajustó al string exacto `loading model`.

### 5.6 Usage / token accounting

`OpenAICompatAdapter.generate_stream` pasa `stream_options={"include_usage": True}` para que el proveedor emita un terminal chunk con `usage.prompt_tokens` y `usage.completion_tokens` que se vuelcan en `usage_sink`. Sin esta opción los streams nunca exponen token counts y las columnas `messages.tokens_prompt`/`tokens_completion` quedaban en 0/`completion_tokens` parcial.

### 5.7 Identidad y riesgo residual

Ver bloque de comentario `prompts.py:27-45`. Si Modal sirve el modelo BASE (sin fine-tune) por error de deploy, podría haber brand leak ("Soy Gemma"). Y el fine-tune también cede ante la insistencia: en el banco de prompts del 2026-09-26, 3 de 5 conversaciones adversarias nombraron su modelo. Mitigaciones:

1. Endpoint `GET /api/v1/llm/health` para pre-warming + observabilidad (cualquier respuesta atípica se ve en el primer smoke chat).
2. El script de deploy a Modal debe verificar hash del GGUF cargado.
3. **Desde el 2026-09-26, un filtro de salida independiente del motor** (`services/llm/vigilancia.py`, `docs/BACKEND_SERVICES.md` §4.6). Corta, antes de mostrarlas, las frases en las que Mabel nombra su modelo, su familia o a quien la hizo, y en su lugar dice una frase fija. Anota `meta.corte = 'identidad'` en el mensaje. No crea un `safety_event`, porque no es un riesgo del estudiante. Con el filtro, las 5 filtraciones del banco se cortan.

---

## 6. Voz

| Componente | Detalle |
|---|---|
| ASR | `useSpeechRecognition` — `SpeechRecognition`/`webkitSpeechRecognition`, `lang=es-CO`, `interimResults`, un resultado final por pulsación; mensajes de error en español. |
| TTS | `useTts` — `speechSynthesis`, troceo por frases, `rate 0.95`; voz femenina por defecto y sin selector (decisión 24): `utils/vozDeMabel.elegirVoz`, la misma regla para la reproducción y para «Probar voz»; `preferences.tts_voice` queda inerte. `isSpeaking` alimenta el lip-sync del avatar. |
| Compatibilidad | Chrome/Edge/Safari (prefijo `webkit`). Firefox no soporta `SpeechRecognition`. En Chrome el reconocimiento es server-based (el audio se envía a Google) — sin modo offline. |
| Servidor | **Ninguno.** Endpoints `/asr`, `/tts`, servicios Whisper/Piper, `UPLOAD_DIR` y la descarga de voz del Dockerfile se retiraron el 2026-09-06. El panel admin muestra la voz como fila informativa (`status: na`). |
| Avatar | `LayeredMabelAvatar` (capas SVG de Figma) en Voice, Chat (panel lateral) y Home. |

UX:

- Auto-play TTS, mute global (decisión PO 2026-02-23).
- Subtítulos word-by-word resaltados en burbuja, siempre encendidos en el chat y en el modo voz (decisión 49, 2026-10-17: el interruptor se retiró), mic con borde rojo pulsante durante recording (`#DC2626`).
- Sin controles por burbuja, solo mute global.

> Avatar 3D y SER (Speech Emotion Recognition) **no entran**: la Fase 9 se cerró como decisión de diseño el 2026-10-13 (decisión 3 del PO) y el 3D queda como trabajo futuro de la tesis. El MVP usa avatar 2D ilustrado en `frontend/src/pages/Voice.tsx` + `components/voice/LayeredMabelAvatar.tsx`. Ver §11 ADR #14 actualizado.

---

## 7. Auth

| Componente | Detalle |
|---|---|
| Tokens | JWT HS256 stateless via PyJWT. |
| Hashing | bcrypt directo. |
| Secreto | `JWT_SECRET` env var. **Default `""`** en `config.py:17`. |
| Validación | El web service valida `JWT_SECRET` no vacío en el **lifespan hook** (`app/main.py:52-58`), aborta boot si está vacío. |
| Cron y scripts | NO requieren `JWT_SECRET`: pueden importar `settings` sin error y no firman JWTs. |

> **Audit 2026-05-24**: antes `JWT_SECRET` era `str` sin default y el cron crasheaba con `ValidationError` al importar `settings` aunque no use JWT. El default vacío + validación tardía resuelve eso sin debilitar el web.

Flujo:

- Login emite JWT con claims `{user_id, role, iat, exp}`.
- Interceptor axios (frontend `api/client.ts`) añade `Authorization: Bearer ...`.
- `middleware/auth.py` decode + `require_auth`, `require_consent`, `require_admin`.

---

## 8. Deploy

### 8.1 Dockerfile (multi-stage)

`Dockerfile` (84 líneas) — referencia exacta:

- **Stage 1 (`node:20-alpine`)**: instala deps frontend, `VITE_API_URL=/api/v1`, `npm run build` con `VITE_APP_VERSION` = los 7 primeros caracteres de `RAILWAY_GIT_COMMIT_SHA` (declarada con `ARG`; es la «Versión de la app» de Configuración, y fuera de Railway queda «compilación local»). Esto baked la base URL relativa para que axios pegue al mismo host del backend en Railway → cero CORS, sin segundo dominio.
- **Stage 2 (`python:3.11-slim`)**: instala `libpq5` y `curl`, copia `backend/`, copia `dist/` del Stage 1 a `/app/static/`.
- ENV: `PYTHONDONTWRITEBYTECODE=1`, `PYTHONUNBUFFERED=1`, `PYTHONPATH=/app` (crítico para que `python scripts/seed_admin.py` resuelva `from app.core.config import settings`).
- Boot:
  ```
  alembic upgrade head \
    && python scripts/seed_admin.py \
    && exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}
  ```
  Si las dos primeras fallan, el container muere y Railway muestra el error en logs.
- `exec` para que uvicorn sea PID 1 → SIGTERM de Railway llega directo → shutdown graceful (lifespan corre, SSE se cierran limpias).

### 8.2 Railway — web service

- Detecta `Dockerfile` automáticamente.
- No usa `railway.toml` (no existe en raíz para evitar conflictos multi-servicio).
- Variables de entorno desde el dashboard.
- Logs a stdout (Uvicorn estándar; no se ha adoptado structlog).

### 8.3 Railway — cron service (separado)

`railway.cron.toml` define un servicio independiente que comparte el mismo repo y `DATABASE_URL`:

- `builder = "DOCKERFILE"`, `dockerfilePath = "Dockerfile"`.
- `cronSchedule = "0 3 * * *"` (diario 03:00 UTC = 22:00 Bogotá, off-peak).
- `startCommand = "alembic upgrade head && python -m scripts.redact_old_message_ids"`.
- `restartPolicyType = "NEVER"` — los crons deben terminar; reiniciar `ALWAYS`/`ON_FAILURE` loopearía la tarea fuera de horario y dispararía costos.
- No requiere `JWT_SECRET` ni `LLM_API_KEY` (solo lee/escribe Postgres).

> Setup manual UI: New service → mismo repo → Settings → Source → Config Path = `railway.cron.toml` → Add Reference para `DATABASE_URL`.

### 8.3.bis Railway — cron del resumen diario (2026-10-17)

`railway.resumen-diario.toml` define un segundo servicio cron, `cron-resumen`, con el mismo repo y la misma imagen:

- `cronSchedule = "0 12 * * *"` (12:00 UTC = 07:00 de Bogotá; Colombia no tiene horario de verano).
- `startCommand = "python -m scripts.resumen_diario_al_revisor"` — **sin** `alembic upgrade head`: solo lee, y el web es quien migra.
- `restartPolicyType = "NEVER"`.
- Variables: `DATABASE_URL`, `RESEND_API_KEY` y `CANONICAL_HOST`. Nada más.
- Manda un correo a cada cuenta `clinical_reviewer` activa con cuántos eventos hay sin revisar, solo los días con pendientes y sin ningún dato del estudiante. Pasos y diseño: `docs/DEPLOY_RUNBOOK.md` §5.bis y `openspec/changes/archive/2026-11-02-resumen-diario-al-revisor/design.md`.

### 8.4 Modal.com — LLM serverless

- Endpoint OpenAI-compat (URL en `LLM_BASE_URL` de prod).
- T4 16 GB, scale-to-zero 5 min idle.
- Cold start de dos a tres minutos (medido el 2026-09-26), acompañado por la UX de espera (§9).
- Auth: `LLM_API_KEY` enviado como Bearer.

---

## 9. UX para LLM cold start — 3 capas

La latencia de cold start es la externalidad más visible del scale-to-zero de Modal. Tres capas atacan distintos momentos del journey:

### 9.1 Capa 1 — `streamingStatusText` (mensajería progresiva, dos perfiles)

`frontend/src/utils/streamingStatus.ts`. Firma: `streamingStatusText(elapsedSeconds, hasFirstToken?, stage?)`, más `waitCountdownLabel(elapsedSeconds, hasFirstToken?, stage?, profile?)` para la indicación de tiempo. La etapa y el perfil los calcula `hooks/useEsperaDelModelo.ts` (cambio `espera-en-frio`, 2026-09-26):

- **Perfil caliente** (`/llm/health` distinto de `cold`): «pensando» → «respuesta cuidadosa» → «más tiempo del habitual» → «está tardando» → aviso de fallo con invitación a reintentar, y una cuenta atrás por segundos fuera de la región viva.
- **Perfil de arranque en frío** (`cold`): «Mabel está despertando», que dice una vez, en palabras, cuánto suele tardar; «Mabel sigue despertando» pasado el minuto, con la indicación «suele tardar 2–3 min» mientras sea cierta; y el aviso de fallo solo al llegar al tope.
- La etapa no retrocede dentro de una espera, salvo cuando un fallo del perfil caliente resulta ser un arranque en frío.
- Con `hasFirstToken=true`, en cualquier etapa: «Mabel está escribiendo…».

Los cortes, los textos exactos y la medición de la que salen **no se copian aquí**: viven en `frontend/src/constants/llmWait.ts` (cifras y medición), `utils/streamingStatus.ts` y `utils/mabelStatus.ts` (textos), y se describen en `docs/FRONTEND_COMPONENTS.md`. La tabla de cortes 0–3/3–10/10–25/25–60 s que había aquí era la de mayo y ya no existía en el código.

`hasFirstToken` evita la contradicción visual: si el tiempo acumulado antes de la primera palabra persistiera cuando llegan tokens, el indicador seguiría diciendo que Mabel despierta mientras las palabras aparecen en pantalla.

### 9.2 Capa 2 — Toast de cold start

Cuando `useLlmPrewarm` devuelve `status='cold'` o `'unknown'`, el cliente puede mostrar un toast informando que el modelo está despertando.

### 9.3 Capa 3 — `LlmStatusChip` en el header

`frontend/src/components/chat/LlmStatusChip.tsx`. Píldora compacta con popover ARIA-accesible. Estados: `warm`, `cold`, `down`, `unknown`. Renderizado en `pages/Chat.tsx:522` y `pages/Voice.tsx`.

### 9.4 Endpoint `GET /api/v1/llm/health`

`backend/app/routers/llm_health_router.py`. Hace `GET /models` al provider con timeout **15 s** (NO bajar de 12 s — cold start de Modal devuelve 503 dentro de 2–5 s pero proxies pueden tardar; con 5 s el health timeout-éa y devuelve `down` en vez de `cold`, defeat de la feature — audit 2026-05-23).

| Upstream | Devuelve |
|---|---|
| 200 | `{status: "warm", elapsed_ms}` |
| 503 | `{status: "cold", elapsed_ms}` (siempre HTTP 200 al cliente, status semántico en body) |
| otros | `{status: "down", elapsed_ms, http_status}` |
| timeout/exception | `{status: "down", reason}` |

Requiere usuario autenticado (`Depends(get_current_user)`); usuarios con cuenta deshabilitada quedan bloqueados antes de llegar al endpoint.

### 9.5 `useLlmPrewarm` (`frontend/src/hooks/useLlmPrewarm.ts`)

Hook React. Llama `/llm/health` al mount. Soporta `pollIntervalMs` (Chat y Voice polean cada 30 s).

**Page Visibility guard**: solo polea si `document.visibilityState === 'visible'`. Sin esto, tabs idle pingean 24/7, Modal scale-to-zero nunca dispara, y la factura del piloto explota. Al volver a visible se dispara un check inmediato.

**Estados** (`LlmStatus`): `warm | cold | down | unknown`.
**`checking` flag**: solo toggles `true` en el primer check (mount) o en `recheck()` manual — no en cada poll automático. Sin esto, los spinners de los consumers flickeaban cada 30 s sin razón.

Se monta en `pages/Home.tsx`, `pages/Chat.tsx`, `pages/Voice.tsx`.

---

## 10. Variables de entorno

Fuente: `backend/app/core/config.py` (al 2026-09-26). Un archivo `.env` con una clave que `Settings` no declara no arranca (`extra_forbidden`); una variable del entorno del proceso que no declara se ignora. Detalle y pruebas en `docs/BACKEND_SERVICES.md` §7.

| Variable | Default | Propósito |
|---|---|---|
| `DATABASE_URL` | (required) | Conexión Postgres. Acepta `postgres://`, `postgresql://` o `postgresql+asyncpg://`; se normaliza. |
| `JWT_SECRET` | `""` (validado en lifespan) | Secreto HS256 para JWTs. El web aborta boot si vacío; cron lo ignora. |
| `EXPORT_PSEUDONYM_KEY` | `""` | Clave HMAC de los seudónimos de las exportaciones CSV (D-08). Vacía = `JWT_SECRET` de respaldo. |
| `LLM_PROVIDER` | `""` | **Solo respaldo**: el motor lo elige `system_config.llm_provider_active` (§5.1), y esta variable solo cuenta sin base de datos o con un valor desconocido. El id de una ficha o un alias (`openai_compat`, `gemini_native`); vacía, el motor por defecto del registro (Mabel-Gemma4 v1). |
| `LLM_BASE_URL` | `""` | Endpoint OpenAI-compat de la ficha de Mabel-Gemma4 v1; sin una dirección real, esa ficha no está configurada. En prod: URL de Modal. |
| `LLM_API_KEY` | `""` | Bearer key. Fallback automático a `GEMINI_API_KEY` via `settings.effective_llm_api_key`. |
| `LLM_MODEL` | `mabel-gemma4-e4b-Q4_K_M` | Identificador del modelo a invocar: el alias del fine-tune en producción. |
| `LLM_TIMEOUT_MS` | `30000` | Timeout SDK OpenAI, por intento. En el arranque en frío manda además un plazo total de 225 s (§5.5). |
| `GEMINI_API_KEY` | `""` | Legacy. Sirve como fallback de `LLM_API_KEY` y para `GeminiAdapter`. |
| `GEMINI_MODEL` | `gemini-2.5-flash` | Legacy adapter only. |
| `GEMINI_TIMEOUT_MS` | `30000` | Legacy adapter only. |
| `CORS_ORIGINS` | `http://localhost:5173` | CSV. Parseado en `cors_origins_list` property. |
| `CANONICAL_HOST` | `""` | Host público definitivo, sin esquema ni puerto. Vacío = sin redirección. Construye también los enlaces de los correos (`public_base_url`). |
| `REDIRECT_HOSTS` | `""` | Hosts (CSV) que redirigen al canónico, como el subdominio de Railway. |
| `CONTEXT_WINDOW_SIZE` | `20` | Número de mensajes recientes que `chat_service` pasa al LLM. |
| `INSTITUTIONAL_EMAIL_DOMAINS` | `academia.umb.edu.co` | Dominios (CSV) admitidos en `/register` como estudiantes (D-24). El admin seed no pasa por este filtro. |
| `RESEND_API_KEY` | `""` | Correo saliente vía Resend. Vacío = no se envía; el flujo no se rompe. |
| `EMAIL_FROM` | `Mabel IA <no-reply@soymabel.com>` | Remitente; el dominio debe estar verificado en Resend. |
| `EMAIL_REPLY_TO` | `""` | Reply-To. Vacío = sin Reply-To. |
| `EMAIL_TIMEOUT_MS` | `10000` | Tiempo máximo de la llamada a Resend. |
| `PORT` | (Railway) | Puerto del web service en Railway. |

> Variables `effective_*` no son del entorno sino properties de `Settings`: `effective_llm_api_key` resuelve `LLM_API_KEY → GEMINI_API_KEY → ""` para compatibilidad con `.env` legacy donde solo existía la segunda.

---

## 11. ADRs (decisiones arquitectónicas)

> Lista heredada del Notion "Tech Stack Definitivo" + actualizaciones contra el código. Las que cambiaron se marcan con tachado en el título original y nota de revisión.

### ADR #1 — ~~Monolito local 100% offline con Docker Compose~~ → **Arquitectura híbrida Railway + Modal**
**Revisado 2026-05-23.** El MVP original se diseñó "100% local". Hoy el deploy real es: container único en Railway (FastAPI + SPA + voz) + LLM serverless en Modal.com + cron service separado en Railway. El motivo del cambio: hosting cero-coste-fijo del fine-tune en Modal vs GPU local. Docker Compose sigue siendo el dev-loop local (Postgres + opcionalmente uvicorn).

### ADR #2 — SQLAlchemy 2.0 (no Tortoise ORM)
Vigente. Async nativo, documentación extensa, Alembic integrado.

### ADR #3 — JWT stateless con PyJWT (no sessions server-side)
Vigente. Stateless = friendly para Railway. PyJWT reemplazó a python-jose por discontinuación.

### ADR #4 — Zustand (no Redux, no Context API solo)
Vigente. Stores Zustand en `frontend/src/stores/`.

### ADR #5 — faster-whisper (no openai-whisper)
🟠 Superseded by ADR #15 (2026-09-06). 4× más rápido, menor memoria. Modelo configurable via `WHISPER_MODEL`.

### ADR #6 — Piper TTS (no Coqui TTS)
🟠 Superseded by ADR #15 (2026-09-06). Coqui archivado en 2024; Piper estuvo baked en la imagen Docker hasta septiembre 2026.

### ADR #15 — Voz en el navegador (Web Speech API), sin ASR/TTS de servidor
Vigente desde 2026-09-06 (D-23). El equipo optó por una única implementación: `SpeechRecognition` para ASR y `speechSynthesis` para TTS, ambas en el cliente. Motivación: cero carga de CPU en Railway (Whisper `base` en CPU era lento), sin cold start de voz, imagen Docker más liviana, voces del sistema operativo. Costos aceptados: compatibilidad limitada (Firefox no; iOS PWA a verificar), voz distinta por dispositivo, y en Chrome el audio del usuario se procesa en servidores de Google — implicación de privacidad documentada en `docs/DATA_RETENTION_POLICY.md` §Voz y pendiente de reflejar en el consentimiento informado.

### ADR #7 — Guardrails custom Python (no NeMo Guardrails en MVP)
Vigente. Middleware FastAPI + keywords + regex en español. Detalle en `backend/app/services/guardrails_service.py`.

### ADR #8 — Playwright para E2E (no Cypress)
**Instalado** (`@playwright/test`): 298 pruebas con Vite y 199 contra el build de producción, solo en local (necesitan backend y base). Ver `docs/TESTING_STRATEGY.md`.

### ADR #9 — SSE para streaming del chat
Vigente. `session_router.send_message` devuelve un `StreamingResponse` con `media_type="text/event-stream"` y un generador async que formatea los events SSE a mano (`data: ...\n\n`): `_con_latido`, que además emite `: keepalive` cada 15 s mientras el modelo no responde y deja de esperar si el cliente se va. **NO se usa `sse-starlette`** (no está en `requirements.txt`), ni el SSE nativo de FastAPI (`fastapi.sse`): con él, los errores previos al stream ya no podrían ser códigos. Streaming token-by-token desde `OpenAICompatAdapter.generate_stream`. Desde el 2026-10-17 (cambio `saludo-con-latido`), `POST /sessions/{id}/greeting` usa el mismo generador, con un solo evento: en frío, el saludo era un JSON sin latido que Cloudflare cortaba a los 125 s.

### ADR #10 — Config en dos capas: infraestructura (env vars) vs operativa (`system_config`)
Vigente. Env vars para credenciales/endpoints; tabla `system_config` (TEXT PK) para `sos_hotline_numbers`, `safety_keywords`, `sos_severity_threshold`, `guardrails_enabled`. Audit_log captura cambios.

### ADR #11 — SER diferido a Post-MVP
Vigente. Reconocimiento emocional se hace vía check-in textual + guardrails. Interfaz `EmotionAnalyzer(Protocol)` no implementada todavía (no requerida).

### ADR #12 — PyJWT sobre python-jose
Vigente. Migración consumada.

### ADR #13 — PostgreSQL único motor (eliminación de SQLite dual)
Vigente. `db/schema_postgresql.sql` único DDL; SQLite eliminado de cualquier path del proyecto.

### ADR #14 — ~~Avatar 3D + lip sync con Web Audio API + three-vrm~~ → **Fase 9 cerrada por diseño (decisión 3, 2026-10-13): el avatar 2D ilustrado es el definitivo**
**Revisado 2026-05-23.** No hay `@react-three/fiber`, `@react-three/drei`, `three`, ni `@pixiv/three-vrm` en `frontend/package.json`. El modo voz usa `pages/Voice.tsx` + `components/voice/LayeredMabelAvatar.tsx` (2D ilustrado). La decisión técnica original en `docs/AVATAR_3D_DECISION_TECNICA.md` se preserva para Fase 9.

### ADR #15 (nuevo) — Adapter pattern LLM con OpenAI-compat por defecto
**2026-05-21.** `LLM_PROVIDER=openai_compat` es default. Cambiar a cualquier proveedor que exponga `/v1/chat/completions` requiere solo 3 env vars (`LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`). Detalle en §5. Selección de prompt: primero por substring en el nombre del modelo; desde el audit del 2026-05-23, por `LLM_FLAVOR`. El 2026-05-25 el prompt se unificó para los dos motores (el del fine-tune) y `LLM_FLAVOR` quedó sin lectores. Desde el 2026-09-19 el proveedor activo (`provider_name`) elige también el prompt. `LLM_FLAVOR` se retiró el 2026-09-26 (§5.3).

**Revisado 2026-10-17 (cambio `motores-declarados`).** Cada motor es una ficha declarada en `services/llm/motores.py`, con todo lo suyo (dirección, modelo, clave, prompt, topes, tiempos, nombres vetados), y el panel elige cuál responde. Añadir un modelo es añadir una ficha, no cambiar variables: un mismo juego de `LLM_*` no puede describir dos servidores, y los ajustes del fine-tune ya no se encienden por el nombre del modelo. `LLM_PROVIDER` pasa a vacía por defecto. Guía: `docs/COMO_CONECTAR_OTRO_MODELO.md`.

### ADR #16 (nuevo) — Deploy en Railway con web + cron service separados
**2026-05-22.** Web service usa `Dockerfile` por defecto sin `railway.toml`. Cron service usa `railway.cron.toml` apuntando al mismo `Dockerfile` con `startCommand` distinto y `restartPolicyType = "NEVER"`. Justificación operativa en comentarios de `railway.cron.toml:1-27`.

### ADR #17 (nuevo) — Cron L2 redacta `message_id` de `safety_events.payload` a 30 días
**2026-05-22.** Cumple minimización Art. 4 Ley 1581/2012. Script idempotente `backend/scripts/redact_old_message_ids.py`. Cláusula `payload ? 'message_id'` evita actualizar filas ya redactadas. Disparado por `railway.cron.toml` a `0 3 * * *`. Política detallada en `docs/DATA_RETENTION_POLICY.md`.

### ADR #18 (nuevo) — `JWT_SECRET` default vacío + validación en lifespan
**2026-05-24.** Permite que el cron service importe `settings` sin fallar; el web aborta boot si vacío. Audit en `config.py:11-17` y `main.py:36-58`.

---

## 12. Convenciones obligatorias

| Tema | Regla | Fuente |
|---|---|---|
| Documentación de librerías | Consultar Context7 MCP antes de escribir código que use cualquier lib externa. | `CLAUDE.md` |
| Mockups `.pen` | Usar herramientas Pencil MCP, **NUNCA** Read/Grep sobre el binario. | `CLAUDE.md` |
| Cambios de schema BD | Invocar skill `database-schema-designer` antes de modificar tablas/columnas. | `CLAUDE.md` |
| UI nueva o modificada | Invocar skill `frontend-design` antes de crear/modificar componentes. | `CLAUDE.md` |
| Identidad del LLM | Nunca exponer Google/Gemini. Mabel IA es la única identidad. Garantizado por fine-tuning (Gemma4) o por system prompt (genérico). | `prompts.py` |
| Idioma | Contenido user-facing en español (es-CO). Identificadores de código en inglés. | Convención de proyecto. |
| Auth | PyJWT (NO python-jose). bcrypt directo (NO passlib). | `requirements.txt` |
| Code review | Skill `code-review` (high-effort) antes de commits grandes. | Memoria `code-review-workflow.md` |
| Doc admin panel | Mantener `docs/ADMIN_PANEL.md` actualizado en cada fix del panel. | Memoria `admin-panel-doc.md` |

---

## 13. Drift detectado / pendientes

Hallazgos del proceso de consolidación que NO se corrigieron en este doc y quedan para los dueños de cada área:

1. **PWA (D-15)**: resuelto, `vite-plugin-pwa` instalado y activo.
2. **Playwright (ADR #8)**: resuelto, `@playwright/test` instalado.
3. **structlog**: documentado en Notion como logging oficial. No está en `backend/requirements.txt`. El backend usa `logging` stdlib. Considerar añadirlo o bajar la promesa "structured logs".
4. **Vitest**: resuelto, instalado; 1459 pruebas el 2026-11-03, tras los refactors de la decisión 88.
5. **httpx**: documentado en Notion como cliente HTTP test. Sí se importa en `llm_health_router.py` pero NO está en `requirements.txt` — viene transitivamente vía `openai>=1.50`. Considerar pinearlo explícito.
6. **`db/schema_postgresql.sql`** vs Alembic: el DDL en `db/` ha divergido del estado real. Alembic tiene 10 archivos en `backend/alembic/versions/` (1 initial + 2 seeds + 7 evolutivas: `006_research_instrumentation`, `007_timestamptz_conversion`, `008_audit_logs_actor`, `009_greeting_unique_empathy_updated`, `010_safety_keywords_structured`, `011_session_ratings`, `012_sessions_hidden`). El DDL declarativo solo refleja 14 CREATE TABLE — falta `session_ratings` (Evo 011) y `sessions.hidden_at/hidden_reason` (Evo 012). Recomendado regenerar el DDL desde `pg_dump --schema-only` post `alembic upgrade head`.
7. **Node version**: Notion dice Node 22 LTS; Dockerfile usa Node 20-alpine en Stage 1. No es bug (Vite 7 corre en Node ≥18) pero hay drift documental.
8. **Python version**: Notion dice 3.12.x; Dockerfile usa python:3.11-slim. Tampoco es bug pero hay drift.
9. **Avatar 3D + SER**: bloque completo del Notion (ADR #14, sección "Avatar 3D y Lip Sync", Agente 15) sigue como diferido. Si se ejecuta Fase 9, instalar `@react-three/fiber`, `@react-three/drei`, `three`, `@pixiv/three-vrm` y actualizar este doc. MVP actual usa avatar 2D ilustrado (`frontend/src/components/voice/LayeredMabelAvatar.tsx`).
