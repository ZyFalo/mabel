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
 * Requiere el entorno de desarrollo levantado (`npm run dev` y el backend
 * en el 8000). No se arranca solo a propósito: estas pruebas se ejecutan
 * a mano o en un trabajo aparte del CI, no en cada push, porque dependen
 * de una base de datos con datos.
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

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  expect: { timeout: 8_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:5173',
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
          },
        ]
      : []),
  ],
  // El modelo falso sí se arranca solo: no depende de ninguna base ni de
  // secretos, y sin él `saludo-sin-historial.spec.ts` no tiene contra qué
  // generar. El backend tiene que estar conectado a él (`LLM_BASE_URL`); cómo,
  // en `docs/TESTING_STRATEGY.md`. Se sondea `/registro` y no `/v1/models`
  // porque cada sondeo a los modelos queda anotado en el registro.
  webServer: {
    command: 'node e2e/modelo-falso.mjs 8031',
    url: 'http://127.0.0.1:8031/registro',
    reuseExistingServer: true,
    stdout: 'ignore',
  },
})
