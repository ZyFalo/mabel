import { test, expect, type Page } from '@playwright/test'
import { entrarComoEstudiante } from './apoyo'

const CORREO = process.env.E2E_EMAIL ?? 'estudiante@est.umb.edu.co'
const CLAVE = process.env.E2E_PASSWORD ?? 'Estudiante2026'

/**
 * El cajón de navegación cerrado no puede atrapar el foco del teclado.
 *
 * En móvil, cerrado, el cajón no desaparece: se desplaza fuera de la
 * pantalla. Llevaba `aria-hidden`, que lo oculta al lector de pantalla pero
 * no al teclado. Medido el 2026-09-15 en Home a 375 px: 39 de 40 pulsaciones
 * de Tab caían dentro del cajón cerrado, entre más de 500 botones que no se
 * ven. Quien navega con teclado —o con un conmutador, o con un lector que
 * ignora `aria-hidden` en elementos enfocables— tenía que atravesarlos todos
 * antes de llegar a escribirle a Mabel.
 */

const CAJON = '[role="dialog"][aria-label="Menú de navegación"]'

async function tabularYContarDentro(page: Page, pulsaciones: number) {
  let dentro = 0
  for (let i = 0; i < pulsaciones; i++) {
    await page.keyboard.press('Tab')
    const enCajon = await page.evaluate((sel) => {
      const cajon = document.querySelector(sel)
      return !!(cajon && document.activeElement && cajon.contains(document.activeElement))
    }, CAJON)
    if (enCajon) dentro++
  }
  return dentro
}

test.describe('Cajón de navegación en móvil', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await entrarComoEstudiante(page, CORREO, CLAVE)
    await page.goto('/home')
    await expect(page.getByRole('button', { name: /crisis sos/i }).first()).toBeVisible({ timeout: 15000 })
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  })

  test('cerrado, el teclado nunca entra en él', async ({ page }) => {
    expect(await tabularYContarDentro(page, 25), 'el foco entró en el cajón cerrado').toBe(0)
  })

  test('abierto, sí se puede recorrer', async ({ page }) => {
    // El contrapunto: sin él, «cajón inerte siempre» pasaría la prueba de
    // arriba y dejaría el menú inaccesible con teclado incluso abierto.
    // Nombre exacto: «Abrir menú de cuenta» también empieza igual.
    await page.getByRole('button', { name: 'Abrir menú', exact: true }).click()
    await expect(page.locator(CAJON)).toBeVisible()
    expect(await tabularYContarDentro(page, 5), 'el cajón abierto no recibe el foco').toBeGreaterThan(0)
  })
})
