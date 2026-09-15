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
