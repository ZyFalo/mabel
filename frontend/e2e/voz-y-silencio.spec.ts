import { test, expect, type Page } from '@playwright/test'
import { entrarComoEstudiante, respuestaDelSaludo } from './apoyo'

/**
 * Quién decide si Mabel habla, y que la conversación siga cuando no habla.
 *
 * Tres defectos reportados por el PO el 2026-09-15, medidos antes de
 * arreglarlos:
 *
 *  1. En el modo voz con la voz silenciada, la respuesta llegaba pero Mabel
 *     seguía «tomándose su tiempo» para siempre y «Hablar» no volvía. El
 *     único código que devolvía el estado a 'idle' era el de terminar de
 *     leer en voz alta, y con la voz silenciada se saltaba entero.
 *  2. El botón «Voz activa» del chat guardaba su propio estado y, desde la
 *     primera vez que se pulsaba, Ajustes dejaba de contar. Con Ajustes
 *     APAGADO, Mabel leía en voz alta si alguna vez se había activado el
 *     botón; y encender la lectura en Ajustes con el chat abierto no hacía
 *     nada hasta salir y volver.
 *  3. «Escucha continua» no reabría el micrófono cuando Mabel terminaba.
 *
 * Voz y micrófono son falsos: la síntesis apunta lo que le piden decir, y
 * el reconocimiento «dice» lo que haya en una cola o, si está vacía, se
 * comporta como un silencio (`no-speech`). La respuesta de Mabel también
 * se simula, así que no hace falta el modelo.
 */

const API = 'http://localhost:8000/api/v1'
const CORREO = process.env.E2E_EMAIL ?? 'estudiante@est.umb.edu.co'
const CLAVE = process.env.E2E_PASSWORD ?? 'Estudiante2026'
const RESPUESTA = 'Te escucho con calma y sin prisa hoy'

// Las pruebas cambian las preferencias de una misma cuenta: en paralelo se
// pisarían unas a otras.
test.describe.configure({ mode: 'serial', timeout: 120000 })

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

async function lecturaGuardada(page: Page) {
  const p = await page.request.get(`${API}/preferences/me`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  return (await p.json()).accessibility?.tts_enabled === true
}

async function preparar(
  page: Page,
  o: {
    lectura: boolean
    navegador: Record<string, string | null>
    ruta: 'chat' | 'voice' | 'home'
    dira?: string[]
  },
) {
  await page.request.put(`${API}/preferences`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      accessibility: {
        ...original,
        voice_enabled: true,
        voice_mode_enabled: true,
        tts_enabled: o.lectura,
        subtitles: true,
      },
    },
  })
  const login = await page.request.post(`${API}/auth/login`, {
    data: { email: CORREO, password: CLAVE },
  })
  const { access_token, user } = await login.json()

  await page.addInitScript(
    ([t, u, navegador, dira]) => {
      localStorage.setItem('mabel_token', t as string)
      localStorage.setItem('mabel_user', u as string)
      for (const [k, v] of Object.entries(navegador as Record<string, string | null>)) {
        if (v === null) localStorage.removeItem(k)
        else localStorage.setItem(k, v)
      }
      const w = window as unknown as Record<string, unknown>
      w.__habladas = [] as string[]
      w.__dira = [...(dira as string[])]
      w.__arranques = 0
      Object.defineProperty(window, 'speechSynthesis', {
        configurable: true,
        value: {
          speaking: false,
          pending: false,
          paused: false,
          onvoiceschanged: null,
          getVoices: () => [],
          cancel() {},
          pause() {},
          resume() {},
          addEventListener() {},
          removeEventListener() {},
          speak(u: SpeechSynthesisUtterance) {
            ;(w.__habladas as string[]).push(u.text)
            setTimeout(() => {
              u.onstart?.call(u, {} as SpeechSynthesisEvent)
              setTimeout(() => u.onend?.call(u, {} as SpeechSynthesisEvent), 400)
            }, 20)
          },
        },
      })
      class ReconocimientoFalso {
        lang = ''
        continuous = false
        interimResults = true
        maxAlternatives = 1
        onstart: (() => void) | null = null
        onend: (() => void) | null = null
        onresult: ((e: unknown) => void) | null = null
        onerror: ((e: unknown) => void) | null = null
        start() {
          w.__arranques = (w.__arranques as number) + 1
          setTimeout(() => {
            this.onstart?.()
            const texto = (w.__dira as string[]).shift()
            if (texto) {
              setTimeout(() => {
                const r = Object.assign([{ transcript: texto, confidence: 0.9 }], { isFinal: true })
                this.onresult?.({ resultIndex: 0, results: [r] })
                setTimeout(() => this.onend?.(), 30)
              }, 60)
            } else {
              setTimeout(() => {
                this.onerror?.({ error: 'no-speech' })
                this.onend?.()
              }, 150)
            }
          }, 20)
        }
        stop() {
          this.onend?.()
        }
        abort() {
          this.onerror?.({ error: 'aborted' })
          this.onend?.()
        }
      }
      w.SpeechRecognition = ReconocimientoFalso
      w.webkitSpeechRecognition = ReconocimientoFalso
      // Sin micrófono real: la interrupción por voz (que abre su propio
      // stream) queda inactiva, y no es lo que se prueba aquí.
      if (navigator.mediaDevices) {
        navigator.mediaDevices.getUserMedia = () => Promise.reject(new Error('sin micrófono'))
      }
    },
    [access_token, JSON.stringify(user), o.navegador, o.dira ?? []],
  )

  // Solo la ruta de la API: un patrón como `**/greeting*` atrapa también el
  // módulo `src/utils/greetings.ts` y la aplicación no llega a arrancar.
  await page.route(
    (url) => url.pathname.startsWith('/api/v1/') && url.pathname.endsWith('/greeting'),
    (r) => r.fulfill(respuestaDelSaludo(null)),
  )
  await page.route('**/api/v1/sessions/*/messages', (r) => {
    if (r.request().method() !== 'POST') return r.fallback()
    return r.fulfill({
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
      body:
        `data: ${JSON.stringify({ token: RESPUESTA })}\n\n` +
        `data: ${JSON.stringify({ done: true, message_id: null })}\n\n`,
    })
  })

  await page.setViewportSize({ width: 1280, height: 900 })
  if (o.ruta === 'home') {
    await page.goto('/home')
    return
  }
  const s = await page.request.post(`${API}/sessions`, {
    headers: { Authorization: `Bearer ${access_token}` },
    data: { checkin_payload: { mood: 6 } },
  })
  const { id } = await s.json()
  await page.goto(`/session/${id}/${o.ruta}`)
}

const medir = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as Record<string, unknown>
    return {
      habladas: (w.__habladas as string[]).length,
      arranques: w.__arranques as number,
      avisoSinVoz: document.body.innerText.includes('No detectamos voz'),
      pensando: /tomando su tiempo|está pensando|cuidadosa/i.test(document.body.innerText),
    }
  })

async function hablarEnModoVoz(page: Page) {
  const hablar = page.getByRole('button', { name: /^hablar$/i })
  await expect(hablar).toBeVisible({ timeout: 15000 })
  await hablar.click()
}

async function enviarEnChat(page: Page) {
  const caja = page.locator('textarea:visible').first()
  // Esperar a que el chat esté listo de verdad, no solo habilitado. En el
  // primer render el composer aparece habilitado y, un instante después, el
  // flujo del saludo lo deshabilita («Mabel está escribiendo…»). Esperar solo
  // a «habilitado» dejaba escribir en ese hueco y la prueba se colgaba
  // pulsando un «Enviar» deshabilitado.
  await expect(caja).toHaveAttribute('placeholder', /cuéntame/i, { timeout: 15000 })
  await expect(caja).toBeEnabled()
  await caja.fill('hola mabel')
  await expect(caja, 'lo escrito no llegó al composer').toHaveValue('hola mabel')
  await page
    .getByRole('button', { name: /enviar mensaje/i })
    .first()
    .click({ timeout: 10000 })
  await page.waitForTimeout(2500)
}

test.describe('Modo voz', () => {
  test('con la voz silenciada, la respuesta llega y Mabel vuelve a escuchar', async ({ page }) => {
    await preparar(page, {
      lectura: false,
      ruta: 'voice',
      navegador: { mabel_voice_muted: 'true', mabel_barge_in: 'false' },
      dira: ['hola mabel'],
    })
    await hablarEnModoVoz(page)
    // Más allá del umbral en que el texto de espera pasa a «tomándose su
    // tiempo»: si la pantalla se hubiera quedado colgada, ya lo diría.
    await page.waitForTimeout(11500)

    const r = await medir(page)
    expect(r.pensando, 'Mabel sigue «pensando» con la respuesta ya recibida').toBe(false)
    expect(r.habladas, 'con la voz silenciada no puede sonar nada').toBe(0)
    expect(r.arranques, 'con escucha al tocar no se reabre solo').toBe(1)
  })

  test('escucha continua: tras la respuesta silenciada, el micrófono se reabre sin avisos', async ({
    page,
  }) => {
    await preparar(page, {
      lectura: false,
      ruta: 'voice',
      navegador: { mabel_voice_muted: 'true', mabel_barge_in: 'true' },
      dira: ['hola mabel'],
    })
    await hablarEnModoVoz(page)
    await page.waitForTimeout(3000)

    const r = await medir(page)
    expect(r.arranques, 'el micrófono no se reabrió').toBe(2)
    // El segundo arranque no oye nada: eso es no tener nada que decir, no un error.
    expect(r.avisoSinVoz, 'un silencio tras reabrir sacó el aviso rojo').toBe(false)
    expect(r.pensando).toBe(false)
  })

  test('escucha continua: el micrófono se reabre cuando Mabel termina de hablar', async ({
    page,
  }) => {
    await preparar(page, {
      lectura: false,
      ruta: 'voice',
      navegador: { mabel_voice_muted: null, mabel_barge_in: 'true' },
      dira: ['hola mabel'],
    })
    await hablarEnModoVoz(page)
    await page.waitForTimeout(3500)

    const r = await medir(page)
    expect(r.habladas, 'con la voz activa, Mabel habla').toBe(1)
    expect(r.arranques, 'al terminar de hablar no se reabrió').toBe(2)
    expect(r.avisoSinVoz).toBe(false)
  })

  test('escucha al tocar: al terminar de hablar, el micrófono se queda cerrado', async ({
    page,
  }) => {
    await preparar(page, {
      lectura: false,
      ruta: 'voice',
      navegador: { mabel_voice_muted: null, mabel_barge_in: 'false' },
      dira: ['hola mabel'],
    })
    await hablarEnModoVoz(page)
    await page.waitForTimeout(3500)

    const r = await medir(page)
    expect(r.habladas).toBe(1)
    expect(r.arranques, 'se reabrió sin tener la escucha continua activa').toBe(1)
  })
})

test.describe('Chat: el botón y Ajustes son la misma preferencia', () => {
  test('el botón del chat cambia la preferencia guardada', async ({ page }) => {
    await preparar(page, { lectura: false, ruta: 'chat', navegador: {} })
    await page.getByRole('button', { name: /activar voz de mabel/i }).click({ timeout: 15000 })
    await page.waitForTimeout(1200)

    expect(await lecturaGuardada(page), 'el botón no llegó a la preferencia').toBe(true)
    await enviarEnChat(page)
    expect((await medir(page)).habladas).toBeGreaterThan(0)
  })

  test('la clave vieja del navegador no hace hablar con Ajustes apagado', async ({ page }) => {
    // Es la lectura sin permiso que se medía antes del arreglo.
    await preparar(page, { lectura: false, ruta: 'chat', navegador: { mabel_tts_muted: 'false' } })
    await enviarEnChat(page)

    expect((await medir(page)).habladas, 'Mabel habló con la lectura apagada en Ajustes').toBe(0)
    expect(await page.evaluate(() => localStorage.getItem('mabel_tts_muted'))).toBeNull()
  })

  test('encender la lectura en Ajustes llega al chat que está abierto', async ({ page }) => {
    await preparar(page, { lectura: false, ruta: 'chat', navegador: {} })
    await expect(page.locator('textarea:visible').first()).toBeEnabled({ timeout: 15000 })
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page.keyboard.press('Control+Comma')
    await page.locator('.settings-nav-list > *').filter({ hasText: /^Voz/ }).click()
    await page.getByRole('switch', { name: /lee sus respuestas/i }).click()
    await expect(page.getByText('Preferencias guardadas').first()).toBeVisible({ timeout: 10000 })
    await page.keyboard.press('Escape')
    await page.waitForTimeout(600)

    await expect(page.getByRole('button', { name: /silenciar voz de mabel/i })).toBeVisible()
    await enviarEnChat(page)
    expect((await medir(page)).habladas, 'el chat abierto no se enteró del cambio').toBeGreaterThan(
      0,
    )
  })

  test('dictar desde Home con la voz apagada no la enciende', async ({ page }) => {
    await preparar(page, {
      lectura: false,
      ruta: 'home',
      navegador: {},
      dira: ['hola mabel quiero hablar'],
    })
    const mic = page.getByRole('button', { name: /hablar con mabel/i }).first()
    await expect(mic).toBeVisible({ timeout: 15000 })
    await mic.click()
    await page.waitForURL('**/chat', { timeout: 20000 })
    await page.waitForTimeout(3000)

    expect((await medir(page)).habladas, 'dictar encendió la voz').toBe(0)
    expect(await lecturaGuardada(page), 'dictar cambió la preferencia').toBe(false)
  })
})

/**
 * Apagar «Voz de Mabel» y volver a encenderla no borra lo que había.
 *
 * Lo encontró un agente de QA en producción el 2026-09-15: apagaba el maestro
 * por curiosear, lo volvía a encender y el modo voz se quedaba apagado. El
 * botón «Modo voz» desaparecía de la cabecera y `/session/:id/voice` lo
 * expulsaba al chat, sin aviso y sin haberlo tocado. Se guardaba `false` en
 * las dependientes, así que su elección ya no existía en ninguna parte.
 */
test('el maestro de voz silencia, pero no borra lo elegido', async ({ page }) => {
  await entrarComoEstudiante(page, CORREO, CLAVE)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/home')
  await expect(page.getByRole('button', { name: /crisis sos/i }).first()).toBeVisible({
    timeout: 15000,
  })
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('Control+Comma')
  await page.locator('.settings-nav-list > *').filter({ hasText: /^Voz/ }).click()

  const maestro = page.getByRole('switch', { name: /voz de mabel/i })
  const modoVoz = page.getByRole('switch', { name: /modo voz/i })
  await expect(maestro).toBeVisible({ timeout: 10000 })
  if ((await maestro.getAttribute('aria-checked')) !== 'true') await maestro.click()
  await expect(modoVoz).toBeVisible()
  if ((await modoVoz.getAttribute('aria-checked')) !== 'true') await modoVoz.click()
  await expect(modoVoz).toHaveAttribute('aria-checked', 'true')

  // Apagar el maestro esconde lo que depende de él…
  await maestro.click()
  await expect(modoVoz).toHaveCount(0)
  // …y encenderlo lo devuelve tal como estaba.
  await maestro.click()
  await expect(modoVoz, 'el modo voz volvió apagado: se perdió lo elegido').toHaveAttribute(
    'aria-checked',
    'true',
  )

  // También tras recargar: lo que importa es lo que quedó guardado.
  await page.reload()
  await expect(page.getByRole('button', { name: /crisis sos/i }).first()).toBeVisible({
    timeout: 15000,
  })
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('Control+Comma')
  await page.locator('.settings-nav-list > *').filter({ hasText: /^Voz/ }).click()
  await expect(
    page.getByRole('switch', { name: /modo voz/i }),
    'el servidor guardó la voz apagada encima de lo elegido',
  ).toHaveAttribute('aria-checked', 'true')
})
