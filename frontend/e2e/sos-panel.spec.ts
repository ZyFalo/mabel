import { test, expect } from '@playwright/test'
import { entrarComoEstudiante } from './apoyo'

const CORREO = process.env.E2E_EMAIL ?? 'estudiante@est.umb.edu.co'
const CLAVE = process.env.E2E_PASSWORD ?? 'Estudiante2026'

/**
 * El panel SOS se cierra con Escape.
 *
 * Se declara `role="dialog"` con `aria-modal`, y ese patrón promete a quien
 * usa teclado una salida con Escape. Hasta el 2026-09-15 solo se cerraba con
 * la X, con «Continuar con Mabel» o tocando el fondo: con teclado, abrirlo
 * era quedarse dentro. Lo detectó una prueba de la cabecera que intentó
 * cerrarlo así y se quedó bloqueada.
 */
test('Escape cierra el panel SOS', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await entrarComoEstudiante(page, CORREO, CLAVE)
  await page.goto('/home')

  const sos = page.getByRole('button', { name: /crisis sos/i }).first()
  await expect(sos).toBeVisible({ timeout: 15000 })
  await sos.click()
  const continuar = page.getByRole('button', { name: /continuar con mabel/i })
  await expect(continuar, 'el SOS no abrió su panel').toBeVisible()

  await page.keyboard.press('Escape')

  await expect(continuar, 'Escape no cerró el panel SOS').toHaveCount(0)
})

/**
 * El foco entra en el panel SOS y no se escapa.
 *
 * Medido en producción el 2026-09-15: al abrirlo, el foco se quedaba en el
 * botón «Abrir línea de crisis SOS», detrás de la capa, y seis tabuladores
 * recorrían la página de fondo —«Empezar con un check-in breve», «Mensaje
 * para Mabel»…— mientras el panel decía `aria-modal`. Es la pantalla a la
 * que llega quien está en crisis: «Llamar» tiene que estar a un tabulador,
 * no detrás de media página.
 */
test('el foco entra en el panel SOS y se queda dentro', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await entrarComoEstudiante(page, CORREO, CLAVE)
  await page.goto('/home')

  const sos = page.getByRole('button', { name: /crisis sos/i }).first()
  await expect(sos).toBeVisible({ timeout: 15000 })
  await sos.click()
  const panel = page.getByRole('dialog').filter({ hasText: /continuar con mabel/i })
  await expect(panel).toBeVisible()

  const dentroAlAbrir = await panel.evaluate((d) => d.contains(document.activeElement))
  expect(dentroAlAbrir, 'al abrirlo, el foco se quedó fuera del panel').toBe(true)

  const fuera: string[] = []
  for (let i = 0; i < 10; i++) {
    await page.keyboard.press('Tab')
    const donde = await panel.evaluate((d) => {
      const el = document.activeElement as HTMLElement | null
      return {
        dentro: !!el && d.contains(el),
        nombre:
          el?.getAttribute('aria-label') ||
          el?.textContent?.trim().slice(0, 30) ||
          el?.tagName ||
          '',
      }
    })
    if (!donde.dentro) fuera.push(donde.nombre)
  }
  expect(fuera, `el tabulador salió del panel de crisis: ${fuera.join(' · ')}`).toEqual([])

  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect(sos, 'al cerrar, el foco no volvió al botón SOS').toBeFocused()
})
