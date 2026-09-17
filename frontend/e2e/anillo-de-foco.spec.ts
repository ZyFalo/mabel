import { test, expect, type Page } from '@playwright/test'
import { entrarComoEstudiante, crearSesion } from './apoyo'

const CORREO = process.env.E2E_EMAIL ?? 'estudiante@est.umb.edu.co'
const CLAVE = process.env.E2E_PASSWORD ?? 'Estudiante2026'

/**
 * Quien navega con el teclado ve dónde está.
 *
 * Es WCAG 2.4.7. Hasta el 2026-09-17 no había ninguna regla global de
 * `:focus-visible`: solo cuatro componentes dibujaban el foco y el resto se
 * quedaba con lo que diera el navegador, que en más de sesenta sitios está
 * apagado con `outline: none`. El botón SOS, los ánimos del check-in y los
 * controles del modo voz no marcaban nada.
 *
 * Va en extremo a extremo y no en una prueba unitaria porque **jsdom no
 * implementa `:focus-visible`**: allí la regla no se aplica nunca y el caso
 * daría verde sin medir nada. Aquí hay un navegador de verdad.
 */
async function recorrerConTeclado(page: Page, pasos: number) {
  const sinAnillo: string[] = []
  for (let i = 0; i < pasos; i++) {
    await page.keyboard.press('Tab')
    const parada = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null
      if (!el || el === document.body) return null
      const cs = getComputedStyle(el)
      const grosor = parseFloat(cs.outlineWidth || '0')
      const tieneContorno = grosor > 0 && cs.outlineStyle !== 'none'
      const tieneSombra = cs.boxShadow !== 'none' && cs.boxShadow !== ''
      return {
        nombre: el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 28) || el.tagName,
        marcado: tieneContorno || tieneSombra,
      }
    })
    if (parada && !parada.marcado) sinAnillo.push(parada.nombre)
  }
  return sinAnillo
}

test('en Inicio, cada parada del tabulador se ve', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await entrarComoEstudiante(page, CORREO, CLAVE)
  await page.goto('/home')
  await expect(page.getByRole('button', { name: /crisis sos/i }).first()).toBeVisible({
    timeout: 15000,
  })
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())

  const sinAnillo = await recorrerConTeclado(page, 14)
  expect(sinAnillo, `sin marca de foco: ${sinAnillo.join(' · ')}`).toEqual([])
})

test('en el chat, cada parada del tabulador se ve', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const { token } = await entrarComoEstudiante(page, CORREO, CLAVE)
  const id = await crearSesion(page, token)
  await page.goto(`/session/${id}/chat`)
  await expect(page.getByRole('button', { name: /crisis sos/i }).first()).toBeVisible({
    timeout: 15000,
  })
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())

  const sinAnillo = await recorrerConTeclado(page, 12)
  expect(sinAnillo, `sin marca de foco: ${sinAnillo.join(' · ')}`).toEqual([])
})
