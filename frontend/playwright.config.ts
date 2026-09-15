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
 */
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
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
})
