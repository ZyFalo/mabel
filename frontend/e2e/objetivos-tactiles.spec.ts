import { test, expect, type Page } from '@playwright/test'
import { entrarComoEstudiante, medirZonaPulsable } from './apoyo'

const API = 'http://localhost:8000/api/v1'
const CORREO = process.env.E2E_EMAIL ?? 'estudiante@est.umb.edu.co'
const CLAVE = process.env.E2E_PASSWORD ?? 'Estudiante2026'
const MINIMO = 24

/**
 * Todo lo que se pulsa con el dedo mide al menos 24×24.
 *
 * Es lo que pide WCAG 2.5.8, y un agente de QA midió en producción el
 * 2026-09-15 cuatro controles por debajo: el ojo de mostrar contraseña
 * (16×16), el icono «i» de ayuda (13×13), la × de los avisos (9×23) y el
 * enlace «Volver» (~20 de alto). Se arreglaron con una capa invisible que
 * agranda la zona sin agrandar el dibujo, así que esta prueba mide el área
 * real —`medirZonaPulsable` descuenta esa capa— y no el rectángulo del icono.
 */
async function exigirMinimo(page: Page, selector: string, nombre: string) {
  const control = page.locator(selector).first()
  await expect(control, `no encontré ${nombre}`).toBeVisible({ timeout: 15000 })
  const m = await medirZonaPulsable(control)
  expect(m.alto, `${nombre}: ${m.ancho}×${m.alto} px`).toBeGreaterThanOrEqual(MINIMO)
  expect(m.ancho, `${nombre}: ${m.ancho}×${m.alto} px`).toBeGreaterThanOrEqual(MINIMO)
}

test('entrar: el ojo de la contraseña y el enlace «Volver»', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/login')
  await exigirMinimo(page, 'button[aria-label="Mostrar contraseña"]', 'el ojo de la contraseña')
  await exigirMinimo(page, '.auth-back-link', 'el enlace «Volver»')
})

test('registrarse: los dos ojos de contraseña', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/register')
  const ojos = page.locator('button[aria-label="Mostrar contraseña"]')
  await expect(ojos.first()).toBeVisible({ timeout: 15000 })
  const cuantos = await ojos.count()
  expect(cuantos, 'el registro debería tener dos campos de contraseña').toBeGreaterThanOrEqual(2)
  for (let i = 0; i < cuantos; i++) {
    const m = await medirZonaPulsable(ojos.nth(i))
    expect(m.alto, `ojo ${i + 1}: ${m.ancho}×${m.alto} px`).toBeGreaterThanOrEqual(MINIMO)
    expect(m.ancho, `ojo ${i + 1}: ${m.ancho}×${m.alto} px`).toBeGreaterThanOrEqual(MINIMO)
  }
})

test('onboarding: los seis iconos de ayuda', async ({ page }) => {
  // La cuenta de pruebas ya completó el onboarding y la ruta la desvía, así
  // que esta prueba se crea su propia cuenta en la base LOCAL. Es el único
  // sitio donde se pueden medir los seis «i» donde de verdad se tocan.
  await page.setViewportSize({ width: 375, height: 812 })
  const correo = `e2e.tactil.${Date.now()}@academia.umb.edu.co`
  const clave = 'Prueba2026.Tactil'

  const alta = await page.request.post(`${API}/auth/register`, {
    data: { email: correo, password: clave, display_name: 'Prueba Táctil' },
  })
  expect(alta.ok(), `no pude registrar la cuenta: ${alta.status()} ${await alta.text()}`).toBe(true)

  const acceso = await page.request.post(`${API}/auth/login`, {
    data: { email: correo, password: clave },
  })
  const { access_token: token, user } = await acceso.json()

  // La versión activa se pide CON token: sin él vuelve un error, y el POST
  // siguiente salía con `consent_version_id: undefined` y un 422 confuso.
  const activa = await page.request.get(`${API}/consent-versions/active`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  expect(activa.ok(), `no pude leer la versión activa: ${activa.status()}`).toBe(true)
  const version = await activa.json()
  expect(version.id, 'la versión activa vino sin id').toBeTruthy()
  const firma = await page.request.post(`${API}/consents`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { consent_version_id: version.id, scope: 'solo_uso' },
  })
  expect(
    firma.ok(),
    `no pude firmar el consentimiento: ${firma.status()} ${await firma.text()}`,
  ).toBe(true)

  await page.addInitScript(
    ([t, u]) => {
      localStorage.setItem('mabel_token', t as string)
      localStorage.setItem('mabel_user', u as string)
    },
    [token, JSON.stringify(user)],
  )
  await page.goto('/onboarding')

  const pistas = page.locator('.pista-info')
  await expect(pistas.first(), 'el onboarding no mostró los iconos de ayuda').toBeVisible({
    timeout: 15000,
  })
  const cuantas = await pistas.count()
  expect(cuantas, 'esperaba varios iconos de ayuda en el primer paso').toBeGreaterThan(0)
  for (let i = 0; i < cuantas; i++) {
    const m = await medirZonaPulsable(pistas.nth(i))
    expect(m.alto, `icono de ayuda ${i + 1}: ${m.ancho}×${m.alto} px`).toBeGreaterThanOrEqual(
      MINIMO,
    )
    expect(m.ancho, `icono de ayuda ${i + 1}: ${m.ancho}×${m.alto} px`).toBeGreaterThanOrEqual(
      MINIMO,
    )
  }
})

test('la × del aviso, y los botones de la barra lateral que ya cumplían', async ({ page }) => {
  await entrarComoEstudiante(page, CORREO, CLAVE)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/home')
  await expect(page.getByRole('button', { name: /crisis sos/i }).first()).toBeVisible({
    timeout: 15000,
  })

  // Los dos de la barra lateral miden 24×24 justos: entran como regresión,
  // no como arreglo. Agrandarlos sin una medida que lo pida sería ruido.
  await exigirMinimo(page, 'button[aria-label*="menú de cuenta" i]', 'el botón del menú de cuenta')

  // Un aviso de verdad: se toca un interruptor de Ajustes y se mide su ×.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('Control+Comma')
  await page
    .locator('.settings-nav-list > *')
    .filter({ hasText: /^Privacidad/ })
    .click()
  const interruptor = page.getByRole('switch', { name: /check-in emocional/i })
  await expect(interruptor).toBeVisible({ timeout: 10000 })
  const antes = await interruptor.getAttribute('aria-checked')
  await interruptor.click()

  await exigirMinimo(page, 'button[aria-label="Cerrar aviso"]', 'la × del aviso')

  // Dejar la preferencia como estaba.
  await expect(interruptor).toHaveAttribute('aria-checked', antes === 'true' ? 'false' : 'true')
  await interruptor.click()
  await expect(interruptor).toHaveAttribute('aria-checked', antes ?? 'true')
})
