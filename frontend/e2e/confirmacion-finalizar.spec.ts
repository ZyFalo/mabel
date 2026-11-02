import { test, expect } from './fixtures'
import { entrarComoEstudiante, crearSesion } from './apoyo'

const CORREO = process.env.E2E_EMAIL ?? 'estudiante@est.umb.edu.co'
const CLAVE = process.env.E2E_PASSWORD ?? 'Estudiante2026'

/**
 * La confirmación de finalizar tapa de verdad lo que hay detrás.
 *
 * Declara `aria-modal="true"`, que promete que el resto de la página no
 * responde. En producción no lo cumplía: el chat y el modo voz envuelven su
 * contenido en `.mode-enter`, cuya animación deja aplicado un `transform`, y
 * un ancestro con `transform` se convierte en el marco de referencia de los
 * `position: fixed` que cuelgan de él. La capa empezaba en x=268 —justo
 * después de la barra lateral— en vez de cubrir la pantalla, así que la
 * lateral quedaba nítida y pulsable: se podía darle a «Nueva sesión» con la
 * confirmación abierta y la aplicación navegaba dejándola atrás. Medido el
 * 2026-09-17 a 1440 y a 768. El arreglo no es más `z-index`, es sacar el
 * modal del subárbol con un portal.
 */
test('con la confirmación abierta, la barra lateral no responde', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const { token } = await entrarComoEstudiante(page, CORREO, CLAVE)
  const id = await crearSesion(page, token)
  await page.goto(`/session/${id}/chat`)

  const masOpciones = page.getByRole('button', { name: 'Más opciones', exact: true })
  await expect(masOpciones).toBeVisible({ timeout: 15000 })
  await masOpciones.click()
  await page.getByRole('menuitem', { name: /finalizar conversación/i }).click()

  const dialogo = page.getByRole('dialog').filter({ hasText: /finalizar la conversación/i })
  await expect(dialogo).toBeVisible()

  const capa = await dialogo.evaluate((d) => {
    const r = (d.parentElement as HTMLElement).getBoundingClientRect()
    return { x: Math.round(r.x), ancho: Math.round(r.width) }
  })
  expect(capa.x, `la capa empieza en x=${capa.x}: no cubre la barra lateral`).toBe(0)
  expect(capa.ancho, 'la capa no llega a cubrir la ventana').toBeGreaterThanOrEqual(1440)

  const nueva = page.getByRole('button', { name: /nueva conversación/i }).first()
  const caja = await nueva.boundingBox()
  expect(caja, 'no encontré «Nueva conversación» en la barra lateral').not.toBeNull()
  const manda = await page.evaluate(
    ({ x, y }) => {
      const el = document.elementFromPoint(x, y) as HTMLElement | null
      return (
        el?.getAttribute('aria-label') || el?.textContent?.trim().slice(0, 24) || el?.tagName || ''
      )
    },
    { x: caja!.x + caja!.width / 2, y: caja!.y + caja!.height / 2 },
  )
  expect(
    manda,
    `sobre «Nueva conversación» manda «${manda}»: la lateral sigue pulsable`,
  ).not.toMatch(/nueva conversación/i)

  await page.keyboard.press('Escape')
  await expect(dialogo).toHaveCount(0)
  await expect(masOpciones, 'al cerrar, el foco no volvió al botón del menú').toBeFocused()
  expect(page.url(), 'la confirmación dejó salir de la conversación').toContain(
    `/session/${id}/chat`,
  )
})
