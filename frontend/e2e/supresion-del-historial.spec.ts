import { test, expect, type Page } from './fixtures'
import { inyectarAxe } from './apoyo'
import type * as Axe from 'axe-core'

/**
 * «Borrar todas mis conversaciones», de punta a punta (`sesion-y-cabeceras`, D11).
 *
 * Qué mide que las pruebas de vitest y las del servidor no pueden: que el
 * diálogo, el cliente y la ruta se entienden. El cliente manda la palabra
 * exacta y el servidor, que ahora la exige (422 sin ella), borra de verdad; que
 * el navegador real vacía su caché del historial (`CacheStorage`, que jsdom no
 * tiene); que el diálogo pasa axe con el contraste encendido, que en jsdom no se
 * puede medir; y que cabe en un móvil.
 *
 * **Con una cuenta creada para la prueba, nunca la compartida de `cuenta-de-pruebas.json`**:
 * la supresión borra de verdad, y la cuenta compartida es de otras pruebas. La
 * cuenta se crea por la API, con tres conversaciones —una de ellas oculta y una
 * con un mensaje— y se elimina al terminar.
 */

const API = 'http://localhost:8000/api/v1'
const CLAVE = 'Prueba2026.Supresion'
const TITULO = 'Borrar todas tus conversaciones'

interface Cuenta {
  token: string
  user: unknown
  correo: string
}

/** Crea la cuenta con su consentimiento, sus preferencias y tres conversaciones. */
async function crearCuenta(page: Page): Promise<Cuenta> {
  const correo = `e2e.supresion.${Date.now()}@academia.umb.edu.co`
  const alta = await page.request.post(`${API}/auth/register`, {
    data: { email: correo, password: CLAVE, display_name: 'Prueba Supresión' },
  })
  expect(alta.ok(), `no pude registrar la cuenta: ${alta.status()} ${await alta.text()}`).toBe(true)

  const acceso = await page.request.post(`${API}/auth/login`, {
    data: { email: correo, password: CLAVE },
  })
  const { access_token: token, user } = await acceso.json()
  const cabeceras = { Authorization: `Bearer ${token}` }

  const activa = await page.request.get(`${API}/consent-versions/active`, { headers: cabeceras })
  expect(activa.ok(), `no pude leer la versión activa: ${activa.status()}`).toBe(true)
  const firma = await page.request.post(`${API}/consents`, {
    headers: cabeceras,
    data: { consent_version_id: (await activa.json()).id, scope: 'solo_uso' },
  })
  expect(firma.ok(), `no pude firmar el consentimiento: ${firma.status()}`).toBe(true)

  // Sin preferencias, el guardián de onboarding desvía a /onboarding.
  const prefs = await page.request.put(`${API}/preferences`, {
    headers: cabeceras,
    data: { save_history: true, checkin_enabled: true, preferred_chat_mode: 'chat' },
  })
  expect(prefs.ok(), `no pude crear las preferencias: ${prefs.status()}`).toBe(true)

  // Tres conversaciones. Cada una cierra la anterior; la primera, además, se oculta.
  const ids: string[] = []
  for (let i = 0; i < 3; i++) {
    const s = await page.request.post(`${API}/sessions`, {
      headers: cabeceras,
      data: { checkin_payload: { mood: 6 } },
    })
    expect(s.ok(), `no pude crear la conversación ${i + 1}: ${s.status()}`).toBe(true)
    ids.push((await s.json()).id)
  }
  const oculta = await page.request.patch(`${API}/sessions/${ids[0]}/hide`, { headers: cabeceras })
  expect(oculta.ok(), `no pude ocultar la primera: ${oculta.status()}`).toBe(true)
  // Un mensaje en la última, con el modelo falso: así hay algo que caiga en cascada.
  const mensaje = await page.request.post(`${API}/sessions/${ids[2]}/messages`, {
    headers: cabeceras,
    data: { content: 'Hola, hoy tuve un día largo.' },
  })
  expect(mensaje.ok(), `no pude enviar el mensaje de prueba: ${mensaje.status()}`).toBe(true)

  await page.addInitScript(
    ([t, u]) => {
      localStorage.setItem('mabel_token', t as string)
      localStorage.setItem('mabel_user', u as string)
    },
    [token, JSON.stringify(user)],
  )
  return { token, user, correo }
}

/** Elimina la cuenta de prueba, por la API, para no dejar basura en la base local. */
async function eliminarCuenta(page: Page, cuenta: Cuenta | null) {
  if (!cuenta) return
  await page.request.delete(`${API}/users/me`, {
    headers: { Authorization: `Bearer ${cuenta.token}` },
    data: { confirmation: 'ELIMINAR' },
  })
}

/** Abre Ajustes → Mis datos → el diálogo de borrar. */
async function abrirElDialogo(page: Page) {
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
  await page.getByRole('button', { name: 'Borrar conversaciones' }).click()
  const dialogo = page.getByRole('dialog', { name: TITULO })
  await expect(dialogo).toBeVisible()
  return dialogo
}

/**
 * Espera a que acaben las animaciones que acaban. Las infinitas —el pulso del
 * chip de estado, la respiración de Mabel— se ignoran: con ellas, esperar «a que
 * todo se quede quieto» no vuelve nunca. Una transición a medias sí falsea el
 * contraste que mide axe, por eso se espera a las demás.
 */
async function esperarQuietud(page: Page) {
  await page.waitForLoadState('networkidle')
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity),
  )
}

/** Las violaciones de axe SOLO dentro del diálogo, con el contraste encendido. */
async function violacionesDelDialogo(page: Page): Promise<string[]> {
  await esperarQuietud(page)
  // Con `inyectarAxe` y no con `page.addScriptTag`: el segundo crea un
  // `<script>` en línea que la política de contenido del build bloquea.
  await inyectarAxe(page)
  return page.evaluate(async (titulo) => {
    const panel = [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].find(
      (d) => d.querySelector('h2')?.textContent === titulo,
    )
    if (!panel) return ['no encontré el diálogo']
    panel.setAttribute('data-prueba-axe', '')
    const axe = (window as unknown as { axe: typeof Axe }).axe
    const r = await axe.run(
      { include: [['[data-prueba-axe]']] },
      {
        runOnly: {
          type: 'tag',
          values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'],
        },
        resultTypes: ['violations'],
      },
    )
    return r.violations.map(
      (v) =>
        `${v.id} [${v.impact}] ${v.help} → ${v.nodes.length} nodo/s: ` +
        v.nodes
          .slice(0, 3)
          .map((n) => n.target.join(' '))
          .join(' | '),
    )
  }, TITULO)
}

test.describe('Borrar todas mis conversaciones', () => {
  let cuenta: Cuenta | null = null

  test.afterEach(async ({ page }) => {
    await eliminarCuenta(page, cuenta)
    cuenta = null
  })

  test('el diálogo dice qué se borra, pasa axe y no borra sin CONFIRMAR', async ({ page }) => {
    cuenta = await crearCuenta(page)
    await page.setViewportSize({ width: 1280, height: 900 })
    const dialogo = await abrirElDialogo(page)

    // Lo que el PO aprobó, en sus palabras.
    await expect(dialogo).toContainText(
      'Se borran para siempre todas tus conversaciones con Mabel: los mensajes, el check-in del inicio y las valoraciones.',
    )
    await expect(dialogo).toContainText(
      'Se quedan como están tu cuenta, tus preferencias y tu consentimiento. Los avisos de seguridad que se hayan registrado se conservan, sin la conversación.',
    )
    await expect(dialogo).toContainText('No se puede deshacer.')

    const faltas = await violacionesDelDialogo(page)
    expect(faltas, `\n${faltas.join('\n')}\n`).toEqual([])

    // Sin la palabra exacta, el botón sigue apagado y no sale ninguna petición.
    let peticiones = 0
    page.on('request', (r) => {
      if (r.method() === 'DELETE' && r.url().includes('/users/me/messages')) peticiones++
    })
    const boton = dialogo.getByRole('button', { name: 'Borrar todo' })
    await expect(boton).toBeDisabled()
    const campo = dialogo.getByLabel('Escribe CONFIRMAR para continuar')
    await campo.fill('confirmar')
    await expect(boton, 'las minúsculas habilitaron el botón').toBeDisabled()
    await campo.fill('CONFIRMAR')
    await expect(boton).toBeEnabled()
    await campo.fill('CONFIRMA')
    await expect(boton).toBeDisabled()
    expect(peticiones, 'salió una petición de borrado sin la palabra exacta').toBe(0)

    // Escape cierra sin borrar, y las conversaciones siguen donde estaban.
    await page.keyboard.press('Escape')
    await expect(dialogo).toHaveCount(0)
    // Un solo Escape cierra una sola capa: Ajustes sigue abierto, con el foco dentro.
    await expect(
      page.locator('section[aria-label="Mis datos"]'),
      'Escape cerró también Ajustes',
    ).toBeVisible()
    expect(
      await page.evaluate(() => {
        const ajustes = document.querySelector('[aria-labelledby="ajustes-titulo"]')
        return !!ajustes && ajustes.contains(document.activeElement)
      }),
      'el foco quedó fuera de Ajustes',
    ).toBe(true)
    const lista = await page.request.get(`${API}/sessions`, {
      headers: { Authorization: `Bearer ${cuenta.token}` },
    })
    expect((await lista.json()).length, 'el diálogo cerrado borró conversaciones').toBeGreaterThan(
      0,
    )
  })

  test('confirmar borra las conversaciones, vacía la caché del navegador y vuelve a Inicio', async ({
    page,
  }) => {
    cuenta = await crearCuenta(page)
    await page.setViewportSize({ width: 1280, height: 900 })
    const cabeceras = { Authorization: `Bearer ${cuenta.token}` }
    const dialogo = await abrirElDialogo(page)

    // Una caché del historial de verdad, en el navegador de verdad: lo que el
    // service worker habría guardado. Y una que no es de la API, que debe quedar.
    await page.evaluate(async () => {
      const historial = await caches.open('mabel-sessions-history')
      await historial.put(
        '/api/v1/sessions',
        new Response('[{"topic_hint":"de la cuenta anterior"}]'),
      )
      const fuentes = await caches.open('mabel-google-fonts')
      await fuentes.put('/fuente-de-prueba', new Response('x'))
    })

    await dialogo.getByLabel('Escribe CONFIRMAR para continuar').fill('CONFIRMAR')
    const respuesta = page.waitForResponse(
      (r) => r.url().includes('/users/me/messages') && r.request().method() === 'DELETE',
    )
    await dialogo.getByRole('button', { name: 'Borrar todo' }).click()

    const r = await respuesta
    expect(r.status(), `el servidor respondió ${r.status()}: ${await r.text()}`).toBe(200)
    expect(await r.json()).toEqual({ affected_sessions: 3, deleted_messages: expect.any(Number) })
    expect((await r.json()).deleted_messages).toBeGreaterThan(0)

    // El aviso, y a Inicio con Ajustes cerrado.
    await expect(page.getByText('Se borraron 3 conversaciones.')).toBeVisible()
    await expect(page).toHaveURL(/\/home$/)
    await expect(page.getByRole('dialog', { name: TITULO })).toHaveCount(0)

    // La caché del navegador: la del historial se fue; la de las fuentes se quedó.
    const nombresDeCache = await page.evaluate(() => caches.keys())
    expect(nombresDeCache, 'el historial siguió en la caché del navegador').not.toContain(
      'mabel-sessions-history',
    )
    expect(nombresDeCache, 'se borró una caché que no es de la API').toContain('mabel-google-fonts')

    // El servidor: ya no hay conversaciones, ni la oculta; la cuenta sigue.
    const lista = await page.request.get(`${API}/sessions`, { headers: cabeceras })
    expect(await lista.json()).toEqual([])
    const yo = await page.request.get(`${API}/users/me`, { headers: cabeceras })
    expect(yo.status(), 'la supresión del historial cerró la cuenta').toBe(200)
    const prefs = await page.request.get(`${API}/preferences/me`, { headers: cabeceras })
    expect(prefs.status(), 'la supresión borró las preferencias').toBe(200)
    const consentimiento = await page.request.get(`${API}/users/me/consent-status`, {
      headers: cabeceras,
    })
    expect((await consentimiento.json()).status, 'la supresión tocó el consentimiento').toBe('ok')
    // Y la sesión del navegador sigue abierta: borrar conversaciones no es salir.
    expect(await page.evaluate(() => localStorage.getItem('mabel_token'))).not.toBeNull()
  })

  test('el servidor rechaza el borrado sin la palabra', async ({ page }) => {
    cuenta = await crearCuenta(page)
    const cabeceras = { Authorization: `Bearer ${cuenta.token}` }

    const sinCuerpo = await page.request.delete(`${API}/users/me/messages`, { headers: cabeceras })
    expect(sinCuerpo.status()).toBe(422)
    const otraPalabra = await page.request.delete(`${API}/users/me/messages`, {
      headers: cabeceras,
      data: { confirmation: 'ELIMINAR' },
    })
    expect(otraPalabra.status()).toBe(422)

    const lista = await page.request.get(`${API}/sessions`, { headers: cabeceras })
    expect((await lista.json()).length, 'una petición sin confirmar borró conversaciones').toBe(2)
  })

  test('en un móvil el diálogo cabe y se puede usar', async ({ page }) => {
    cuenta = await crearCuenta(page)
    await page.setViewportSize({ width: 360, height: 740 })
    const dialogo = await abrirElDialogo(page)

    const caja = await dialogo.boundingBox()
    expect(caja, 'el diálogo no tiene caja').not.toBeNull()
    expect(caja!.x).toBeGreaterThanOrEqual(0)
    expect(caja!.x + caja!.width).toBeLessThanOrEqual(360)
    // Todo control del diálogo cabe en el ancho de la pantalla. Solo los del
    // diálogo: la tira de pestañas de Ajustes, detrás, se desplaza de lado a
    // propósito y deja una a medio ver.
    const fuera = await dialogo.evaluate((panel) =>
      [...panel.querySelectorAll<HTMLElement>('button, input')]
        .map((el) => ({
          el: el.getAttribute('aria-label') ?? el.textContent ?? el.tagName,
          r: el.getBoundingClientRect(),
        }))
        .filter(({ r }) => r.left < 0 || r.right > window.innerWidth)
        .map(({ el, r }) => `${el.trim()}: ${Math.round(r.left)}–${Math.round(r.right)}`),
    )
    expect(fuera, 'algún control del diálogo se sale de la pantalla').toEqual([])
    // El botón de borrar se alcanza sin salir del diálogo (el texto largo se desplaza).
    await dialogo.getByLabel('Escribe CONFIRMAR para continuar').fill('CONFIRMAR')
    await dialogo.getByRole('button', { name: 'Borrar todo' }).scrollIntoViewIfNeeded()
    await expect(dialogo.getByRole('button', { name: 'Borrar todo' })).toBeEnabled()
    const faltas = await violacionesDelDialogo(page)
    expect(faltas, `\n${faltas.join('\n')}\n`).toEqual([])
  })
})
