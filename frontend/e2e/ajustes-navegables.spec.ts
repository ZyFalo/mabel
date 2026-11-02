import { test, expect } from './fixtures'
import { entrarComoEstudiante } from './apoyo'

const CORREO = process.env.E2E_EMAIL ?? 'estudiante@est.umb.edu.co'
const CLAVE = process.env.E2E_PASSWORD ?? 'Estudiante2026'
const SECCIONES = ['Cuenta', 'Privacidad', 'Voz', 'Mis datos']

/**
 * Las cuatro secciones de Ajustes se ven de golpe en un móvil.
 *
 * `SettingsNavItem` lleva `width: 100%` en línea, que es lo correcto en la
 * columna del escritorio. En la fila del móvil eso pedía el ancho del panel
 * entero POR ÍTEM: medido a 375 px, cuatro píldoras de 355 px empezando en
 * `left: 10, 371, 732, 1093`. Se arregló con píldoras que se deslizaban, pero
 * a 390 px «Mis datos» seguía cortada por el borde y había que adivinar que
 * había más. Desde el 2026-10-17 (P07) son cuatro columnas, icono encima y
 * nombre debajo, que caben enteras a 320 px: nada que deslizar.
 */
test.describe('Ajustes se puede navegar en móvil', () => {
  for (const [ancho, alto] of [
    [320, 568],
    [375, 812],
    [768, 1024],
  ]) {
    test(`las cuatro secciones se ven enteras, sin deslizar, a ${ancho}px`, async ({ page }) => {
      await entrarComoEstudiante(page, CORREO, CLAVE)
      await page.setViewportSize({ width: ancho, height: alto })
      await page.goto('/home')
      // El SOS está en la cabecera a cualquier tamaño; el menú de cuenta
      // vive dentro del cajón lateral, que en móvil está cerrado.
      await expect(page.getByRole('button', { name: /crisis SOS/i })).toBeVisible({
        timeout: 10000,
      })
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
      await page.keyboard.press('Control+Comma')
      await expect(page.getByText('Mis datos', { exact: true }).first()).toBeVisible({
        timeout: 10000,
      })

      const medidas = await page.evaluate((secciones) => {
        const items = [...document.querySelectorAll('.settings-nav-list > *')].map((el) => {
          const r = el.getBoundingClientRect()
          const txt = (el.textContent || '').trim()
          const icono = el.firstElementChild?.getBoundingClientRect()
          const titulo = el.querySelector('.settings-nav-title') as HTMLElement | null
          const t = titulo?.getBoundingClientRect()
          return {
            txt: secciones.find((s) => txt.startsWith(s)) ?? txt.slice(0, 20),
            left: Math.round(r.left),
            right: Math.round(r.right),
            ancho: Math.round(r.width),
            alto: Math.round(r.height),
            iconoEncima: !!icono && !!t && icono.bottom <= t.top + 1,
            tituloCortado: !!titulo && titulo.scrollWidth > titulo.clientWidth + 1,
          }
        })
        const lista = document.querySelector('.settings-nav-list') as HTMLElement | null
        return {
          items,
          desliza: lista ? lista.scrollWidth > lista.clientWidth + 1 : true,
        }
      }, SECCIONES)

      expect(medidas.items.map((i) => i.txt)).toEqual(SECCIONES)
      expect(medidas.desliza, 'la fila de pestañas se desliza').toBe(false)
      const anchos = medidas.items.map((i) => i.ancho)
      expect(
        Math.max(...anchos) - Math.min(...anchos),
        'las columnas no son iguales',
      ).toBeLessThanOrEqual(1)
      for (const i of medidas.items) {
        expect(i.left, `«${i.txt}» empieza fuera de la pantalla`).toBeGreaterThanOrEqual(0)
        expect(i.right, `«${i.txt}» acaba fuera de la pantalla`).toBeLessThanOrEqual(ancho)
        expect(i.iconoEncima, `en «${i.txt}» el icono no va encima del nombre`).toBe(true)
        expect(i.tituloCortado, `«${i.txt}» no cabe en su columna`).toBe(false)
        expect(i.alto, `«${i.txt}» mide ${i.alto} px de alto`).toBeGreaterThanOrEqual(44)
      }
    })
  }

  test('en escritorio siguen siendo una columna', async ({ page }) => {
    await entrarComoEstudiante(page, CORREO, CLAVE)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/home')
    await expect(page.getByRole('button', { name: /crisis SOS/i })).toBeVisible({
      timeout: 10000,
    })
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page.keyboard.press('Control+Comma')
    await expect(page.getByText('Mis datos', { exact: true }).first()).toBeVisible({ timeout: 10000 })

    const izquierdas = await page.evaluate(() =>
      [...document.querySelectorAll('.settings-nav-list > *')].map((el) =>
        Math.round(el.getBoundingClientRect().left),
      ),
    )
    expect(new Set(izquierdas).size, 'en escritorio deben apilarse, no ponerse en fila').toBe(1)
  })
})
