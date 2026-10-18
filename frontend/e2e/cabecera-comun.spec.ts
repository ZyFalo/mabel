import { test, expect, type Page } from './fixtures'
import { respuestaDelSaludo } from './apoyo'

/**
 * La cabecera de una conversación es la misma en el chat y en el modo voz.
 *
 * Hasta el 2026-09-15 la del modo voz era otra: un título en otra tipografía
 * y un botón «Chat». Sin escudo, sin SOS, sin el contexto inicial y sin
 * «Finalizar conversación». Pasar de una pantalla a la otra cambiaba la barra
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
    // El nombre entero, que el móvil corta con puntos suspensivos (P04).
    tituloEntero: el.querySelector('h1')?.getAttribute('title') ?? '',
    puntosSuspensivos:
      getComputedStyle(el.querySelector('h1') as Element).textOverflow === 'ellipsis',
    // Una fila: el título y el SOS a la misma altura.
    unaFila: (() => {
      const h1 = el.querySelector('h1')?.getBoundingClientRect()
      const sos = [...el.querySelectorAll('button')]
        .find((b) => /crisis sos/i.test(b.getAttribute('aria-label') || ''))
        ?.getBoundingClientRect()
      if (!h1 || !sos) return false
      return Math.abs(h1.top + h1.height / 2 - (sos.top + sos.height / 2)) < 8
    })(),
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

/** Lo que ofrece el menú ⋮ de la cabecera, y lo cierra. */
async function leerMenu(page: Page) {
  await cabecera(page).getByRole('button', { name: 'Más opciones', exact: true }).click()
  await expect(page.getByRole('menu')).toBeVisible()
  const opciones = (await page.getByRole('menuitem').allTextContents()).map((t) => t.trim())
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  return opciones
}
/**
 * El chip del estado del modelo. No es una diferencia entre chat y voz: sigue
 * a D-28, «Un solo estado de Mabel, junto a ella». El estado se cuenta al lado
 * de Mabel; en el modo voz ella está siempre en pantalla, así que el chip de
 * la cabecera no aparece nunca, y en el chat solo aparece cuando su panel no
 * está —en móvil, o si el estudiante lo oculta—, como red de seguridad para
 * explicar un arranque en frío de hasta 90 s.
 */
// En el estudiante, su nombre accesible es el estado de Mabel, sin «Sesión
// activa» (P05).
const CHIP_DE_ESTADO =
  /^mabel (lista|despertando|no disponible)|^verificando|^conversación finalizada/i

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

    const enMovil = ancho < 768

    await page.goto(`/session/${id}/chat`)
    const chat = await leerCabecera(page)
    if (CAPTURAS)
      await cabecera(page).screenshot({ path: `${CAPTURAS}/cabecera-chat-${ancho}.png` })
    const transicionEnChat = await page.locator('.mode-enter').count()
    const menuDelChat = await leerMenu(page)

    await page.goto(`/session/${id}/voice`)
    const voz = await leerCabecera(page)
    if (CAPTURAS) await cabecera(page).screenshot({ path: `${CAPTURAS}/cabecera-voz-${ancho}.png` })
    const transicionEnVoz = await page.locator('.mode-enter').count()
    const menuDeVoz = await leerMenu(page)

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

    // En el móvil, una fila (P04, aprobada por el PO el 2026-10-17): eran dos,
    // de 105 px, y de ese apilamiento salió DEF-01. El título se corta con
    // puntos suspensivos y conserva el nombre entero en `title`; el modo,
    // «Cómo llegaste» y renombrar pasan al ⋮.
    if (enMovil) {
      for (const [donde, c] of [
        ['chat', chat],
        ['voz', voz],
      ] as const) {
        expect(c.unaFila, `en el móvil la barra de ${donde} no es una fila`).toBe(true)
        expect(c.alto, `en el móvil la barra de ${donde} mide ${c.alto} px`).toBeLessThanOrEqual(72)
        expect(c.puntosSuspensivos, `el título de ${donde} no se corta con «…»`).toBe(true)
        expect(c.tituloEntero, `el título de ${donde} pierde el nombre entero`).toBe(c.titulo)
      }
      expect(menuDelChat).toEqual([
        'Modo voz',
        'Cómo llegaste',
        'Cambiar el nombre',
        'Finalizar conversación',
      ])
      expect(menuDeVoz).toEqual([
        'Volver al chat',
        'Cómo llegaste',
        'Cambiar el nombre',
        'Finalizar conversación',
      ])
    } else {
      // En escritorio, el botón que lleva a la otra pantalla está en la barra,
      // y el ⋮ solo tiene «Finalizar».
      expect(chat.controles.some((n) => /abrir modo voz/i.test(n))).toBe(true)
      expect(voz.controles.some((n) => /volver al chat de texto/i.test(n))).toBe(true)
      expect(menuDelChat).toEqual(['Finalizar conversación'])
      expect(menuDeVoz).toEqual(['Finalizar conversación'])
    }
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
  await page.getByRole('menuitem', { name: /finalizar conversación/i }).click()
  await expect(
    page.getByText('¿Finalizar la conversación?'),
    'no apareció la confirmación',
  ).toBeVisible()
  // Se cancela: la prueba no termina conversaciones.
  await page.getByRole('button', { name: /cancelar/i }).click()
  await expect(page.getByText('¿Finalizar la conversación?')).toHaveCount(0)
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
 *
 * Se mide con las fuentes ya cargadas (`document.fonts.ready`). Cada pantalla
 * se abre con `goto`, una carga entera, y mientras llega Nunito el botón de
 * modo se pinta con la letra de respaldo: «Modo voz» pasaba de los 96 px del
 * ancho mínimo y el SOS se corría 2-6 px, más contra el build, que pinta antes
 * (2026-10-18). Es un instante de la primera carga; al cambiar de modo dentro
 * de la aplicación la fuente ya está.
 */
test('el botón SOS no salta al cambiar de modo', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const id = await entrar(page)

  const sos = () => cabecera(page).getByRole('button', { name: /crisis sos/i })

  const conLasFuentes = () => page.evaluate(() => document.fonts.ready.then(() => undefined))

  await page.goto(`/session/${id}/chat`)
  await expect(sos()).toBeVisible({ timeout: 15000 })
  await conLasFuentes()
  const enChat = await sos().boundingBox()

  await page.goto(`/session/${id}/voice`)
  await expect(sos()).toBeVisible({ timeout: 15000 })
  await conLasFuentes()
  const enVoz = await sos().boundingBox()

  const salto = Math.abs((enVoz?.x ?? 0) - (enChat?.x ?? 0))
  expect(
    salto,
    `el botón de crisis se desplaza ${salto.toFixed(1)} px al cambiar de modo`,
  ).toBeLessThanOrEqual(2)
})
