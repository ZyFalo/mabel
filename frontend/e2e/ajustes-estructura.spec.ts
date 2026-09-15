import { test, expect, type Page } from '@playwright/test'
import { entrarComoEstudiante } from './apoyo'

/**
 * La estructura de los paneles de Ajustes.
 *
 * Hasta el 2026-09-15 cada panel se resolvía a su manera y el PO lo describió
 * así: «se ven algo puestos por poner». En Voz, además, la dependencia de los
 * controles respecto a la voz general solo se expresaba con opacidad: 0,5 del
 * envoltorio por 0,55 del interruptor, y el texto quedaba en un contraste de
 * 1,5:1. Ahora los controles dependientes cuelgan de la voz general y, con
 * ella apagada, no se muestran.
 */

const API = 'http://localhost:8000/api/v1'
const CORREO = process.env.E2E_EMAIL ?? 'estudiante@est.umb.edu.co'
const CLAVE = process.env.E2E_PASSWORD ?? 'Estudiante2026'
const HIJOS = [
  /escuchar un ejemplo/i,
  /mabel lee sus respuestas en el chat/i,
  /resaltar palabras en el chat/i,
  /^modo voz$/i,
]

test.describe.configure({ mode: 'serial' })

let token = ''
let original: Record<string, unknown> = {}

test.beforeAll(async ({ playwright }) => {
  const req = await playwright.request.newContext()
  const r = await req.post(`${API}/auth/login`, { data: { email: CORREO, password: CLAVE } })
  token = (await r.json()).access_token
  const p = await req.get(`${API}/preferences/me`, { headers: { Authorization: `Bearer ${token}` } })
  original = (await p.json()).accessibility ?? {}
  await req.put(`${API}/preferences`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { accessibility: { ...original, voice_enabled: true, voice_mode_enabled: true } },
  })
  await req.dispose()
})

test.afterAll(async ({ playwright }) => {
  const req = await playwright.request.newContext()
  await req.put(`${API}/preferences`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { accessibility: original },
  })
  await req.dispose()
})

async function abrirVoz(page: Page) {
  await entrarComoEstudiante(page, CORREO, CLAVE)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/home')
  await expect(page.getByRole('button', { name: /crisis sos/i }).first()).toBeVisible({ timeout: 15000 })
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('Control+Comma')
  await page.locator('.settings-nav-list > *').filter({ hasText: /^Voz/ }).click()
  await expect(page.getByRole('switch', { name: /voz de mabel/i })).toBeVisible({ timeout: 10000 })
}

const etiquetasAnidadas = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.ajustes-fila--anidada .ajustes-fila-etiqueta')].map((e) =>
      (e.textContent || '').trim(),
    ),
  )

test('con la voz encendida, lo que depende de ella cuelga de ella', async ({ page }) => {
  await abrirVoz(page)
  const etiquetas = await etiquetasAnidadas(page)
  for (const hijo of HIJOS) {
    expect(etiquetas.some((e) => hijo.test(e)), `falta la fila anidada ${hijo}`).toBe(true)
  }

  // Nada del panel expresa dependencia con opacidad: era lo que dejaba el
  // texto ilegible.
  const conOpacidad = await page.evaluate(() => {
    const panel = document.querySelector('section[aria-label="Voz"]')
    if (!panel) return ['sin panel']
    return [...panel.querySelectorAll<HTMLElement>('*')]
      .filter((el) => {
        let o = 1
        for (let p: HTMLElement | null = el; p && p !== panel.parentElement; p = p.parentElement) {
          o *= Number(getComputedStyle(p).opacity)
        }
        return o < 0.99 && (el.textContent || '').trim().length > 0 && el.children.length === 0
      })
      .map((el) => (el.textContent || '').trim().slice(0, 40))
  })
  expect(conOpacidad, 'hay texto con opacidad reducida en Voz').toEqual([])
})

test('con la voz apagada, lo que depende de ella no se muestra', async ({ page }) => {
  await abrirVoz(page)
  await page.getByRole('switch', { name: /voz de mabel/i }).click()
  await expect(page.getByText('Preferencias guardadas').first()).toBeVisible({ timeout: 10000 })

  expect(await etiquetasAnidadas(page), 'siguen visibles filas que dependen de la voz').toEqual([])
  await expect(page.getByText(/actívala para que mabel/i)).toBeVisible()

  // Volver a encenderla vuelve a mostrar las filas.
  await page.getByRole('switch', { name: /voz de mabel/i }).click()
  await expect(page.getByRole('switch', { name: /^modo voz$/i })).toBeVisible()
})
