import { test, expect, type Page } from '@playwright/test'
import { respuestaDelSaludo } from './apoyo'

/**
 * La cabecera de una conversación es la misma en el chat y en el modo voz.
 *
 * Hasta el 2026-09-15 la del modo voz era otra: un título en otra tipografía
 * y un botón «Chat». Sin escudo, sin SOS, sin el contexto inicial y sin
 * «Finalizar sesión». Pasar de una pantalla a la otra cambiaba la barra
 * entera, y en el modo voz desaparecía justo el acceso a las líneas de
 * crisis. El PO pidió que fueran iguales, «solo variando el modo Voz o modo
 * Chat». Ahora ambas usan `SessionHeader`; esta prueba impide que vuelvan a
 * separarse.
 */

const API = 'http://localhost:8000/api/v1'
const CORREO = process.env.E2E_EMAIL ?? 'estudiante@est.umb.edu.co'
const CLAVE = process.env.E2E_PASSWORD ?? 'Estudiante2026'
const CAPTURAS = process.env.CAPTURAS_DIR

test.describe.configure({ mode: 'serial', timeout: 90000 })

let token = ''
let original: Record<string, unknown> = {}

test.beforeAll(async ({ playwright }) => {
  const req = await playwright.request.newContext()
  const r = await req.post(`${API}/auth/login`, { data: { email: CORREO, password: CLAVE } })
  token = (await r.json()).access_token
  const p = await req.get(`${API}/preferences/me`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  original = (await p.json()).accessibility ?? {}
  // El botón «Modo voz» solo aparece con el modo voz permitido.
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

async function entrar(page: Page) {
  const login = await page.request.post(`${API}/auth/login`, {
    data: { email: CORREO, password: CLAVE },
  })
  const { access_token, user } = await login.json()
  await page.addInitScript(
    ([t, u]) => {
      localStorage.setItem('mabel_token', t as string)
      localStorage.setItem('mabel_user', u as string)
    },
    [access_token, JSON.stringify(user)],
  )
  await page.route(
    (url) => url.pathname.startsWith('/api/v1/') && url.pathname.endsWith('/greeting'),
    (r) => r.fulfill(respuestaDelSaludo(null)),
  )
  const s = await page.request.post(`${API}/sessions`, {
    headers: { Authorization: `Bearer ${access_token}` },
    data: { checkin_payload: { mood: 6 } },
  })
  return (await s.json()).id as string
}

/** La cabecera de la vista: el `<header>` que contiene el título de la conversación. */
const cabecera = (page: Page) =>
  page
    .locator('header')
    .filter({ has: page.locator('h1') })
    .first()

async function leerCabecera(page: Page) {
  const h = cabecera(page)
  await expect(h).toBeVisible({ timeout: 15000 })
  return h.evaluate((el) => ({
    titulo: (el.querySelector('h1')?.textContent || '').trim(),
    tipografiaTitulo: getComputedStyle(el.querySelector('h1') as Element).fontFamily,
    escudo: !!el.querySelector('img'),
    controles: [...el.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') || ''),
    alto: Math.round(el.getBoundingClientRect().height),
    tituloCortado: (() => {
      const h1 = el.querySelector('h1') as HTMLElement | null
      return !!h1 && h1.scrollWidth > h1.clientWidth + 1
    })(),
  }))
}

const BOTON_DE_MODO = /abrir modo voz|volver al chat de texto/i
/**
 * El chip del estado del modelo. No es una diferencia entre chat y voz: sigue
 * a D-28, «Un solo estado de Mabel, junto a ella». El estado se cuenta al lado
 * de Mabel; en el modo voz ella está siempre en pantalla, así que el chip de
 * la cabecera no aparece nunca, y en el chat solo aparece cuando su panel no
 * está —en móvil, o si el estudiante lo oculta—, como red de seguridad para
 * explicar un arranque en frío de hasta 90 s.
 */
const CHIP_DE_ESTADO = /^sesión activa|^sesión finalizada/i

for (const [ancho, alto] of [
  [1280, 900],
  [375, 812],
  // 320 es donde el nombre de la conversación se recortaba pese a tener fila
  // propia: la cabecera gastaba 24 px de margen a cada lado y le faltaban 13.
  [320, 568],
] as const) {
  test(`chat y voz tienen la misma cabecera a ${ancho}px`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: alto })
    const id = await entrar(page)

    await page.goto(`/session/${id}/chat`)
    const chat = await leerCabecera(page)
    if (CAPTURAS)
      await cabecera(page).screenshot({ path: `${CAPTURAS}/cabecera-chat-${ancho}.png` })
    const transicionEnChat = await page.locator('.mode-enter').count()

    await page.goto(`/session/${id}/voice`)
    const voz = await leerCabecera(page)
    if (CAPTURAS) await cabecera(page).screenshot({ path: `${CAPTURAS}/cabecera-voz-${ancho}.png` })
    const transicionEnVoz = await page.locator('.mode-enter').count()

    console.log(`CABECERA ${ancho} chat=${JSON.stringify(chat)}`)
    console.log(`CABECERA ${ancho} voz =${JSON.stringify(voz)}`)

    // Lo común tiene que ser idéntico…
    const comunes = (c: string[]) =>
      c.filter((n) => !BOTON_DE_MODO.test(n) && !CHIP_DE_ESTADO.test(n))
    expect(comunes(voz.controles), 'los controles comunes difieren entre chat y voz').toEqual(
      comunes(chat.controles),
    )
    expect(voz.titulo).toBe(chat.titulo)
    expect(voz.tipografiaTitulo, 'el título usa otra tipografía en voz').toBe(chat.tipografiaTitulo)
    expect(voz.escudo && chat.escudo, 'falta el escudo en alguna de las dos').toBe(true)
    expect(
      Math.abs(voz.alto - chat.alto),
      'la barra cambia de alto al cambiar de modo',
    ).toBeLessThanOrEqual(1)

    // En móvil el nombre de la conversación va en su propia fila: a 320 px,
    // en una sola fila, quedaba en «Con…» (PO, 2026-09-15: dos filas).
    if (ancho < 768) {
      expect(chat.tituloCortado, 'en móvil el título del chat sigue cortado').toBe(false)
      expect(voz.tituloCortado, 'en móvil el título de voz sigue cortado').toBe(false)
    }

    // …y lo único que cambia, el botón que lleva a la otra pantalla.
    expect(chat.controles.some((n) => /abrir modo voz/i.test(n))).toBe(true)
    expect(voz.controles.some((n) => /volver al chat de texto/i.test(n))).toBe(true)
    expect(
      voz.controles.some((n) => /crisis sos/i.test(n)),
      'sin SOS en el modo voz',
    ).toBe(true)
    expect(
      voz.controles.some((n) => CHIP_DE_ESTADO.test(n)),
      'el modo voz duplica en la cabecera el estado que ya muestra bajo Mabel',
    ).toBe(false)

    // La transición entre pantallas, que el PO quiere conservar tal cual.
    expect(transicionEnChat, 'se perdió la transición en el chat').toBeGreaterThan(0)
    expect(transicionEnVoz, 'se perdió la transición en voz').toBeGreaterThan(0)
  })
}

test('desde el modo voz se abre el SOS y se puede finalizar la sesión', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const id = await entrar(page)
  await page.goto(`/session/${id}/voice`)
  await expect(cabecera(page)).toBeVisible({ timeout: 15000 })

  await cabecera(page)
    .getByRole('button', { name: /crisis sos/i })
    .click()
  await expect(page.getByRole('dialog').first(), 'el SOS no abrió su panel').toBeVisible()
  // Se cierra como lo haría el estudiante, volviendo a la conversación.
  await page.getByRole('button', { name: /continuar con mabel/i }).click()
  await expect(page.getByRole('button', { name: /continuar con mabel/i })).toHaveCount(0)

  await cabecera(page)
    .getByRole('button', { name: /más opciones/i })
    .click()
  await page.getByRole('menuitem', { name: /finalizar sesión/i }).click()
  await expect(page.getByText('¿Finalizar sesión?'), 'no apareció la confirmación').toBeVisible()
  // Se cancela: la prueba no termina conversaciones.
  await page.getByRole('button', { name: /cancelar/i }).click()
  await expect(page.getByText('¿Finalizar sesión?')).toHaveCount(0)
  expect(page.url()).toContain('/voice')
})

/**
 * El botón SOS ocupa el mismo sitio en el chat y en el modo voz.
 *
 * El PO pidió que entre las dos pantallas solo cambiara el botón de modo.
 * Cambiaba también la posición de todo lo demás: «Modo voz» mide 94 px y
 * «Chat» 69, y como el grupo va alineado a la derecha, el botón de crisis
 * saltaba 24,7 px en cada cambio. Medido en producción el 2026-09-15 a 1280
 * y a 768.
 */
test('el botón SOS no salta al cambiar de modo', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const id = await entrar(page)

  const sos = () => cabecera(page).getByRole('button', { name: /crisis sos/i })

  await page.goto(`/session/${id}/chat`)
  await expect(sos()).toBeVisible({ timeout: 15000 })
  const enChat = await sos().boundingBox()

  await page.goto(`/session/${id}/voice`)
  await expect(sos()).toBeVisible({ timeout: 15000 })
  const enVoz = await sos().boundingBox()

  const salto = Math.abs((enVoz?.x ?? 0) - (enChat?.x ?? 0))
  expect(
    salto,
    `el botón de crisis se desplaza ${salto.toFixed(1)} px al cambiar de modo`,
  ).toBeLessThanOrEqual(2)
})
