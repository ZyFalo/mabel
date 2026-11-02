import { test, expect } from './fixtures'
import { entrarComoEstudiante, rellenarCambioDeContrasena } from './apoyo'

/**
 * Equivocarse en la contraseña actual no cierra la sesión.
 *
 * Hasta el 2026-10-13 el servidor respondía 401 a una contraseña actual mal
 * escrita, y el cliente trata el 401 de cualquier ruta con sesión como sesión
 * caducada: borraba el token, abría «Sesión expirada» encima del diálogo y la
 * persona quedaba fuera de la aplicación por un error de dedo. El aviso del
 * propio diálogo —«vuelve a escribirla o pulsa "¿No la recuerdas?"»— quedaba
 * debajo, sin sesión con la que reintentar.
 *
 * Estaba anotado desde el 2026-09-27 en `openspec/changes/archive/2026-11-02-sesion-y-cabeceras`
 * (decisión D6), leído en el código y sin reproducir, y ninguna prueba lo
 * veía: las de vitest sustituían el cliente entero, con su interceptor, y las
 * del servidor miraban el código de respuesta sin saber qué hace el navegador
 * con él. Por eso esta va contra el servidor de verdad: el fallo estaba en la
 * costura.
 *
 * La contraseña «actual» que se escribe es falsa a propósito: el servidor la
 * rechaza y la cuenta de pruebas no cambia. El intento fallido cuenta para el
 * límite de R-4, y el siguiente inicio de sesión de las pruebas lo borra.
 */

const CORREO = process.env.E2E_EMAIL ?? 'estudiante@est.umb.edu.co'
const CLAVE = process.env.E2E_PASSWORD ?? 'Estudiante2026'

test('en Ajustes, una contraseña actual equivocada se avisa y la sesión sigue abierta', async ({
  page,
}) => {
  await entrarComoEstudiante(page, CORREO, CLAVE)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/home')
  await expect(page.getByRole('button', { name: /crisis sos/i }).first()).toBeVisible({
    timeout: 15000,
  })
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('Control+Comma')
  await page
    .locator('.settings-nav-list > *')
    .filter({ hasText: /^Cuenta/ })
    .click()
  await page.getByRole('button', { name: 'Cambiar contraseña' }).click()

  const dialogo = page.getByRole('dialog', { name: 'Cambiar contraseña' })
  await rellenarCambioDeContrasena(dialogo, 'No-es-la-actual-1!', 'Nueva-de-prueba-2!')
  const respuesta = page.waitForResponse('**/api/v1/auth/change-password')
  await dialogo.getByRole('button', { name: 'Cambiar contraseña' }).click()
  expect((await respuesta).status(), 'un 401 aquí es, para el cliente, una sesión caducada').toBe(
    403,
  )

  await expect(dialogo.getByText(/La contraseña actual no es correcta/)).toBeVisible()
  await expect(
    page.getByRole('dialog', { name: 'Sesión expirada' }),
    'el error de la contraseña se tomó por una sesión caducada',
  ).toHaveCount(0)
  expect(
    await page.evaluate(() => localStorage.getItem('mabel_token')),
    'la sesión se cerró por escribir mal la contraseña',
  ).not.toBeNull()
  // Y el diálogo sigue ahí para reintentar.
  await expect(dialogo.getByLabel('Contraseña actual', { exact: true })).toBeEditable()
})
