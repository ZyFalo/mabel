import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { defineConfig, devices } from '@playwright/test'

/**
 * Pruebas de extremo a extremo contra la aplicación corriendo de verdad.
 *
 * Existen porque `vitest` con jsdom NO hace maquetación: puede comprobar
 * que un elemento está en el árbol, pero no dónde acaba pintado ni si se
 * come a otro. Los solapamientos que reportó el PO —el contexto inicial
 * encima de los botones de la cabecera— son invisibles para jsdom y para
 * el compilador, y solo aparecen con un navegador midiendo píxeles.
 *
 * **Una sola orden, desde una base vacía** (cambio `ci-completo`, 2026-11-02;
 * `docs/TESTING_STRATEGY.md` §4.4). `npx playwright test` levanta la pila
 * entera —el modelo falso, el backend conectado a él y a la base, y Vite— y,
 * antes de la primera prueba, siembra la base (`e2e/preparar-la-base.ts`). Hasta
 * esa fecha había que levantar a mano el backend y Vite, contra la base de
 * desarrollo, y el veredicto dependía de lo que esa base tuviera: cuatro pruebas
 * se saltaban sin reportes ni bitácora, y la cuenta que usaban era una que el
 * registro ya no acepta.
 *
 * - **La base**: una desechable, con «prueba» o «test» en el nombre, que se crea
 *   una vez (`createdb mabel_e2e_prueba`) y se pasa en `E2E_DATABASE_URL`. La
 *   siembra la migra y la deja en el mismo estado siempre; se niega ante
 *   cualquier otra (`backend/scripts/sembrar_e2e.py`). Sin `E2E_DATABASE_URL` se
 *   usa `DATABASE_URL`, y el CI (job `e2e`) la trae ya puesta.
 * - **La cuenta**: la de `e2e/cuenta-de-pruebas.json`, la única; `apoyo.ts` la
 *   lee. El personal entra con `backend/scripts/token_de_prueba.py`.
 * - **`E2E_RELLENO=N`**: siembra además N estudiantes, conversaciones, eventos y
 *   reportes con fechas anteriores y posteriores. Solo sirve para comprobar que el
 *   veredicto no depende del orden ni del volumen de las filas.
 * - **`E2E_PYTHON`**: el Python del backend (por defecto, el del `.venv`).
 * - **Servidores ya levantados**: el modelo falso (8031) y Vite (5173) se reutilizan
 *   fuera del CI, porque ninguno depende de la base ni de secretos. **El backend del
 *   8000 no se reutiliza nunca** (revisión de `ci-completo`, H5): uno ya levantado no
 *   trae el entorno de las pruebas (el modelo falso, las claves ficticias, el correo
 *   apagado) y, con un modelo real configurado, el chat de la suite lo despertaría.
 *   Si el 8000 está ocupado, Playwright se detiene con su propio error antes de la
 *   siembra: para ese proceso (suele ser `uvicorn` del desarrollo) y vuelve a lanzar.
 *   La comprobación de `preparar-la-base.ts` es la segunda red.
 *
 * El navegador usa la zona horaria y el idioma de los estudiantes
 * (`America/Bogota`, `es-CO`): el CI está en UTC y la máquina de desarrollo, en
 * Bogotá, y las fechas de las pantallas no pueden depender de dónde se corra.
 * Sin reintentos (`retries: 0`) a propósito: un reintento escondería justo la
 * dependencia del orden que esta suite existe para encontrar. En el CI,
 * `forbidOnly` y el informe en HTML.
 *
 * Dos proyectos:
 *
 * - `chromium` (el de siempre): la aplicación en el servidor de Vite (5173),
 *   sin ninguna cabecera de seguridad.
 * - `build` (SEG-08b, D9 de `sesion-y-cabeceras`): el build de producción servido
 *   por FastAPI en el 8000, con la `Content-Security-Policy` puesta. Solo existe
 *   si `E2E_BUILD=1`, para que `npx playwright test` a secas no lo corra (necesita
 *   el build en `backend/static`): `docs/TESTING_STRATEGY.md` §4.6 dice cómo
 *   montarlo. Lleva los service workers bloqueados, porque con uno activo
 *   `page.route` no ve las peticiones que el service worker contesta (el historial
 *   y las fuentes), y varias pruebas simulan justo esas; la prueba de la política
 *   (`politica-de-contenido.spec.ts`) los permite, porque es lo que mide.
 */
const CONTRA_EL_BUILD = process.env.E2E_BUILD === '1'
const EN_EL_CI = !!process.env.CI

// La base desechable de las e2e llega por `E2E_DATABASE_URL` y se vuelve la
// `DATABASE_URL` de todo lo que arranca esta orden: el backend, la siembra y el
// guion que firma los tokens del personal. Sin ella, cada uno lee la suya.
if (process.env.E2E_DATABASE_URL) process.env.DATABASE_URL = process.env.E2E_DATABASE_URL

const RAIZ = path.resolve(fileURLToPath(new URL('..', import.meta.url)))
const BACKEND = path.join(RAIZ, 'backend')
const PYTHON = process.env.E2E_PYTHON ?? path.join(BACKEND, '.venv', 'bin', 'python')

// Todo lo que el backend de las e2e necesita saber que no es suyo. El modelo es el
// falso y la clave de Gemini también: ninguna prueba puede llegar a un modelo real
// aunque el `.env` de quien la corre tenga las claves de verdad. Sin correo
// saliente por la misma razón.
const ENTORNO_DEL_BACKEND = {
  ...(process.env as Record<string, string>),
  LLM_BASE_URL: 'http://127.0.0.1:8031/v1',
  LLM_API_KEY: 'clave-falsa',
  LLM_MODEL: 'mabel-falso',
  GEMINI_API_KEY: 'clave-falsa',
  RESEND_API_KEY: '',
  CANONICAL_HOST: '',
}

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/preparar-la-base.ts',
  timeout: 30_000,
  expect: { timeout: 8_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: EN_EL_CI,
  reporter: EN_EL_CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: 'http://localhost:5173',
    timezoneId: 'America/Bogota',
    locale: 'es-CO',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
      // Mide la política de contenido, que el servidor de Vite no pone.
      testIgnore: /politica-de-contenido\.spec\.ts/,
    },
    ...(CONTRA_EL_BUILD
      ? [
          {
            name: 'build',
            use: {
              ...devices['Desktop Chrome'],
              baseURL: 'http://localhost:8000',
              serviceWorkers: 'block' as const,
            },
            // Las dos matrices de tamaños (17 tamaños cada una, unos 25 minutos) miden la
            // maquetación, que no cambia entre Vite y el build: no se repiten aquí. Con
            // esto el proyecto son 199 pruebas, no 314.
            testIgnore: /(panel-responsive|responsive-del-estudiante)\.spec\.ts/,
          },
        ]
      : []),
  ],
  // Playwright arranca los tres ANTES del `globalSetup`: el backend arranca contra
  // una base que aún puede estar vacía, y no importa, porque su arranque no toca
  // la base (`lifespan`). Fuera del CI se reutilizan el modelo falso y Vite si ya están
  // levantados; el backend, nunca.
  webServer: [
    {
      // Sin él, `saludo-sin-historial.spec.ts` no tiene contra qué generar. No
      // depende de ninguna base ni de secretos. Se sondea `/registro` y no
      // `/v1/models` porque cada sondeo a los modelos queda anotado en el registro.
      command: 'node e2e/modelo-falso.mjs 8031',
      url: 'http://127.0.0.1:8031/registro',
      reuseExistingServer: true,
      stdout: 'ignore',
    },
    {
      command: `${PYTHON} -m uvicorn app.main:app --port 8000`,
      cwd: BACKEND,
      env: ENTORNO_DEL_BACKEND,
      url: 'http://localhost:8000/api/v1/health',
      // Nunca uno ya levantado: no tendría ENTORNO_DEL_BACKEND (H5). Si el puerto está
      // ocupado, Playwright para con «ya está en uso» en vez de usarlo.
      reuseExistingServer: false,
      timeout: 60_000,
      stdout: 'ignore',
    },
    {
      command: 'npm run dev',
      url: 'http://localhost:5173',
      reuseExistingServer: !EN_EL_CI,
      timeout: 60_000,
      stdout: 'ignore',
    },
  ],
})
