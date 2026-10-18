# Estrategia de Testing — Mabel IA

> **Estado**: alineado al 2026-05-24 · commit `899bd44`
> **Realidad actual — este aviso corrige lo que sigue**: desde septiembre de 2026 **sí hay pruebas automatizadas** —pytest en `backend/tests/`, vitest en `frontend/src/**/__pruebas__/` y Playwright en `frontend/e2e/`— y un CI (`.github/workflows/ci.yml`) que ejecuta las dos primeras. Las secciones 1–6 describen el plan de mayo y quedan como contexto hasta reescribirlas; lo vigente sobre e2e está en §4.4 y, para el panel de administración, en §4.5. Texto original: Este documento describe (a) el estado actual honesto, (b) qué debe testearse, (c) el orden recomendado para introducir tests sin romper el flujo de desarrollo, (d) los criterios de calidad que el código ya cumple pre-tests (linters, types, code-review skill).
> **Owner**: Ag.10 (QA & Testing).

---

## 1. Estado real al 2026-05-24

| Tipo de test | Existe en el repo | Notas |
|---|---|---|
| Backend unit (`pytest`) | ❌ | `pytest` NO está en `backend/requirements.txt` ni hay `backend/tests/`. Hay que instalarlo antes de empezar (`pip install pytest pytest-asyncio pytest-cov httpx`). |
| Backend integration | ❌ | Sin fixtures de DB, sin `conftest.py` |
| Frontend unit (`vitest`) | ❌ | NO está en `frontend/package.json` (sí está mencionado en Notion como D-04 stack pero nunca instalado) |
| Frontend E2E (`playwright`) | ❌ | Mismo caso: documentado en stack original, nunca instalado |
| Smoke tests | 🟡 manual | `backend/scripts/smoke_admin_bulk_action.py`, `smoke_admin_delete_user.py`, `smoke_tokens_capture.py` existen pero son scripts standalone, no `pytest`. Sin aserciones formales; útiles como playbook manual. |
| Type checking | ✅ | Backend: Pydantic + SQLAlchemy types verifican en runtime. Frontend: `npx tsc --noEmit` debe pasar (sin errores actualmente) |
| Linting | ✅ | Backend: `ruff check .`. Frontend: `eslint` + `prettier` |
| Code review (manual) | ✅ | Skill `code-review` invocado high-effort pre-commit grande (memoria `code-review-workflow`) — equivale a un review humano con 3 ángulos + verifiers |

**Implicación**: el código se sostiene hoy por: (1) linters, (2) type checking, (3) code-review skill manual, (4) smoke tests ad-hoc del autor. No hay safety net automática. Cualquier refactor depende del cuidado humano.

---

## 2. Por qué no hay tests todavía (contexto)

- **MVP académico de 3 estudiantes** con timeline fijo (tesis). Priorización de features sobre cobertura de tests.
- **D-11**: instrumentos de evaluación del estudio se administran externamente (Google Forms), no requieren tests.
- **Memoria `dev-prod-status`**: "Mabel-IA en pre-prod. Cambios de schema vía force-update local; no obligatorio crear migraciones Alembic formales hasta deploy" — la misma filosofía aplica a tests: aceptable durante pre-prod, obligatorio antes del piloto real con 30 estudiantes.

**Cuándo deja de ser aceptable**: en el momento que se abra el sistema a los 30 estudiantes del estudio cuasiexperimental. Sin tests, un regresión en guardrails o en el cron L2 puede comprometer compliance legal (Ley 1581/2012).

---

## 3. Qué debe testearse — priorización

### 3.1 🔴 CRÍTICO (bloqueante antes de piloto)

| Área | Razón | Tipo de test sugerido |
|---|---|---|
| **Guardrails pipeline** (`GuardrailsService.pre_filter` + `post_filter`) | Una activación falsa-negativa puede dejar pasar contenido de riesgo; un falso-positivo bloquea conversación legítima | Unit + integration: 20+ casos con fixtures de mensajes reales |
| **Auth + JWT** (`auth_service.login`, middleware `get_current_user`) | Una falla aquí compromete TODO el sistema | Unit + integration: tokens válidos/inválidos/expirados, RBAC student vs admin |
| **Consent gating** (`require_consent` middleware) | Estudiante sin consentimiento NO puede usar chat (Ley 1581) | Integration: rutas protegidas devuelven 403 sin consent |
| **Hard DELETE D-14** (`account_service.delete_account`) | CASCADE debe limpiar todo + audit emitido ANTES del DELETE + `safety_events.user_id` queda NULL | Integration con DB real |
| **Cron L2 redaction** (`redact_old_message_ids.py`) | Compliance Ley 1581 art. 4 minimización | Unit: idempotencia, no toca recientes, preserva otras keys. Smoke real ya implementado en `docs/DATA_RETENTION_POLICY.md` §10 |
| **`history_service.apply_history_toggle_off`** | Ramifica por scope (soft hide vs hard delete) — error aquí pierde data o expone data | Integration: 2 fixtures (scope=`solo_uso` vs `uso_mejora_anon`) |

### 3.2 🟠 ALTO (debería existir antes del piloto, no bloqueante)

| Área | Tipo |
|---|---|
| **LLM adapters** (`OpenAICompatAdapter.generate_stream`, `GeminiAdapter`) — contrato del Protocol, especialmente `usage_sink` | Unit con mocks |
| **Cold-start retry** (plazo total de 225 s + 3×backoff; `tests/test_comportamiento_del_modelo.py`, con un reloj falso) | Unit con el cliente del SDK falso |
| **Streaming SSE** (formato events `{"token":..}`, `{"risk_detected":..}`, `{"done":..}`) | Integration: cliente lee stream y deserializa |
| **Lazy session create** (POST sin id, primer mensaje crea sesión) | Integration |
| **Métricas admin** (`metrics_service`: ttest_rel, wilcoxon, IC) | Unit con datasets fixture |
| **Audit log emission** — toda acción en `ALLOWED_ACTIONS` debe poder emitirse correctamente | Integration |
| **Frontend guards** (`ConsentGuard`, `OnboardingGuard`, `RoleGuard`) | E2E o unit con React Testing Library |
| **HeartRating** (idempotencia upsert en `session_ratings`) | Integration |

### 3.3 🟡 MEDIO (post-piloto)

| Área | Tipo |
|---|---|
| **Onboarding flow completo** | E2E (Playwright) |
| **Settings modal — 4 tabs** | Component + integration |
| **Admin panel — lifecycle de usuarios** | E2E |
| **Voice mode** (`/voice`, `LayeredMabelAvatar` estados) | Component (sin audio real) + manual con audio |
| **PWA install + offline behavior** | E2E (cuando D-15 esté implementado) |

### 3.4 🟢 BAJO (nice-to-have)

- A11y: `axe-core` runs sobre cada page
- Visual regression: Chromatic / Percy
- Performance: Lighthouse CI

---

## 4. Setup recomendado cuando se introduzcan tests

### 4.1 Backend (pytest)

```bash
cd backend
source .venv/bin/activate
pip install pytest pytest-asyncio pytest-cov httpx
mkdir tests
touch tests/__init__.py tests/conftest.py
```

`tests/conftest.py` mínimo:
```python
import pytest
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker
from app.core.config import settings
from app.models.base import Base

@pytest.fixture
async def db_session():
    # Usar DB de tests separada: DATABASE_URL_TEST en .env.test
    engine = create_async_engine(settings.DATABASE_URL.replace("/mabel_dev", "/mabel_test"))
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    Session = async_sessionmaker(engine, expire_on_commit=False)
    async with Session() as session:
        yield session
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
    await engine.dispose()
```

Patrón de test:
```python
# tests/test_account_service.py
import pytest
from app.services.account_service import AccountService

@pytest.mark.asyncio
async def test_delete_account_emits_audit_before_delete(db_session):
    # arrange: crear user + safety_event
    # act: delete_account
    # assert: audit_log emitido con email_snapshot, safety_events.user_id es NULL
    ...
```

### 4.2 Frontend (vitest + @testing-library/react)

```bash
cd frontend
npm install --save-dev vitest @testing-library/react @testing-library/jest-dom jsdom
```

`vitest.config.ts` mínimo:
```typescript
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
export default defineConfig({
  plugins: [react()],
  test: { environment: 'jsdom', globals: true, setupFiles: ['./src/test-setup.ts'] },
})
```

### 4.3 E2E (playwright)

```bash
cd frontend
npm install --save-dev @playwright/test
npx playwright install
```

`playwright.config.ts` apuntando a `http://localhost:5173` (con backend corriendo en `:8000`).

---

### 4.4 E2E en la práctica: lo que enseñaron las pruebas (2026-09-15)

Suite en `frontend/e2e/` (Playwright, Chromium, servidores locales en `:5173` y `:8000`, cuenta `E2E_EMAIL` / `E2E_PASSWORD`). **Conteo al 2026-09-17: 403 pruebas de backend (pytest), 161 de frontend (vitest) y 68 de extremo a extremo.** **El CI no la ejecuta**: necesita backend y base de datos arriba. Se lanza en serie (`--workers=1`) porque varias pruebas cambian las preferencias de la misma cuenta.

| Archivo | Qué garantiza |
|---|---|
| `responsive.spec.ts` | Nada interactivo se pisa ni se sale de pantalla en Home, chat y voz, de 320 a 768 px |
| `el-detector-funciona.spec.ts` | Que el detector de solapamientos detecta, y no marca falsos positivos |
| `cabecera-comun.spec.ts` | Chat y voz comparten cabecera: mismos controles, tipografía, escudo y altura |
| `voz-y-silencio.spec.ts` | Silencio y lectura en voz alta, escucha continua (voz y micrófono simulados) |
| `espera-en-frio.spec.ts` | La espera en un arranque en frío, con el reloj del navegador falso (`page.clock`): el saludo cuenta y escala en Chat; en Voz se muestra como espera y el micrófono espera al saludo; un error del servidor, un 524 del proxy y, desde el 2026-10-17, un stream del saludo que se corta tras los latidos terminan la espera con su aviso, y ninguna región viva lleva una cifra. `/llm/health`, el saludo (como stream, con `respuestaDelSaludo`) y el SSE se simulan; las cifras salen de `constants/llmWait.ts` (cambio `espera-en-frio`, 2026-09-26) |
| `saludo-sin-historial.spec.ts` | El saludo por el camino real, **sin interceptar `/greeting`**, y lo que viene después con el historial apagado: el saludo aparece, no se guarda en el servidor ni en el navegador, y volver a la conversación sin recargar no lo pide otra vez; el tercer mensaje llega al modelo con los dos anteriores y el saludo (el modelo falso contesta «Respuesta de prueba 3») y la base sigue sin mensajes; tras recargar, el servidor responde con un stream cuyo único evento es `{"greeting": null}` sin volver a llamar al modelo, el hilo empieza vacío y se ve el aviso; en el chat, a 320 × 568, el aviso cabe sobre la caja de texto; y en Voz, con dos turnos de verdad (se entra desde el chat, sin recargar) a 320 × 568, 360 × 640, 375 × 667, 390 × 844 y 1280 × 800, el aviso va en la franja de la conversación, la cara de Mabel no pasa bajo la cabecera ni se encoge por debajo de 56 px, y su nombre, su píldora y el aviso se ven (`elementFromPoint`), sin que nada se pise ni se salga. La primera versión de esta prueba entraba en Voz recargando (cero turnos) y solo miraba lo pulsable, así que no vio que el aviso empujaba la cara de Mabel bajo la cabecera (validación, I1). Con `E2E_CAPTURAS=<carpeta>` guarda una captura por tamaño. Genera contra el modelo falso (abajo) y comprueba antes que el backend está conectado a él (cambio `flujo-del-estudiante`, 2026-09-26) |
| `contraste-del-estudiante.spec.ts` | El texto del estudiante llega a 4,5:1, medido con axe (solo `color-contrast`) en Chromium tras `esperarQuietud`: las opciones del check-in (con el campo de «Otro» abierto), el registro, el contacto tras rechazar el consentimiento y, a 375 px, el turno anterior del modo voz, que se atenúa (aquí la espera ignora las animaciones infinitas del avatar: con ellas `esperarQuietud` no vuelve nunca). axe mezcla mal la `opacity` de un grupo —aplica la del texto dos veces— y por eso el turno se atenúa con colores y no con opacidad. El registro se mide sin teclear contraseña; la etiqueta de fuerza la vigila `src/test/tokens-de-color.test.ts`, que mide los usos de los tokens en el código del estudiante (cambio `flujo-del-estudiante`, 2026-09-26) |
| `autoguardado.spec.ts` | Ajustes guarda al tocar; el aviso no tapa el SOS |
| `apilamiento.spec.ts` | Lo que se abre desde la cabecera se pinta sobre la conversación |
| `ajustes-navegables.spec.ts` | Las cuatro secciones de Ajustes se alcanzan en móvil |
| `foco-cajon.spec.ts` | El cajón de navegación cerrado no atrapa el foco del teclado |
| `sos-panel.spec.ts` | El panel de crisis se cierra con Escape, el foco entra en él y no se escapa |
| `sos-por-derivacion.spec.ts` | La segunda capa de la detección (cambio `deteccion-en-dos-capas`, 2026-10-17), por el backend de verdad contra el modelo falso: un mensaje **sin claves de riesgo** y con la marca `[e2e:derivacion]` recibe la respuesta con que deriva v1 (pregunta si está a salvo y nombra la Línea 106), y el panel SOS se abre solo, en el chat y en el modo voz, con su `redirect_shown` automático; en el modo voz, además, el micrófono no se vuelve a abrir detrás del panel. Un mensaje tranquilo no lo abre. Comprueba antes que el backend habla con el modelo falso |
| `confirmacion-finalizar.spec.ts` | La confirmación de finalizar cubre la pantalla entera: con ella abierta la barra lateral no responde, y al cerrarla el foco vuelve al botón del menú |
| `objetivos-tactiles.spec.ts` | Todo lo pulsable llega a 24×24 px (WCAG 2.5.8), midiendo el área real con la capa invisible descontada. Registra su propia cuenta para poder medir los seis iconos de ayuda del onboarding |
| `aviso-sobre-ajustes.spec.ts` | En móvil el aviso no tapa las pestañas de Ajustes ni su X, medido con `elementFromPoint` sobre el centro de la parte visible de cada una |
| `ajustes-estructura.spec.ts` (Escape en sub-modal) | Una pulsación cierra una capa: Escape en un sub-modal de Ajustes no cierra también el panel ni deja el foco en el documento. El diálogo consume la tecla; sin eso, el atajo global de Ajustes —que escucha en `window`— atendía el mismo evento después de que el sub-modal se cerrara y lo reactivara |
| `anillo-de-foco.spec.ts` | Cada parada del tabulador se ve, en Inicio y en el chat. Va aquí y no en vitest porque **jsdom no implementa `:focus-visible`** y allí daría verde sin medir nada |
| `ajustes-estructura.spec.ts` | Los cuatro paneles de Ajustes comparten grupo y fila; zona de peligro solo en Cuenta; en móvil el botón baja bajo el texto; los interruptores llegan a 24 px pulsables |

**Seis trampas, y cada una escondió un defecto real:**

1. **Una prueba en verde puede estar mirando otra pantalla.** Los casos «Chat» de `responsive.spec.ts` creaban la sesión sin check-in; con el check-in activado, el chat desvía a `/checkin`, así que midieron el formulario desde que existen. Ahora cada caso comprueba que sigue en la ruta que dice medir.
2. **El detector de solapamientos estuvo ciego en móvil.** Si había cualquier `role="dialog"` en el DOM, solo miraba dentro de él, y en móvil siempre hay uno: el cajón de navegación, que cerrado se desplaza fuera de pantalla en lugar de ocultarse. Así pasó en verde una cabecera con el chip de estado tapando 1188 px² del botón SOS. Ahora una capa solo cuenta si está visible, dentro de la pantalla y no declarada oculta.
3. **Solape geométrico no es elemento tapado.** Para afirmar que algo tapa otra cosa, `document.elementFromPoint`; que dos rectángulos se corten no basta. Un informe de QA reportó así un falso «botón tapado».
4. **Interceptar rutas con comodines atrapa módulos del frontend.** `**/greeting*` capturaba también `src/utils/greetings.ts` y la aplicación no llegaba a arrancar. Se intercepta por `url.pathname` bajo `/api/v1/`.
5. **Toda prueba nueva se muta.** Se revierte el arreglo que protege y se comprueba que falla con el mensaje esperado. Sin eso, las trampas 1 y 2 seguirían escondidas: el detector pasó en verde con el defecto presente hasta que se mutó.
6. **Volver atrás no es cambiar de página.** `page.goBack()` en la aplicación es una navegación dentro del mismo documento: `waitForLoadState('networkidle')` resuelve al instante, y React Router navega dentro de una transición, así que si se vuelve antes de que la pantalla de destino llegue a pintarse, React ni desmonta la anterior. La primera versión de «no vuelve a pedir el saludo al volver a entrar» pasaba en verde con la mutación que lo volvía a pedir (M2 de `flujo-del-estudiante`): contaba antes de que la reentrada existiera. Ahora espera a que Inicio se vea y a la recarga del hilo.

**La pila de verdad: `app.main.app` y un cliente que se va** (`backend/tests/test_saludo_con_la_pila_real.py`, 2026-09-26). El resto de pytest monta un `FastAPI()` con el router que prueba, sin los middlewares de `main.py`, y así nadie vio que `@app.middleware("http")` (un `BaseHTTPMiddleware`) hacía que `request.is_disconnected()` devolviera siempre `False`: el saludo sin historial se marcaba como dado aunque el proxy lo hubiera cortado (validación de `flujo-del-estudiante`, C1/P1). Estas pruebas pasan la petición por la app entera, a nivel ASGI —con un `receive` que entrega `http.disconnect` cuando el cliente cerró, como uvicorn— y con uvicorn de verdad en un puerto que elige el sistema, cerrando el socket mientras el modelo genera (con `httptools` y con `h11`). Caen si la redirección canónica vuelve a ser un `BaseHTTPMiddleware` o si el router deja de pasar `request.is_disconnected`. Desde el 2026-10-17 (cambio `saludo-con-latido`) exigen además, con uvicorn, que el saludo y el mensaje de un cliente que cerró el socket **dejen de generarse**; las mismas pruebas a nivel ASGI, con la versión 2.3 que anuncia uvicorn y con la 2.4, con la que Starlette no escucha la desconexión, están en `test_saludo_con_latido.py`. `test_redireccion_canonica.py` fija las redirecciones de ese middleware; se escribió antes de pasarlo a ASGI puro y pasaba con el viejo.

**El saludo que falla en el proveedor** (`backend/tests/test_saludo_que_falla.py`, 2026-10-18, tercera revisión de código). Un proveedor que falla al saludar —con un `ValueError`, sin texto o a mitad— ya no termina en `{"greeting": null}`, que el cliente lee como «ya se dio». En el servicio, con historial y sin él, `generate_greeting` lanza `SaludoFallido`, no guarda ni marca nada, deja su motivo en el log y el siguiente intento lo genera; con el motor sin configurar, el aviso es el que da el chat para el mismo fallo, que la prueba obtiene del propio chat. Por HTTP, con la aplicación mínima que no se traga las excepciones (`raise_app_exceptions=True`), el stream termina bien formado con `{"error": null}` o con el aviso, y un `ValueError` ajeno al proveedor también cierra con `{"error": null}`. Desde la cuarta revisión, `TestElSaludoQueNoLlega` fija lo mismo para un saludo que degenera, llega a su tope o sale sin texto, y que una recarga tras el saludo sigue dando `{"greeting": null}`. En vitest, `stores/__pruebas__/saludo-con-latido.test.ts` y `pages/__pruebas__/saludo-sin-historial.test.tsx` fijan qué aviso enseñan Chat y Voz.

**Pruebas contra PostgreSQL: la marca `postgres`** (`backend/tests/postgres/`, 2026-09-26). El resto de pytest corre sin base, con dobles, pero hay garantías que ningún doble imita: que un `SELECT … FOR UPDATE` haga esperar a una segunda conexión, o que un `UPDATE` condicionado lo decida la base. `test_sesion_atomica_en_postgres.py` prueba la carrera de dos conexiones sobre `sessions.meta` y el título condicionado. Se ejecutan solo si `PRUEBAS_POSTGRES_URL` apunta a una base **desechable** —con «prueba» o «test» en el nombre, para no lanzarlas por error contra la de desarrollo—; crean las tablas con los modelos si faltan y borran solo lo suyo. Sin la variable se saltan, que es lo que se quiere en una máquina sin base. **En el CI no se saltan** (desde el 2026-10-17, cambio `ci-completo`, Q-3): el job `postgres` (§5) las corre en cada push contra un PostgreSQL 18, con `PRUEBAS_POSTGRES_OBLIGATORIAS=1`. Con esa variable, una prueba `postgres` que se saltaría —porque falta la URL o porque la base no se llama como una desechable— hace fallar la recolección y dice por qué (`tests/postgres/conftest.py`, vigilado por `test_pruebas_postgres_obligatorias.py`); sin ella, en local, se siguen saltando. **PostgreSQL 16 o posterior**: el cron de las notas de revisión usa `pg_input_is_valid`, que no existe antes; producción tiene la 18.6. Una migración de datos nueva trae su prueba con filas aquí: migrar una base vacía, que es lo que hace el job, no la ejercita. Con Docker apagado, la base va en el Postgres nativo del 5432 (`create database mabel_flujo_pruebas` con la misma credencial que la de desarrollo):

```bash
cd backend && PRUEBAS_POSTGRES_URL=postgresql+asyncpg://…/mabel_flujo_pruebas \
  .venv/bin/python -m pytest tests/postgres -q
```

Para correrlas exactamente como el CI —migrando primero, y con el salto como fallo—: `docs/LOCAL_DEV_SETUP.md` §9.bis.

**La retención de conexiones contra PostgreSQL** (`test_conexiones_en_postgres.py`, 2026-10-17, compromiso de `capacidad-bajo-carga`). Con cinco mensajes a la vez esperando al modelo, con historial y sin él, ninguna conexión del pool puede estar `idle in transaction`; después los cinco terminan. Monta la app real a nivel ASGI con el motor y el pool reales (solo el proveedor es falso), y mira `pg_stat_activity`. Dos requisitos del entorno: `DATABASE_URL` tiene que apuntar a la misma base que `PRUEBAS_POSTGRES_URL` (el motor de la aplicación se crea al importarla; si no, la prueba se salta, y con las obligatorias, falla) y el usuario tiene que ver el estado de las sesiones ajenas, es decir, ser superusuario o `pg_monitor` (el del servicio del CI y el de desarrollo lo son; con otro rol `pg_stat_activity` las oculta, que fue el tropiezo de ③ con el usuario `readonly` de producción, y la prueba lo comprueba antes). La medición de 20 peticiones con un modelo de 30 s (`medir_pool_bajo_carga.py`) sigue siendo manual. Detalle: `docs/BACKEND_SERVICES.md` §7.

**Lo que los dobles emulan y `alembic check` no ve** (`test_restricciones_en_postgres.py`, 2026-10-17, Q-3). Dos garantías que dependen de la base y que ni el comparador de migraciones ni los dobles pueden afirmar. (1) **Borrar un estudiante**: sus sesiones, mensajes, consentimientos y preferencias se van en cascada, y sus eventos de seguridad (D-14) y las filas de bitácora que escribió se quedan con el usuario a `NULL`, de lo que dependen las cifras de seguridad y el orden de la limpieza de la bitácora de R-1. `tests/support.py` lo emula en `FakeAsyncSession.delete`; esta prueba borra una cuenta de verdad y es la que mantiene honesta esa emulación. (2) **Los tres roles** (D-29, migración 014): `users.role` y `audit_logs.actor_role` admiten `student`, `admin` y `clinical_reviewer`, y rechazan `superadmin`; `alembic check` no compara las restricciones CHECK. Se prueban estropeando la base con un `ALTER` (quitar una clave ajena, cambiar su acción de borrado, quitar una CHECK o dejarla sin `clinical_reviewer`): las siete variantes hacen caer la prueba.

**El cron L2 contra PostgreSQL** (`test_cron_l2_en_postgres.py`, `test_cron_l2.py`; 2026-10-17, Q-2). Lo que borra cada noche el `message_id` de los eventos de más de 30 días (Ley 1581, art. 4) no tenía ninguna prueba. Se lanza como lo lanza Railway (`python -m scripts.redact_old_message_ids`, en un proceso aparte) contra la base desechable: el límite de 30 días por los dos lados, la clave nula, el `payload` nulo, la segunda pasada, y que un evento escrito por `GuardrailsService.post_filter` no conserve **el id del mensaje en ninguna parte del `payload`** con ningún nombre de clave (el fallo silencioso: si el escritor guardara el id como `mensaje_id`, el cron saldría con 0 cada noche sin redactar nada). Sin base, `test_cron_l2.py` fija que una conexión caída sale con 1 y escribe `ERROR`, que Railway registra como corrida fallida. Detalle en `docs/DATA_RETENTION_POLICY.md` §10.

**Los SQL que ejecuta el PO, y la limpieza de los datos de prueba** (2026-10-18, decisión 5). Sin base, `test_limpieza_de_datos_de_prueba.py` lee los cuatro bloques de `backend/scripts/*.sql`: ni `?` ni clases entre dos puntos, que DBeaver puede tomar por parámetros, un solo bloque `DO` y en ensayo; la lista de tablas de la limpieza tiene que ser la del modelo, cada tabla se vacía entera, se conserva entera o tiene su propio `DELETE`, y las que se vacían van antes que aquello de lo que cuelgan; y su fila en la bitácora la firma administración y solo lleva claves sin datos personales. `test_vocabulario_de_la_bitacora.py` y `test_claves_de_la_bitacora.py` leen además el `INSERT INTO audit_logs` de esos bloques, con su acción y las claves de su `detail`. Contra PostgreSQL, `tests/postgres/test_limpieza_de_datos_de_prueba_en_postgres.py` ejecuta la limpieza en una **base propia de cada prueba, con el esquema de producción**: una plantilla migrada una vez por módulo con `alembic upgrade head`, en un proceso aparte como el job `postgres` del CI, y copiada para cada prueba (`CREATE DATABASE … TEMPLATE`), porque el bloque vacía las tablas de la base en la que corre y la de pruebas es compartida. Hasta el 2026-10-18 (tercera revisión de código) era un esquema propio con las tablas de `create_all`, y lo que solo declaran las migraciones —acciones de borrado, CHECK, índices parciales, disparadores, las filas que siembran— no se ejercitaba; comparados con `pg_dump` ese día, los dos esquemas solo diferían en `alembic_version` y la extensión `pgcrypto`, así que el cambio es preventivo, y `test_la_base_es_la_de_las_migraciones` fija que la base está en la última migración y tiene lo que solo siembran ellas. Necesita un rol que pueda crear bases (el del CI y el de desarrollo pueden). Sobre un escenario con un poco de todo, encima de lo que siembran las migraciones: el ensayo da las cifras exactas tabla por tabla sin cambiar una fila; aplicado, deja exactamente al personal con sus preferencias, su consentimiento y sus enlaces sin usar, la configuración, el consentimiento publicado y la bitácora que documenta la configuración y los roles del personal, y su propia fila, que la vista del administrador enseña entera; **y cada fila que se queda, idéntica a como estaba**, comparada por su clave primaria, porque la guarda de recuentos del bloque solo ve filas que desaparecen, no un `ON DELETE SET NULL` ni el `UPDATE` de un disparador (con el `UPDATE` de un consentimiento o de un enlace del personal dentro del bloque, la versión anterior de la prueba pasaba en verde); repetido, conserva la fila de la primera, no cambia nada de lo que se queda y no escribe otra si ya no hay nada que borrar; y cada una de las cinco guardas aborta sin cambiar nada. La primera, desde el 2026-10-18, también con una cuenta de administración retirada (deshabilitada), y con la consulta de las cuentas activas en su `HINT`; hasta ese día la aceptaba, y la fila de la limpieza quedaba firmada por una cuenta inactiva. Con esa guarda, la quinta (ninguna cuenta de administración activa al terminar) solo se alcanza si algo la deshabilita mientras corre el bloque, y así se prueba: con un disparador.

**El retiro del estudio** (2026-10-18, cambio `retiro-del-estudio`, decisión 63). `test_retiro_del_estudio.py` fija, sin base, que el servidor ya no guarda ni lee los instrumentos del estudio: ninguna ruta de importación ni `GET /admin/metrics/study` en el OpenAPI (el CSV con `tab=study` da 422 y no deja fila `export_data`), el Resumen sin `sus_avg` ni consultas a las tablas, `study_import` fuera de `ALLOWED_ACTIONS`, y ningún módulo de `app/` que nombre lo retirado ni importe `scipy` (se leen nombres, importaciones y cadenas del AST; los comentarios y los docstrings no cuentan). Del esquema: el modelo no define `survey_responses` ni `empathy_ratings`, ninguna clave foránea apunta a ellas, y la forma de la migración 016 (cuelga de la 015, cabeza única, `DROP` sin `CASCADE` tras un `lock_timeout` con `SET LOCAL`, bajada que las recrea con sus cuatro índices y `empathy_ratings.updated_at`). Su ejecución la prueba el ciclo de Alembic del job de CI y la corrida a mano que anota `tasks.md` (`upgrade`, `downgrade -1`, `pg_dump -s` idéntico, el aborto a los 10 s con una lectura abierta sobre `users`). `TestLoQueSeQueda` impide que el retiro se lleve los grupos de cuentas, la Satisfacción o el bloqueo del estudio. Se retiraron `test_datos_de_investigacion.py` (el detector de lecturas de las dos tablas) y las cinco pruebas de la comparación pre/post de `test_estadistica_de_la_tesis.py`; queda la del día de Bogotá.

**El modelo falso** (`frontend/e2e/modelo-falso.mjs`, 2026-09-26). Un servidor compatible con OpenAI, en Node y sin dependencias, que responde siempre lo mismo: al saludo un saludo, al titulado un título y a un mensaje «Respuesta de prueba N: te leí «…»», con N el número de turnos del estudiante que recibió. Desde el 2026-10-17, a un mensaje con la marca `[e2e:derivacion]` responde como deriva Mabel v1 («¿Estás en un lugar seguro ahora mismo? Si lo necesitas, llama a la Línea 106.»), para `sos-por-derivacion.spec.ts`; `test_modelo_falso_de_las_e2e.py` comprueba que la segunda capa reconoce esa respuesta. Anota lo que recibe en `GET /registro` (y `DELETE /registro` lo vacía), incluidos los sondeos de `GET /v1/models`. Playwright lo arranca solo en el 8031 (`webServer` de `playwright.config.ts`). El backend de las e2e tiene que estar conectado a él, con el proveedor OpenAI-compat (`llm_provider_active = mabel_gemma4` en la base local):

```bash
cd backend && LLM_BASE_URL=http://127.0.0.1:8031/v1 LLM_API_KEY=clave-falsa LLM_MODEL=mabel-falso \
  PYTHONPATH=. .venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Las demás pruebas interceptan `/greeting` y `/messages` en el navegador, así que no les afecta. `saludo-sin-historial.spec.ts` comprueba antes de pedir nada que el sondeo de `/llm/health` llega al modelo falso, y se detiene si no: contra un modelo de verdad, un saludo sería una generación en GPU. Por qué no un proveedor falso en `services/llm/`: sería código de producción que `system_config` podría activar. `backend/tests/test_modelo_falso_de_las_e2e.py` comprueba que el adaptador real lee su stream, incluido el trozo final de `usage`.

### 4.5 E2E del panel de administración (2026-09-22)

Hasta esta fecha el panel no tenía **ninguna** prueba de extremo a extremo: lo que se había validado de él se validó con guiones de un solo uso que se borraban al terminar. **Conteo al 2026-09-23, tras R-1 y R-4: 595 pruebas de backend (pytest), 371 de frontend (vitest) y 121 de extremo a extremo, 51 de ellas del panel.** Al 2026-09-26, tras el cambio `red-de-pruebas-y-ci`: **639 de pytest y 372 de vitest**; tras `fijar-dependencias`, **648 de pytest**, con las 121 e2e de entonces en verde contra un backend en Python 3.11 con las versiones de `requirements.lock` (FastAPI 0.141.1, Starlette 1.7.0, SQLAlchemy 2.1.1), arrancado con la cadena del `CMD` de la imagen. Tras `privacidad-y-auditoria`: **684 de pytest, 383 de vitest y 122 e2e (52 del panel)**, las 122 en verde contra el mismo backend. Las 44 de backend nuevas vigilan en su cableado las guardas que se podían invertir sin que nada fallara: la identidad en la cola de crisis, la puerta de consentimiento, la revocación y el borrado real con `solo_uso`, todas las exportaciones CSV sin clave, la detección de riesgo antes del límite, el título sin historial y qué guiones viajan en la imagen; cada una se validó por mutación (M1-M16 y D1-D4 del diseño del cambio). Tras `capacidad-bajo-carga`: **705 de pytest**, con las 383 de vitest y las 122 e2e en verde contra el backend de la rama (las e2e, antes de las correcciones de la validación, que solo tocaron pruebas y documentos). Las 21 de backend nuevas vigilan que ninguna transacción siga abierta mientras el modelo genera, al empezar y en cada trozo de la respuesta (chat con y sin historial, saludo con y sin historial, titulado, y `/llm/health` por el ping y por la caché, con los repositorios reales sobre una `FakeAsyncSession` que sabe si hay una transacción abierta), las opciones del pool, bcrypt fuera del event loop en sus cinco caminos, el tope de `focus` y el aviso de varios procesos. **17 de las 21** caen con alguna mutación de su diseño (M1-M9, M3b y M4b). Las otras cuatro son controles sin mutación propia: el titulado, que ya llegaba sin transacción; los dos casos de `focus` que se aceptan (ocho valores y el texto de un solo valor), y el valor no numérico de `WEB_CONCURRENCY`, que no llega a la condición del aviso. La capacidad con carga real no cabe en el CI, que no tiene Postgres: se mide a mano con `backend/scripts/medir_pool_bajo_carga.py`. Tras `espera-en-frio`: **415 de vitest y 128 e2e (52 del panel)**, con las 705 de pytest, las 128 en verde en la rama del cambio. Las 32 de vitest nuevas vigilan los dos perfiles de la espera del modelo (caliente y arranque en frío): que se elijan por el estado del modelo y se reevalúen en cada sondeo, que la etapa no retroceda dentro de un perfil y que un fallo del caliente ceda ante el frío descubierto tarde, que en frío no haya cuenta atrás por segundos ni ningún aviso de fallo antes del tope, y que ninguna cifra entre en la región viva. Las 6 e2e nuevas (`e2e/espera-en-frio.spec.ts`, con `page.clock`) cubren el saludo que escala en Chat, la espera del saludo en Voz con el micrófono deshabilitado desde el montaje, y el error del servidor o el corte del proxy, que terminan la espera con el aviso de siempre. Tras `flujo-del-estudiante`, con las correcciones de sus dos validaciones: **768 de pytest** (765 en el CI y en local sin `PRUEBAS_POSTGRES_URL`: las 3 de la marca `postgres` se saltan), **487 de vitest y 138 e2e (52 del panel)**, las 138 en verde en la rama del cambio con el backend conectado al modelo falso. `espera-en-frio.spec.ts:447` caía a veces por una carrera de la propia prueba —adelantaba el reloj en cuanto «Hablar» estaba deshabilitado, que lo está desde el montaje, sin esperar a que el saludo estuviera en vuelo—; ahora espera la píldora «Mabel está despertando…» y el estado de espera de la figura, y pasó 10 de 10 (5 con Vite en caliente y 5 en frío). La validación añadió 28 de backend: las redirecciones al dominio canónico (13, escritas antes de pasar su middleware a ASGI puro), la pila de verdad con un cliente que se va (5), las firmas truncadas, alteradas o no ASCII y el mensaje de un turno sin respuesta (8), y la marca del saludo después del modelo y no si falla (2); 11 de vitest: Voz desmontada con el saludo en vuelo, el hilo de otra conversación, el doble 401, la firma de un turno fallido y la carga diferida que se recupera tras un despliegue; y 1 e2e, que separa el chat de Voz y mide a Mabel con dos turnos en cinco tamaños. La segunda validación, 7 de vitest más: la carga diferida sin bucle cuando el marco carga y la página falla, sin recargar por errores de ejecución y pidiendo antes la versión nueva al service worker (con uno simulado), y el saludo que llega con otra conversación abierta; y endureció dos: el detector de usos, con un fragmento tal como lo deja el prettier del repo (operadores al final de la línea), y el turno sin respuesta, que parte de turnos firmados. Las 35 de backend nuevas cubren el contrato del saludo, las escrituras de `sessions.meta` y el título condicionado (con dobles y contra PostgreSQL), el modelo falso de las e2e, la memoria sin historial con turnos firmados y el saludo único por conversación, más un caso en `test_conexion_libre_durante_el_modelo.py`: la marca del saludo sin historial no retiene la conexión mientras el modelo genera. Las 54 de vitest nuevas cubren el saludo en memoria, los errores de sesión en el `fetch` del chat y en el interceptor, la fecha inválida de la ficha, los usos de color bajo 4,5:1 en el código del estudiante (y el turno atenuado del modo voz), la memoria del store (firmas, `contexto`, topes, un evento partido entre lecturas) y el aviso sin historial. Las 9 e2e nuevas: `saludo-sin-historial.spec.ts` (5, contra el modelo falso) y `contraste-del-estudiante.spec.ts` (4, axe en Chromium). Cada guarda se validó por mutación (M1-M17 del diseño y las que añade `tasks.md` del cambio), incluidas tres sobre las e2e: el cliente sin `contexto`, el servidor sin la marca del saludo y la zona de controles de Voz de vuelta en fila. Integrados ③ a ⑥ en `release/testing` (`796df15`): **1741 de pytest** (1738 y las 3 de PostgreSQL, que se saltan sin `PRUEBAS_POSTGRES_URL`; 927 son el corpus de identidad de `costura-del-proveedor` en tres troceados), **487 de vitest y 138 e2e (52 del panel)**. Tras `limpieza-previa`, con las correcciones de su validación: **1783 de pytest** (1780 y 3 saltadas), en Python 3.11 y en 3.14, **491 de vitest** y las mismas 138 e2e. Las e2e no se corrieron, porque el cambio no toca la interfaz. Las 42 de backend nuevas vigilan tres cosas:
- la configuración (4): ningún campo inerte, la plantilla de entorno, la clave desconocida en el `.env` y la variable retirada en el entorno;
- el acceso a los datos del estudio (30): la guarda, que exige el filtro sin condición, como término conjuntivo y sobre la columna de la persona, y 29 formas sintéticas que fijan qué acepta su detector;
- la estadística de la tesis (8): contra el conjunto `sleep` de Student, valores de tabla y el umbral 0,05 de Shapiro.

Las 4 de vitest vigilan `isStaffRole` y su sincronía con `_STAFF_ROLES`. **45 de las 46 caen con alguna mutación**: M1-M11 del diseño con sus variantes, V-P1, V-P2 y V-P4 de la validación, y DT1-DT13 y DA1-DA8 sobre el propio detector, una por cada forma sintética. La otra es un control sin mutación posible: `test_una_variable_retirada_en_el_entorno_no_rompe_el_arranque` fija un comportamiento de pydantic-settings del que depende el despliegue, que ignora en el entorno una variable que `Settings` no declara, y ningún cambio del código de la aplicación lo rompe. La primera versión de este párrafo decía «cada una se validó por mutación», y no lo cumplían tres (C3 de la validación).

Tras `seguridad-del-estudiante`, con sus tres validaciones e integrado sobre `limpieza-previa`: **2140 de pytest (2137 sin `PRUEBAS_POSTGRES_URL`), más 16 fallos esperados, 534 de vitest y 138 e2e** (357 y 43 nuevas de este cambio). Lo nuevo de backend: la regla común de número marcable, con una tabla de casos en JSON que recorren pytest y vitest (`TestReglaMarcable`) y la coherencia de los dos respaldos (`TestCoherenciaConElPanel`); la paridad sin red del banco de prompts en modo producción con `ChatService` (`test_banco_modo_produccion.py`); y el vocabulario de riesgo (`test_vocabulario_de_riesgo.py`), con bancos versionados en `tests/datos/`. De los 16 fallos esperados, 13 son las frases que aún se escapan de la propuesta (Q-7: ya no se ponen rojas al mejorar); dos son umbrales que no se cumplen y son estrictos hasta que decida el PO: el de reservadas (50 % frente al 80 % aprobado) y el de falsos positivos en el banco documentado (2 de 10, el precio de conservar «morir»); y el último, también estricto, una diferencia del chat que halló la paridad del banco sin historial y queda fuera del cambio: si la respuesta degenera antes de soltar nada, el `error` no trae la firma del mensaje y ese mensaje no vuelve como contexto. Lo nuevo de vitest: la misma tabla de la regla, el panel SOS con líneas cortas y el editor de Configuración. 24 mutaciones, las M1-M5 del diseño incluidas: todas caen con su prueba. La validación del cambio añadió la no regresión del vocabulario frente a producción, la lista exacta de sus falsos positivos y una frase de uso corriente por clave; el saludo en la paridad del banco, con historial y sin él, y los criterios de aceptación calculados sobre lo visible; los espacios raros en la tabla común, y el panel SOS al reabrirse con la configuración caída. Con 26 mutaciones más, que caen todas con su prueba. La segunda validación añadió una muestra de 30 frases de la clase de ideación con «morir» a la no regresión (se conserva «morir»), la prueba de que lo que se lista como regresión aceptada lo es de verdad, una frase de uso para cada clave que se había declarado sin él, las dos ramas del saludo que faltaban en la paridad del banco (cortado por identidad y fallido) y el panel SOS con la respuesta tardía de una apertura anterior. Con 14 mutaciones más, que caen todas. Con los cuatro cambios del modelo que aprobó el PO (grupo 9 del mismo cambio: razonamiento apagado, tope de 1000 fichas y ventana a la medida de la ranura, segundo freno de bucles y plazo total de 225 s para el arranque en frío) integrados: **2267 de pytest (2264 sin `PRUEBAS_POSTGRES_URL`), más 15 fallos esperados, 534 de vitest y 138 e2e**. Las 126 nuevas del grupo 9 están en `tests/test_comportamiento_del_modelo.py`; 88 pasan el segundo freno por las respuestas reales del banco (7 degeneraciones y 81 normales, en `tests/respuestas_del_banco.py`). Fijan los valores que decidió el PO: 1000 y 64 fichas, 225 s, 70 % de letras y 15 signos. Validadas con 103 mutaciones. La divergencia del chat sin historial que la paridad del banco marcaba como fallo esperado estricto pasó a ser una prueba normal: la arregló el propio grupo (9.7). Con la Línea 155 rotulada (decisión del PO del 2026-09-26): **2268 de pytest y 538 de vitest**. Las pruebas nuevas son `test_el_bloque_de_produccion_escribe_las_lineas_del_respaldo_con_su_nombre` y cuatro casos en `respaldo-de-crisis.test.ts`: cada línea del respaldo dice a qué servicio llama, y la 155 lleva su rótulo. Todas caían antes del cambio. Con `seed_admin.py`, que ya no pisa la contraseña del administrador en cada despliegue (decisión del PO del 2026-09-26): **2280 de pytest**. Las 12 nuevas están en `tests/test_seed_admin.py`, y prueban el guion por su entrada real, con las variables de entorno y `FakeAsyncSession`. 9 caían antes del cambio. Tres mutaciones caen y quedan restauradas idénticas: quitar la fila de la bitácora, aceptar cualquier valor de `ADMIN_RESET_PASSWORD` y volver al comportamiento de antes. Con el grupo 7 de `limpieza-previa` (opcionales P2 que el PO pidió el 2026-09-27), tras retirar `update_system_config` (7.2): **2281 de pytest y 539 de vitest**. Las dos pruebas nuevas son de la Bitácora:
- `test_vocabulario_de_la_bitacora.py`: cada acción de `ALLOWED_ACTIONS` tiene quien la escriba, leído del AST. Caía antes del cambio, con `update_system_config`.
- `test_vocabulario_de_la_bitacora.py::test_nada_escribe_una_accion_fuera_del_vocabulario`: al revés, toda acción que se escribe está en el vocabulario (revisión del grupo 7).
- `filtro-de-acciones-de-la-bitacora.test.tsx`: el filtro solo ofrece acciones de ese vocabulario. No podía caer antes: el filtro y el vocabulario coincidían, y el defecto estaba en el vocabulario.

Seis mutaciones caen y quedan restauradas idénticas: devolver la acción al vocabulario (también con una lectura suya que no es escritura), devolverla al filtro, y quitar al detector cada una de sus tres vías (el `if` en línea, el nombre asignado y el ayudante que pasa la acción).

Con la versión de la app (7.4 de `limpieza-previa`): **2283 de pytest y 546 de vitest**. `test_despliegue.py` exige que la etapa del frontend del `Dockerfile` declare `ARG RAILWAY_GIT_COMMIT_SHA` y construya con `VITE_APP_VERSION`, `utils/__pruebas__/version-de-la-app.test.ts` fija el hash corto y «compilación local» sin hash, y `pages/admin/__pruebas__/version-en-configuracion.test.tsx` pinta la fila de Configuración con `vi.stubEnv`. Nueve mutaciones, contando las cinco de la revisión del grupo 7 (el `ARG` después del build, `;` y `&&` entre la variable y npm, y una fila que pinta otra cosa).

Con «Cambiar contraseña» en el panel (2026-10-13): **2290 de pytest, 558 de vitest y 147 e2e, 60 de ellas del panel**. `admin/__pruebas__/cambiar-contrasena-desde-el-panel.test.tsx` (8) monta `AdminLayout` entero; `panel-estados.spec.ts` gana ocho casos, que miden lo que jsdom no puede: que el diálogo ocupa la pantalla del móvil, que el cajón no lo tapa, que el foco vuelve a un botón que se ve y que el menú cerrado ni recibe el foco del teclado ni se lo queda al cerrarse; y `test_contrasena_del_personal.py` (7) atraviesa `app.main.app` con cuentas de los tres roles. Con el botón se adelantó un defecto que ya estaba anotado, desde el 2026-09-27, en el cambio pendiente `sesion-y-cabeceras` (decisión D6), leído en el código y sin reproducir: el servidor respondía 401 a una contraseña actual mal escrita, el cliente toma el 401 de una ruta con sesión por sesión caducada, y a quien se equivocaba le cerraba la sesión, también al estudiante en producción. Ninguna prueba lo veía: las de vitest sustituían el cliente con su interceptor, y las del servidor miraban el código de respuesta sin saber qué hace el navegador con él. Ahora lo miden tres: `settings/__pruebas__/cambio-de-contrasena.test.tsx` (4), que pasa por axios de verdad con el adaptador de `src/test/adaptador.ts`; `contrasena-actual-incorrecta.spec.ts`, contra el servidor, con la cuenta de pruebas del estudiante —antes del arreglo recibía un 401, se quedaba sin token y veía «Sesión expirada»—; y `test_fuera_del_inicio_de_sesion_solo_el_middleware_responde_401`, que lee las fichas del código de `app/` para que la regla valga en cualquier ruta. Treinta y una mutaciones caen y quedan restauradas idénticas. Quince en vitest: el botón solo para el administrador, el botón sin efecto, el cajón que no se cierra al abrir el diálogo, el cierre que no mueve el foco, el que actúa con el cajón ya cerrado, la referencia sin enganchar, el diálogo que nunca abre, el que vuelve a esperar un 401, el que sigue montado al cerrarse, el que se deja cerrar con una petición en curso, la guarda que no mira el envío del enlace, «Cancelar» encendido mientras guarda, las dos peticiones sin plazo y la ruta eximida en el interceptor. Ocho en las e2e: el cajón abierto bajo el diálogo, el cierre que no mueve el foco, el diálogo pintado dentro del cajón, el revisor sin botón, el diálogo que espera un 401, el cliente que toma el 403 por sesión caducada, el menú cerrado sin `inert` y el menú inerte también abierto. Ocho en pytest: una guarda de rol en el decorador de la ruta, la bitácora que anota siempre `student`, la contraseña incorrecta de vuelta al 401 —con la constante y con el número—, otro router que responde 401 con una sesión válida, la constante importada suelta en un módulo, el 401 escrito con `HTTPStatus` y uno que solo se documenta en un decorador.

Con los arreglos de la tercera ronda (2026-10-13, cambio `arreglos-de-la-ronda-3`): **2412 de pytest, 616 de vitest y 147 e2e**. Lo nuevo: `test_tope_del_correo.py` (8, por `app.main.app`: un correo de más de 254 caracteres no llega al limitador ni a la bitácora); `TestUnaRespuestaVaciaEsUnTurnoSinRespuesta` en `test_cierre_del_turno.py` (21) y el saludo sin texto en `test_proveedor_vigilado.py` (7), con las siete formas de «nada que leer»; las dos pruebas que fijan en 3 el umbral del primer freno, que ninguna fijaba; `test_el_banco_mide_la_degeneracion_como_produccion`, sobre las 81 respuestas normales y las 7 degeneraciones reales; `test_firma_de_turnos.py` (14: la clave derivada con su etiqueta, la comparación en tiempo constante y los roles que se firman) y `new_version_required` en `test_puerta_de_consentimiento.py`; `resumen-no-despierta-al-modelo.test.tsx` (5), con el gancho real y temporizadores falsos, incluido el seguimiento acotado mientras el modelo despierta; `errores-de-validacion.test.ts`; y **un trinquete de ortografía por lado**, `test_ortografia_de_los_textos.py` (67 casos) y `src/test/ortografia-de-los-textos.test.ts` (48), que comparten el diccionario `src/test/ortografia-palabras.json` y fallan si un texto que lee una persona vuelve a salir sin tilde, sin eñe o sin su signo de apertura. No miran los prompts del modelo ni los patrones de detección, que buscan formas sin tilde a propósito. El diccionario es una lista cerrada: una palabra que no esté en él no se detecta, y se añade cuando aparece. Veintitrés mutaciones caen y quedan restauradas idénticas (A1-M1 a A1-M23, en el `tasks.md` del cambio).

Con las dos vistas de un evento (2026-10-13, cambio `eventos-sin-llaves`): **2493 de pytest (8 de ellas contra PostgreSQL), 634 de vitest y 149 e2e**. `test_eventos_sin_llaves.py` (69) atraviesa la ruta y los servicios reales con los datos sustituidos, y su `TestLaReproduccion` es el ataque entero de R3-1: crea un reporte y busca cualquier valor común entre lo que entrega Reportes y las cinco salidas del administrador (la cola, su PATCH, su CSV, el Resumen y el CSV de Seguridad). Varias son de lo que no viaja en ningún campo: que el Resumen no acota ninguna consulta de eventos en un instante que no sea una medianoche de Bogotá (una ventana de 24 horas decía la hora de cada evento al vaciarse), que el filtro por fechas corta el día donde lo corta lo que se ve, que la cola, el Resumen y los dos CSV ordenan por día de Bogotá y después por identificador (`_afirmar_orden_por_dia_de_bogota` lee la zona y la unidad en los parámetros de la sentencia, porque en el texto no están), y `TestNadaCuentaPersonas`, que lee el SQL de la pestaña Seguridad, del Resumen y del CSV y falla si alguna consulta cuenta o agrupa los eventos por persona, con una contraprueba de que el patrón reconoce lo que busca. `TestUnPayloadConOtraForma` (23) y `TestAnotarUnEventoConOtraForma` (6) dan por hecho que `payload` es JSONB libre: un `payload` que no es un objeto no tumba ninguna salida ni el `PATCH` con nota, y la gravedad se lee igual en las cuatro, y en el detalle de la ficha. `tests/postgres/test_eventos_sin_llaves_en_postgres.py` (5, se saltan sin `PRUEBAS_POSTGRES_URL`) comprueba lo que decide la base: el orden por día de Bogotá y después por `id`, la paginación, el filtro por día, la cifra de hoy con el reloj parado a mediodía, y que la consulta que ordena y el servicio que pinta leen la misma gravedad de veinte `payload` distintos, entre ellos una cifra que no es ASCII y un número que no cabe en un entero. `test_bitacora_para_el_administrador.py` gana las notas de la revisión (7). En el cliente, `cola-sin-llaves.test.tsx` (9) y las pruebas del día sin hora en `formato-de-fechas.test.ts`, una de ellas con la zona de Bogotá fijada: `new Date('2026-10-13')` es la medianoche de UTC, y allí es todavía el día 12. Dos casos nuevos de `panel-estados.spec.ts` miden con axe la cola sin llaves, que la base local puede no tener. Cuarenta y cinco mutaciones (A2-M1 a A2-M47; la 16 y la 17 eran de una cifra de personas con eventos que el cambio retiró antes de salir). Lo que solo se comprueba contra PostgreSQL no lo ve el CI hasta `ci-completo`; por eso el día de Bogotá del orden y de la cifra de hoy tienen además su prueba sin base.

Con los eventos sueltos (2026-10-13, cambio `eventos-sueltos`): **2502 de pytest (9 de ellas contra PostgreSQL), 637 de vitest y 150 e2e**. `test_eventos_sueltos.py` (10) prueba propiedades y no campos: cada salida del administrador (la cola, su PATCH, su CSV, el Resumen y el CSV de Seguridad) entrega exactamente lo mismo antes y después de poner `session_id` y `user_id` en nulo, como hace la base al borrar una conversación o una cuenta; y la pestaña Seguridad y su CSV lanzan las mismas consultas, con los mismos parámetros, con dos conjuntos de investigación distintos. Las dos fallaban con el código anterior. Para compartir el montaje sin importar fixtures (ruff los toma por redefiniciones), `test_eventos_sin_llaves.py` expone `montar_datos`. `test_cifras_de_seguridad_de_la_tesis.py` (2) comprueba que cada consulta del script de las cifras de la tesis lleva el filtro de la investigación y que solo imprime agregados, y `tests/postgres/test_cifras_de_seguridad_en_postgres.py` (1), que cuenta personas y no eventos, con filas de verdad. En el cliente, `eventos-sueltos.test.tsx` (4); las pruebas de la vista por conversaciones (`cola-sin-llaves`, `cola-de-crisis-al-fallar`, `estados-de-eventos-en-el-panel`) entran ahora como revisión clínica, que es quien la tiene. En `panel-estados.spec.ts`, el caso del servidor caído corre con los dos roles. Trece mutaciones (A3a-M1 a A3a-M13; la 13, la de la tasa de la tesis, contra PostgreSQL).

Con los alcances del administrador (2026-10-17, cambio `alcances-del-admin`): **2563 de pytest (11 de ellas contra PostgreSQL), 671 de vitest y 155 e2e**. `test_checkin_fuera_del_panel.py` (6) prueba la propiedad y no los campos: una sesión que guarda cada sentencia recorre el Resumen, las cinco pestañas de Métricas y los CSV, también con grupo, y ninguna sentencia nombra `checkin_payload` ni `checkin_completed_at`; otra lee el código de `services/admin/` y `routers/admin/` y falla si alguno nombra esas columnas fuera de un comentario. Los check-ins de la tesis tienen `test_checkins_de_la_tesis.py` (20: filtra por la investigación, sin fechas ni identificadores ni texto libre, etiquetas sorteadas, la primera respuesta y las marcas `editado` y `tardio`) y, con filas de verdad, `tests/postgres/test_checkins_de_la_tesis_en_postgres.py`. `test_alta_de_revision_clinica.py` (18) atraviesa la ruta real: la cuenta con el rol y sin contraseña que alguien conozca, su fila, el enlace de 72 horas que sirve para entrar y deja de servir al usarse otro o al retirar el rol (con filas de verdad, `tests/postgres/test_enlaces_de_contrasena_en_postgres.py`), el 409 también con dos altas a la vez, y solo el administrador. `test_avisos_de_cambio_de_rol.py` (7) y `test_seed_admin.py::TestAvisaYDejaFila` (4) fijan que cada cambio de rol se le avisa a la cuenta, después del commit y sin el motivo, y que todas las plantillas escapan lo que interpolan. En el panel, `checkin-fuera-del-panel.test.tsx` (5), `cambio-de-correo-institucional.test.tsx` (5), `alta-de-revision-clinica.test.tsx` (19) y, en `tokens-de-color.test.ts`, el contraste de los cuatro tipos de aviso; en `panel-estados.spec.ts`, cinco estados nuevos con axe: el correo de fuera, el alta abierta y terminada, Bienestar sin check-in y el Resumen sin «Cómo se sienten». Las pruebas nuevas fallaban con el código anterior; caen 32 mutaciones (A3b-M1 a M32, `openspec/changes/archive/2026-10-17-alcances-del-admin/tasks.md`). Se retiró `test_el_ic95_usa_t_de_student`, con `_ci95`: solo la usaba el resumen del ánimo.

Con las exportaciones y el listado de usuarios del panel (2026-10-17, cambio `rendimiento`, E-4; sus recuentos en los globales los pone quien integra). **Backend**: `test_consultas_del_listado_de_usuarios.py` cuenta las sentencias del listado con 3 y con 30 usuarios, con y sin filtro de consentimiento (hoy 9 y 63 sin filtro: 3 + 2N); `test_exportaciones_sin_offset.py` mira, sobre la sentencia compilada con el dialecto de PostgreSQL, que reportes y cola lean con una sola consulta sin `OFFSET` ni `count(*)`, que la bitácora avance por clave `(created_at, id)` en lotes de 500 sin ellos, y que la exportación filtre con el mismo `WHERE` que su listado, filtro por filtro (el filtro y el orden se comparten en una función del repositorio, y esta prueba es la que dice que no se separan); `test_exportacion_suelta_la_conexion.py` comprueba, con `FakeAsyncSession.transaccion_abierta`, que cada trozo del CSV de la bitácora sale sin una transacción abierta. Los dobles de las pruebas de privacidad de las exportaciones (`test_espacios_de_seudonimos.py`, `test_bitacora_para_el_administrador.py`, `test_eventos_sin_llaves.py`) ofrecen ahora los dos caminos, el de páginas y el nuevo, y `test_orden_de_la_bitacora.py` vigila el corte fijo sobre los lotes. **Contra PostgreSQL** (`tests/postgres/`, se saltan sin `PRUEBAS_POSTGRES_URL`): `test_listado_de_usuarios_en_postgres.py` fija el estado de consentimiento, el total de conversaciones, la última, el orden y el total del listado, con los cuatro estados, un usuario con dos consentimientos en cada orden, cuentas sin conversaciones, dos con la misma fecha de alta y personal, sin filtro y con cada uno, en varias páginas; `test_consentimiento_empatado_en_postgres.py` (2) exige que el listado y la ficha den el mismo estado de consentimiento, y el de la regla (`accepted_at` y después `id`, descendentes), con dos consentimientos empatados al microsegundo; `test_exportaciones_por_clave.py` comprueba que las 250 filas con la misma marca salen una vez cada una, que la bitácora de 1 250 filas (250 con la misma marca, a caballo de dos lotes) sale entera y en el orden del listado, y que los reportes, la cola de crisis y la bitácora salen **byte a byte** iguales al CSV que se construye a mano de lo sembrado. Las dos se escribieron antes del arreglo y pasaron con el código de entonces. Se miden con `backend/scripts/medir_exportaciones.py` (base desechable local, datos deterministas: dos corridas con los mismos argumentos dan los mismos archivos, y la suma de verificación de cada CSV coincidió antes y después a 10 000 y a 50 000 filas). **Frontend** (E-3b): `peso-del-avatar.test.tsx` (7) mide lo que pide Home sumando con gzip los archivos de `public/` que el componente solicita de verdad, que Home pide solo lo que pinta, que donde habla precarga las diez bocas, que la de escuchar se pide al usarla, que ninguna capa lleva números con más de dos decimales y que cada capa conserva su lienzo; lee las capas con `import.meta.glob(…?raw)` y comprime con `CompressionStream`, para no meter los tipos de Node en el `tsconfig` de la aplicación. La fidelidad del dibujo la mide `frontend/scripts/comparar-capas-del-avatar.mjs` en un Chromium de verdad (no es una prueba del CI).

| Archivo | Qué garantiza |
|---|---|
| `panel-accesibilidad.spec.ts` | Las 8 pantallas del panel —las siete del administrador y la cola del revisor clínico; eran ocho hasta que se retiró «Cargar datos del estudio» el 2026-10-18— a 1440 y 768 px: cero violaciones de axe (WCAG 2.2 AA + buenas prácticas, **contraste incluido**), un solo `h1`, ningún salto de nivel y el título de la pestaña. Además las otras tres pestañas de Métricas, el enlace de salto al contenido y que las utilidades de Tailwind lleguen a los controles |
| `panel-estados.spec.ts` | 24 estados con axe —ficha de usuario y sus diálogos, acción masiva, filas desplegadas, cola por grupos y en lista, ficha del estudiante para revisión clínica, servidor caído, búsqueda vacía, Seguridad con un grupo elegido (desde el 2026-09-26), el texto del consentimiento desplegado, menú móvil, «Cambiar contraseña» abierto para los dos roles, en móvil y con el aviso de contraseña incorrecta (desde el 2026-10-13)— y doce comportamientos que axe no ve: ocho de teclado; de «Cambiar contraseña», que se abre sin ratón y devuelve el foco y que al guardar avisa y se cierra; y del menú en móvil, que cerrado no recibe el foco del teclado y que al cerrarse lo pasa al botón que lo abre. No los pinta todos: las dos violaciones de CAL2-03 están en estados que no mide (`docs/ADMIN_PANEL.md` §13.5) Desde el 2026-10-18: la cola en un móvil con los dos roles, Reportes con y sin severidad, el consentimiento largo (simulado), el Resumen con pendientes y apagar la detección con el teclado; sin la pestaña Estudio, retirada. 50 casos ese día |
| `panel-responsive.spec.ts` | El panel en los 17 tamaños de la decisión 51, de 320×568 a 2560×1440, con las pantallas desplegadas: sin desplazamiento lateral, sin controles que se pisan, sin texto cortado, sin controles inalcanzables, con zonas táctiles de 24 px y, a 1920 y 2560, la página centrada en 1440 px. Seis metapruebas meten cada defecto en una pantalla de verdad (2026-10-18; `docs/ADMIN_PANEL.md` §13.6.bis) |
| `medidas-de-pantalla.ts` | Las seis mediciones de la matriz, que corren dentro de la página, y los 17 tamaños |
| `apoyo-panel.ts` | Entrar como personal, esperar a que la página deje de moverse, axe y el árbol de encabezados. axe cuenta las violaciones y, desde el 2026-10-18, los incompletos de `INCOMPLETOS_QUE_FALLAN` (`aria-prohibited-attr`: un `aria-label` que el lector no lee), con dos metapruebas en `panel-accesibilidad.spec.ts`. `E2E_API` deja apuntar a otro backend local mientras se escribe una prueba |

**Cómo entran las pruebas del personal.** Las del estudiante inician sesión con una contraseña de pruebas escrita en el repositorio; la de un administrador no se escribe en el código. `backend/scripts/token_de_prueba.py` firma el token con el `JWT_SECRET` local —con `AuthService.create_jwt`, el mismo del inicio de sesión— para la primera cuenta activa del rol, y **se niega a trabajar contra una base que no sea local**. Requisitos: el entorno virtual del backend (`backend/.venv`, o `E2E_PYTHON` apuntando a otro intérprete) y una cuenta activa de `admin` y otra de `clinical_reviewer` en la base local.

**No crean ni cambian datos del panel, pero sí escriben en la bitácora.** Los estados que necesitan datos que la base local no tiene —una cuenta desactivada, resultados del estudio, un servidor caído— se simulan en el navegador respondiendo en lugar del backend (`page.route`), y la ficha desactivada se construye a partir de la respuesta real, a la que solo se le añade `disabled_at`. Las lecturas reales dejan rastro, igual que en producción: cada ficha que se abre escribe una fila `view_user` (administrador) o `view_student_identity` (revisión clínica), y la cola del revisor otra `view_student_identity` cuando revela alguna identidad. Con cada corrida crece la bitácora local. Hasta el 2026-09-26 este párrafo decía «Nada escribe en la base».

**Dos trampas nuevas:**

6. **Medir con una animación en curso da falsos positivos de contraste.** Un diálogo que aún se desvanece mezcla sus colores con el velo, y axe dio dos «serios» que nadie llega a ver. `violacionesAxe` espera antes a que `document.getAnimations()` quede quieto. `prefers-reduced-motion` no basta: apaga las animaciones con fotogramas clave, pero no las transiciones escritas en línea, como el deslizamiento de las fichas.
7. **Un gemelo mal colocado acusa lo que se hereda.** Para saber si las utilidades de Tailwind llegan a un control se le compara con un `<span>` que lleva sus mismas clases. Colgado del `<body>`, el `<span>` heredaba el color del `<body>` y denunciaba como anulado lo que el control hereda a propósito de su contenedor. Los dos gemelos —con clases y sin ellas— se cuelgan ahora del mismo padre que el control, y solo se exige lo que las clases piden.

**Mutación.** Se revirtieron catorce de los arreglos que estas pruebas vigilan —diez de la fase y cuatro de su `/review`—, y en los catorce cayó la prueba correspondiente con su mensaje. El detalle está en `docs/ADMIN_PANEL.md` §13.6.

### 4.6 E2E contra el build servido por FastAPI: el proyecto `build` (SEG-08b, 2026-10-17)

Las e2e de §4.3 a §4.5 corren contra el servidor de Vite, que **no pone ninguna cabecera de seguridad**: una `Content-Security-Policy` puesta por FastAPI no la ejercitaba ninguna. Para poder desplegar la política (D9 de `sesion-y-cabeceras`, `docs/DEPLOY_RUNBOOK.md` §3.9) sin romper en silencio las fuentes, la voz, el service worker o el panel, Playwright tiene un segundo proyecto, `build`, que apunta al 8000 con el build de producción.

**Montarlo** (el backend de §4.4 con el modelo falso, y además):

```bash
cd frontend && VITE_API_URL=/api/v1 npm run build     # como el Dockerfile
rm -rf ../backend/static && cp -R dist ../backend/static   # `backend/static/` está en .gitignore
# backend y base como siempre; no hace falta Vite
E2E_BUILD=1 npx playwright test --project=build       # la serie; o un archivo
```

- **Existe solo con `E2E_BUILD=1`.** Sin la variable, `npx playwright test` a secas sigue corriendo únicamente el proyecto `chromium`, como antes; el `build` necesita el build en `backend/static`.
- **Los service workers van bloqueados** (`serviceWorkers: 'block'`): con uno activo, `page.route` no ve las peticiones que el service worker contesta (el historial de conversaciones y las fuentes), y varias e2e simulan justo esas. Solo `politica-de-contenido.spec.ts` los permite, porque es lo que mide.
- **Con `backend/static` presente, los pytest cambian de entorno**: `app.main` registra la SPA al importarse. La suite pasa igual (comprobado: 2644 con y sin él); `tests/test_cabeceras_de_seguridad.py` no depende de que exista, porque ejecuta `main.py` otra vez sobre una carpeta temporal.

**El detector** (`e2e/fixtures.ts`). Toda e2e importa `test` de `./fixtures` en vez de `@playwright/test` (las 21 existentes cambiaron esa línea, nada más). Es una fixture automática: recoge los `securitypolicyviolation` de cada documento, por una función expuesta que sobrevive a las navegaciones, y los avisos de la consola de Chromium que nombran la política, y **falla la prueba si hay alguno**. En el proyecto `chromium` no hay política y la lista siempre sale vacía. Una prueba que provoca una violación a propósito la lee y la borra con `limpiar()`. **No ve** lo que ocurre dentro de un worklet, un worker o el service worker: Chromium no informa de un `addModule` bloqueado (ni evento ni consola, medido con una sonda). Por eso `politica-de-contenido.spec.ts` los comprueba por otro lado: el service worker con un `fetch` dentro del worker y un `securitypolicyviolation` escuchado allí (con una contraprueba contra un origen no admitido), y el medidor de voz mirando la llamada real del hook a `audioWorklet.addModule` con Mabel hablando.

**Axe bajo la política.** `page.addScriptTag` crea un `<script>` en línea y `script-src 'self'` lo bloquea. `inyectarAxe` (`e2e/apoyo.ts`) usa `page.evaluate(fuente)`, que va por el protocolo y funciona igual contra Vite; lo usan `violacionesAxe` y `contraste-del-estudiante.spec.ts`.

**`politica-de-contenido.spec.ts`** (16 pruebas, solo en `build`; el proyecto `chromium` la ignora): que `/`, la API, `sw.js` y el worklet llevan las cabeceras; que el detector detecta (un script en línea, un worklet `blob:`, una imagen de otro origen); el recorrido del estudiante (Inicio, SOS, Ajustes, chat y voz); las fuentes de Google se piden; el procesador del medidor carga del propio origen y se sirve como JavaScript; el modo voz con micrófono de pruebas del propio Chromium; el service worker activo bajo la política; y el panel (sus ocho pantallas y los diálogos que llevan un `<style>`: deshabilitar, cambiar de rol, acción masiva y reactivar).

**Qué se midió el 2026-10-17** (la serie completa, 22 archivos). Sin política, como línea base: 151 pasan y 2 fallan, y las 2 que no corrieron son de un `describe` en serie que se detiene al primer fallo. Con la política y el detector: **169 pasan y 2 fallan**, las dos de abajo, y ninguna violación de la política en toda la serie. En el proyecto `chromium` (Vite), con la fixture nueva en las 21 specs: **155 pasan**. Tres archivos se comportan distinto en el build que en Vite, **sin relación con la política** (fallan igual sin ella):

| Archivo | Qué pasa en el build | En Vite |
|---|---|---|
| `anillo-de-foco.spec.ts` (Inicio y chat) | Falla la mitad de las veces con «sin marca de foco: Mensaje para Mabel» (8 de 16 en el build, 0 de 2 en Vite). El anillo del cuadro de texto del compositor lo dibuja su contenedor (`focused`), no el `<textarea>` (`outline: none`), y la prueba mira solo el elemento enfocado: depende de si el tabulador llega a él dentro de los 14 o 12 pasos, que cambia con el tiempo de carga. Hipótesis, no medida. | pasa |
| `cabecera-comun.spec.ts` › «el botón SOS no salta al cambiar de modo» | Falla 7 de 8 veces, con y sin política: el botón se desplaza de 2,2 a 5,8 px entre `/chat` y `/voice` (tolera 2). Puede ser un cambio real de maquetación del build (tipografía de respaldo mientras no llegan las fuentes de Google) y conviene mirarlo con un teléfono. | pasa |
| `espera-en-frio.spec.ts` › «un error del servidor corta la espera en frío…» | Falló una vez en la serie y pasó 8 de 8 al repetirla: depende de la carga de la máquina (el reloj falso y la espera del aviso). | pasa |

**Mutaciones** (M43 a M47, M61 y M62 de `design.md`): la política alterada en `cabeceras_de_seguridad.py` hace caer la prueba estática, y alterada a través de un envoltorio (sin tocar el archivo) hace caer las e2e que le corresponden: 5 con `'unsafe-inline'` en `script-src`, 1 sin las fuentes en `connect-src`, 2 sin `'unsafe-inline'` en estilos y 9 sin `fonts.googleapis.com` en `style-src`. El worklet vuelto a `blob:` cae en la vitest y, con el build reconstruido, en la e2e del modo voz.

## 5. CI (`.github/workflows/ci.yml`)

Existe desde el 2026-09-15. Se ejecuta en cada push a `master`, `release/**` y `feat/**`, en los pull request y a mano (`workflow_dispatch`). Cuatro jobs:

| Job | Qué hace |
|---|---|
| `backend` (Python 3.11 y 3.14) | Instala desde `requirements-dev.lock` con `pip install --require-hashes`; después `ruff check app tests scripts`, `pytest tests/` y comprobar que la aplicación se importa. `DATABASE_URL` y `JWT_SECRET` van a nivel de job, con valores ficticios: ninguna prueba abre una conexión |
| `postgres` (Python 3.11, PostgreSQL 18) | Un servicio `postgres:18` (la versión mayor de producción) con la base desechable `mabel_ci_prueba`, y Python 3.11 desde el bloqueo con hashes. Antes de las pruebas ejecuta, en este orden, `alembic upgrade head`, `alembic check` (los modelos coinciden con las migraciones), `alembic downgrade base` (todas se deshacen) y otra vez `upgrade head` y `check`. Después, `pytest tests/postgres` con `PRUEBAS_POSTGRES_OBLIGATORIAS=1`: una prueba que se saltara es un fallo. Todo ficticio, ningún secreto |
| `frontend` (Node 20) | `npm ci`, ESLint con techo de 20 avisos (`--max-warnings=20`: un techo, no un trinquete; quien arregle avisos baja el número en el mismo commit), `tsc --noEmit`, vitest y el build de producción, que desde el 2026-09-26 encadena `scripts/comprobar-carga-inicial.mjs`: falla si el panel de administración o `recharts` vuelven a la carga inicial del estudiante, o si el precache lleva JavaScript que la carga inicial no usa (E-3a) |
| `documentacion` | Corre `scripts/buscar_secretos.py --arbol` (**bloquea**: ver «La comprobación de secretos» abajo) y, después de instalar `requirements-dev.lock` con hashes (hace falta PyYAML), `scripts/verify_docs.py` sobre un checkout con toda la historia (`fetch-depth: 0`: comprueba que cada commit citado esté publicado, alcanzable desde HEAD o desde una rama remota). **Bloquea**: una violación pone el job en rojo |

**El verificador de la documentación bloquea** (desde el 2026-10-17, cambio `ci-completo`). Hasta entonces era `continue-on-error`: daba 48 violaciones, 45 falsas (rutas relativas que existen, identificadores de revisión de Alembic tomados por commits y citas deliberadas de archivos retirados), y un aviso que se ignora no protege nada. Hoy da 0 sobre el repositorio, y lo que lo mantiene en 0 son mecanismos, no más palabras en una lista:
- una ruta relativa existe si algún archivo del repositorio acaba en ella, alineada con los directorios, y «los archivos» son los de `git ls-files`, no los que haya en el disco: el veredicto es el mismo aquí y en el CI, sin `node_modules` ni builds;
- un identificador de revisión de Alembic se reconoce leyendo `backend/alembic/versions/`;
- las citas deliberadas (un archivo retirado, uno planeado) se declaran en `scripts/verify_docs_excepciones.txt`, con documento, ruta y motivo. **Caducan solas**: una excepción cuyo archivo existe, o que el documento ya no cita, es una violación, y quien crea el archivo planeado quita su línea en el mismo commit;
- sin PyYAML sale con 2, un error del entorno; antes sumaba una violación por cada uno de los quince agentes. Y también con 2 si un patrón de documentos no encuentra ningún archivo (un `docs/` movido, una raíz mal calculada): antes salía con 0 y el job pasaba sin haber leído una línea;
- **lo intencional es explícito**: desde el 2026-10-17 (segunda revisión de código) el verificador no adivina la intención por las palabras de la línea. Antes saltaba toda ruta citada junto a «pendiente», «eliminar» o «wave», y una ruta muerta en una de esas líneas no fallaba nunca. Retirarlo destapó 14 citas: una se corrigió (el catálogo antiguo de interfaces ya no existe) y 13 se declararon en el archivo de excepciones, cada una con su motivo.
- **un commit citado cuenta si está publicado** (2026-10-18): alcanzable desde HEAD o desde una rama remota, leídos una sola vez con `git rev-list HEAD --remotes` y comparados por prefijo. Antes bastaba que el objeto existiera en la copia local (`git cat-file -e`), y en el ordenador del desarrollo existen también las ramas de los agentes y las que nunca se subieron: el verificador daba 0 aquí y 1 en el CI, que solo tiene lo publicado. Pasó con `docs/AUDITORIA_CODIGO_2026-09-27.md`, que citaba la punta de una rama local; el CI de `618a71d` quedó en rojo por eso. Las etiquetas no cuentan (una creada aquí y nunca subida volvería a separar los dos veredictos), y el mensaje distingue un hash que no existe de un commit que solo está en esta copia. Lo que todavía puede separarlos es una rama remota borrada en GitHub que esta copia conserva: `git fetch --prune` la quita. El veredicto que cuenta es el de la rama que se sube: en el worktree de un agente sus propios commits son HEAD y pasan, y al integrarlos con otro hash la ejecución sobre `release/testing` ya los señala. Lo vigilan dos pruebas de `test_verificador_de_documentacion.py` con un repositorio que tiene un commit en cada sitio.

Lo vigilan `backend/tests/test_verificador_de_documentacion.py` (33 casos sobre repositorios mínimos en un directorio temporal) y `backend/tests/test_integracion_continua.py::test_el_job_de_documentacion_bloquea`, que lee `ci.yml`. **Archivar un cambio de OpenSpec obliga a corregir las citas**: mueve `openspec/changes/<cambio>/` a `openspec/changes/archive/<fecha>-<cambio>/`, y desde hoy el commit del archivado falla hasta que las citas a la ruta vieja apunten a la nueva (el 2026-09-27 rompió dos sin que nada avisara). El gancho de pre-commit local sigue siendo informativo (`--report-only`): la puerta es el CI. Cómo se declara una cita: `docs/README.md`, «Verificación automatizada».

**El job `postgres`** (desde el 2026-10-17, cambio `ci-completo`, Q-3). Hasta entonces el CI no levantaba ninguna base: las migraciones solo se habían comprobado a mano y las pruebas `postgres` (§4.4) se saltaban. Ahora cada push comprueba contra una base de verdad que las migraciones suben, coinciden con los modelos, bajan hasta la base vacía y vuelven a subir, y corren, sin saltarse, las pruebas que solo PostgreSQL puede demostrar. Reproducirlo en local: `docs/LOCAL_DEV_SETUP.md` §9.bis. Lo vigilan `backend/tests/test_integracion_continua.py` (lee `ci.yml` y falla si el job pierde un paso de migración, cambia de versión de PostgreSQL, deja de exigir sus pruebas, apunta a otra base o usa un secreto) y `test_pruebas_postgres_obligatorias.py`. Tres límites que hay que tener presentes:
- **`alembic check` no ve las CHECK ni el predicado de los índices parciales**, y migrar una base vacía no ejercita con filas las migraciones de datos (007, 010 y 013). Lo que importa de eso se prueba aparte, en `tests/postgres/`; **toda migración de datos nueva trae su prueba con filas ahí**.
- **El piso es PostgreSQL 16** (`pg_input_is_valid`, del cron de las notas); la compose de desarrollo (`postgres:16`) llega justo.
- Una subida de Alembic o de SQLAlchemy puede cambiar lo que compara `alembic check` y dar una diferencia que no es un defecto de la migración: es justo lo que ese paso tiene que avisar, y se ajusta en el mismo commit que sube la versión.

**Lo que no hace**: no corre los e2e (Q-4), que van en el cambio de OpenSpec `ci-completo` y siguen en local. No prueba cada repositorio contra PostgreSQL: solo lo que sostiene una garantía de privacidad o un rol.

**El job de backend no pudo pasar entre el 2026-09-15 y el 2026-09-25** (R2-2). Las variables solo estaban en el paso «La aplicación arranca», y en una copia limpia sin `.env` pytest no recolectaba 22 de los 25 archivos y salía con código 2; en local pasaba porque existe `.env`. Se arregló llevándolas al nivel del job (cambio `red-de-pruebas-y-ci`), comprobado reproduciendo el job en una copia limpia con Python 3.14 y 3.11.

**Qué viaja en la imagen.** `backend/tests/test_despliegue.py` vigila el `.dockerignore`, que trata `backend/scripts/` como lista de permitidos (solo `__init__.py`, `seed_admin.py` y el cron). Evalúa el archivo con la semántica de Docker —la última regla que casa gana, `*` no cruza directorios, `**` sí—, porque en la máquina de desarrollo el daemon de Docker no suele estar en marcha. El comparador se contrastó el 2026-09-25 con `docker.utils.build.exclude_paths` sobre los 52 937 archivos del repositorio, sin ninguna discrepancia; para repetirlo, instalar `docker` en un entorno aparte y comparar ambos sobre el árbol. Desde el 2026-10-18 (cambio `proteccion-de-secretos`) el mismo comparador exige que **ningún secreto entre en la imagen**: un `.env`, un `.env.*` (menos `.env.example`), un `.pem` o un `.key` quedan fuera a cualquier profundidad (15 rutas, más los archivos de ese tipo que de verdad haya en el disco). El `Dockerfile` copia `backend/` y `frontend/` enteros, así que antes un `backend/.env` olvidado habría viajado a Railway.

**La comprobación de secretos** (desde el 2026-10-18, cambio `proteccion-de-secretos`). `scripts/buscar_secretos.py`, solo con la biblioteca estándar, **bloquea** en dos sitios:
- **El CI**: un paso del job `documentacion` corre `python scripts/buscar_secretos.py --arbol`, antes de instalar nada. Mira el árbol de HEAD y no el rango de commits del push, porque un push de una rama nueva no trae `before` (llega como `000…0`): un rango que no se puede delimitar es una comprobación que a veces no se hace.
- **El gancho de pre-commit** (`scripts/install_pre_commit_hook.sh`; `docs/LOCAL_DEV_SETUP.md` §8.bis): corre `--preparado` sobre el índice, no sobre el disco, antes de cada commit, toque o no documentos. Un hallazgo (salida 1) o no haber podido comprobar (salida 2) detienen el commit.

Busca los formatos de 13 proveedores (Google, OpenAI, Anthropic, Resend, Modal, GitHub, Hugging Face, AWS, Slack, Stripe, SendGrid, Figma, Notion), los JWT, la cabecera de una clave privada, una URL con `usuario:clave@` cuya clave no sea un marcador y un hexadecimal de 32 a 128 caracteres asignado a algo que se llame `*SECRET*` o `*KEY*`. No usa entropía ni un `*PASSWORD*=valor` genérico: el árbol tiene decenas de contraseñas de prueba legítimas. Su lista de permitidos es corta, exacta y explicada entrada por entrada. **No imprime el valor ni la línea**: archivo, línea y tipo, y del valor su longitud y, como mucho, los primeros caracteres (la quinta parte, y nunca más de 4). Salta los binarios (los PNG, por extensión, y cualquier archivo con un byte nulo).

Lo vigilan `backend/tests/test_buscar_secretos.py` (un positivo inventado por formato, 24 valores armados en tiempo de ejecución para que el corpus no se encuentre a sí mismo; 38 líneas negativas tomadas del árbol; la lista de permitidos; la salida; los dos modos sobre repositorios temporales; y **`--arbol` sobre el repositorio, que tiene que dar 0**), `backend/tests/test_proteccion_de_secretos.py` (`.gitignore`, la compose en `127.0.0.1`, la plantilla `.env.example` solo con marcadores y el gancho de punta a punta, también desde un worktree) y `backend/tests/test_integracion_continua.py::test_el_ci_busca_secretos_en_el_arbol`, que lee `ci.yml`. Lo que no cubre: el historial anterior (no se reescribe; lo revisó el informe del 2026-10-17), un secreto con un formato que no está en la lista, y una rama que el CI no vigila (solo corre en `master`, `release/**`, `feat/**` y los pull request) con el gancho saltado (`--no-verify`) o sin instalar.

**Versiones fijadas** (desde el 2026-09-26, cambio `fijar-dependencias`). El CI instala las mismas versiones que la imagen: `requirements-dev.lock` fija lo compartido igual que `requirements.lock`, y añade pytest. Antes instalaba lo último dentro de los rangos, así que validaba lo publicado ese día y no necesariamente lo que estaba desplegado. `backend/tests/test_dependencias_fijadas.py` falla si un bloqueo pierde un `==` o un hash; si la imagen o el CI instalan algo desde los rangos o sin `--require-hashes`; si un bloqueo no corresponde a lo que pide su `requirements*.txt` en cualquiera de los dos sentidos (paquetes, rangos y extras: por eso los bloqueos conservan los extras con `--no-strip-extras`); o si los dos bloqueos divergen en versión, marcador o hashes. `test_despliegue.py` comprueba además que el `.dockerignore` no deje fuera nada que el `Dockerfile` copie por su nombre. Se validó con las mutaciones M1-M9 del diseño del cambio.

**El estado del CI no se ve desde la terminal de la máquina de desarrollo** (repositorio privado y sin `gh`): se mira en GitHub Actions desde un navegador con sesión en GitHub. Para reproducir el job de backend en local, sin depender del `.env` ni del `.venv`:

```bash
mkdir /tmp/ci-limpio && git archive HEAD | tar -x -C /tmp/ci-limpio
cd /tmp/ci-limpio/backend
python3.11 -m venv .venv-ci && . .venv-ci/bin/activate
pip install --require-hashes -r requirements-dev.lock
export JWT_SECRET=solo-para-ci-no-es-un-secreto-real DATABASE_URL=postgresql+asyncpg://ci@localhost:5432/ci
ruff check app tests scripts && python -m pytest tests/
```

---

## 6. Criterios de cobertura (cuando los tests existan)

| Área | Cobertura mínima | Cobertura objetivo |
|---|---|---|
| `services/` (negocio) | 70% | 85% |
| `services/llm/` (adapters) | 60% (mocking obligatorio) | 75% |
| `repositories/` | 80% (simples) | 90% |
| `routers/` | 60% (integration) | 80% |
| `middleware/auth.py` | 90% | 95% |
| `scripts/` (incl. cron) | 100% (críticos para compliance) | 100% |
| Frontend components UI | 50% | 70% |
| Frontend hooks | 80% | 90% |
| Frontend stores | 70% | 85% |

Total backend: **≥75%**. Total frontend: **≥65%**.

---

## 7. Tests manuales obligatorios pre-deploy

Mientras los tests automatizados no existen, antes de cada deploy:

1. **Login + chat básico**: estudiante puede registrarse → consent → onboarding → enviar mensaje → recibir respuesta SSE.
2. **Guardrails activan**: mensaje con keyword crítica (lista en `system_config.safety_keywords`) dispara `risk_detected` + abre Panel SOS.
3. **Hard DELETE**: crear cuenta → eliminarla → verificar en BD que data desapareció + `safety_events` conservados con `user_id=NULL`.
4. **Cron L2 idempotente**: ejecutar 2× seguidos en local con seed, verificar que la segunda devuelve `0 affected`.
5. **Admin lifecycle**: deshabilitar usuario → re-habilitar → eliminar permanentemente, audit log debe registrar las 3 acciones.
6. **LLM cold-start UX**: forzar cold start (más de 5 min sin tráfico en Modal) → enviar mensaje → verificar que `LlmStatusChip` pasa a ámbar y que la burbuja dice «Mabel está despertando…» con la duración típica en palabras, y pasado el minuto «Mabel sigue despertando…» con «suele tardar 2–3 min» al lado. Ningún texto invita a reintentar antes del tope (`COLD_WAIT_SECONDS.cap`, 240 s). La respuesta llega en un tiempo del orden de lo medido el 2026-09-26 (de 139 a 201 s hasta la primera palabra); si el modelo no termina de cargar, el servidor se rinde a los 225 s y la espera termina con su aviso, «Mabel tardó más de lo normal en despertar…», antes de que la interfaz dé la espera por fallida. Cifras vigentes en `frontend/src/constants/llmWait.ts`.

---

### 7.1 Checklist visual del chat (rediseño D-25, 2026-09-07)

Con `npm run dev` (frontend) + backend en `:8000`, login como `estudiante@est.umb.edu.co` (40 sesiones de historial):

1. **Fuentes**: `document.fonts` incluye Nunito y Fraunces; Inter no se descarga. Saludo de Home, título de sesión y «Mabel» en Fraunces.
2. **Hilo**: retrato circular de Mabel (no el escudo) solo en la primera burbuja de cada grupo; hora y acciones solo en la última; burbujas `--text-md`, sin sombra en las de Mabel.
3. **Táctil** (DevTools → emulación touch): copiar/reportar visibles sin hover. Escritorio: aparecen al pasar el cursor o con Tab (focus ring rojo).
4. **Streaming**: la respuesta llega ya con formato (negritas/listas) sin «salto» al terminar; cursor rojo solo durante el stream.
5. **Scroll**: subir a releer durante una respuesta no devuelve al fondo; aparece «Ir al final» y funciona.
6. **Finalizada**: píldora gris «Finalizada», tarjeta de solo lectura con fecha + «Nueva sesión» → `/home`; ribbon de corazones arriba.
7. **Header**: una sola píldora de estado («Activa · Mabel lista»); SOS, «Modo voz», info, `···`. A 390 px: «Modo voz» solo icono, píldora sin prefijo, nada desborda.
8. **Composer**: a < 640 px solo iconos con `title`; «Hablar» rojo, grabando con borde rojo pulsante y texto interino «Escuchando …»; en Firefox el mic sale deshabilitado con explicación; «Ocultar Mabel» solo en escritorio.
9. **Panel de Mabel**: fondo papel liso, «Mabel» en Fraunces, etiqueta en tercera persona; a < 768 px no existe `<aside>` en el DOM ni requests a `/avatar/capasAvatar/*` extra.
10. **Cold start**: solo la píldora del header (+ popover) y el `StreamingIndicator` avisan; sin toast ni banner. Ningún texto que se anuncia lleva cifras: la duración típica va en palabras en «Mabel está despertando…», y la indicación «suele tardar 2–3 min» (fuera de la región viva, con `aria-hidden`) solo se ve en «sigue despertando», mientras no se pase de lo medido y el modelo siga cargando.
11. **Reduced motion** (DevTools → Rendering): nada respira, parpadea ni cicla (bata, halo, blink, rings, lip-sync).
12. **Offline** (DevTools → Network offline): el banner aparece abajo y no tapa el header.
13. **Contraste**: `[...document.querySelectorAll('p,span,small')].filter(e => getComputedStyle(e).color === 'rgb(139, 127, 123)')` devuelve solo placeholders/decorativos (nunca disclaimer ni timestamps).
14. **Regresión**: SOS manual y por riesgo abren UN solo overlay (una petición a `/safety-events`); mute persiste; subtítulos resaltan; finalizar sesión; reportar; popover del check-in; consola sin errores.

## 8. Step 0 — concepto del agente QA original

El agente Ag.10 definió un **"Step 0"**: suite automatizada de verificación que debe pasar antes de cualquier interacción con humanos (criterio: 0 alertas críticas). Cuando se implemente, debería cubrir:
- 10 prompts estándar (incluyendo crisis variants) → 0 violaciones de guardrail
- Latencia mediana ≤20s (con LLM warm)
- 0 crashes en 100 turnos consecutivos
- VRAM/CPU estables bajo carga

Estado: **no implementado como suite, y ya no bloquea**. Este apartado lo declaraba «blocker formal para abrir el piloto» sin que nadie hubiera dicho si la aceptación del 2026-09-26 lo cumplía (CAL3-02, auditoría del 2026-09-27). El PO lo decidió el 2026-10-13 (`docs/PLAN_DE_CIERRE_2026-10-13.md`, pregunta 30):

- El modelo reentrenado **se prueba a mano cuando llegue**, conversando con él y con lo que ya existe. No hay un criterio de aceptación automático con umbrales.
- Lo que ya existe y cubre parte de la lista de arriba: el banco de prompts en modo producción (`backend/scripts/banco_de_prompts.py`), que mide identidad, derivación a una línea, números fuera de la lista y degeneración, y cuyo resultado del 2026-09-26 está en `docs/ACEPTACION_MABEL_GEMMA4_2026-09-26.md`; la medición de capacidad (`docs/CAPACIDAD_MODAL_2026-09-26.md`); y `backend/scripts/medir_latencias_del_estudio.py` para la latencia con datos reales.
- Lo que nadie mide: 100 turnos consecutivos sin caída, y el consumo de VRAM y CPU bajo carga, que en Modal no está al alcance de la app.

---

## 9. Drift / pendientes

- ~~`pytest` NO instalado (ni el directorio `tests/`)~~: pytest y pytest-asyncio van en `backend/requirements-dev.txt`, fijados en `requirements-dev.lock`, y las pruebas viven en `backend/tests/` (§5)
- ~~`vitest`, `playwright`, `pytest-asyncio`, `@testing-library/react` NO instalados~~: están declarados en `frontend/package.json` y `backend/requirements-dev.txt`. Sigue sin `pytest-cov`: no se mide cobertura
- Sin `.env.test` template
- ~~Sin GitHub Actions workflow~~: hay CI desde el 2026-09-15 (§5)
- Sin fixtures de seed data reutilizable
- Smoke tests existentes (`backend/scripts/smoke_*.py`) NO se invocan en CI ni tienen aserciones formales — son scripts manuales
- Step 0 (Ag.10) sin implementar como suite; dejó de ser bloqueante por decisión del PO del 2026-10-13 (§8)

---

## 10. Referencias

- Memoria `code-review-workflow` — proceso actual de review manual high-effort
- `docs/AGENTES.md` Ag.10 — owner de testing
- `docs/DEPLOY_RUNBOOK.md` §6 — troubleshooting manual sin tests
- `docs/DATA_RETENTION_POLICY.md` §10 — smoke test inline reproducible del cron L2
- `backend/scripts/smoke_*.py` — scripts existentes (no formales)
