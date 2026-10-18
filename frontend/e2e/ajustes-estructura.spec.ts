import { test, expect, type Page } from './fixtures'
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
// «Resaltar palabras en el chat» ya no es una fila: el resaltado va siempre
// encendido (decisiones 25 y 49 del PO, 2026-10-17).
const HIJOS = [/escuchar un ejemplo/i, /mabel lee sus respuestas en el chat/i, /^modo voz$/i]

test.describe.configure({ mode: 'serial' })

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

async function abrirSeccion(page: Page, seccion: RegExp) {
  await entrarComoEstudiante(page, CORREO, CLAVE)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/home')
  await expect(page.getByRole('button', { name: /crisis sos/i }).first()).toBeVisible({
    timeout: 15000,
  })
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('Control+Comma')
  await page.locator('.settings-nav-list > *').filter({ hasText: seccion }).click()
}

async function abrirVoz(page: Page) {
  await entrarComoEstudiante(page, CORREO, CLAVE)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/home')
  await expect(page.getByRole('button', { name: /crisis sos/i }).first()).toBeVisible({
    timeout: 15000,
  })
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
    expect(
      etiquetas.some((e) => hijo.test(e)),
      `falta la fila anidada ${hijo}`,
    ).toBe(true)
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

test('Cuenta: «Guardar» solo aparece cuando el nombre cambió', async ({ page }) => {
  // Deshabilitado se pintaba en blanco sobre gris claro, con un contraste de
  // 1,19:1: un botón que no se leía. Ahora no está hasta que hace falta.
  await abrirSeccion(page, /^Cuenta/)
  const campo = page.getByRole('textbox', { name: /tu nombre/i })
  await expect(campo).toBeVisible({ timeout: 10000 })
  const guardar = page.getByRole('button', { name: /^guardar$/i })
  await expect(guardar, 'hay un «Guardar» sin nada que guardar').toHaveCount(0)

  const original = await campo.inputValue()
  await campo.fill(`${original} x`)
  await expect(guardar).toBeVisible()
  await campo.fill(original)
  await expect(guardar).toHaveCount(0)
})

test('la zona de peligro solo está en Cuenta, y Mis datos no usa amarillo', async ({ page }) => {
  await abrirSeccion(page, /^Cuenta/)
  const peligro = page.locator('section[aria-label="Cuenta"] .ajustes-grupo--peligro')
  await expect(peligro).toHaveCount(1)
  await expect(peligro.locator('.ajustes-fila-etiqueta')).toHaveText(['Eliminar tu cuenta'])

  await page
    .locator('.settings-nav-list > *')
    .filter({ hasText: /^Mis datos/ })
    .click()
  const misDatos = page.locator('section[aria-label="Mis datos"]')
  await expect(misDatos).toBeVisible()
  await expect(
    misDatos.locator('.ajustes-grupo--peligro'),
    'revocar es reversible: no va en zona de peligro',
  ).toHaveCount(0)
  const amarillos = await misDatos.evaluate((panel) => {
    const sonda = document.createElement('div')
    sonda.style.background = 'var(--warn-50)'
    document.body.appendChild(sonda)
    const amarillo = getComputedStyle(sonda).backgroundColor
    sonda.remove()
    return [...panel.querySelectorAll<HTMLElement>('*')].filter(
      (el) => getComputedStyle(el).backgroundColor === amarillo,
    ).length
  })
  expect(amarillos, 'Mis datos sigue usando el amarillo de aviso').toBe(0)
})

test('Privacidad lleva a Mis datos de verdad', async ({ page }) => {
  // Era una nota con el nombre de la pestaña en negrita: parecía un enlace y
  // no llevaba a ningún sitio.
  await abrirSeccion(page, /^Privacidad/)
  await page.getByRole('button', { name: /ir a mis datos/i }).click()
  await expect(page.locator('section[aria-label="Mis datos"]')).toBeVisible()
})

test('en móvil, el texto de una fila no queda en una columna estrecha', async ({ page }) => {
  await entrarComoEstudiante(page, CORREO, CLAVE)
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/home')
  await expect(page.getByRole('button', { name: /crisis sos/i }).first()).toBeVisible({
    timeout: 15000,
  })
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('Control+Comma')
  await page
    .locator('.settings-nav-list > *')
    .filter({ hasText: /^Mis datos/ })
    .click()
  const panel = page.locator('section[aria-label="Mis datos"]')
  await expect(panel).toBeVisible()

  const medidas = await panel.evaluate((p) =>
    [...p.querySelectorAll<HTMLElement>('.ajustes-fila')].map((fila) => ({
      etiqueta: fila.querySelector('.ajustes-fila-etiqueta')?.textContent ?? '',
      texto: Math.round(fila.querySelector('.ajustes-fila-texto')!.getBoundingClientRect().width),
      fila: Math.round(fila.getBoundingClientRect().width),
      conAyuda: !!fila.querySelector('.ajustes-fila-ayuda'),
    })),
  )
  const estrechas = medidas.filter((m) => m.conAyuda && m.texto < m.fila * 0.9)
  expect(estrechas, `filas con ayuda y el texto encogido: ${JSON.stringify(estrechas)}`).toEqual([])
})

test('los interruptores se pueden pulsar con el dedo', async ({ page }) => {
  // WCAG 2.5.8 pide 24×24 px de zona pulsable. El interruptor mide 40×22 y
  // se quedaba 2 px corto; lo midió un agente de QA en producción, junto con
  // los del onboarding. Se amplía con una capa invisible, sin agrandar el
  // dibujo, así que hay que medir el área real y no el rectángulo del botón.
  await abrirSeccion(page, /^Privacidad/)
  const medidas = await page
    .locator('.interruptor')
    .first()
    .evaluate((el) => {
      const propio = el.getBoundingClientRect()
      const capa = getComputedStyle(el, '::before')
      const recorte = (v: string) => (v === 'auto' ? 0 : parseFloat(v) || 0)
      return {
        alto: propio.height - recorte(capa.top) - recorte(capa.bottom),
        ancho: propio.width - recorte(capa.left) - recorte(capa.right),
      }
    })
  expect(medidas.alto, `alto pulsable ${medidas.alto} px`).toBeGreaterThanOrEqual(24)
  expect(medidas.ancho, `ancho pulsable ${medidas.ancho} px`).toBeGreaterThanOrEqual(24)
})

test('Escape en un sub-modal no cierra también Ajustes', async ({ page }) => {
  // Medido en producción el 2026-09-17, en los cuatro sub-modales: una sola
  // pulsación cerraba las dos capas y dejaba el foco en el documento, así que
  // el siguiente tabulador reempezaba desde arriba de la página. Con la X del
  // modal no pasaba — era exclusivo de Escape, porque el atajo de Ajustes
  // escucha en `window` y el evento seguía subiendo después de que el
  // sub-modal se cerrara y reactivara ese atajo.
  await abrirSeccion(page, /^Cuenta/)
  const panelAjustes = page.locator('section[aria-label="Cuenta"]')
  await expect(panelAjustes).toBeVisible({ timeout: 10000 })

  await page.getByRole('button', { name: /cambiar contraseña/i }).click()
  // Por nombre accesible y no por texto: el panel de Ajustes es también un
  // diálogo y contiene el texto «Cambiar contraseña» en su botón, así que
  // filtrar por contenido devuelve dos.
  const subModal = page.getByRole('dialog', { name: /cambiar contraseña/i })
  await expect(subModal).toBeVisible({ timeout: 10000 })

  await page.keyboard.press('Escape')

  await expect(subModal, 'Escape no cerró el sub-modal').toHaveCount(0)
  await expect(panelAjustes, 'Escape cerró también el panel de Ajustes').toBeVisible()

  const focoDentro = await page.evaluate(() => {
    const ajustes = document.querySelector('[aria-labelledby="ajustes-titulo"]')
    return !!ajustes && ajustes.contains(document.activeElement)
  })
  expect(focoDentro, 'el foco quedó fuera de Ajustes: el tabulador reempieza desde la página').toBe(
    true,
  )
})
