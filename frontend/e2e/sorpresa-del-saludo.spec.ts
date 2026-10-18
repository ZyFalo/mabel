import { test, expect, type Page } from './fixtures'
import { entrarComoEstudiante, respuestaDelSaludo } from './apoyo'

/**
 * Mabel se sorprende, alegre, cuando saluda (decisión 60 del PO, 2026-10-18).
 *
 * El estado `surprised` del avatar existía y no lo activaba nada. Al entrar a
 * una conversación nueva, cuando llega el saludo, Mabel pone cara de sorpresa
 * de bienvenida un momento (1,6 s) y vuelve al reposo. No si el estudiante
 * llegó con malestar (manda la calma), ni si el sistema pide menos movimiento.
 * Se mira en el panel lateral del chat, en escritorio, y en el modo voz.
 */

const API = 'http://localhost:8000/api/v1'
const CORREO = process.env.E2E_EMAIL ?? 'estudiante@est.umb.edu.co'
const CLAVE = process.env.E2E_PASSWORD ?? 'Estudiante2026'

const SALUDO = {
  id: null,
  role: 'assistant',
  content: 'Hola, qué bueno verte por aquí.',
  created_at: new Date().toISOString(),
}

test.describe.configure({ timeout: 60000 })

async function abrir(page: Page, checkin: Record<string, number>, modo: 'chat' | 'voice') {
  const { token } = await entrarComoEstudiante(page, CORREO, CLAVE)
  const s = await page.request.post(`${API}/sessions`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { checkin_payload: checkin },
  })
  const id = (await s.json()).id as string
  await page.route(
    (url) => url.pathname.endsWith('/greeting'),
    (r) => r.fulfill(respuestaDelSaludo(SALUDO)),
  )
  await page.goto(`/session/${id}/${modo}`)
}

const avatar = (page: Page) => page.locator('.layered-mabel').first()

test('en el chat, con buen ánimo, Mabel saluda sorprendida y luego vuelve al reposo', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await abrir(page, { mood: 8 }, 'chat')
  // Se espera a la sorpresa y no al texto: con la voz de Mabel encendida, el
  // saludo se lee palabra a palabra y la prueba llegaba cuando ya había pasado.
  await expect(avatar(page)).toHaveClass(/layered-mabel--surprised/, { timeout: 20000 })
  await expect(page.getByText(SALUDO.content)).toBeVisible()
  await expect(avatar(page)).not.toHaveClass(/layered-mabel--surprised/, { timeout: 4000 })
})

test('en el modo voz también', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await abrir(page, { mood: 8 }, 'voice')
  // Se espera a la sorpresa y no al texto: con la voz de Mabel encendida, el
  // saludo se lee palabra a palabra y la prueba llegaba cuando ya había pasado.
  await expect(avatar(page)).toHaveClass(/layered-mabel--surprised/, { timeout: 20000 })
  await expect(page.getByText(SALUDO.content)).toBeVisible()
  await expect(avatar(page)).not.toHaveClass(/layered-mabel--surprised/, { timeout: 4000 })
})

test('con un check-in de ánimo bajo, el saludo es sereno y sin sorpresa', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await abrir(page, { mood: 2 }, 'chat')
  await expect(page.getByText(SALUDO.content)).toBeVisible({ timeout: 20000 })
  await expect(avatar(page)).toHaveClass(/layered-mabel--calm/)
  await page.waitForTimeout(500)
  await expect(avatar(page)).not.toHaveClass(/layered-mabel--surprised/)
})

test('con menos movimiento pedido por el sistema, no hay sorpresa', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 1440, height: 900 })
  await abrir(page, { mood: 8 }, 'chat')
  await expect(page.getByText(SALUDO.content)).toBeVisible({ timeout: 20000 })
  await page.waitForTimeout(300)
  await expect(avatar(page)).not.toHaveClass(/layered-mabel--surprised/)
})
