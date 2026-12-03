# Deploy Runbook — Mabel IA

> **Estado**: alineado al 2026-09-10 · commit `391a04e` · dominio propio `soymabel.com` (§3.8)
> **Audiencia**: ops / dev haciendo deploy o troubleshooting
> **Cobertura**: Railway (web service + dos cron services: retención L2 y resumen diario) + Modal.com (LLM Mabel-Gemma4) + DB (Railway Managed Postgres)
> **Pre-requisito de lectura**: `docs/TECH_STACK.md` §8 (resumen del deploy) y `docs/DATA_RETENTION_POLICY.md` §10 (cron L2).

Este documento sigue una promesa estricta: cualquier dev/ops que abra un incidente a las 3 a.m. debe poder desplegar Mabel IA desde cero, o resolver el problema, sin abrir Notion ni preguntar en Discord. Si encuentras un paso que requiere "preguntar al equipo", abre un PR contra este archivo.

---

## 1. Pre-requisitos

Antes de tocar Railway o Modal:

| Recurso | Para qué | Cómo se obtiene |
|---|---|---|
| Cuenta Railway (Team o Hobby) | Hospedar el web service + cron + Postgres | https://railway.com signup con GitHub |
| Cuenta Modal.com | Servir el LLM Mabel-Gemma4-E4B (scale-to-zero, GPU T4) | https://modal.com signup; añadir tarjeta al hit free tier |
| Acceso al repo `Mabel-IA` | Railway lo conecta vía OAuth GitHub | Permiso de lectura mínimo; recomendado write para PRs de ops |
| Acceso al repo `Gemma4-Mabel` | Deploy del LLM en Modal (repo separado, fuera de este monorepo) | Pedir invitación al PO si no aparece en tu org |
| GitHub CLI o navegador | Para revisar logs y abrir incidentes | `brew install gh` opcional |
| `openssl` o `python -c "import secrets;print(secrets.token_hex(32))"` | Generar `JWT_SECRET` | Ya viene con macOS y Linux |
| Cliente Postgres opcional (`psql` o TablePlus) | Inspeccionar Postgres si algo se rompe | `brew install libpq` y `brew link --force libpq` |

**No** necesitas:

- Crear ningún `railway.toml` adicional. El web service usa el `Dockerfile` por defecto; el cron de retención usa `railway.cron.toml` y el del resumen diario `railway.resumen-diario.toml`, los dos ya commiteados.
- Generar ni subir certificados TLS: Railway los emite solo, tanto para su subdominio `*.up.railway.app` como para el dominio propio. Sí hay que crear dos registros DNS en el registrador — ver §3.8.
- Tocar la cuenta de Google Gemini para el deploy productivo (Mabel ya no depende de Gemini en prod; queda como motor de respaldo, su ficha `gemini`, que se elige desde el panel).

---

## 2. Arquitectura del deploy

```
                          INTERNET (HTTPS)
                                 │
                                 ▼
        ┌──────────────────────────────────────────────────┐
        │  Railway "web" service                           │
        │  ─────────────────────                           │
        │  • Dockerfile (multi-stage)                      │
        │  • Stage 1: Vite build → /app/static             │
        │  • Stage 2: FastAPI sirviendo API + SPA          │
        │  • Boot: alembic upgrade + seed_admin + uvicorn  │
        │  • Voz: en el navegador (Web Speech API)         │
        └────┬─────────────────┬──────────────────┬────────┘
             │                 │                  │
             │ DATABASE_URL    │ LLM_BASE_URL     │ (no traffic)
             │ (reference)     │ + LLM_API_KEY    │
             ▼                 ▼                  │
   ┌─────────────────┐  ┌──────────────────┐      │
   │ Railway Postgres │  │  Modal.com       │      │
   │   plugin         │  │  Mabel-Gemma4-   │      │
   │  PG 16, asyncpg  │  │  E4B (T4 16GB)   │      │
   │                  │  │  scale-to-zero   │      │
   │  pgcrypto ext.   │  │  cold start ~75s │      │
   └────────▲─────────┘  └──────────────────┘      │
            │                                      │
            │ DATABASE_URL (reference)             │
            │                                      │
   ┌────────┴─────────────────────────────────────┐│
   │  Railway "cron" service (mismo repo)         ││
   │  ────────────────────────────────────        ││
   │  • railway.cron.toml (Config Path)           ││
   │  • cronSchedule: 0 3 * * * (UTC)             ││
   │  • startCommand:                             ││
   │     alembic upgrade head &&                  ││
   │     python -m scripts.redact_old_message_ids ││
   │  • restartPolicyType = NEVER                 ││
   │  • Sin LLM_* ni JWT_SECRET                   ││
   └──────────────────────────────────────────────┘│
                                                   │
                                                   ▼
                                          (sin tráfico al LLM)
```

Cuatro servicios en Railway (web, Postgres plugin, `cron-redact` y, desde el 2026-10-17, `cron-resumen`: §5.bis) y un servicio externo (Modal). El web es el único que recibe tráfico HTTP de usuarios; los crons son batch (el de retención, nocturno; el del resumen diario, a las 7:00 de Bogotá, sin tocar el LLM); Modal solo se invoca desde el web. No hay reverse proxy adicional ni CDN: el SPA se sirve desde el mismo FastAPI con catch-all (`app/main.py`) y `VITE_API_URL=/api/v1` se baked en la build para que axios use rutas relativas y evite CORS.

---

## 3. Primer deploy (paso a paso)

### 3.1 Crear el proyecto Railway y el web service

1. **Login** en https://railway.com con la cuenta GitHub que tiene acceso al repo.
2. **New Project** → **Deploy from GitHub repo** → seleccionar `ZyFalo/Mabel-IA`.
3. Railway detecta el `Dockerfile` y crea un servicio por defecto. Renombrarlo a `web` (Settings → General → Service Name → `web`).
4. **NO disparar el primer deploy todavía**: faltan env vars y el Postgres. Si Railway lo encoló, esperar a que termine (fallará por falta de `DATABASE_URL`) o cancelarlo desde Deployments.

### 3.2 Añadir Postgres como plugin

1. En el proyecto → **+ New** → **Database** → **PostgreSQL**.
2. Railway provisiona un Postgres 16 y crea las variables `DATABASE_URL`, `PGUSER`, `PGPASSWORD`, `PGHOST`, etc.
3. Adjuntarla al `web` service como **Reference variable**:
   - `web` → **Variables** → **+ New Variable** → **Add Reference** → seleccionar `${{Postgres.DATABASE_URL}}`.
   - Nombre exacto: `DATABASE_URL` (case-sensitive; Pydantic Settings lo lee así).
4. La URL inyectada empieza por `postgresql://` o `postgres://`. **No hay que normalizarla manualmente** — `_coerce_async_pg_url` en `backend/app/core/config.py` la transforma a `postgresql+asyncpg://` al import.

### 3.3 Generar `JWT_SECRET`

En la terminal local:

```bash
openssl rand -hex 32
# Ejemplo de output (no usar este):
# 9f3e7b2c1a4d8e6f5b9c0d3a2e1f4b7c8d9e6f5a4b3c2d1e0f9a8b7c6d5e4f3a
```

Alternativa Python (sin openssl):

```bash
python -c "import secrets; print(secrets.token_hex(32))"
```

Reglas:

- 64 chars hex (32 bytes de entropía) cubre HS256 con margen.
- Rotar implica invalidar todas las sesiones activas; documentar en `audit_logs` si se hace post-piloto.
- **Nunca commitear ni pegar en Slack/Discord**. Solo en Railway Variables.

### 3.4 Configurar variables de entorno del `web` service

Pegar en Railway → `web` → Variables (Add Reference para `DATABASE_URL`, el resto Plain Variable):

| Variable | Valor | Por qué |
|---|---|---|
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` (Reference) | Conexión a Postgres. Se normaliza a asyncpg en config.py. |
| `JWT_SECRET` | (el hex del paso 3.3) | HS256 sign/verify. Web aborta boot si vacío (lifespan en `app/main.py`). |
| `EXPORT_PSEUDONYM_KEY` | (otro hex, generado aparte como en §3.3) | Clave HMAC de los seudónimos de las exportaciones CSV (D-08). **Vacía = usa `JWT_SECRET` de respaldo**: funciona, pero ata los seudónimos a un secreto de autenticación, y rotarlo los cambia todos en silencio, rompiendo el cruce con lo exportado antes. Ponle un valor propio, **distinto** de `JWT_SECRET`, y hazlo **antes** de descargar las exportaciones definitivas del estudio. Ver `backend/app/core/anonimizacion.py`. |
| `LLM_PROVIDER` | (vacía, o `openai_compat`) | **Solo respaldo**: el motor lo elige `system_config.llm_provider_active` desde el panel, en cada petición. Esta variable solo cuenta sin base, con un valor desconocido en ella o con el de un motor sin configurar (2026-10-18): el id de una ficha de `backend/app/services/llm/motores.py` o un alias (`openai_compat` → Mabel-Gemma4 v1). Vacía, el motor por defecto, que es el mismo; un valor que no es de ninguna ficha cae a él con un aviso en el log. **No la pongas en `gemini` en producción**: si un día faltara `LLM_BASE_URL`, los mensajes saldrían hacia Google en vez de fallar. |
| `LLM_BASE_URL` | `https://<workspace>--<app>-serve.modal.run/v1` | Endpoint OpenAI-compat de Modal (paso 4.2), que lee la ficha de Mabel-Gemma4 v1. La dirección no es un secreto, pero tampoco se publica en el repositorio: `.env.example` lleva un marcador (SEG-13). **Obligatoria**: desde el 2026-10-18 va vacía por defecto, y sin una dirección http(s) de verdad la ficha de Mabel queda sin configurar: no responde, el arranque lo avisa en el log y, si la base la tiene activa, respondería el motor de `LLM_PROVIDER`. |
| `LLM_API_KEY` | `sin-clave` (cualquier texto **no vacío** que no sea un secreto) | **El servidor de Modal no exige clave**: es un riesgo aceptado por el PO (§4.3). El backend envía este valor como `Authorization: Bearer` y Modal lo ignora. **No la dejes vacía**: con `LLM_API_KEY` vacía, `effective_llm_api_key` cae en `GEMINI_API_KEY` y esa clave de Google viajaría a Modal en cada petición. **Tampoco** pegues aquí el token de tu cuenta de Modal (§4.3). |
| `LLM_MODEL` | `mabel-gemma4-e4b-Q4_K_M` | ID del modelo configurado en la app de Modal. Con `mabel_gemma4` activo, es lo que se graba en `messages.meta.model`. Desde el 2026-10-17 el nombre es libre: los ajustes del fine-tune (sin razonamiento oculto, tope de 1000 fichas, recorte del contexto a su ranura) los lleva la ficha de Mabel-Gemma4 v1, no el prefijo `mabel-gemma4` (`docs/BACKEND_SERVICES.md` §4.2.bis). |
| `LLM_TIMEOUT_MS` | `180000` | 180 s **por petición**, y es también el de cada lectura del stream. Cubre cold start + warm-up + primer stream. El 503 «Loading model» se reintenta hasta el plazo total de la ficha, 225 s, que acota también los reintentos por 429, 502 y 504: cada petición espera su respuesta como mucho lo que quede de él, y ninguna sale con el plazo agotado (2026-09-26). NO bajar a 30000 (default) en prod. |
| `ADMIN_EMAIL` | `admin@umb.edu.co` (ejemplo) | Email del admin seed. Lower-case forzado por el script. |
| `ADMIN_PASSWORD` | (contraseña fuerte, ≥8 chars, 1 mayús, 1 número, 1 especial) | Pol. de password validada por `seed_admin.py:_PASSWORD_RULES`. Solo se usa al **crear** la cuenta: desde el 2026-09-26 no pisa la que el administrador ponga después (§6.4.bis). |
| `ADMIN_RESET_PASSWORD` | **no definirla** (solo `1` o `true` durante un despliegue) | Restablece la contraseña del admin a `ADMIN_PASSWORD` en el siguiente arranque, y deja una fila `password_changed` en la bitácora como `system`. **Quitarla después**: mientras esté, cada despliegue vuelve a restablecerla. Es la salida si nadie recuerda la contraseña y el correo del admin no recibe el enlace de recuperación. |
| `ADMIN_DISPLAY_NAME` | `Administrador` (opcional) | Default si se omite. |
| `CORS_ORIGINS` | `https://soymabel.com` | URL(s) públicas del web. **Sin trailing slash, sin path**. CSV si hay más de un origen. Antes de configurar el dominio propio (§3.8), el subdominio `https://<app-name>.up.railway.app`. |
| `CANONICAL_HOST` | `soymabel.com` | Host público definitivo, **sin esquema ni puerto**. Vacío desactiva la redirección (lo correcto en local). Ver §3.8. **Además construye los enlaces que viajan por correo**: si falta, el correo de recuperación apunta a `localhost` y es inservible. |
| `RESEND_API_KEY` | (clave de Resend) | Envío de correo saliente. **Vacío = no se envía nada** y el flujo sigue funcionando (crea el token, no lo entrega). El dominio `soymabel.com` está verificado en Resend desde 2026-09-19. |
| `EMAIL_FROM` | `Mabel IA <no-reply@soymabel.com>` | Remitente. El dominio tiene que estar verificado o Resend responde 403. |
| `EMAIL_REPLY_TO` | (vacío) | A dónde va una respuesta del estudiante. Hoy vacío a propósito: nadie recibe correo en `@soymabel.com`. |
| `REDIRECT_HOSTS` | `mabel-umb-production.up.railway.app` | Hosts antiguos que deben redirigir al canónico (CSV). Ver §3.8. |
| `CONTEXT_WINDOW_SIZE` | `20` | Número de mensajes recientes que el chat_service pasa al LLM. |
| `INSTITUTIONAL_EMAIL_DOMAINS` | `academia.umb.edu.co` | Dominios (CSV) admitidos en `/register` como estudiantes (D-24). El admin seed no pasa por este filtro. |

Variables **opcionales / legacy**:

| Variable | Cuándo setearla |
|---|---|
| `GEMINI_API_KEY` | Si quieres poder activar Gemini, el motor de respaldo, desde el panel (su ficha usa esta clave y, si va vacía, `LLM_API_KEY`). También es el respaldo de la clave de Mabel-Gemma4 v1 cuando `LLM_API_KEY` va vacía. |
| `GEMINI_MODEL`, `GEMINI_TIMEOUT_MS` | Las lee la ficha de Gemini. Sus valores por defecto valen. |
| `PORT` | Railway lo inyecta automáticamente; el Dockerfile lo lee con `${PORT:-8000}`. No setear a mano. |

Variables que **no hay que definir** (2026-09-26, cambios `capacidad-bajo-carga` y `limpieza-previa`):

| Variable | Por qué no |
|---|---|
| `LLM_FLAVOR` | Se retiró el 2026-09-26: nada la leía, porque el prompt lo decide el proveedor activo. Si sigue en las variables de Railway no hace nada —`Settings` ignora las variables del entorno que no declara— y se puede borrar cuando se quiera. En un archivo `.env`, en cambio, impide arrancar (`extra_forbidden`). |
| `WEB_CONCURRENCY` | uvicorn la toma como número de procesos cuando no le pasan `--workers`, y el `CMD` no se lo pasa. Con más de uno, los límites de intentos de R-4 y el desbloqueo al recuperar la contraseña, que viven en la memoria de cada proceso (`backend/app/core/limites.py`), dejan de valer lo que se decidió: cada proceso cuenta por su lado, el límite real se multiplica y recuperar la contraseña solo desbloquea en el proceso que atendió esa petición. Además, cada proceso abre su propio pool de hasta 15 conexiones contra el mismo Postgres. Si alguien la define, el arranque lo avisa en los registros, una vez por proceso, con una línea que empieza por `WEB_CONCURRENCY=`. |

Lo mismo con las **réplicas** del servicio `web`: tiene que haber una. Desde dentro del proceso no se ven, así que para ellas no hay aviso, y este párrafo es la única salvaguarda. El PO confirmó el 2026-09-26 que no hay `WEB_CONCURRENCY` ni más de una réplica. Más capacidad no se consigue con procesos, sino no reteniendo conexiones mientras el modelo genera (`docs/BACKEND_SERVICES.md` §7, `database.py`).

**Generar la URL pública** antes de fijar `CORS_ORIGINS`:

- En `web` → **Settings** → **Networking** → **Generate Domain**. Railway crea `<algo>.up.railway.app`.
- Copiar la URL completa (con `https://`, sin path) y pegarla en `CORS_ORIGINS`.

Ese subdominio sirve para el primer deploy y para verificar que todo
levanta. El dominio definitivo es `soymabel.com` y se configura en §3.8;
al hacerlo, `CORS_ORIGINS` se actualiza y el subdominio se retira.

### 3.5 Disparar el primer deploy

Una vez todas las vars están seteadas:

- Railway re-encola automáticamente cuando detecta cambios en variables.
- Si no se dispara solo: `web` → **Deployments** → **Deploy** (botón arriba a la derecha).
- Tiempo esperado: **5–8 min** (frontend build + Python deps).

### 3.6 Boot sequence — qué pasa cuando Railway arranca el container

El `CMD` del Dockerfile (líneas 77-79) ejecuta tres pasos en orden, encadenados con `&&`:

```
alembic upgrade head \
  && python scripts/seed_admin.py \
  && exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}
```

1. **`alembic upgrade head`** — Aplica todas las migraciones pendientes desde `backend/alembic/versions/`. Al 2026-10-18 son 16 archivos (1 initial + 2 seeds + 13 evolutivas 006-018). Si una falla (sintaxis, constraint violada, conflict de revision), el container muere y Railway muestra el traceback. Alembic es idempotente: si la BD ya está en head, no hace nada.
   - **La 015 (`015_users_token_version`, SEG-07, 2026-10-17)** añade `users.token_version INTEGER NOT NULL DEFAULT 0` con `CHECK (token_version >= 0)`: la versión de sesión que firma cada token (`ver`) y que sube con cada cambio de contraseña, para cerrar las demás sesiones. Es aditiva y no reescribe la tabla (valor por defecto constante; comprobado en PostgreSQL 16 y 18 con el `relfilenode` de `users`), con un bloqueo breve. **No expulsa a nadie**: todas las cuentas empiezan en 0 y el middleware lee un token sin `ver` como 0. Mientras Railway cambia de contenedor, el viejo ignora la columna y el claim, y el nuevo acepta los tokens que firmó el viejo. Antes de desplegarla, comprobar en solo lectura que producción está en `014_clinical_reviewer_role`; después, que `alembic_version` dice `015_users_token_version`, y cambiar la contraseña de una cuenta con dos navegadores abiertos: el otro recibe «Sesión expirada» en su siguiente petición y el que la cambió sigue dentro. **No bajarla antes de 7 días** (§7.2).
   - **La 016 (`016_retiro_del_estudio`, 2026-10-18, decisión 63 del PO) BORRA DATOS**: hace `DROP TABLE` de `survey_responses` y `empathy_ratings`, las tablas de los instrumentos del estudio (SUS, bienestar antes y después, rúbrica de empatía). Los cuestionarios se hacen y se analizan fuera de la aplicación, en Google Forms; con las tablas salieron la importación por CSV, la pestaña «Estudio» de Métricas y el SUS del Resumen. En producción solo hay filas de prueba, pero **antes de desplegarla se toma la copia de la base** (§7.bis): es lo único que las conserva. Qué hace al aplicarla:
     - fija `SET LOCAL lock_timeout = '10s'`: borrar las tablas toma `ACCESS EXCLUSIVE` sobre `users` y `messages`, y sin plazo una transacción larga abierta sobre ellas pondría a todo el servicio en cola detrás de la migración. Si no consigue el bloqueo en 10 s aborta («canceling statement due to lock timeout» en el traceback de Railway), el contenedor nuevo no arranca y **el viejo sigue sirviendo**: basta redesplegar;
     - anota en el registro de Alembic cuántas filas tenía cada tabla antes de borrarla (`016: se borra survey_responses con N filas`), que es lo único que queda de lo borrado;
     - no usa `CASCADE`: ninguna otra tabla tiene una clave foránea hacia ellas, y si apareciera algo que dependiera, aborta en vez de borrarlo.
     Mientras Railway cambia de contenedor, el viejo sigue sirviendo y lo único suyo que toca las tablas es la pestaña «Estudio» y la importación (un 500 esos segundos); nadie más las nombra. Después de desplegarla: `alembic_version` dice `016_retiro_del_estudio` y `\dt` ya no lista las dos tablas (14 con `alembic_version`). **La limpieza de los datos de prueba (§7.ter) va después**: espera las 13 tablas del modelo y, ejecutada antes, aborta nombrando las dos que no conoce, sin guardar nada.
   - **La 017 (`017_preferencias_retiradas`, decisiones 25 y 49, 2026-10-17)** es **de solo datos**: quita `contrast`, `font_size` y `subtitles` de `preferences.accessibility` (un `UPDATE` idempotente sobre las filas que las tienen; decenas en producción, sin bloqueo largo). Antes de desplegarla, de solo lectura: `SELECT count(*) FROM preferences WHERE accessibility -> 'contrast' IS NOT NULL OR accessibility -> 'font_size' IS NOT NULL OR accessibility -> 'subtitles' IS NOT NULL;` (cuántas filas tocará). Después: el mismo recuento da 0, `alembic_version` dice `017_preferencias_retiradas` y una cuenta conserva sus tres interruptores de voz. La bajada no repone nada, y revertir el código no obliga a bajarla.
   - **La 018 (`018_lineas_de_la_semilla`, 2026-10-18, DEF-25) es de datos y NO cambia nada en producción.** Corrige la semilla de `sos_hotline_numbers` (tildes y rótulos de «Linea 106 ICBF»…) `UPDATE … WHERE value = <la semilla original>`: solo donde nadie la tocó. Producción tiene la lista vacía desde el 2026-09-18, que no es la semilla, así que el `UPDATE` no toca ninguna fila. Las líneas de producción las sigue cargando el PO con `backend/scripts/lineas_de_crisis_de_produccion.sql`. Una base de desarrollo con la semilla vieja la recibe corregida. Sin esquema, sin bloqueos que importen, reversible (`docs/DB_SCHEMA.md` Evo 018).
2. **`python scripts/seed_admin.py`** — Idempotente. Lee `ADMIN_EMAIL`/`ADMIN_PASSWORD`/`ADMIN_DISPLAY_NAME` del entorno y:
   - Si no están seteadas → log warning, exit 0 (no rompe deploy).
   - Si el usuario no existe → lo crea con `role='admin'`.
   - Si existe con otro rol → lo asciende a `admin`.
   - Crear o ascender deja `grant_admin` en la bitácora como `system`, en la misma transacción, y después le avisa por correo a esa dirección, y solo a ella (desde el 2026-10-17, decisión 17c del PO). El correo no lleva la contraseña. Una cuenta que ya era administradora no escribe nada ni recibe nada.
   - Si existe → **no toca su contraseña** (decisión del PO del 2026-09-26). Hasta ese día, una `ADMIN_PASSWORD` distinta la sobrescribía en cada arranque, sin dejar rastro: la contraseña que el administrador se ponía con el enlace de recuperación —entonces el panel no tenía dónde cambiarla— duraba hasta el siguiente despliegue. Si no coincide, el log lo dice y explica cómo restablecerla.
   - Solo con `ADMIN_RESET_PASSWORD=1` (o `true`) → pone el hash de `ADMIN_PASSWORD`, escribe `password_changed` en la bitácora como `system` (sin el correo) y recuerda quitar la variable. Cualquier otro valor no hace nada. Desde el 2026-10-17 (SEG-07) lo hace por `UserRepository.update_password`, como cualquier cambio de contraseña: **cierra las sesiones abiertas de esa cuenta** y anula sus enlaces de recuperación pendientes. Solo si la contraseña de verdad cambia: con la misma, no escribe nada y no cierra nada. Pruebas: `tests/test_seed_admin.py`.
   - Si la cuenta fue **deshabilitada manualmente** (`disabled_at IS NOT NULL`) → NO la re-activa (compliance D-03/D-05; el operador debe limpiar `disabled_at` vía panel admin).
   - Si `ADMIN_PASSWORD` no cumple política (8+ chars, mayús, número, especial) → exit 1, container muere. Mensaje exacto en logs.
3. **`exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}`** — Reemplaza al shell como PID 1. Importante para que SIGTERM de Railway llegue directo a uvicorn y dispare graceful shutdown (lifespan corre, SSE se cierran limpias, sin SIGKILL después de 30s). Sin `--workers`: un solo proceso, salvo que alguien defina `WEB_CONCURRENCY` (ver §3.4, la variable que no hay que definir).

Si **cualquiera de los pasos 1-2 falla**, el container muere antes de arrancar uvicorn. Railway lo marca como `CRASHED` y muestra los logs del intento.

**Qué instala la imagen** (desde el 2026-09-26, cambio `fijar-dependencias`). Al construirse, la imagen instala `backend/requirements.lock` con `pip install --require-hashes`, no los rangos de `requirements.txt`. Cada construcción trae exactamente los paquetes de Python que validaron el CI y las e2e, y pip rechaza un paquete que no coincida con su hash o una dependencia que no esté fijada. Lo que el bloqueo no fija es la imagen base: `python:3.11-slim` sigue flotante, así que el parche de 3.11 y el pip con que se instala pueden cambiar entre construcciones (fijarla por digest es otra decisión, fuera de este cambio). Antes, cada despliegue instalaba lo último publicado ese día. Cambiar una versión es un commit que regenera los bloqueos (`docs/LOCAL_DEV_SETUP.md` §4.1.bis), no algo que pase solo al desplegar. Tras el primer despliegue con un bloqueo nuevo: `/api/v1/health`, la SPA y una conversación de prueba.

### 3.7 Health check post-deploy

Cuando los logs muestren `Uvicorn running on http://0.0.0.0:PORT`:

```bash
curl https://<app-name>.up.railway.app/api/v1/health
# Esperado: {"status":"ok"}
```

Verificar admin login:

1. Abrir `https://<app-name>.up.railway.app/login` en el navegador.
2. Login con `ADMIN_EMAIL` + `ADMIN_PASSWORD` (en el primer despliegue; después, con la que el administrador se haya puesto, §6.4.bis).
3. Si redirige a `/admin/dashboard` → seed funcionó.
4. Si redirige a `/consent` o `/access-denied` → el seed no marcó el `role='admin'` (revisar logs del seed).
5. En Configuración → Estado del sistema, «Versión de la app» enseña la versión publicada y el hash corto del commit desplegado («1.1.0 · d0beb8f»; también el pie del menú del panel): sirve para confirmar qué versión está sirviendo. Lo pasa el `Dockerfile` al build del frontend, desde `RAILWAY_GIT_COMMIT_SHA` (declarada con `ARG`, porque Railway solo pasa sus variables a un build con Dockerfile si la etapa las declara). Si dice «compilación local», el build no recibió el SHA (desde el 2026-09-27; antes enseñaba siempre «0.1.0»). Railway solo da `RAILWAY_GIT_COMMIT_SHA` en los despliegues que dispara GitHub, como los merges a `master`; un redespliegue manual desde el panel puede no traerlo. Coste de fijar el hash en el build: cada despliegue recompila el frontend aunque solo cambie el backend, y cambia el JS de entrada, así que el service worker de cada estudiante vuelve a descargarlo (unos 170 KiB con gzip). Con los despliegues contados del estudio es asumible; leerlo del backend en tiempo de ejecución queda como alternativa (revisión del grupo 7 de `limpieza-previa`, hallazgo 6).

### 3.8 Dominio propio — `soymabel.com`

La aplicación se sirve en `https://soymabel.com`. El subdominio gratuito de
Railway deja de usarse.

**Lo que NO hay que tocar**, porque el proyecto ya está preparado para
cambiar de dominio sin recompilar:

- **El frontend no conoce su dominio.** El `Dockerfile` fija
  `VITE_API_URL=/api/v1` — una ruta relativa— y FastAPI sirve la SPA y la
  API desde el mismo origen. No hay ninguna URL absoluta que actualizar ni
  build que repetir.
- **El manifiesto PWA tampoco.** `scope` y `start_url` son `/`.
- **El servicio cron no recibe tráfico HTTP**, así que no participa.

#### Paso 1 · Añadir el dominio en Railway

`web` → **Settings** → **Networking** → **Custom Domain**. Añadir los dos:

- `soymabel.com`
- `www.soymabel.com`

Railway devuelve, para cada uno, un destino CNAME del tipo
`<algo>.up.railway.app`. Anotarlos: son distintos por dominio.

El certificado TLS lo emite Railway solo (Let's Encrypt) en cuanto el DNS
resuelve. No hay que generar ni subir nada.

#### Paso 2 · Crear los registros DNS en el registrador

| Nombre | Tipo | Valor |
|---|---|---|
| `www` | `CNAME` | el destino que dio Railway para `www.soymabel.com` |
| `@` (raíz) | `ALIAS` / `ANAME` | el destino que dio Railway para `soymabel.com` |

**Aquí está la única trampa del proceso.** El estándar DNS **no permite un
CNAME en el dominio raíz**, porque en el ápex ya viven los registros `SOA` y
`NS` y un CNAME no puede convivir con ellos. Dos salidas:

- **Si el registrador soporta `ALIAS`, `ANAME` o *CNAME flattening***
  (Cloudflare, Porkbun, Namecheap…), usarlo en `@`. Es lo preferible.
- **Si no lo soporta**, hacer de `www.soymabel.com` el dominio principal y
  configurar en el registrador una **redirección** del ápex hacia él. Nunca
  apuntar `@` con un registro `A` a una IP de Railway: son dinámicas y el
  día que cambien el sitio queda caído sin aviso.

Propagación: normalmente minutos, hasta 48 h en el peor caso. El
certificado tarda unos minutos más desde que el DNS resuelve.

#### Paso 3 · Actualizar `CORS_ORIGINS`

`web` → **Variables**:

```
CORS_ORIGINS=https://soymabel.com,https://www.soymabel.com
```

Sin barra final y sin path. Estrictamente el SPA propio no necesita CORS
—se sirve desde el mismo origen—, pero la variable gobierna también a
cualquier cliente externo y dejarla apuntando al dominio viejo es una
bomba de relojería silenciosa.

#### Paso 4 · Qué hacer con el subdominio de Railway

Hay dos caminos y **el segundo es el recomendado**.

**Opción A — eliminarlo.** `web` → **Settings** → **Networking** → borrar el
dominio `*.up.railway.app`, y quitarlo de `CORS_ORIGINS`. Deja de resolver:
quien tuviera un enlace viejo recibe un error de DNS, sin explicación.

**Opción B — conservarlo y redirigirlo (recomendada).** El subdominio sigue
publicado, pero todo lo que entre por él sale con un redirect al dominio
canónico. Un enlace antiguo compartido por WhatsApp sigue funcionando y
además *educa*: la barra de direcciones acaba mostrando `soymabel.com`.

Se activa con dos variables en `web` → **Variables**:

```
CANONICAL_HOST=soymabel.com
REDIRECT_HOSTS=mabel-umb-production.up.railway.app
```

Lo implementa `CanonicalHostMiddleware` (con la función
`redirect_to_canonical_host`) en `backend/app/main.py`. Detalles que conviene
conocer antes de tocarlo:

- **Es un middleware ASGI puro, no un `@app.middleware("http")`** (desde el
  2026-09-26). En Starlette, `@app.middleware("http")` es un
  `BaseHTTPMiddleware`, que envuelve el `receive` de la petición: bajo él,
  `request.is_disconnected()` devolvía siempre `False`, y el saludo sin
  historial marcaba como dado el que el proxy había cortado. Desde el
  2026-10-17 la misma pregunta detiene además la generación de un saludo o
  de un mensaje cuyo cliente se fue (`_con_latido`). Cualquier middleware
  nuevo, también ASGI puro y sin envolver `receive`:
  `tests/test_saludo_con_la_pila_real.py` falla si alguno vuelve a ocultar
  la desconexión, y
  `tests/test_redireccion_canonica.py` fija las redirecciones de abajo.

- **`REDIRECT_HOSTS` es una lista explícita**, no un «todo lo que no sea el
  canónico». Railway sondea el contenedor por su host interno; una regla
  atrapalotodo convertiría ese sondeo en un 301 y el deploy se daría por
  fallido.
- **`/api/v1/health` queda excluido** por la misma razón, incluso llegando
  por un host de la lista.
- **301 en `GET`/`HEAD`, 308 en el resto.** Los navegadores degradan el 301
  a `GET` y pierden el cuerpo: una PWA vieja enviando un mensaje por `POST`
  acabaría haciendo un `GET` vacío contra el dominio nuevo, y el estudiante
  vería fallar su mensaje sin motivo aparente. El 308 conserva método y
  cuerpo.
- **Con ambas variables vacías el middleware es inerte**, que es lo que se
  quiere en local y en los tests.

⚠️ En cualquiera de las dos opciones, quien tuviera la **PWA instalada**
desde el subdominio se queda con una instalación huérfana: para el
navegador es otro origen, con su propio *service worker* y su propio
`localStorage`. La redirección arregla la navegación, no la app ya
instalada — esa hay que desinstalarla y volver a instalarla desde
`soymabel.com`. Con el piloto sin arrancar no afecta a nadie.

#### Paso 5 · Verificar

```bash
dig +short soymabel.com                       # resuelve
curl -sI https://soymabel.com/api/v1/health   # 200 y certificado válido

# El www redirige a la raíz, con la query intacta (una sola vez):
curl -sI https://www.soymabel.com/login | grep -i location
curl -sI "https://www.soymabel.com/x?a=1&b=2" | grep -i location

# Y el subdominio viejo redirige al canónico (opción B del paso 4):
curl -sI https://mabel-umb-production.up.railway.app/login | grep -iE "HTTP|location"
curl -sI https://mabel-umb-production.up.railway.app/api/v1/health | grep -i HTTP   # 200, NO redirige
```

Y en el navegador: abrir `https://soymabel.com/login`, entrar, y revisar
que la consola no muestre errores de CORS ni de *mixed content*.

### 3.9 Cabeceras de seguridad y tope al cuerpo de las peticiones

Las dos las pone la propia aplicación, en dos middlewares ASGI de `backend/app/middleware/` (`docs/BACKEND_SERVICES.md` §6). No hay nada que configurar en Cloudflare ni en Railway, salvo `CANONICAL_HOST`, de la que depende HSTS.

#### Qué cabeceras lleva cada respuesta

Toda: el documento de la SPA, sus archivos, `sw.js`, la API, los errores que responde una ruta y las redirecciones.

| Cabecera | Valor | Nota |
|---|---|---|
| `X-Content-Type-Options` | `nosniff` | |
| `Referrer-Policy` | `same-origin` | No `strict-origin-when-cross-origin`: las rutas llevan el id de la conversación (`/session/<uuid>/chat`) y lo único que se pide a otro origen son las fuentes de Google. |
| `X-Frame-Options` | `DENY` | |
| `Content-Security-Policy` | la política de abajo | SEG-08b. Entra en su propio despliegue, aparte de las otras cabeceras, para poder revertirla sola. |
| `Strict-Transport-Security` | `max-age=86400` | **Solo con `CANONICAL_HOST` configurado.** Un día en el primer despliegue; sin `includeSubDomains` ni `preload`. |

Queda fuera el **500** de una excepción no controlada: lo genera `ServerErrorMiddleware`, que Starlette pone por fuera de los middlewares propios. Es texto plano y sin datos.

#### Comprobarlas

Con `curl -sD -` (cabeceras y cuerpo; `-o /dev/null` si solo interesan las cabeceras):

```bash
for ruta in / /api/v1/health /sw.js; do
  echo "== $ruta"
  curl -sD - -o /dev/null "https://soymabel.com$ruta" | grep -iE "^(HTTP|strict-transport|x-content-type|x-frame|referrer-policy|content-security)"
done
# Esperado en las tres: nosniff, DENY, same-origin, frame-ancestors 'none' y max-age=86400.
# El 2026-09-27, antes de este cambio, no llevaba ninguna.
```

Y la redirección canónica, que también las lleva: `curl -sI https://www.soymabel.com/login`.

#### La política de contenido (SEG-08b)

```
default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com;
font-src 'self' https://fonts.gstatic.com; img-src 'self';
connect-src 'self' https://fonts.googleapis.com https://fonts.gstatic.com;
worker-src 'self'; manifest-src 'self'; media-src 'self'; object-src 'none';
base-uri 'self'; form-action 'self'; frame-ancestors 'none'
```

| Directiva | Por qué es así |
|---|---|
| `script-src 'self'` | El build no tiene scripts en línea (`index.html` carga `/assets/index-*.js` y `/registerSW.js`). Tampoco `blob:` ni `'unsafe-eval'`: el procesador de audio del medidor de voz es un archivo propio, `/rms-meter-worklet.js` (`frontend/public/`), no un `Blob`. |
| `style-src ... 'unsafe-inline' https://fonts.googleapis.com` | La hoja de Google Fonts de `index.html`; y `'unsafe-inline'` porque cuatro diálogos del panel (`BulkActionModal`, `ChangeRoleModal`, `DisableUserModal`, `EnableUserModal`) llevan un `<style>` con un `@keyframes spin`. Quitarlo es mover esa regla a `index.css`. Los `style={}` de React van por CSSOM y no cuentan. |
| `font-src ... https://fonts.gstatic.com` | Los archivos woff2 de Google Fonts. |
| `connect-src ... fonts.googleapis.com fonts.gstatic.com` | **Las fuentes llevan sus orígenes aquí porque el service worker las descarga con `fetch`** (`CacheFirst`), y al service worker le rige la política de la respuesta de `sw.js`. Sin ellos, la PWA se quedaría sin sus fuentes. |
| `img-src`, `worker-src`, `manifest-src`, `media-src 'self'` | Todo es del propio origen (el avatar es `<img>` sobre SVG propios). Sin `data:`: el build no tiene ninguna URI `data:`. |
| `object-src 'none'`, `base-uri`, `form-action`, `frame-ancestors` | Cierres habituales. Nada se enmarca ni se incrusta. |

**Excepción: `/docs` y `/redoc`.** Swagger UI y ReDoc cargan scripts de un CDN y llevan uno en línea, y con esta política no abrirían ni en local. Esas rutas (y `/docs/oauth2-redirect`) conservan solo `frame-ancestors 'none'`.

**Comprobarla.**

```bash
curl -sD - -o /dev/null https://soymabel.com/ | grep -i content-security-policy
curl -sD - -o /dev/null https://soymabel.com/sw.js | grep -io "connect-src[^;]*"   # debe nombrar las dos fuentes
```

Y con el aparato en la mano (lo que ninguna prueba ve): abrir la aplicación instalada en un **iPhone y en un Android** y comprobar las fuentes (Nunito y Fraunces, no una tipografía de sistema), el avatar, el modo voz escuchando y que se pueda interrumpir a Mabel, el panel SOS y el panel de administración con sus diálogos. En el escritorio, la consola del navegador no debe mostrar ningún «Refused to …». Tarea 12.8 de `sesion-y-cabeceras`.

**Si algo se rompe en producción.** Síntoma típico: una pantalla sin fuentes, sin voz o con un diálogo mal pintado, y en la consola de ese navegador un «Refused to load/apply/connect …» que nombra la directiva. La política va en **su propio commit**: se revierte ese commit y se despliega, sin tocar las demás cabeceras ni el tope del cuerpo. Para aflojar una directiva concreta sin revertir, la constante `POLITICA_DE_CONTENIDO` de `backend/app/middleware/cabeceras_de_seguridad.py` (y su copia en `tests/test_cabeceras_de_seguridad.py`). No hay ruta de informes ni modo `Report-Only`: exigirían una ruta pública sin autenticación que recibiría URL con ids de conversación (D9 de `sesion-y-cabeceras`).

**Cómo se prueba antes de desplegar.** La serie e2e completa corre contra el build servido por FastAPI (el proyecto `build` de Playwright, `docs/TESTING_STRATEGY.md` §4.6) con un detector de `securitypolicyviolation` en cada prueba, y `politica-de-contenido.spec.ts` recorre el estudiante y el panel y comprueba que el detector detecta.

#### Subir HSTS a un año, y la marcha atrás

- **Subir**: una semana después del primer despliegue, sin incidencias, un commit cambia `HSTS_MAX_AGE_S` de `86_400` a `31_536_000` en `backend/app/middleware/cabeceras_de_seguridad.py` y ajusta su prueba (`test_con_dominio_canonico_hay_hsts`). Tarea 12.9 de `sesion-y-cabeceras`.
- **Deshacer**: los navegadores ya recordaron el valor, y quitar la cabecera sin más no lo borra. El orden correcto es **desplegar `max-age=0`** (cambiar la constante a `0`), esperar a que los clientes la reciban (un día basta mientras el valor era de un día; con un año, hasta el último estudiante que vuelva a entrar) y solo entonces retirar la cabecera. HSTS fija HTTPS en el dominio, y Cloudflare gestiona los certificados: el riesgo es que un certificado fallido deje el sitio inaccesible hasta que venza el `max-age`, y por eso se empezó con un día.
- **Revertir el middleware entero**: es un commit aislado. Revertirlo quita las cuatro cabeceras de golpe, pero no hace olvidar a los navegadores el HSTS que ya recibieron.

#### Tope al cuerpo de las peticiones

Una petición cuyo cuerpo pase del tope de su ruta recibe un **413** `{"detail": "La solicitud es demasiado grande."}` antes de que ninguna ruta lo lea, con y sin `Content-Length`.

**Qué ve el cliente.** Con `Content-Length` o con una ruta que aún no ha respondido, un 413 completo con `Connection: close`. Si la respuesta **ya había empezado** —un stream, como el saludo con latido: la ruta no lee el cuerpo, pero Starlette consume sus mensajes para enterarse de la desconexión—, el 200 salió y no se cambia: la aplicación da por ido al cliente, cancela lo que esperaba (el modelo incluido) y el stream termina bien formado, sin su evento. Solo ocurre con una petición abusiva; ningún cliente legítimo manda cuerpo a esas rutas. No queda ninguna excepción sin tratar en el registro: solo la línea `Cuerpo cortado:`.

| Ruta | Tope | Por qué |
|---|---|---|
| Todas las demás | **128 KiB** | Siete veces lo mayor que escribe una persona fuera del chat: el texto del consentimiento (18,5 KB). |
| `POST /api/v1/sessions/{id}/messages` | **1 MiB** | Sin historial, el chat manda el hilo como `contexto`: hasta 970 570 bytes en el peor caso del cliente (40 turnos de 8000 unidades), unos 108 KB con respuestas reales. |

Hasta el 2026-10-18 había una tercera fila, `POST /api/v1/admin/study-imports` (1 MiB + 64 KiB, el CSV de la importación de los instrumentos del estudio): la retiró `retiro-del-estudio` con la ruta.

- **Síntoma de un tope pequeño**: usuarios con un 413 en una ruta que antes funcionaba, y en los registros del `web` la línea `Cuerpo rechazado: … declara N bytes y el tope es M` o `Cuerpo cortado: …`. Ninguno lleva identificadores.
- **Cambiar un tope**: `TOPE_POR_DEFECTO` en `backend/app/middleware/tope_del_cuerpo.py`, o la tabla `TOPES_DEL_CUERPO` en `backend/app/main.py`. Si cambia `MAX_TURNOS_DE_CONTEXTO` o `MAX_CARACTERES_POR_TURNO` (`schemas/chat.py`) o los topes del cliente (`chatStore.ts`), se vuelve a medir (`test_el_chat_admite_el_mayor_mensaje_legitimo` lo avisa).
- **Deshacer**: revertir el commit del tope; no deja datos que limpiar.
- Probarlo a mano (no envía ninguna credencial): `head -c 200000 /dev/zero | tr '\0' 'a' | curl -s -o /dev/null -w "%{http_code}\n" -X POST https://soymabel.com/api/v1/auth/login -H 'Content-Type: application/json' --data-binary @-` debe dar `413`.

---

## 4. Configurar Modal.com (LLM)

### 4.1 Setup inicial

El LLM vive en un **repo separado** fuera de este monorepo: [`github.com/ZyFalo/Gemma4-Mabel`](https://github.com/ZyFalo/Gemma4-Mabel). El README de ese repo es la fuente de verdad de cómo deployar el modelo. Para el detalle completo (training, eval, 8 bugs de Modal resueltos, etc.) ver `docs/MODEL_TRAINING.md` — índice navegable a los 23 docs externos. Resumen mínimo aquí para contexto:

1. Clonar `Gemma4-Mabel`.
2. Instalar Modal CLI: `pip install modal`.
3. Autenticar: `modal token new` → abre browser, crea token y lo guarda en `~/.modal.toml`.
4. Deploy: `modal deploy app.py` (nombre exacto del entry depende del repo; revisar su README).

Detalles que **no** se duplican aquí: parámetros de la GPU, GGUF quantization (Q4_K_M), scale-to-zero threshold (5 min idle), warm-up script. Todo eso vive en `Gemma4-Mabel`.

### 4.2 Obtener la URL del endpoint

Después de `modal deploy`:

```bash
modal app list
# Output similar a:
#   Name                          Created      State     URL
#   mabel-gemma4                  2026-05-22   deployed  https://<workspace>--mabel-gemma4-serve.modal.run
```

La URL completa para `LLM_BASE_URL` debe terminar en `/v1`:

```
https://<workspace>--mabel-gemma4-serve.modal.run/v1
```

Si el suffix `/v1` se omite, el SDK OpenAI le añade `/chat/completions` directamente al root y el 404 será inmediato en el primer chat. Verificar con:

```bash
curl https://<workspace>--mabel-gemma4-serve.modal.run/v1/models
# Esperado: 200 con un JSON de modelos, o 503 "loading model" durante cold start.
# Despierta la GPU (con coste): no lo repitas sin necesidad.
```

### 4.3 La clave del servidor del modelo: no hay

**El servidor de inferencia de Modal se queda sin clave.** Es una decisión del PO (2026-10-13, decisión 9 del plan de cierre, `docs/PLAN_DE_CIERRE_2026-10-13.md` §2 y §3) y un **riesgo aceptado**, no un descuido. Hasta el 2026-10-17 este apartado y §3.4 decían lo contrario (que Modal exigía un token); esa instrucción se retiró.

- **Qué significa.** Cualquiera que conozca la dirección de `LLM_BASE_URL` puede pedirle respuestas al modelo, gastar GPU u ocupar sus cuatro ranuras (`docs/CAPACIDAD_MODAL_2026-09-26.md`) mientras los estudiantes lo usan.
- **Qué lo acota.** El tope de dos contenedores del despliegue (`max_containers=2` en el archivo mabel_app.py del repositorio externo `Gemma4-Mabel`): unos **28 US$ al día en el peor caso**, la cifra del plan (§3). El servidor no sabe de cuentas: recibe el texto de cada turno, sin quién lo escribió.
- **Qué se hizo para no empeorarlo.** La dirección ya no está en `.env.example`, que lleva un marcador (`https://<workspace>--<app>-serve.modal.run/v1`); `backend/tests/test_configuracion.py::test_la_plantilla_no_publica_el_servidor_del_modelo` lo vigila. El historial de git conserva la dirección anterior y no se reescribe: lo único que la invalidaría es cambiar el nombre del endpoint en el despliegue de Modal, y la decisión 9 es dejarlo.
- **Qué poner en `LLM_API_KEY`.** Un texto cualquiera que no sea un secreto y **no esté vacío**, por ejemplo `sin-clave`. El adaptador lo envía como `Authorization: Bearer sin-clave` y Modal lo ignora. Vacía no sirve: `settings.effective_llm_api_key` cae en `GEMINI_API_KEY`, y esa clave de Google viajaría a Modal en cada petición (`backend/tests/test_configuracion.py::test_sin_clave_propia_se_usa_la_de_gemini` fija ese comportamiento).
- **Qué no poner.** El token de la **cuenta** de Modal (`modal token new`, `~/.modal.toml`): no es la clave del servidor —que no existe—, da acceso al workspace y quedaría en las variables de Railway y en cada petición.
- **El estado de hoy no se comprueba con una petición**: despertaría la GPU. Se lee del despliegue de Modal (`Gemma4-Mabel`), no de este repositorio.
- **Pendiente de comprobar por el dueño de `Gemma4-Mabel`** (no se puede ver desde aquí): si los endpoints de estado de `llama-server` (`/props`, `/slots`) están abiertos y qué devuelven. El 2026-09-26 se leyó `/props` directamente (`docs/CAPACIDAD_MODAL_2026-09-26.md`, 7.2); `/slots` puede incluir el prompt en curso en algunas versiones de llama.cpp, y ese prompt es el turno de un estudiante. Si lo devolviera, la cota de arriba (gasto) no cubre esa exposición.

**Si algún día se exige una clave** (decisión nueva del PO), el backend ya envía `Authorization: Bearer <LLM_API_KEY>` en el chat (`OpenAICompatAdapter`) y en `/llm/health`: no hay nada que cambiar en el código. El orden evita dejar el chat sin modelo: (1) generar una clave aleatoria (`openssl rand -hex 32`) y ponerla en `LLM_API_KEY` de Railway, que es inocuo mientras Modal no la mire; (2) esperar el redespliegue; (3) exigirla en la función de Modal; (4) probar un mensaje desde la aplicación y una petición a `/v1/models` sin cabecera, que debe rechazarse. Si el chat falla, la marcha atrás es quitar la exigencia en Modal.

### 4.4 Verificación del primer chat

Desde la UI del web service:

1. Crear cuenta estudiante (registro normal).
2. Aceptar consentimiento.
3. Completar onboarding.
4. Llenar check-in.
5. Mandar primer mensaje en el chat.

Lo esperado:

- **Si el modelo está cold**: el chip de estado `LlmStatusChip` en el header muestra "cold". La primera respuesta tarda de dos a tres minutos (cinco arranques medidos contra Modal el 2026-09-26: de 139 a 201 s hasta la primera palabra). El indicador usa el perfil de arranque en frío (`constants/llmWait.ts`): «Mabel está despertando…», que dice en palabras cuánto suele tardar, y pasado el minuto «Mabel sigue despertando…» con la indicación «suele tardar 2–3 min» (hasta los 201 s, lo más lento medido); ningún aviso invita a reintentar antes de los 240 s. El adaptador espera el arranque hasta 225 s (desde el 2026-09-26; antes se rendía a veces hacia los 86 s) y, si no llega, la espera termina con su aviso: «Mabel tardó más de lo normal en despertar y no llegó a responderte…». **El saludo en frío llega** desde el 2026-10-17 (cambio `saludo-con-latido`, decisión 8 del PO): viaja como los mensajes, en un stream con un latido cada 15 s, así que Cloudflare no lo corta aunque el arranque dure 201 s. Hasta ese día viajaba como JSON sin latido, y todo saludo en frío acababa en un 524. Si el estudiante se va antes, el servidor deja de generarlo. Si aun así no llega (la conexión se cae, o el stream termina sin el saludo), la interfaz termina la espera y avisa, en Chat y en Voz.
- **Si está warm**: la primera palabra llega en menos de 1 s o entre 7 y 15 s (medición del 2026-09-26, p90 13 s).

Si después de 180s no hay respuesta y hay logs `LLM_ERROR: timeout` en Railway → revisar §6.2.

---

## 5. Configurar el cron service de redacción L2

> **Railway ya no aplica los archivos `railway*.toml` a servicios nuevos** (2026-11-02). Su panel dice: «Config as Code is deprecated… Starting 2026-08-28, services that have never used Config as Code cannot opt in», y los que ya lo usaban funcionan hasta el 2026-12-01. Un servicio nuevo que apunte su Config Path a uno de estos archivos arranca con la orden por defecto de la imagen, que es la del web, y se cae sin `JWT_SECRET`. Así que los dos crons se configuran **a mano**, con los valores del archivo: orden de arranque (Settings → Deploy → Custom Start Command), horario (Cron Schedule → Customize) y sus variables. Un servicio con horario no tiene política de reinicio. Los archivos se quedan en el repositorio como la fuente de esos valores. El web no se ve afectado: usa la orden del `Dockerfile`.
>
> En los servicios con horario, Railway ya no corre la orden al desplegar: solo a su hora, o con **Cron Runs → Run now**.

**En producción**: `cron-redact` se creó el 2026-11-02, a mano. Hasta entonces no existía: la retención que promete la política no corría.

### 5.1 Crear el segundo servicio en Railway

1. En el mismo proyecto → **+ Add** → **GitHub Repository** → `ZyFalo/mabel` (**mismo repo**, no fork).
2. Renombrar a `cron-redact` (el nombre, arriba del panel del servicio).
3. **A mano, con los valores de `railway.cron.toml`** (ver el aviso de arriba):
   - `builder = "DOCKERFILE"`
   - `dockerfilePath = "Dockerfile"` (mismo Dockerfile que el web)
   - `cronSchedule = "0 3 * * *"` (diario 03:00 UTC = 22:00 hora Bogotá)
   - `startCommand = "alembic upgrade head && python -m scripts.redact_old_message_ids"`
   - `restartPolicyType = "NEVER"`

### 5.2 Variables del cron service

Solo **una** variable:

| Variable | Valor | Por qué |
|---|---|---|
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` (Reference) | El cron lee/escribe Postgres y nada más. |

**No setear**:

- `JWT_SECRET` — el cron no firma JWTs. El default `""` en `config.py` (line 17) permite que `settings` se importe sin error. Si pones uno duplicado del web, no rompe pero contamina el blast radius si se filtra.
- `LLM_*` — el cron no llama al LLM. Pasar el `LLM_API_KEY` aquí solo amplía la superficie de leak.
- `ADMIN_EMAIL`, `ADMIN_PASSWORD` — el cron NO ejecuta `seed_admin.py`. Su `startCommand` sobrescribe el `CMD` del Dockerfile.
- `CORS_ORIGINS` — no aplica.

### 5.3 Comportamiento esperado del cron

Railway dispara el `startCommand` **dos veces distintas**:

1. **Una vez por cada deploy** (cuando hay push a `master` —la rama por defecto desde el 2026-09-08, antes `main`— o cambio en config). Es by-design de Railway, no un bug. La idempotencia del UPDATE (`payload ? 'message_id'`) hace que sea seguro.
2. **Cada vez que dispara el `cronSchedule`** (`0 3 * * *` UTC).

`restartPolicyType = "NEVER"` significa que **si el job falla** (DB down, query inválida), Railway **no** reintenta. La próxima ranura del cron lo intentará de nuevo. Esto es intencional: si reiniciara `ALWAYS` o `ON_FAILURE`, el container loopearía fuera de horario y dispararía costos de compute.

### 5.4 Verificar el primer run

Después del deploy del cron service:

1. `cron-redact` → **Deployments** → click en el último deploy → **Logs**.
2. Buscar líneas con `[redact_message_ids]` y, desde el 2026-10-17, las dos de `[redact_review_notes]` (el texto de las notas de revisión con más de 180 días, una línea por copia; `docs/DATA_RETENTION_POLICY.md` §10). Ejemplos:

```
[redact_message_ids] redacted message_id from 0 safety_events older than 30 days
[redact_review_notes] removed the text of 0 review notes from 0 safety_events (notes older than 180 days; 0 with an unreadable date left as they were)
[redact_review_notes] removed the text of 0 review notes from audit_logs (review_safety_event rows older than 180 days)
```

- `0` en el primer deploy es **lo esperado**: la BD recién creada no tiene safety_events de >30 días.
- **Notas de revisión**: el cron también corre en cada despliegue, así que la primera retirada ocurre en el propio despliegue que la trae. El ensayo de solo lectura del 2026-10-17 daba 0 notas vencidas (la más antigua, del 2026-09-20, vence hacia el 2027-03-19). Un número de fechas ilegibles distinto de 0 no es un error —esas entradas se dejan como están—, pero conviene mirar qué escribió esas notas.
- Si hay `ERROR:` en stderr → revisar §6.3.
- Si los logs solo muestran `alembic upgrade head` y nada del cron → revisar que `restartPolicyType` no esté como `ALWAYS` (rompería el orden de ejecución).

### 5.5 Validación end-to-end (opcional)

Si quieres confirmar que el cron redacta de verdad, ver `docs/DATA_RETENTION_POLICY.md` §10 "Validación / smoke test". Reproduce el escenario completo en local con Postgres del docker compose.

---

## 5.bis Configurar el cron service del resumen diario a revisión clínica

> Nuevo el 2026-10-17 — cambio `resumen-diario-al-revisor` (B3 del plan de cierre, §2 filas 11 y 44). **Lo crea el PO una sola vez**, en el dashboard de Railway. El código y el `.toml` ya están en el repositorio; sin este servicio no sale ningún correo.

### 5.bis.1 Qué hace

Cada día a las **7:00 de Bogotá** (12:00 UTC), **solo si hay eventos de seguridad sin revisar**, manda un correo a cada cuenta de revisión clínica activa con **cuántos son** y un enlace a la bandeja. No lleva nada del estudiante: ni nombres, ni correos, ni textos, ni horas. Con 0 pendientes no manda nada. No es una alerta en tiempo real: un evento grave puede esperar hasta un día (riesgo aceptado, plan de cierre §3), y el panel sigue siendo la fuente. Detalle del diseño: `openspec/changes/archive/2026-11-02-resumen-diario-al-revisor/design.md`.

### 5.bis.2 Crear el servicio (una sola vez)

**En producción**: `cron-resumen` se creó el 2026-11-02, a mano (el aviso de §5 explica por qué ya no sirve el Config Path). La primera corrida forzada dijo «92 eventos sin revisar; no hay ninguna cuenta de revisión clínica activa; no se envía nada».

1. En el mismo proyecto → **+ Add** → **GitHub Repository** → `ZyFalo/mabel` (**mismo repo**, no fork).
2. Renombrar a `cron-resumen`.
3. **A mano, con los valores de `railway.resumen-diario.toml`**: Settings → Deploy → Custom Start Command y Cron Schedule (Customize):
   - `builder = "DOCKERFILE"`, `dockerfilePath = "Dockerfile"` (la misma imagen del web);
   - `cronSchedule = "0 12 * * *"` (12:00 UTC = 07:00 de Bogotá; Colombia no tiene horario de verano);
   - `startCommand = "python -m scripts.resumen_diario_al_revisor"` — **sin** `alembic upgrade head`, a diferencia de `cron-redact`: este servicio solo lee y el web es quien migra;
   - `restartPolicyType = "NEVER"`.
4. **Settings → Variables**: las tres de §5.bis.3. Guardar. Railway despliega.

### 5.bis.3 Variables: exactamente tres

| Variable | Valor | Por qué |
|---|---|---|
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` (Reference) | Cuenta eventos y lee las cuentas de revisión clínica. |
| `RESEND_API_KEY` | la misma que el `web` (Reference) | Sin ella no sale ningún correo, y con pendientes la corrida termina en rojo. |
| `CANONICAL_HOST` | `soymabel.com` (la misma que el `web`) | El enlace del correo se construye con ella. **Vacía, el enlace apuntaría a `localhost`**: el guion no envía nada y termina en rojo. |

`EMAIL_FROM` y `EMAIL_REPLY_TO` ya traen en `config.py` los valores de producción. **No poner** `JWT_SECRET`, `LLM_*`, `ADMIN_*` ni `CORS_ORIGINS`: no hacen falta.

### 5.bis.4 Comprobar el primer envío

1. **El primer despliegue.** Deployments → último deploy → Logs. Si no es entre las 7:00 y las 8:59 de Bogotá, la línea dice que está fuera de la ventana y la corrida termina **en verde**:
   ```
   [resumen_diario] 2026-10-18 14:03 en Bogotá: fuera de la ventana de envío (07:00 a 08:59); no se consulta nada
   ```
   Railway ejecuta el `startCommand` de un cron también en cada despliegue (§5.3); la ventana evita que cada `push` mande un correo.
2. **Un envío de prueba**, con al menos un evento sin revisar en el panel (el contador del menú de revisión clínica lo dice):
   1. Settings → Variables → añadir `RESUMEN_DIARIO_FORZAR` = `1`.
   2. Pulsar **Deploy** cuando Railway lo ofrezca (o Deployments → ⋮ → Redeploy). Esa corrida es la que manda el correo.
   3. Logs: `[resumen_diario] 2026-10-18: 3 eventos sin revisar; correo enviado a 1 de 1 cuentas de revisión clínica (envío forzado)`.
   4. La persona de revisión clínica recibe el correo; el número del asunto es el del menú del panel, y el botón abre `/admin/safety-events`.
   5. **Quitar `RESUMEN_DIARIO_FORZAR`.** Mientras esté puesta, cada despliegue con pendientes mandaría un correo.
3. **A la mañana siguiente**, la corrida de las 12:00 UTC tiene su línea.

### 5.bis.5 Qué dice cada línea

Cada corrida escribe **una** línea con `[resumen_diario]`. No lleva correos ni nombres.

| Línea (resumida) | Significa | Corrida |
|---|---|---|
| `fuera de la ventana de envío` | Un despliegue o un redespliegue fuera de las 7:00–8:59. Normal. | verde |
| `0 eventos sin revisar; no se envía nada` | No había nada que avisar. | verde |
| `N eventos sin revisar; correo enviado a X de X cuentas…` | Salió. | verde |
| `…no hay ninguna cuenta de revisión clínica activa; no se envía nada` | Hay eventos y nadie a quien avisar: dar de alta a la persona (Usuarios → «Dar de alta a revisión clínica») o reactivar su cuenta. | verde |
| `…enviado a 1 de 2 cuentas… (1 sin enviar)` | Una cuenta no recibió el correo. Los logs de arriba dicen por qué (`Resend rechazó…`). | **roja** |
| `…RESEND_API_KEY sin configurar; no se envió nada` | Falta la variable. | **roja** |
| `…CANONICAL_HOST sin configurar…` | Falta la variable. | **roja** |
| `ERROR: no se pudo leer la base de datos` (en stderr) | La base no respondió. | **roja** |

**Si falta la línea del día**, el servicio no corrió (Railway no disparó la ranura, o el servicio está pausado). Una corrida roja y un día sin línea se confunden con «no hay pendientes» para quien solo espera el correo; por eso el panel es la fuente y la guía de la persona de revisión lo dice.

### 5.bis.6 Pausar o quitar

- **Pausar**: editar `railway.resumen-diario.toml` → `startCommand = "echo 'resumen pausado'"` → push. O quitar el `cronSchedule` desde el dashboard.
- **Quitar**: borrar el servicio `cron-resumen`. El guion y la plantilla pueden quedarse en el repositorio sin efecto.
- **Cambiar la hora**: dos líneas, juntas: `cronSchedule` del `.toml` (en UTC: Bogotá + 5 horas) y `HORA_DE_ENVIO` en `backend/scripts/resumen_diario_al_revisor.py`. `tests/test_resumen_diario_al_revisor.py` falla si no coinciden.

---

## 6. Troubleshooting

### 6.0 Railway no despliega lo que llega a `master`

Le pasó al servicio el 2026-11-01: el push llegó, pero Railway dejó el despliegue en «Needs approval» («Deploy this commit from an external contributor?», «User isn't on the Railway team, so their commit needs approval») y, a la media hora, lo marcó fallido sin construir nada. Su registro de construcción dice: «This project doesn't have access to ZyFalo/mabel. A member of the project must be a collaborator on the repository».

- **Causa**: la cuenta de Railway había perdido su vínculo con GitHub (Account → Account Integrations → GitHub decía «Connect»; solo seguía conectado Google). Sin ese vínculo, ningún miembro del proyecto consta como colaborador del repositorio, y los commits cuentan como de alguien de fuera. Coincidió con la recuperación del incidente de Railway del 21 de octubre; no se confirmó la causa.
- **Arreglo**: en Railway, **Account → Account Integrations → GitHub → Connect** con la cuenta dueña del repositorio. La app de Railway en GitHub no hizo falta tocarla.
- **Después**: un despliegue fallido no ofrece «Redeploy». Para volver a desplegar el mismo contenido basta un commit con el mismo árbol en `master` (`git commit-tree "<commit>^{tree}" -p <commit>`), que dispara el despliegue automático.

### 6.1 El web service no arranca

| Síntoma en logs | Causa probable | Fix |
|---|---|---|
| `pydantic_core._pydantic_core.ValidationError: 1 validation error for Settings\nJWT_SECRET\n  String should have at least 1 character` | `JWT_SECRET` no seteado o vacío. El web valida en lifespan (`app/main.py:52-58`) y aborta. | Generar uno con `openssl rand -hex 32`, pegarlo en Railway Variables. |
| `pydantic_core._pydantic_core.ValidationError: ... DATABASE_URL\n  Field required` | Falta `DATABASE_URL` o no se añadió como Reference. | Variables → Add Reference → `${{Postgres.DATABASE_URL}}`. |
| `asyncpg.exceptions.InvalidCatalogNameError: database "railway" does not exist` | Postgres plugin sin schema. Raro. | Re-provisionar el plugin Postgres. |
| `asyncpg.exceptions.ConnectionDoesNotExistError` o `OSError: [Errno 110] Connection timed out` | DATABASE_URL apunta a un host que ya no existe (plugin borrado y re-creado). | Re-vincular Reference. Forzar Redeploy. |
| `alembic.util.exc.CommandError: Can't locate revision identified by 'xxx'` | Migration desincronizada (alguien hizo squash sin reset). | Confirmar `alembic_version` en BD vs `backend/alembic/versions/`. Si la BD tiene una revision que ya no existe → `alembic stamp head` desde Railway shell (destructivo, hacer backup). |
| `sqlalchemy.exc.IntegrityError: duplicate key value violates unique constraint` durante `alembic upgrade head` | Migration `009_greeting_unique_empathy_updated` o `011_session_ratings` chocó con data sucia | Conectar `psql` a Railway Postgres, limpiar duplicados manualmente, re-deploy. |
| `[seed_admin] ADMIN_PASSWORD no cumple politica — al menos 1 caracter especial. Aborto el seed para no introducir credenciales debiles.` | Password de admin débil. | Subir entropía (≥8 chars + 1 mayús + 1 número + 1 símbolo) y re-deploy. |
| `ModuleNotFoundError: No module named 'app'` durante `seed_admin.py` | `PYTHONPATH=/app` no se está respetando. | Verificar que el Dockerfile no fue modificado; la línea `ENV ... PYTHONPATH=/app` debe estar presente. |
| La construcción falla en `pip install` con `THESE PACKAGES DO NOT MATCH THE HASHES FROM THE REQUIREMENTS FILE` o `Hashes are required in --require-hashes mode` | El bloqueo se editó a mano, se regeneró sin `--generate-hashes`, o le falta una dependencia. | Regenerar los dos bloqueos con los comandos de `docs/LOCAL_DEV_SETUP.md` §4.1.bis, pasar las pruebas y volver a desplegar. No quitar `--require-hashes` del Dockerfile para salir del paso. |

### 6.2 El chat no responde

| Síntoma | Causa | Fix |
|---|---|---|
| Timeout >30s en el primer mensaje y se ve `cold` en el chip | Cold start de Modal. Normal en la primera invocación tras 5min idle. | Esperar: de dos a tres minutos es normal (cinco arranques medidos el 2026-09-26, de 139 a 201 s). `LLM_TIMEOUT_MS=180000` es por intento, no total. El adaptador reintenta el 503 "loading model" cada 5 s hasta 225 s (hasta el 2026-09-26 eran 8 × 10 s, y se rindió a los 86 s en uno de los cinco); si se agota, el estudiante ve «Mabel tardó más de lo normal en despertar…» y tiene que reenviar. |
| 401 en cada chat. Logs `LLM_ERROR: ... Incorrect API key` | El servidor no exige clave (§4.3), así que alguien la activó en Modal y `LLM_API_KEY` no coincide, o la dirección de `LLM_BASE_URL` es de otro servidor. | Si la exigencia fue deliberada, poner la clave nueva en Railway (§4.3); si no, quitarla en Modal. |
| 404 en cada chat. Logs `LLM_ERROR: ... Not Found` | `LLM_BASE_URL` mal (probable: falta `/v1` al final, o URL del workspace incorrecta). | Confirmar con `curl <url>/v1/models` (despierta la GPU). La URL completa debe terminar en `/v1`. |
| `LLM_ERROR: Model 'xxx' not found` en logs del chat | `LLM_MODEL` no coincide con el ID configurado en la app Modal. | Revisar `app.py` del repo `Gemma4-Mabel` para el ID exacto, ajustar `LLM_MODEL` en Railway. |
| 503 "Loading model" repetido más allá de unos 4 min (el arranque más lento medido, el 2026-09-26, llegó a los 201 s) | Modal warm pool agotado, GPU no disponible, fine-tune mal cargado. | Verificar Modal dashboard → invocations + GPU utilization. Si la app está en `failed` state → re-deploy desde el repo `Gemma4-Mabel`. |
| Crecen las respuestas con `meta.corte = 'degeneracion'` o `'largo'` («Mabel se quedó repitiéndose…», «La respuesta de Mabel se alargó más de la cuenta…») | El fine-tune degenera: `llama-server` no penaliza la repetición (`repeat_penalty` 1,0). Desde el 2026-09-26 lo cortan dos frenos (repeticiones, y lo que deja de ser lenguaje) y, si se les escapa, el tope de 1000 fichas (`largo`). En el A/B de ese día, sin razonamiento, ninguna respuesta normal pasó de 158 fichas. | Contar solo el número, como con la identidad: filas con `meta.corte` (con historial) y líneas «Respuesta cortada por…» del log (sin historial); nunca leer las respuestas. Si son frecuentes, cambiar el tope o los umbrales lo decide el PO (`docs/BACKEND_SERVICES.md` §4.3.bis y §4.6). Si en cambio vuelven las esperas de un minuto o las respuestas vacías y no aparece ningún `largo`, comprobar que el motor activo es Mabel-Gemma4 v1 (Configuración → Modelo de lenguaje): su ficha es la que apaga el razonamiento y pone el tope. Hasta el 2026-10-17 dependía de que `LLM_MODEL` empezara por `mabel-gemma4`; ya no. |
| Respuesta empieza pero se corta a mitad | Network blip o `LLM_TIMEOUT_MS` superado por una respuesta muy larga. | Subir `LLM_TIMEOUT_MS` (con cuidado: bloquea workers ASGI). Revisar `services/chat_service.py` para `context_window_size`. |
| 500 en el chat, el login o `/llm/health` con muchos estudiantes a la vez, y `QueuePool limit of size 5 overflow 10 reached` en los logs | El pool de Postgres agotado: alguna ruta lee la base y se queda esperando (al modelo, a otro servicio) sin soltar la conexión. El chat, el saludo y `/llm/health` la sueltan antes del modelo desde el 2026-09-26 (R2-5). | **No** subir `pool_size` ni añadir procesos (§3.4). Buscar qué ruta lee y espera sin `commit()`, y medir con `backend/scripts/medir_pool_bajo_carga.py` contra un Postgres local (`docs/BACKEND_SERVICES.md` §7, `database.py`). |
| Crecen las respuestas con `meta.corte = 'numero'` | Mabel da teléfonos que no están entre las líneas del turno: inventa un WhatsApp o el número de Bienestar (los dos casos de la medición del 2026-10-17), da una línea de otro país, o nombra una línea real que el panel no tiene configurada. | Desde el 2026-10-18 (decisión 55) la guarda de números de `services/llm/vigilancia.py` los corta antes de la pantalla, con la lectura de `services/telefonos.py`. Contar solo el número, como con la identidad: filas con `meta.corte = 'numero'` (con historial) y líneas «Respuesta cortada por numero…» o «Saludo cortado por numero…» del log (sin él); nunca leer las respuestas. Si Mabel nombra una línea legítima que falta, configurarla en el panel (`sos_hotline_numbers`, `docs/ADMIN_PANEL.md` §9.2): entra en la lista del turno siguiente. Una redacción que se escapa, o un número legítimo que se corta, entra primero en el corpus `backend/tests/corpus_numeros.py`, con su vecino más cercano del otro lado, y después se ajusta la lectura hasta que el corpus entero pase. |
| Crecen las respuestas con `meta.corte = 'identidad'`, o el modelo dice "Soy Gemma" o "Soy Google" con una redacción que el filtro no cubre | El modelo nombra su modelo o su familia. El fine-tune cede ante la insistencia (banco de prompts del 2026-09-26: 3 de 5 conversaciones adversarias), o Modal sirvió el modelo BASE sin fine-tune. | Desde el 2026-09-26, el filtro de identidad (`services/llm/vigilancia.py`) lo corta antes de la pantalla. Para saber cuántas veces pasa hay que mirar dos sitios: contar las filas con `meta.corte = 'identidad'` (solo el número) cubre las conversaciones **con historial**; las que no lo tienen no guardan ninguna fila, y solo quedan en el log del backend, en las líneas «Respuesta cortada por identidad…» y «Saludo cortado por identidad…». No es un caso raro: según el comentario del titulado en `chat_service`, 5 de cada 10 usuarios de producción tenían el historial apagado. Un recuento alto también puede ser un falso positivo del filtro, y eso **no se averigua leyendo respuestas de producción**: el consentimiento (`docs/CONSENTIMIENTO_v3.2.md`, §6) promete que el contenido de las conversaciones no se muestra a ninguna persona del equipo, y además la fila guardada no contiene la frase cortada, solo lo anterior y la frase fija. Sin leer contenido: comparar la tasa con la del banco de prompts (5 de 20 respuestas adversarias filtraron sin el filtro, el 2026-09-26), y reproducir en local con el banco contra el mismo modelo y `--filtrar <crudo-*.json>`, que pasa las respuestas guardadas por la envoltura sin llamar al modelo. Si eso no basta, decide el PO, con un procedimiento compatible con el consentimiento (por ejemplo, contar en el log qué patrón saltó, sin texto). Si son filtraciones, revisar el deploy en Modal y el hash del GGUF cargado. Una redacción nueva (del banco, o porque alguien la reporta) entra primero en el corpus `backend/tests/corpus_identidad.py`, como positivo o como negativo, y después se ajustan los patrones hasta que el corpus entero pase. |
| 413 «La solicitud es demasiado grande.» al enviar un mensaje | El cuerpo pasó del tope de su ruta (§3.9): 1 MiB el chat, 128 KiB el resto. En el chat solo ocurre con un `contexto` mayor que cualquiera que produzca el cliente. | En los registros del `web` hay una línea `Cuerpo rechazado:` o `Cuerpo cortado:` con el tamaño y el tope. Si el cuerpo era legítimo, sube el tope de esa ruta en `TOPES_DEL_CUERPO` (`backend/app/main.py`) tras volver a medirlo; si no, es lo esperado. |

### 6.3 El cron no corre

| Síntoma | Causa | Fix |
|---|---|---|
| No aparece ningún log nocturno en `cron-redact` | `restartPolicyType` mal configurado (Railway puede haberlo overridden via UI). | Verificar en `cron-redact` → Settings → que el toml está siendo leído. Si no, eliminar el servicio y re-crear con Config Path correcto. |
| Logs muestran `relation "safety_events" does not exist` | Day-0 race: el cron arrancó antes de que el web aplique migraciones. | El `startCommand` ya prepende `alembic upgrade head` para mitigar. Si persiste: deployar el `web` primero, esperar que termine `alembic upgrade head`, después deployar el `cron-redact`. |
| `ValidationError: JWT_SECRET` en el cron | El default `""` no se está aplicando. Probable: `config.py` fue modificado y revirtió el default. | Revisar `backend/app/core/config.py:17` — debe ser `JWT_SECRET: str = ""`. Si no, restaurar y re-deploy. |
| `[redact_message_ids] ERROR: TimeoutError` | Postgres lento o en mantenimiento. `_CONNECT_ARGS` está en `timeout=10, command_timeout=30`. | Verificar Railway Postgres status. Si está en restart, esperar al próximo cron tick. |
| Cron corre cada 5 min en vez de diario | `cronSchedule` mal formateado. | Confirmar en `railway.cron.toml` línea 36 que dice `"0 3 * * *"`. Cron syntax estándar: minuto hora día mes weekday. |
| El cron se quedó "running" indefinidamente en Railway | Bug raro de Railway con tareas batch. | Cancelar el deploy manualmente. Si recurre → abrir ticket Railway support. |

### 6.3.bis El resumen diario no llega (`cron-resumen`)

Primero, la línea del día en `cron-resumen` → Deployments → la corrida de las 12:00 UTC (§5.bis.5): dice qué pasó. Recuerda que **el panel es la fuente**: sin correo no hay garantía de que no haya eventos.

| Síntoma | Causa | Fix |
|---|---|---|
| No hay línea del día | El servicio no corrió: pausado, borrado, o Railway no disparó la ranura. | Settings del servicio: `Config Path` = `railway.resumen-diario.toml` y `cronSchedule` = `0 12 * * *`. Redesplegar. |
| `fuera de la ventana de envío` a las 12:00 UTC | Se cambió el `cronSchedule` y no `HORA_DE_ENVIO` (o al revés). | Los dos se cambian juntos (§5.bis.6). `test_el_cron_corre_a_las_7_de_bogota` lo vigila en el repositorio, pero no ve lo que se edite en el dashboard de Railway. |
| `0 eventos sin revisar` y el menú del panel dice que hay | El servicio apunta a otra base de datos. | Comparar `DATABASE_URL` con la del `web`: tiene que ser la misma referencia. |
| `no hay ninguna cuenta de revisión clínica activa` | La persona no tiene cuenta, o está deshabilitada. | Usuarios → «Dar de alta a revisión clínica», o reactivar su cuenta. |
| `RESEND_API_KEY sin configurar` o `CANONICAL_HOST sin configurar` (corrida roja) | Falta la variable en `cron-resumen`. | Añadirla como en §5.bis.3. |
| `enviado a 1 de 2 cuentas` (corrida roja) | Resend rechazó una dirección (dominio sin verificar, límite diario, buzón inválido). | La línea `Resend rechazó el envío a …` de arriba trae el motivo, con la dirección enmascarada. |
| El correo llegó pero el botón abre `localhost` | `CANONICAL_HOST` vacía. El guion no envía en ese caso, así que la variable tiene un valor equivocado. | Debe ser el host pelado: `soymabel.com`, sin `https://` ni barra. |
| Un correo por cada despliegue | `RESUMEN_DIARIO_FORZAR` se quedó puesta. | Quitarla (§5.bis.4). |
| Llegó dos veces el mismo día | Un despliegue dentro de las 7:00–8:59 con un recuento distinto: la clave de idempotencia cambia con él. | Normal. Con el mismo recuento Resend no lo repite. |

### 6.4 El admin no puede entrar

| Síntoma | Causa | Fix |
|---|---|---|
| Login con `ADMIN_EMAIL` falla con "credenciales incorrectas" | La contraseña se cambió y nadie la recuerda, o `ADMIN_PASSWORD` no llegó al seed al crear la cuenta. Desde el 2026-09-26 el seed ya no pisa la contraseña de una cuenta existente. | Primero, el enlace de «¿Olvidaste tu contraseña?», si el correo del admin recibe correo. Si no: definir `ADMIN_RESET_PASSWORD=1`, redesplegar, entrar con `ADMIN_PASSWORD` y **quitar la variable**. El log dice `contraseña del admin restablecida`. |
| Login OK pero redirige a `/access-denied` | `role` no quedó `admin` (raro). | Verificar en logs `[seed_admin] created admin ...` o `[seed_admin] updated admin ...`. Si dice `already up-to-date` pero el role no es admin → bug; conectar a Postgres y `UPDATE users SET role='admin' WHERE email='...'`. |
| Logs muestran `[seed_admin] admin xxx esta deshabilitada` | La cuenta está deshabilitada: por SQL (§6.4.bis), o porque ya lo estaba como estudiante antes de nombrarla en `ADMIN_EMAIL`. El panel no deshabilita cuentas de personal. El seed NO la re-activa (compliance D-03/D-05). | Vía panel admin (con otra cuenta admin) → reactivar. Si NO hay otra cuenta admin → conectar a Postgres y `UPDATE users SET disabled_at=NULL, disabled_reason=NULL WHERE email='...'`. |
| `[seed_admin] ADMIN_EMAIL/ADMIN_PASSWORD not set — skipping.` | Las vars no llegaron al container. | Verificar Variables → Plain Variable (no Reference). Casing exacto: `ADMIN_EMAIL`. |

### 6.4.bis Cuentas de administrador: cambiar la contraseña, crear otra, retirar una

No existe un rol «super admin»: todas las cuentas `admin` son iguales. La «principal» es solo la que nombra `ADMIN_EMAIL`, que es la única que el seed puede crear o restablecer. El panel no crea administradores ni los retira, a propósito (decisión 17d del PO, 2026-10-13): `PATCH /admin/users/{id}/role` solo concede o quita `clinical_reviewer` y no toca una cuenta `admin` (`CANNOT_CHANGE_ADMIN_ROLE`), y deshabilitar, eliminar o cambiarle el correo a una cuenta de personal responde 403 (`CANNOT_DISABLE_ADMIN`, `CANNOT_DELETE_ADMIN`, `CANNOT_CHANGE_EMAIL_ON_STAFF`).

Las cuentas de **revisión clínica**, en cambio, se gestionan desde el panel: a una cuenta que ya existe se le da o se le quita el rol desde su ficha, y a quien todavía no tiene cuenta se le da de alta en Usuarios → «Dar de alta a revisión clínica» (desde el 2026-10-17, decisión 36). Le llega un enlace de 72 horas para elegir su contraseña, y sirve con un correo de cualquier dominio. Cada uno de esos cambios le llega por correo a la persona.

**Cambiar la contraseña** de una cuenta de personal, sea de administración o de revisión clínica:

| Situación | Cómo |
|---|---|
| Se recuerda la actual | En el panel, al pie del menú: **«Cambiar contraseña»** (desde el 2026-10-13; antes ese diálogo solo estaba en los Ajustes del estudiante, adonde el personal no entra). Llama a `PUT /auth/change-password` y deja `password_changed` en la bitácora con el rol de quien la cambió. No necesita despliegue. Desde el 2026-10-17 (SEG-07) cierra las demás sesiones de la cuenta, en cualquier navegador; la del panel desde el que se cambió sigue dentro. |
| No se recuerda, y el correo de la cuenta es un buzón que se puede leer | «¿No la recuerdas?» en ese mismo diálogo, o «¿Olvidaste tu contraseña?» en el inicio de sesión. El enlace caduca en 1 hora y se pueden pedir 5 por hora (R-4). Tampoco necesita despliegue. Usar el enlace cierra todas las sesiones de la cuenta (SEG-07), también la del panel desde el que se pidió: se vuelve a entrar con la contraseña nueva. |
| No se recuerda, y ese correo no recibe correo | Solo para la cuenta de `ADMIN_EMAIL`: poner la nueva en `ADMIN_PASSWORD`, añadir `ADMIN_RESET_PASSWORD=1`, desplegar, comprobar en el registro `contraseña del admin restablecida` y **quitar `ADMIN_RESET_PASSWORD`**. Mientras siga puesta, cada despliegue vuelve a restablecerla. |

**Crear otro administrador.** Cambiar `ADMIN_EMAIL` al correo nuevo y `ADMIN_PASSWORD` a su contraseña inicial (y `ADMIN_DISPLAY_NAME`, si se quiere otro nombre), y desplegar. El registro dice `[seed_admin] created admin <correo>`. Conviene que sea un buzón real, para que después le sirva el enlace de recuperación. Qué pasa alrededor:

- **La cuenta anterior no se toca.** Sigue siendo administradora, con su contraseña. Desde ese despliegue el seed solo mira a la nueva, y `ADMIN_RESET_PASSWORD` actúa sobre ella.
- **Si el correo ya tiene cuenta, el seed la asciende** a `admin` sin tocar su contraseña. No usar el correo de un participante: una cuenta de personal sale de los datos del estudio (`ResearchEligibilityRepository` exige `role == "student"`).
- **La creación y el ascenso dejan fila y avisan** (desde el 2026-10-17, decisión 17c del PO). La fila es `grant_admin`, escrita como `system` con `{source: "seed_admin", previous_role, new_account}`. El correo va a esa dirección, y solo a ella, y no lleva la contraseña. Sin `RESEND_API_KEY` no sale, y el registro lo dice: `[seed_admin] aviso de administracion_creada: no enviado`. Hasta ese día solo quedaba el registro de arranque de Railway.

**Retirar un administrador.** Como el panel no deja, es un SQL en la base, en un solo bloque `DO`. Comprueba que el correo es de una cuenta de administración activa y que queda otra; si no, aborta sin tocar nada. Deshabilita la cuenta y escribe su fila en la bitácora, `disable_user` como `system`, en la misma transacción. Hay que cambiar el correo y el motivo de las dos primeras líneas:

```sql
DO $$
DECLARE
  correo text := '<correo>';
  motivo text := '<por qué se retira, al menos 10 caracteres>';
  objetivo uuid;
BEGIN
  SELECT id INTO objetivo FROM users
   WHERE lower(email) = lower(trim(correo)) AND role = 'admin' AND disabled_at IS NULL;
  IF objetivo IS NULL THEN
    RAISE EXCEPTION 'No hay una cuenta de administración activa con el correo %', correo;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM users WHERE role = 'admin' AND disabled_at IS NULL AND id <> objetivo) THEN
    RAISE EXCEPTION 'Es la última cuenta de administración activa: no se retira';
  END IF;
  UPDATE users SET disabled_at = now(), disabled_reason = 'Cuenta de administración retirada'
   WHERE id = objetivo;
  INSERT INTO audit_logs (actor_id, actor_role, action, target_type, target_id, detail)
  VALUES (NULL, 'system', 'disable_user', 'user', objetivo,
          jsonb_build_object('reason', motivo, 'source', 'sql', 'role', 'admin'));
  RAISE NOTICE 'Cuenta retirada: %', objetivo;
END $$;
```

Probado el 2026-10-17 contra una base de pruebas: retira la cuenta y deja su fila, no retira la última y avisa si el correo no es de una cuenta activa. Una cuenta deshabilitada no inicia sesión ni recibe el enlace de recuperación, y el seed no la reactiva aunque siga nombrada en `ADMIN_EMAIL`.

**Un SQL no puede mandar correo**, así que a la persona le avisa quien la retira. Es la única excepción a que cada cambio de rol le llegue por correo a la persona afectada. Si se quiere automática, la salida es una variable de despliegue en el seed, como para crear.

**Cada cambio de variable redespliega y reinicia el servidor**: corta las respuestas que estén a medias. Con el estudio en marcha, hacerlo fuera de su horario; las dos primeras filas de la tabla no lo necesitan.

### 6.5 La UI no carga / 404 en la raíz

| Síntoma | Causa | Fix |
|---|---|---|
| `Cannot GET /` o 404 en la raíz | Stage 1 del Dockerfile falló silencioso; `/app/static` está vacío. | Revisar logs del build. Si `npm run build` falló, re-deploy. |
| La UI carga pero las llamadas API dan 404 | `VITE_API_URL` se cambió en el Dockerfile o se sobreescribió. | Confirmar que `Dockerfile:22` dice `ENV VITE_API_URL=/api/v1`. |
| CORS errors en el browser console | `CORS_ORIGINS` no incluye la URL pública. | Añadir la URL completa (con `https://`, sin trailing slash) a `CORS_ORIGINS`. CSV si hay varios orígenes. Tras mover a `soymabel.com`, la causa habitual es que la variable siguió apuntando al subdominio viejo. |
| `soymabel.com` no resuelve, pero `www.soymabel.com` sí | El registrador no admite `CNAME` en el ápex y el registro quedó sin crear. | Usar `ALIAS`/`ANAME` si el registrador lo soporta; si no, redirigir el ápex a `www`. Nunca un registro `A` a una IP de Railway: cambian. Ver §3.8, paso 2. |
| El dominio resuelve pero el navegador avisa de certificado inválido | Railway todavía no emitió el certificado; tarda unos minutos **desde que** el DNS resuelve. | Esperar y recargar. Si pasa de ~30 min, quitar y volver a añadir el dominio en Settings → Networking. |
| El primer mensaje del día muere con **524 de Cloudflare** | El proxy cierra la conexión si el origen no envía un byte en 125 s (documentación del error 524 de Cloudflare), y el arranque en frío de Modal puede tardar hasta 225 s (el plazo del adaptador desde el 2026-09-26; antes, 8 reintentos × 10 s) sin que el SSE emita nada. | Ya cubierto: `session_router._con_latido` emite un comentario `: keepalive` cada `SSE_KEEPALIVE_SECONDS` (15 s) mientras el modelo no responde, en los mensajes y, desde el 2026-10-17, en el saludo, que hasta ese día viajaba como JSON sin latido y en frío moría siempre aquí. Si reaparece, comprobar que el valor sigue holgadamente por debajo de 125 s (`test_el_latido_va_muy_por_debajo_del_corte_del_proxy`), que la respuesta sale como `text/event-stream` y que ningún proxy intermedio la esté almacenando en búfer. |
| La PWA instalada abre el sitio viejo | Se instaló desde `*.up.railway.app`, que para el navegador es otro origen, con su propio service worker. | Desinstalar e instalar de nuevo desde `soymabel.com`. Ver §3.8, paso 4. |
| Voz no funciona | El navegador no soporta `SpeechRecognition` (Firefox) o bloqueó el micrófono. | Usar Chrome/Edge/Safari y revisar permisos del micrófono. No hay componente de voz en el servidor. |

---

## 7. Rollback

### 7.1 Rollback del web service

- Railway → `web` → **Deployments** → buscar el último deploy verde (status `Success`).
- Click en los 3 puntos del deploy verde → **Redeploy**.
- Tiempo: ~3 min (sólo re-arranca el container, no re-builda).
- Las migrations corren con `alembic upgrade head` en cada boot. **Si el deploy actual aplicó una migration destructiva**, el redeploy del commit anterior NO la revierte automáticamente — Alembic no hace downgrade de cambios de data.

### 7.2 Rollback de migrations

Alembic soporta `downgrade` solo para cambios reversibles (DDL). Para data destructiva o columnas dropeadas, la única vía es:

1. Snapshot/backup de Postgres (Railway → Postgres → **Backups** → manual snapshot).
2. Si la BD está rota: Postgres → **Settings** → **Restore from backup** (requiere Pro plan).
3. Si la BD está OK pero quieres deshacer una mig específica: conectar `psql` y ejecutar manualmente el inverso del SQL de la mig. Documentar el undo en `audit_logs`.

**Best practice**: antes de cualquier mig con `op.drop_column`, `op.drop_table` o `DELETE FROM`, tomar snapshot manual en Railway.

**La 016 (`survey_responses` y `empathy_ratings`) borra datos, y su bajada no los devuelve**: recrea las dos tablas **vacías**, con la estructura que tenían (idéntica, comprobado con `pg_dump -s`), para que `alembic downgrade base` siga funcionando. Lo borrado solo vuelve restaurando la copia (§7.bis). **Una imagen anterior a la 016 no arranca contra una base que ya la tiene** (`alembic upgrade head` dice «Can't locate revision identified by '016_retiro_del_estudio'», comprobado): para volver al despliegue de antes se baja primero, con `alembic downgrade 015_users_token_version`, desde una consola con la base de producción. El código anterior, además, no necesita las tablas: su única dependencia era la pestaña «Estudio».

**La 015 (`users.token_version`) no se baja antes de 7 días desde su despliegue.** Su bajada es un `DROP COLUMN` que **resucita los tokens revocados**: sin versión que comparar, vuelve a valer la sesión de antes de cada cambio de contraseña, y si después se sube otra vez, todas las cuentas empiezan de nuevo en 0. Siete días es la vigencia más larga de un token («recordarme»): pasados, ya no queda ninguno de antes. Revertir el **código** no obliga a bajarla: el código anterior ignora la columna y el claim `ver`, así que la marcha atrás de SEG-07 es revertir su commit y dejar la columna.

### 7.2.bis Tras restaurar una copia de la base: correos en claro en la bitácora

Las filas de la bitácora escritas antes del 2026-09-22 (R-1) guardaban correos en claro: el registro, los inicios de sesión fallidos y la recuperación de contraseña. En producción se enmascararon el 2026-09-23, así que una copia anterior a ese día las trae de vuelta. Y desde el 2026-10-17 la limpieza que hace el borrado de una cuenta (`audit_service.anonimizar_bitacora`) ya no busca filas por el correo, solo por la cuenta: un inicio fallido antiguo, sin actor y sin destino, sobreviviría al borrado con su correo y su IP.

Por eso, **antes de reabrir el servicio** tras restaurar cualquier copia:

1. Con el usuario de solo lectura: `SELECT count(*) FROM audit_logs WHERE detail ? 'email'`. Si da 0, no hay nada que hacer.
2. Si no da 0, correr `backend/scripts/enmascarar_correos_de_la_bitacora.sql` entero, primero en ensayo (`ensayo := true`: termina con un error que empieza por «ENSAYO» y trae las cifras) y después aplicado (`false`). Instrucciones en la cabecera del script, que da además a cada inicio fallido antiguo la cuenta intentada como destino, que es como la limpieza lo encuentra.
3. Repetir el recuento del paso 1: tiene que dar 0.

Detalle en `docs/DATA_RETENTION_POLICY.md` §3.1.

### 7.3 Rollback del cron service

- Si el cron empezó a corromper datos: editar `railway.cron.toml` localmente, comentar el `cronSchedule` → push → Railway deploya el toml nuevo → cron pausado.
- El `startCommand` aún corre una vez por deploy. Si quieres desactivarlo del todo: cambiar `startCommand = "echo 'cron paused'"` y push.
- Restaurar: revertir el commit y push.

**El resumen diario (`cron-resumen`)**: igual, con `railway.resumen-diario.toml`. Pausarlo es dejar `startCommand = "echo 'resumen pausado'"` y push, o borrar el servicio; no hay datos que deshacer, porque no escribe en ninguna tabla (§5.bis.6).

### 7.4 Rollback de Modal

- Modal mantiene revisions por deploy.
- Desde el repo `Gemma4-Mabel`: `modal deploy app.py --tag <revision-anterior>` (sintaxis exacta en su README).
- Mientras tanto, **NO** redeployes el web service con un `LLM_MODEL` que no exista en Modal — fallará todo chat.

---

## 7.bis Copias de seguridad y restauración

La base de producción guarda conversaciones, check-ins y la identidad de quien tuvo un evento de riesgo: **una copia es tan sensible como la base**. Se trata igual: cifrada, fuera del repositorio y de cualquier carpeta que se sincronice sin cifrar, y borrada cuando ya no haga falta (el plazo de conservación es el del consentimiento, punto 10).

### 7.bis.1 Cuándo hacer una copia

- Antes de que empiece el estudio, con la base ya limpia.
- Cada semana mientras dure.
- **Antes de cada SQL de escritura** que se ejecute a mano (líneas de crisis, vocabulario, limpieza de los datos de prueba, §7.ter) y antes de un despliegue con una migración que borre datos o columnas.
- Al cerrar el estudio, antes de sacar las cifras de la tesis (`cifras_de_seguridad_de_la_tesis.py`, `checkins_de_la_tesis.py`).

### 7.bis.2 Vía A: las copias de Railway

1. Railway → proyecto de Mabel → servicio **Postgres** → pestaña **Backups**. Si no aparece, el plan contratado no las incluye: pasa a la vía B. **Comprobado el 2026-11-02**: la pestaña aparece, pero dice «No Backups» y el plan contratado no permite crear copias ni programarlas («Upgrade to Pro»). El PO decidió que el piloto corra sin copias (decisión 85 del plan de cierre); si eso cambia, la vía B funciona con el acceso de solo lectura.
2. Mira si hay una programación y la fecha de la última copia. Si no la hay, activa la **diaria**.
3. Antes de un SQL o de una migración arriesgada, pulsa la copia manual y espera a que salga como completada.
4. Restaurar desde ahí reemplaza los datos del volumen del servicio. Hazlo solo con el servicio web parado o en mantenimiento, y sigue después §7.bis.4.

Railway cambia su interfaz con frecuencia: si no coincide con esto, el criterio es el mismo (copia diaria, copia manual antes de escribir, restaurar con el servicio parado).

### 7.bis.3 Vía B: `pg_dump` a mano

Producción es PostgreSQL 18.6, así que hace falta el cliente de la **versión 18** (un `pg_dump` más viejo se niega a volcar una base más nueva). En un Mac: `brew install postgresql@18` y usar `$(brew --prefix postgresql@18)/bin/pg_dump`.

1. Las credenciales: las de solo lectura bastan para volcar (`pg_dump` solo lee). Cárgalas en la terminal sin escribirlas en ningún archivo del repositorio, por ejemplo con `set -a; . ~/.mabel/prod-readonly.env; set +a` (define `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD` y `PGDATABASE`).
2. El volcado, en formato propio de PostgreSQL y sin dueños ni permisos, para poder restaurarlo en cualquier base:
   ```bash
   pg_dump --format=custom --no-owner --no-privileges --file "mabel-$(date +%Y-%m-%d).dump"
   ```
3. Cífralo en el acto y borra el original sin cifrar. Por ejemplo, con una clave que solo tenga el equipo:
   ```bash
   openssl enc -aes-256-cbc -pbkdf2 -salt -in mabel-AAAA-MM-DD.dump -out mabel-AAAA-MM-DD.dump.enc && rm mabel-AAAA-MM-DD.dump
   ```
4. Guárdalo fuera del repositorio (git no lo ignora por nombre: nunca lo dejes dentro de la carpeta del proyecto).

### 7.bis.4 Restaurar

La regla: **se restaura en una base nueva, se comprueba, y solo entonces se apunta el servicio a ella**. Nunca encima de producción a ciegas.

1. Descifra la copia: `openssl enc -d -aes-256-cbc -pbkdf2 -in mabel-AAAA-MM-DD.dump.enc -out mabel.dump`.
2. Crea una base vacía (en Railway, un servicio Postgres nuevo; para un ensayo, una local) y restaura:
   ```bash
   pg_restore --no-owner --no-privileges --dbname "<url de la base nueva>" mabel.dump
   ```
3. Comprueba antes de usarla: `SELECT version_num FROM alembic_version` (tiene que coincidir con la cabeza del código que vas a desplegar, o dejar que el despliegue la suba), y los recuentos de `users`, `sessions`, `messages` y `safety_events` contra lo que esperabas.
4. Lo que una copia vieja trae de vuelta, y qué hacer:
   - **Correos en claro en la bitácora**, si es de antes del 2026-09-23: §7.2.bis, antes de reabrir.
   - **Texto de notas de revisión** que ya se había retirado: el cron de las 03:00 UTC vuelve a retirar las que pasen de 180 días; las que se retiraron al borrar una cuenta vuelven con la cuenta, que también vuelve (es lo general de restaurar después de una supresión). Si la copia es anterior a borrados que pidieron estudiantes, hay que volver a hacer esos borrados: la bitácora de la base actual (`delete_user`, `user_messages_hard_delete`) dice cuáles.
   - **Versiones de sesión**: si la copia es anterior a un cambio de contraseña, los tokens que ese cambio cerró vuelven a valer hasta que caduquen (7 días como mucho), y los emitidos después dejan de valer (esas personas entran otra vez).
5. Apunta `DATABASE_URL` del servicio web y de los dos cron a la base restaurada y redespliega. Al terminar, borra el `mabel.dump` descifrado.

**Ensáyalo una vez antes del estudio**, restaurando la copia en una base local: es la única forma de saber que la copia sirve.

---

## 7.ter La limpieza de los datos de prueba, antes de invitar a los estudiantes

Decisión 5 del PO: producción se vacía de todo lo del periodo de pruebas justo antes del estudio. Lo hace un solo bloque, `backend/scripts/limpieza_de_datos_de_prueba.sql`, que el PO ejecuta en DBeaver como los de las líneas de crisis y el vocabulario. Es el único SQL del cierre que borra, y **sin una copia no tiene marcha atrás**.

**Cuándo**: lo último antes de invitar a los estudiantes, en este orden.

1. El consentimiento v3.2 publicado desde Configuración, y los otros dos SQL aplicados (líneas de crisis y vocabulario definitivo). Y **el despliegue que aplica la migración 016** (§3.6): la limpieza conoce las 13 tablas que quedan, no `survey_responses` ni `empathy_ratings`, y con ellas todavía en la base aborta nombrándolas.
2. Una copia de la base hecha justo antes (§7.bis.1), y comprobado que se restaura (§7.bis.4).
3. Nadie usando la aplicación, y el bloqueo del estudio **apagado** en Configuración: con él encendido el bloque se niega, porque entiende que el estudio ya empezó y que lo que hay ya no es de prueba.
4. El bloque, primero en ensayo y después aplicado (abajo).
5. La comprobación con el usuario de solo lectura (abajo). Después, encender el bloqueo del estudio e invitar a los estudiantes.

**Cómo**:

1. El UUID de tu cuenta de administración: `SELECT id, display_name FROM users WHERE role = 'admin' AND disabled_at IS NULL;`.
2. Pégalo en la constante `administrador` y ejecuta el bloque entero (Alt+X) con `ensayo := true`. Termina con un error que empieza por «ENSAYO» y dice, tabla por tabla, cuántas filas se borran y cuántas se quedan, y cuántas cuentas de personal se conservan (de administración y de revisión clínica). Las cuentas de estudiante que se borran tienen que ser las de prueba; las de personal, las que esperas.
3. Cambia `true` por `false` y ejecútalo otra vez. Si DBeaver está en modo de commit manual, pulsa Commit.
4. Con el usuario de solo lectura: `SELECT count(*) FROM users WHERE role = 'student'` y `SELECT count(*) FROM sessions` dan 0, y en `audit_logs` queda la fila `limpieza_de_datos_de_prueba` (en la Bitácora del panel, «Limpió los datos de prueba»), firmada por tu cuenta, con lo borrado de cada tabla.

**Qué borra**: todas las cuentas de estudiante con todo lo suyo, las conversaciones de cualquier cuenta (también las que el personal abrió para probar), los eventos de seguridad, los reportes, las valoraciones, los enlaces de contraseña que el personal ya usó y la bitácora del periodo. **Qué conserva**: las cuentas del personal con sus preferencias, sus consentimientos y sus enlaces sin usar (un alta de revisión clínica pendiente sigue valiendo), `system_config`, `consent_versions` y, de la bitácora, lo que documenta la configuración y los roles del personal que se queda. La lista exacta, con sus porqués, está en la cabecera del script.

**Si aborta, no ha guardado nada**, y el mensaje dice por qué: la cuenta que firma no es de administración o está deshabilitada (una cuenta retirada con el SQL de §6.4.bis no puede firmar la limpieza: su fila en la bitácora quedaría a nombre de una cuenta inactiva; el aviso trae la consulta de las cuentas activas); el bloqueo del estudio está activo; la base tiene una tabla que el bloque no conoce (hay que añadirla al script y decidir qué se borra de ella); los recuentos no cuadran (una cascada o un disparador que nadie esperaba, o alguien usando la aplicación mientras corría); o no quedaría ninguna cuenta de administración activa. Se puede repetir: si ya no hay nada que borrar, no escribe nada.

**Marcha atrás**: solo restaurando la copia del paso 2 (§7.bis.4).

---

## 8. Monitoreo

### 8.1 Railway

| Recurso | Cómo |
|---|---|
| Logs en tiempo real | `web` (o `cron-redact`, o `cron-resumen`) → **Deployments** → último deploy → **Logs**. Filtros por nivel. Una corrida roja de `cron-resumen` quiere decir que un correo que debía salir no salió (§5.bis.5). |
| Métricas CPU/Mem | Service → **Metrics**. Útil para detectar memory leaks. |
| Estado de la BD | Postgres → **Metrics** + **Connections**. Si conexiones >40 sostenido, revisar pool de SQLAlchemy. |
| Alertas | Railway free tier no tiene alerting nativo. Usar Webhooks (Settings → Webhooks) hacia Discord/Slack para `deployment.failed`. |

### 8.2 Modal

| Recurso | Cómo |
|---|---|
| Invocations | Modal dashboard → app `mabel-gemma4` → **Invocations**. Latencia p50/p99. |
| GPU utilization | Misma vista → **GPU**. Si T4 satura, considerar A10G o multi-replica. |
| Billing | Dashboard → **Billing**. Cold starts cuestan poco (segundos de T4); el warm time es lo caro. |

### 8.3 Aplicación

- `GET /api/v1/llm/health` — devuelve estado warm/cold/down sin requerir frontend. Útil para health probes externos.
- `audit_logs` table — toda acción admin/student queda registrada. Query directo en `psql` para forensics.
- Panel admin → **Métricas** → tabs A–E para uso del producto. Tab D = safety events.

### 8.4 DPIA / Compliance review

El Agente 12 (Ethics, Privacy & Compliance) recomienda revisión trimestral del DPIA. Triggers obligatorios:

- Cambio en `RETENTION_DAYS` del cron L2 → re-evaluar minimización Art. 4 Ley 1581/2012.
- Nuevo scope de consentimiento → re-evaluar §3 de `DATA_RETENTION_POLICY.md`.
- Nueva tabla con `messages.content`-equivalente (dato sensible) → re-evaluar §1.5 de la política.

---

## 8.bis Entregar el repositorio: clonar, no copiar la carpeta

Cambio `proteccion-de-secretos` (2026-10-18), a partir de la revisión de secretos del historial del 2026-10-17. El historial no tiene ninguna clave de servicio real, y no se reescribe (decisión del PO). Lo que sí puede llevar una entrega son los archivos que el repositorio ignora y que viven en tu disco.

### 8.bis.1 Cómo se entrega

- **`git clone`**, o dando acceso al repositorio de GitHub (privado).
- **`git archive --format=zip -o mabel.zip HEAD`** para un archivo suelto: lleva el árbol de HEAD, sin historial.
- **Nunca copiando la carpeta** (arrastrarla a un disco, comprimirla entera, subirla a un Drive).

### 8.bis.2 Por qué no se copia la carpeta

La carpeta trae lo que git ignora, y de eso no hay nada que quieras dar:
- **El `.env`**, con las claves del equipo. Suele estar con permisos `644`, legible por todos los usuarios del sistema.
- **Los ajustes locales de Claude Code** (el `settings.local.json` de la carpeta `.claude`) y **`.claude/worktrees/`** (copias del árbol de trabajo de los agentes, con lo que cada una tenga a su lado). Solo los ignoraba el archivo global del PO, no el repositorio; desde el cambio `proteccion-de-secretos` los ignora `.gitignore`, pero eso protege un `git add`, no una copia de carpeta.
- **`backend/.venv`** y **`frontend/node_modules`** (cientos de MB que no sirven en otra máquina).
- **Las piezas inalcanzables de `.git`**: commits y blobs que nunca se subieron (versiones reescritas antes de subir, trabajo en curso). La revisión del 2026-10-17 encontró 6 commits y 116 blobs así; un clon trae solo lo que se subió.

### 8.bis.3 Antes de entregar

```bash
chmod 600 .env                                   # mientras el .env siga en tu máquina
python3 scripts/buscar_secretos.py --arbol       # HEAD, sin hallazgos; es lo que mira el CI
```

`--arbol` mira el árbol de HEAD (lo que un clon o `git archive` entregan), no el disco: un cambio sin confirmar no lo ve. Lo que **no** mira: el historial anterior (no se reescribe) ni una clave con un formato que el guion no conoce. Qué reconoce y qué no: `docs/TESTING_STRATEGY.md` §5.

### 8.bis.4 Lo que sigue en el historial aunque se haga todo lo anterior

Los correos de autor de los commits, la URL del servidor del modelo en Modal (pública por decisión del PO, que lo deja sin clave: §4.3), los `.docx` históricos de la tesis (retirados del árbol el 2026-09-06) y tres restos que este cambio sacó del árbol y que siguen en commits antiguos: la contraseña de la base local de desarrollo de dos `spec.md` de OpenSpec, un ejemplo de contraseña de administrador de `.env.example` y una captura con datos personales del PO. Solo reescribir el historial los quitaría, y el PO lo excluyó.

### 8.bis.5 Lo que rota el PO (no lo hace el código)

Antes de que entren estudiantes o de abrir el repositorio, y por orden:
1. **Lo que traía la copia filtrada del `.env`** que viajó dentro del `.rar` `mabel-main-F` (integrado el 2026-09-07, sin el `.env`, que nunca se versionó). El repositorio no dice qué traía. Si traía la `DATABASE_URL` de producción, rotar la contraseña de Postgres en Railway (regenerarla, redesplegar `web` y el cron, comprobar `/api/v1/health` y el inicio de sesión) y retirar esa copia de donde esté. `JWT_SECRET` queda fuera: es la decisión SEG-12 (riesgo aceptado el 2026-09-08), y rotarlo cierra todas las sesiones.
2. **La clave de Google/Gemini** del `.env` local, por precaución (pudo viajar en esa misma copia): crear una nueva en Google AI Studio, borrar la vieja y actualizar `GEMINI_API_KEY` y `LLM_API_KEY`.
3. **Comprobar que producción no usa valores de ejemplo**: que la contraseña del administrador no sea ninguna de las que alguna vez estuvieron en un ejemplo de este repositorio (cambiarla desde el pie del menú del panel, «Cambiar contraseña»), y que el `JWT_SECRET` no sea el de ejemplo de §3.3.
4. **GitHub**, Settings → Code security: si el plan lo incluye, activar el escaneo de secretos y la protección de subida. Depende de la cuenta; el CI ya hace su propia comprobación.

---

## 9. Recursos externos

| Recurso | URL |
|---|---|
| Modal docs | https://modal.com/docs |
| Modal status | https://status.modal.com |
| Railway docs | https://docs.railway.com |
| Railway status | https://status.railway.com |
| Repo Mabel-Gemma4 | https://github.com/ZyFalo/Gemma4-Mabel |
| OpenAI Python SDK (lo que usa `OpenAICompatAdapter`) | https://github.com/openai/openai-python |
| Alembic docs | https://alembic.sqlalchemy.org/en/latest/ |
| PostgreSQL JSONB ops (operador `?` y `-` que usa el cron) | https://www.postgresql.org/docs/16/functions-json.html |

---

## 10. Drift / pendientes (DR del runbook)

Lo que sabemos que falta para que el deploy sea production-grade al 100% pero no está en este doc por estar pendiente:

1. **Backups automatizados de Postgres** — la pauta está en §7.bis (2026-10-18): copias de Railway si el plan las incluye, o `pg_dump` cifrado a mano antes del estudio, cada semana y antes de cada SQL. No hay un volcado automático fuera de Railway.
2. **Alertas de deploy fallido** — sin webhook configurado. Recomendado: crear webhook Railway → Discord channel del equipo, evento `deployment.failed`.
3. **Health probe externo** — no hay UptimeRobot / Better Uptime apuntando al `/api/v1/health`. Si Railway tiene un incidente prolongado, nadie se entera hasta que un estudiante reporta. Recomendado para el piloto.
4. **Modal GPU monitoring** — no hay alerta cuando la GPU pool no logra crear instances (e.g. T4 sold out en la región). Documentado en backlog del repo `Gemma4-Mabel`.
5. **Rotation policy del `JWT_SECRET`** — no hay calendario. Decisión pendiente: rotar al final del piloto invalidando todas las sesiones, o no rotar hasta post-mortem. Con `EXPORT_PSEUDONYM_KEY` configurada, rotarlo ya no toca los seudónimos de las exportaciones; sin ella, sí (ver la tabla de variables del servicio web).
6. **Multi-región** — todo está en una sola región Railway. Si Railway US-East cae, Mabel cae. Aceptable para piloto de 30 estudiantes en Bogotá; revisar para escala.
7. ~~Volume mount para `UPLOAD_DIR`~~ — ya no aplica: desde 2026-09-06 no hay uploads de audio (voz en navegador).
8. ~~CSP / security headers~~ — hechas el 2026-10-17 (`sesion-y-cabeceras`, §3.9).
9. **Playwright E2E en CI** — a demanda desde el 2026-11-02 (cambio `ci-completo`, job `e2e` de `ci.yml`; `docs/TESTING_STRATEGY.md` §5): se lanza a mano desde la pestaña Actions sobre la rama que se quiera validar, nunca en un push. Falta lanzarlo una vez sobre `master` y confirmar que sale en verde, sin saltos (tarea 11.4 del cambio). Desde el 2026-12-03 `master` es la única rama y cada push despliega, así que lo que toque `frontend/` o `backend/app/` se prueba con las e2e en local antes de subirlo; el smoke test manual de cada deploy sigue siendo la comprobación de después.
10. **Documentación de runbook para incidentes específicos** — este doc cubre el happy path + troubleshooting básico. Incidentes raros (e.g. Postgres replica lag, Modal billing throttle, JWT key rotation con downtime cero) merecen sus propios runbooks cuando ocurran por primera vez.

---

**Última revisión**: 2026-05-24 · Próxima revisión: trimestre Q3 2026 o tras el primer incidente de producción, lo que ocurra primero.
