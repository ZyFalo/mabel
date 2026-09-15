import { test, expect } from '@playwright/test'
import { entrarComoEstudiante } from './apoyo'

const CORREO = process.env.E2E_EMAIL ?? 'estudiante@est.umb.edu.co'
const CLAVE = process.env.E2E_PASSWORD ?? 'Estudiante2026'
const SECCIONES = ['Cuenta', 'Privacidad', 'Voz', 'Mis datos']

/**
 * Las cuatro secciones de Ajustes tienen que poder alcanzarse en un móvil.
 *
 * `SettingsNavItem` lleva `width: 100%` en línea, que es lo correcto en la
 * columna del escritorio. En la fila del móvil eso pedía el ancho del panel
 * entero POR ÍTEM: medido a 375 px, cuatro píldoras de 355 px empezando en
 * `left: 10, 371, 732, 1093`. Solo cabía «Cuenta»; Privacidad y Voz —las
 * dos que más se tocan— quedaban fuera de la pantalla, detrás de un scroll
 * horizontal que nadie iba a descubrir, porque el primer ítem ocupaba el
 * ancho completo y no daba ninguna pista de que hubiera más.
 */
test.describe('Ajustes se puede navegar en móvil', () => {
  for (const [ancho, alto] of [
    [375, 812],
    [768, 1024],
  ]) {
    test(`las secciones caben o son alcanzables a ${ancho}px`, async ({ page }) => {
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
      await expect(page.getByText('Mis datos', { exact: true }).first()).toBeVisible({ timeout: 10000 })

      const medidas = await page.evaluate((secciones) => {
        const items = [...document.querySelectorAll('.settings-nav-list > *')].map((el) => {
          const r = el.getBoundingClientRect()
          const txt = (el.textContent || '').trim()
          return {
            txt: secciones.find((s) => txt.startsWith(s)) ?? txt.slice(0, 20),
            left: Math.round(r.left),
            ancho: Math.round(r.width),
          }
        })
        const lista = document.querySelector('.settings-nav-list')
        const scrollable = lista ? lista.scrollWidth > lista.clientWidth : false
        const overflowX = lista ? getComputedStyle(lista).overflowX : 'ninguno'
        return { items, scrollable, overflowX }
      }, SECCIONES)

      expect(medidas.items.map((i) => i.txt)).toEqual(SECCIONES)

      // Ninguna píldora puede reclamar el ancho entero de la pantalla: es
      // lo que empujaba a las demás fuera y borraba la pista de que había
      // más secciones a la derecha.
      for (const i of medidas.items) {
        expect(i.ancho, `«${i.txt}» ocupa ${i.ancho}px de ${ancho}px de pantalla`).toBeLessThan(
          ancho * 0.6,
        )
      }

      // Al menos tres visibles de golpe; la cuarta, si no cabe, detrás de
      // un scroll que ahora sí se intuye porque se ve el borde de la fila.
      const visibles = medidas.items.filter((i) => i.left + i.ancho <= ancho).length
      expect(visibles, 'apenas se ven secciones sin desplazar').toBeGreaterThanOrEqual(3)
      if (visibles < SECCIONES.length) {
        expect(medidas.overflowX, 'lo que no cabe queda inalcanzable').toBe('auto')
        expect(medidas.scrollable).toBe(true)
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
