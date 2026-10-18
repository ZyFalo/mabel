import { createRequire } from 'node:module'
import { test, expect, type Page } from '@playwright/test'
import type * as Axe from 'axe-core'
import { crearSesion, entrarComoEstudiante, respuestaDelSaludo } from './apoyo'
import { esperarQuietud } from './apoyo-panel'

/**
 * El contraste del texto del estudiante, medido en un navegador de verdad (Q-5).
 *
 * En jsdom axe no puede medir contraste: no resuelve variables CSS ni
 * cascada, y siempre da «incompleto» (`src/test/render.tsx` apaga la regla).
 * `src/test/tokens-de-color.test.ts` vigila los USOS de los tokens en el
 * código; esto mide lo que de verdad se pinta, en las tres pantallas que citó
 * la auditoría: las opciones del check-in, el registro —con la fuerza de la
 * contraseña— y el contacto tras rechazar el consentimiento. Y en el turno
 * anterior del modo voz, que se atenúa y no lo citaba nadie: hasta el
 * 2026-09-26 con `opacity` (blanco sobre rojo a 3:1), ahora con colores.
 *
 * El registro se mide sin teclear una contraseña: el contrato del equipo
 * prohíbe escribir contraseñas en formularios web. La etiqueta de fuerza la
 * vigila la prueba de usos (M11 del diseño).
 *
 * `esperarQuietud` antes de medir: axe mide mal a mitad de una animación, y
 * la primera auditoría del panel dio dos falsos «serios» por eso.
 */

const AXE = createRequire(import.meta.url).resolve('axe-core/axe.min.js')
const CORREO = process.env.E2E_EMAIL ?? 'estudiante@est.umb.edu.co'
const CLAVE = process.env.E2E_PASSWORD ?? 'Estudiante2026'

/**
 * Como `esperarQuietud`, sin esperar a las animaciones infinitas: el modo voz
 * respira y parpadea sin parar, y con ellas `esperarQuietud` no vuelve nunca.
 * Las que acaban —las transiciones, la entrada de una burbuja— sí se esperan.
 */
async function esperarQuietudSinBucles(page: Page) {
  await page.waitForLoadState('networkidle')
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity),
  )
}

/** Solo la regla de contraste, con el nodo y lo que midió. */
async function faltasDeContraste(page: Page, quietud = esperarQuietud): Promise<string[]> {
  await quietud(page)
  await page.addScriptTag({ path: AXE })
  return page.evaluate(async () => {
    const axe = (window as unknown as { axe: typeof Axe }).axe
    const r = await axe.run(document, {
      runOnly: { type: 'rule', values: ['color-contrast'] },
      resultTypes: ['violations'],
    })
    return r.violations.flatMap((v) =>
      v.nodes.map((n) => `${n.target.join(' ')} → ${n.any[0]?.message ?? v.help}`),
    )
  })
}

test.describe('el texto del estudiante llega a 4,5:1', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
  })

  test('las opciones del check-in', async ({ page }) => {
    await entrarComoEstudiante(page, CORREO, CLAVE)
    await page.goto('/checkin/new')
    await expect(page.getByRole('radiogroup').first()).toBeVisible({ timeout: 15000 })
    // «Otro» despliega su campo con el contador de caracteres, que también
    // estaba por debajo del umbral.
    await page.getByRole('button', { name: /^Otro$/ }).click()

    const faltas = await faltasDeContraste(page)
    expect(faltas, `\n${faltas.join('\n')}\n`).toEqual([])
  })

  test('el registro', async ({ page }) => {
    await page.goto('/register')
    await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 15000 })

    const faltas = await faltasDeContraste(page)
    expect(faltas, `\n${faltas.join('\n')}\n`).toEqual([])
  })

  test('el contacto tras rechazar el consentimiento', async ({ page }) => {
    await entrarComoEstudiante(page, CORREO, CLAVE)
    await page.goto('/consent/rejected')
    await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 15000 })

    const faltas = await faltasDeContraste(page)
    expect(faltas, `\n${faltas.join('\n')}\n`).toEqual([])
  })

  test('el turno anterior del modo voz', async ({ page }) => {
    // En móvil el modo voz enseña los dos últimos turnos y atenúa el anterior
    // con los colores de `ATENUADO` (`Voice.tsx`), que el detector de usos no
    // ve porque no van tras una clave `color`: la prueba de tokens mide sus
    // pares y esta, lo pintado. El turno anterior es la burbuja roja del
    // estudiante, la que más contraste pierde al atenuarse.
    await page.setViewportSize({ width: 375, height: 667 })
    const { token } = await entrarComoEstudiante(page, CORREO, CLAVE)
    const sesionId = await crearSesion(page, token)
    // Solo rutas de la API: `**/greeting*` atraparía también
    // `src/utils/greetings.ts` (ver `voz-y-silencio.spec.ts`).
    await page.route(
      (url) => url.pathname.startsWith('/api/v1/') && url.pathname.endsWith('/greeting'),
      (r) => r.fulfill(respuestaDelSaludo(null)),
    )
    await page.route('**/api/v1/sessions/*/messages', (r) =>
      r.request().method() !== 'GET'
        ? r.fallback()
        : r.fulfill({
            json: [
              {
                id: 'turno-1',
                role: 'user',
                content: 'Hoy me cuesta concentrarme en clase.',
                created_at: '2026-09-26T18:00:00Z',
                safety_flags: null,
              },
              {
                id: 'turno-2',
                role: 'assistant',
                content: 'Te escucho. ¿Qué crees que lo está haciendo más difícil?',
                created_at: '2026-09-26T18:00:05Z',
                safety_flags: null,
              },
            ],
          }),
    )
    await page.goto(`/session/${sesionId}/voice`)
    await expect(
      page.getByRole('list', { name: 'Turnos de la conversación' }).getByRole('listitem'),
    ).toHaveCount(2, { timeout: 15000 })

    const faltas = await faltasDeContraste(page, esperarQuietudSinBucles)
    expect(faltas, `\n${faltas.join('\n')}\n`).toEqual([])
  })
})
