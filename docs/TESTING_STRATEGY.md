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
| **Cold-start retry** (8×10s + 3×backoff) | Unit con httpx mock |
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
| `espera-en-frio.spec.ts` | La espera en un arranque en frío, con el reloj del navegador falso (`page.clock`): el saludo cuenta y escala en Chat; en Voz se muestra como espera y el micrófono espera al saludo; un error del servidor y el corte del proxy (524 a los 125 s) terminan la espera con su aviso, y ninguna región viva lleva una cifra. `/llm/health`, el saludo y el SSE se simulan; las cifras salen de `constants/llmWait.ts` (cambio `espera-en-frio`, 2026-09-26) |
| `autoguardado.spec.ts` | Ajustes guarda al tocar; el aviso no tapa el SOS |
| `apilamiento.spec.ts` | Lo que se abre desde la cabecera se pinta sobre la conversación |
| `ajustes-navegables.spec.ts` | Las cuatro secciones de Ajustes se alcanzan en móvil |
| `foco-cajon.spec.ts` | El cajón de navegación cerrado no atrapa el foco del teclado |
| `sos-panel.spec.ts` | El panel de crisis se cierra con Escape, el foco entra en él y no se escapa |
| `confirmacion-finalizar.spec.ts` | La confirmación de finalizar cubre la pantalla entera: con ella abierta la barra lateral no responde, y al cerrarla el foco vuelve al botón del menú |
| `objetivos-tactiles.spec.ts` | Todo lo pulsable llega a 24×24 px (WCAG 2.5.8), midiendo el área real con la capa invisible descontada. Registra su propia cuenta para poder medir los seis iconos de ayuda del onboarding |
| `aviso-sobre-ajustes.spec.ts` | En móvil el aviso no tapa las pestañas de Ajustes ni su X, medido con `elementFromPoint` sobre el centro de la parte visible de cada una |
| `ajustes-estructura.spec.ts` (Escape en sub-modal) | Una pulsación cierra una capa: Escape en un sub-modal de Ajustes no cierra también el panel ni deja el foco en el documento. El diálogo consume la tecla; sin eso, el atajo global de Ajustes —que escucha en `window`— atendía el mismo evento después de que el sub-modal se cerrara y lo reactivara |
| `anillo-de-foco.spec.ts` | Cada parada del tabulador se ve, en Inicio y en el chat. Va aquí y no en vitest porque **jsdom no implementa `:focus-visible`** y allí daría verde sin medir nada |
| `ajustes-estructura.spec.ts` | Los cuatro paneles de Ajustes comparten grupo y fila; zona de peligro solo en Cuenta; en móvil el botón baja bajo el texto; los interruptores llegan a 24 px pulsables |

**Cinco trampas, y cada una escondió un defecto real:**

1. **Una prueba en verde puede estar mirando otra pantalla.** Los casos «Chat» de `responsive.spec.ts` creaban la sesión sin check-in; con el check-in activado, el chat desvía a `/checkin`, así que midieron el formulario desde que existen. Ahora cada caso comprueba que sigue en la ruta que dice medir.
2. **El detector de solapamientos estuvo ciego en móvil.** Si había cualquier `role="dialog"` en el DOM, solo miraba dentro de él, y en móvil siempre hay uno: el cajón de navegación, que cerrado se desplaza fuera de pantalla en lugar de ocultarse. Así pasó en verde una cabecera con el chip de estado tapando 1188 px² del botón SOS. Ahora una capa solo cuenta si está visible, dentro de la pantalla y no declarada oculta.
3. **Solape geométrico no es elemento tapado.** Para afirmar que algo tapa otra cosa, `document.elementFromPoint`; que dos rectángulos se corten no basta. Un informe de QA reportó así un falso «botón tapado».
4. **Interceptar rutas con comodines atrapa módulos del frontend.** `**/greeting*` capturaba también `src/utils/greetings.ts` y la aplicación no llegaba a arrancar. Se intercepta por `url.pathname` bajo `/api/v1/`.
5. **Toda prueba nueva se muta.** Se revierte el arreglo que protege y se comprueba que falla con el mensaje esperado. Sin eso, las trampas 1 y 2 seguirían escondidas: el detector pasó en verde con el defecto presente hasta que se mutó.

### 4.5 E2E del panel de administración (2026-09-22)

Hasta esta fecha el panel no tenía **ninguna** prueba de extremo a extremo: lo que se había validado de él se validó con guiones de un solo uso que se borraban al terminar. **Conteo al 2026-09-23, tras R-1 y R-4: 595 pruebas de backend (pytest), 371 de frontend (vitest) y 121 de extremo a extremo, 51 de ellas del panel.** Al 2026-09-26, tras el cambio `red-de-pruebas-y-ci`: **639 de pytest y 372 de vitest**; tras `fijar-dependencias`, **648 de pytest**, con las 121 e2e de entonces en verde contra un backend en Python 3.11 con las versiones de `requirements.lock` (FastAPI 0.141.1, Starlette 1.7.0, SQLAlchemy 2.1.1), arrancado con la cadena del `CMD` de la imagen. Tras `privacidad-y-auditoria`: **684 de pytest, 383 de vitest y 122 e2e (52 del panel)**, las 122 en verde contra el mismo backend. Las 44 de backend nuevas vigilan en su cableado las guardas que se podían invertir sin que nada fallara: la identidad en la cola de crisis, la puerta de consentimiento, la revocación y el borrado real con `solo_uso`, todas las exportaciones CSV sin clave, la detección de riesgo antes del límite, el título sin historial y qué guiones viajan en la imagen; cada una se validó por mutación (M1-M16 y D1-D4 del diseño del cambio). Tras `capacidad-bajo-carga`: **705 de pytest**, con las 383 de vitest y las 122 e2e en verde contra el backend de la rama (las e2e, antes de las correcciones de la validación, que solo tocaron pruebas y documentos). Las 21 de backend nuevas vigilan que ninguna transacción siga abierta mientras el modelo genera, al empezar y en cada trozo de la respuesta (chat con y sin historial, saludo con y sin historial, titulado, y `/llm/health` por el ping y por la caché, con los repositorios reales sobre una `FakeAsyncSession` que sabe si hay una transacción abierta), las opciones del pool, bcrypt fuera del event loop en sus cinco caminos, el tope de `focus` y el aviso de varios procesos. **17 de las 21** caen con alguna mutación de su diseño (M1-M9, M3b y M4b). Las otras cuatro son controles sin mutación propia: el titulado, que ya llegaba sin transacción; los dos casos de `focus` que se aceptan (ocho valores y el texto de un solo valor), y el valor no numérico de `WEB_CONCURRENCY`, que no llega a la condición del aviso. La capacidad con carga real no cabe en el CI, que no tiene Postgres: se mide a mano con `backend/scripts/medir_pool_bajo_carga.py`. Tras `espera-en-frio`: **415 de vitest y 128 e2e (52 del panel)**, con las 705 de pytest, las 128 en verde en la rama del cambio. Las 32 de vitest nuevas vigilan los dos perfiles de la espera del modelo (caliente y arranque en frío): que se elijan por el estado del modelo y se reevalúen en cada sondeo, que la etapa no retroceda dentro de un perfil y que un fallo del caliente ceda ante el frío descubierto tarde, que en frío no haya cuenta atrás por segundos ni ningún aviso de fallo antes del tope, y que ninguna cifra entre en la región viva. Las 6 e2e nuevas (`e2e/espera-en-frio.spec.ts`, con `page.clock`) cubren el saludo que escala en Chat, la espera del saludo en Voz con el micrófono deshabilitado desde el montaje, y el error del servidor o el corte del proxy, que terminan la espera con el aviso de siempre.

| Archivo | Qué garantiza |
|---|---|
| `panel-accesibilidad.spec.ts` | Las 9 pantallas del panel —las ocho del administrador y la cola del revisor clínico— a 1440 y 768 px: cero violaciones de axe (WCAG 2.2 AA + buenas prácticas, **contraste incluido**), un solo `h1`, ningún salto de nivel y el título de la pestaña. Además las cuatro pestañas de Métricas, el enlace de salto al contenido y que las utilidades de Tailwind lleguen a los controles |
| `panel-estados.spec.ts` | 19 estados con axe —ficha de usuario y sus diálogos, acción masiva, filas desplegadas, cola por grupos y en lista, ficha del estudiante para revisión clínica, servidor caído, búsqueda vacía, Estudio con resultados, menú móvil— y ocho comportamientos de teclado que axe no ve |
| `apoyo-panel.ts` | Entrar como personal, esperar a que la página deje de moverse, axe y el árbol de encabezados |

**Cómo entran las pruebas del personal.** Las del estudiante inician sesión con una contraseña de pruebas escrita en el repositorio; la de un administrador no se escribe en el código. `backend/scripts/token_de_prueba.py` firma el token con el `JWT_SECRET` local —con `AuthService.create_jwt`, el mismo del inicio de sesión— para la primera cuenta activa del rol, y **se niega a trabajar contra una base que no sea local**. Requisitos: el entorno virtual del backend (`backend/.venv`, o `E2E_PYTHON` apuntando a otro intérprete) y una cuenta activa de `admin` y otra de `clinical_reviewer` en la base local.

**Nada escribe en la base.** Los estados que necesitan datos que la base local no tiene —una cuenta desactivada, resultados del estudio, un servidor caído— se simulan en el navegador respondiendo en lugar del backend (`page.route`), y la ficha desactivada se construye a partir de la respuesta real, a la que solo se le añade `disabled_at`.

**Dos trampas nuevas:**

6. **Medir con una animación en curso da falsos positivos de contraste.** Un diálogo que aún se desvanece mezcla sus colores con el velo, y axe dio dos «serios» que nadie llega a ver. `violacionesAxe` espera antes a que `document.getAnimations()` quede quieto. `prefers-reduced-motion` no basta: apaga las animaciones con fotogramas clave, pero no las transiciones escritas en línea, como el deslizamiento de las fichas.
7. **Un gemelo mal colocado acusa lo que se hereda.** Para saber si las utilidades de Tailwind llegan a un control se le compara con un `<span>` que lleva sus mismas clases. Colgado del `<body>`, el `<span>` heredaba el color del `<body>` y denunciaba como anulado lo que el control hereda a propósito de su contenedor. Los dos gemelos —con clases y sin ellas— se cuelgan ahora del mismo padre que el control, y solo se exige lo que las clases piden.

**Mutación.** Se revirtieron catorce de los arreglos que estas pruebas vigilan —diez de la fase y cuatro de su `/review`—, y en los catorce cayó la prueba correspondiente con su mensaje. El detalle está en `docs/ADMIN_PANEL.md` §13.6.

## 5. CI (`.github/workflows/ci.yml`)

Existe desde el 2026-09-15. Se ejecuta en cada push a `master`, `release/**` y `feat/**`, en los pull request y a mano (`workflow_dispatch`). Tres jobs:

| Job | Qué hace |
|---|---|
| `backend` (Python 3.11 y 3.14) | Instala desde `requirements-dev.lock` con `pip install --require-hashes`; después `ruff check app tests scripts`, `pytest tests/` y comprobar que la aplicación se importa. `DATABASE_URL` y `JWT_SECRET` van a nivel de job, con valores ficticios: ninguna prueba abre una conexión |
| `frontend` (Node 20) | `npm ci`, ESLint con techo de 20 avisos (`--max-warnings=20`: un techo, no un trinquete; quien arregle avisos baja el número en el mismo commit), `tsc --noEmit`, vitest y el build de producción |
| `documentacion` | `scripts/verify_docs.py`, sin bloquear (`continue-on-error`) |

**Lo que no hace**: no levanta Postgres, así que ni las migraciones ni el SQL de los repositorios se validan aquí (Q-3), y no corre los e2e (Q-4). Los dos son del cambio de OpenSpec `ci-completo`.

**El job de backend no pudo pasar entre el 2026-09-15 y el 2026-09-25** (R2-2). Las variables solo estaban en el paso «La aplicación arranca», y en una copia limpia sin `.env` pytest no recolectaba 22 de los 25 archivos y salía con código 2; en local pasaba porque existe `.env`. Se arregló llevándolas al nivel del job (cambio `red-de-pruebas-y-ci`), comprobado reproduciendo el job en una copia limpia con Python 3.14 y 3.11.

**Qué viaja en la imagen.** `backend/tests/test_despliegue.py` vigila el `.dockerignore`, que trata `backend/scripts/` como lista de permitidos (solo `__init__.py`, `seed_admin.py` y el cron). Evalúa el archivo con la semántica de Docker —la última regla que casa gana, `*` no cruza directorios, `**` sí—, porque en la máquina de desarrollo el daemon de Docker no suele estar en marcha. El comparador se contrastó el 2026-09-25 con `docker.utils.build.exclude_paths` sobre los 52 937 archivos del repositorio, sin ninguna discrepancia; para repetirlo, instalar `docker` en un entorno aparte y comparar ambos sobre el árbol.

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
6. **LLM cold-start UX**: forzar cold start (más de 5 min sin tráfico en Modal) → enviar mensaje → verificar que `LlmStatusChip` pasa a ámbar y que la burbuja dice «Mabel está despertando…» con la duración típica en palabras, y pasado el minuto «Mabel sigue despertando…» con «suele tardar 2–3 min» al lado. Ningún texto invita a reintentar antes del tope (`COLD_WAIT_SECONDS.cap`, 210 s). La respuesta llega en un tiempo del orden de lo medido el 2026-09-26 (de 139 a 201 s hasta la primera palabra), o la espera termina antes con el aviso de error del servidor. Cifras vigentes en `frontend/src/constants/llmWait.ts`.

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

Estado: **no implementado**. Es un blocker formal para abrir el piloto.

---

## 9. Drift / pendientes

- `pytest` NO instalado (ni el directorio `tests/`)
- `vitest`, `playwright`, `pytest-cov`, `pytest-asyncio`, `@testing-library/react` NO instalados
- Sin `.env.test` template
- ~~Sin GitHub Actions workflow~~: hay CI desde el 2026-09-15 (§5)
- Sin fixtures de seed data reutilizable
- Smoke tests existentes (`backend/scripts/smoke_*.py`) NO se invocan en CI ni tienen aserciones formales — son scripts manuales
- Step 0 (Ag.10) sin implementar — bloqueante para piloto

---

## 10. Referencias

- Memoria `code-review-workflow` — proceso actual de review manual high-effort
- `docs/AGENTES.md` Ag.10 — owner de testing
- `docs/DEPLOY_RUNBOOK.md` §6 — troubleshooting manual sin tests
- `docs/DATA_RETENTION_POLICY.md` §10 — smoke test inline reproducible del cron L2
- `backend/scripts/smoke_*.py` — scripts existentes (no formales)
