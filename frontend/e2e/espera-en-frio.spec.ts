import { test, expect, type Page, type Route } from './fixtures'
import { COLD_WAIT_HINT, COLD_WAIT_IN_WORDS, COLD_WAIT_SECONDS } from '../src/constants/llmWait'
import { respuestaDelSaludo } from './apoyo'

/**
 * La espera en un arranque en frío, en el navegador y con el reloj falso.
 *
 * Desde el 2026-09-21 producción sirve Mabel-Gemma4 en Modal, que se apaga
 * tras cinco minutos sin tráfico: la primera llamada al modelo de una
 * sesión puede tardar dos o tres minutos (cinco arranques medidos el
 * 2026-09-26, de 139 a 201 s). Esa primera llamada suele ser el SALUDO, y
 * el saludo no contaba el tiempo: en Chat el contador solo corría con
 * `isStreaming`, que el saludo nunca activa, así que el aviso se quedaba en
 * «Mabel está pensando…» y la cara de Mabel quieta todo el rato; en Voz, la
 * píldora decía «Toca el micrófono para hablar» mientras el saludo se
 * generaba.
 *
 * Hasta el cambio `saludo-con-latido` (2026-10-17), en producción el saludo
 * en frío no llegaba: viajaba como JSON, sin latido, y Cloudflare corta a los
 * 125 s una respuesta que no ha empezado. Ahora llega en un stream con latido,
 * como los mensajes. Pero la espera tiene que seguir terminando limpia y con
 * aviso, en Chat y en Voz, si el saludo no llega por otra razón: el proxy
 * responde con un error, o el stream se corta tras unos latidos.
 *
 * `page.clock` adelanta el reloj del navegador sin esperar de verdad. El
 * modelo no hace falta: `/llm/health` responde `cold`, el saludo se retiene
 * hasta que la prueba lo suelta (con su stream, con el 524 del proxy o con un
 * stream que se corta), y el mensaje responde con el error del servidor cuando
 * el adaptador agota su plazo con el modelo todavía cargando.
 *
 * Las cifras de la interfaz salen de `constants/llmWait.ts`: recalibrarlas
 * no obliga a tocar esta prueba. Las que sí están escritas aquí son de fuera
 * de la interfaz: el corte del proxy (125 s), el plazo con que el adaptador
 * espera el arranque (225 s) y la duración de un arranque medido (90 s).
 */

const API = 'http://localhost:8000/api/v1'
const CORREO = process.env.E2E_EMAIL ?? 'estudiante@est.umb.edu.co'
const CLAVE = process.env.E2E_PASSWORD ?? 'Estudiante2026'
const SALUDO = 'Hola, qué bueno verte por aquí. ¿Cómo llegas hoy?'
/**
 * El error del servidor cuando el arranque en frío pasa de su plazo
 * (`ERROR_DE_ARRANQUE_EN_FRIO`, `backend/app/services/chat_service.py`). Hasta el
 * 2026-09-26 prometía «60-90s», sin tildes y con cifras en la región viva.
 */
const ERROR_DEL_SERVIDOR =
  'Mabel tardó más de lo normal en despertar y no llegó a responderte. Vuelve a enviar tu mensaje en un momento.'
/** El plazo con que el adaptador espera un arranque en frío (`plazo_del_arranque_en_frio_s` de la ficha, `motores.py`). */
const PLAZO_DEL_ADAPTADOR = 225
/** Lo que da una espera por fallida o invita a abandonarla. */
const FALLIDA = /intent|algo va mal|problema|demasiado|mucho más de lo normal/i
/** Cloudflare corta a los 125 s una respuesta que no ha empezado (error 524). */
const CORTE_DEL_PROXY = 125

// Todas cambian las preferencias y las sesiones de la misma cuenta.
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

/** Una respuesta que la prueba retiene hasta decidir cuándo llega. */
class Retenida {
  private abrir!: () => void
  private readonly abierta = new Promise<void>((resolver) => (this.abrir = resolver))
  soltar() {
    this.abrir()
  }
  esperar() {
    return this.abierta
  }
}

interface Montaje {
  /** Suelta la primera respuesta de `/llm/health` (las siguientes no esperan). */
  salud: Retenida
  /** Suelta la primera carga de los mensajes de la conversación. */
  carga: Retenida
  /** Suelta el saludo, como diga `saludoTermina`. */
  saludo: Retenida
  /** Cómo termina el saludo retenido al soltarlo. */
  saludoTermina:
    | 'con texto'
    | 'cortado por el proxy'
    | 'cortado tras los latidos'
    | 'el proveedor falla'
  /** Con `el proveedor falla`, el aviso que manda el servidor en `{"error": …}`, o `null`. */
  avisoDelProveedor: string | null
  /** Suelta la respuesta del mensaje, con el error del servidor. */
  respuesta: Retenida
}

async function preparar(
  page: Page,
  o: {
    ruta: 'chat' | 'voice'
    retenerSalud: boolean
    retenerSaludo: boolean
    retenerCarga?: boolean
  },
): Promise<Montaje> {
  const montaje: Montaje = {
    salud: new Retenida(),
    carga: new Retenida(),
    saludo: new Retenida(),
    saludoTermina: 'con texto',
    avisoDelProveedor: null,
    respuesta: new Retenida(),
  }
  if (!o.retenerSalud) montaje.salud.soltar()
  if (!o.retenerCarga) montaje.carga.soltar()
  if (!o.retenerSaludo) montaje.saludo.soltar()
  let saludoEntregado = false

  // La voz y el modo voz encendidos, sin leer en voz alta: el modo voz
  // echa al chat a quien lo tiene apagado.
  await page.request.put(`${API}/preferences`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      accessibility: {
        ...original,
        voice_enabled: true,
        voice_mode_enabled: true,
        tts_enabled: false,
      },
    },
  })
  const login = await page.request.post(`${API}/auth/login`, {
    data: { email: CORREO, password: CLAVE },
  })
  const { access_token, user } = await login.json()

  await page.addInitScript(
    ([t, u]) => {
      localStorage.setItem('mabel_token', t as string)
      localStorage.setItem('mabel_user', u as string)
      localStorage.setItem('mabel_avatar_visible', 'true')
      localStorage.setItem('mabel_voice_muted', 'true')
      localStorage.setItem('mabel_barge_in', 'false')
      // Sin voz ni micrófono de verdad: lo que se prueba es la espera.
      const w = window as unknown as Record<string, unknown>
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
            setTimeout(() => u.onend?.call(u, {} as SpeechSynthesisEvent), 20)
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
          setTimeout(() => {
            this.onstart?.()
            this.onerror?.({ error: 'no-speech' })
            this.onend?.()
          }, 20)
        }
        stop() {
          this.onend?.()
        }
        abort() {
          this.onend?.()
        }
      }
      w.SpeechRecognition = ReconocimientoFalso
      w.webkitSpeechRecognition = ReconocimientoFalso
      if (navigator.mediaDevices) {
        navigator.mediaDevices.getUserMedia = () => Promise.reject(new Error('sin micrófono'))
      }
    },
    [access_token, JSON.stringify(user)],
  )

  // El reloj falso tiene que entrar antes que la página: sustituye a
  // `setInterval` y a `performance.now`, que es con lo que cuenta la espera.
  await page.clock.install()

  await page.route('**/api/v1/llm/health', async (r: Route) => {
    await montaje.salud.esperar()
    await r.fulfill({ json: { status: 'cold' } })
  })
  // Solo la ruta de la API: un patrón como `**/greeting*` atrapa también el
  // módulo `src/utils/greetings.ts` y la aplicación no llega a arrancar.
  await page.route(
    (url) => url.pathname.startsWith('/api/v1/') && url.pathname.endsWith('/greeting'),
    async (r: Route) => {
      await montaje.saludo.esperar()
      if (!o.retenerSaludo) return r.fulfill(respuestaDelSaludo(null))
      if (montaje.saludoTermina === 'cortado por el proxy') {
        // Lo que devuelve Cloudflare cuando el origen no empieza a responder.
        return r.fulfill({
          status: 524,
          contentType: 'text/html',
          body: '<!doctype html><title>524: A timeout occurred</title>',
        })
      }
      if (montaje.saludoTermina === 'cortado tras los latidos') {
        // La conexión se cae con el stream ya abierto: unos latidos, y el
        // evento del saludo no llega.
        return r.fulfill({
          status: 200,
          contentType: 'text/event-stream',
          body: ': keepalive\n\n: keepalive\n\n',
        })
      }
      if (montaje.saludoTermina === 'el proveedor falla') {
        // El evento de fallo del servidor (tercera revisión de código): no es
        // `{"greeting": null}`, que el cliente lee como «ya se dio».
        return r.fulfill({
          status: 200,
          contentType: 'text/event-stream',
          body: `: keepalive\n\ndata: ${JSON.stringify({ error: montaje.avisoDelProveedor })}\n\n`,
        })
      }
      saludoEntregado = true
      // Con historial: el saludo trae su id y el chat lo lee del hilo.
      return r.fulfill(
        respuestaDelSaludo({
          id: 'saludo-e2e',
          role: 'assistant',
          content: SALUDO,
          created_at: new Date().toISOString(),
          firma: null,
        }),
      )
    },
  )
  await page.route('**/api/v1/sessions/*/messages', async (r: Route) => {
    if (r.request().method() === 'GET') {
      if (!saludoEntregado) {
        await montaje.carga.esperar()
        return r.fallback()
      }
      return r.fulfill({
        json: [
          {
            id: 'saludo-e2e',
            role: 'assistant',
            content: SALUDO,
            created_at: new Date().toISOString(),
          },
        ],
      })
    }
    await montaje.respuesta.esperar()
    return r.fulfill({
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
      body: `data: ${JSON.stringify({ error: ERROR_DEL_SERVIDOR })}\n\n`,
    })
  })

  await page.setViewportSize({ width: 1280, height: 900 })
  // Con check-in: la sesión nace con `checkin_completed_at` y pide saludo.
  const s = await page.request.post(`${API}/sessions`, {
    headers: { Authorization: `Bearer ${access_token}` },
    data: { checkin_payload: { mood: 6 } },
  })
  const { id } = await s.json()
  await page.goto(`/session/${id}/${o.ruta}`)
  return montaje
}

/** Avanza el reloj del navegador, como si pasaran esos segundos. */
async function pasan(page: Page, segundos: number) {
  await page.clock.fastForward(segundos * 1000)
}

/** Ninguna región viva de la pantalla lleva una cifra. */
async function sinCifrasEnRegionesVivas(page: Page) {
  const textos = await page
    .locator('[aria-live], [role="status"]')
    .evaluateAll((regiones) => regiones.map((r) => r.textContent ?? ''))
  for (const texto of textos) {
    expect(texto, `una cifra dentro de una región viva: «${texto}»`).not.toMatch(/\d/)
  }
}

test('el saludo en Chat escala mientras el modelo despierta', async ({ page }) => {
  const m = await preparar(page, { ruta: 'chat', retenerSalud: true, retenerSaludo: true })
  const hilo = page.locator('.chat-thread [aria-live]').first()
  const pildora = page.locator('aside.chat-avatar-aside [role="status"]')
  const cara = page.locator('aside.chat-avatar-aside [data-thinking-stage]')

  // Primer texto: el estado del modelo aún no se conoce.
  await expect(hilo).toHaveText('Mabel está pensando…', { timeout: 15000 })
  await expect(cara).toHaveAttribute('data-thinking-stage', '0')

  // El sondeo dice que el modelo está arrancando: el aviso lo explica, y
  // dice en palabras cuánto suele tardar; al lado no se repite con cifras.
  m.salud.soltar()
  await expect(hilo).toContainText('Mabel está despertando', { timeout: 10000 })
  await expect(hilo).toContainText(COLD_WAIT_IN_WORDS)
  await expect(pildora).toHaveText('Mabel está despertando…')
  await expect(page.locator('.chat-thread .streaming-countdown')).toHaveCount(0)
  const caraAlDespertar = Number(await cara.getAttribute('data-thinking-stage'))
  expect(caraAlDespertar, 'la cara no se movió al saber que el modelo despierta').toBeGreaterThan(0)

  // Pasa el minuto: el saludo sigue sin llegar y la espera escala, sin darla
  // por fallida. La duración típica queda a la vista, rotulada, fuera de la
  // región viva.
  await pasan(page, COLD_WAIT_SECONDS.stillWaking + 5)
  await expect(hilo, 'el saludo no escala: el contador no cuenta').toContainText(
    'Mabel sigue despertando',
  )
  await expect(pildora).toHaveText('Mabel sigue despertando…')
  await expect(page.locator('.chat-thread .streaming-countdown')).toHaveText(COLD_WAIT_HINT)
  await expect(page.locator('.chat-thread .streaming-countdown')).toHaveAttribute(
    'aria-hidden',
    'true',
  )
  const caraAlMinuto = Number(await cara.getAttribute('data-thinking-stage'))
  expect(caraAlMinuto, 'la cara de Mabel no avanzó de etapa').toBeGreaterThan(caraAlDespertar)
  await expect(page.locator('.chat-thread')).not.toContainText(FALLIDA)
  await sinCifrasEnRegionesVivas(page)

  // Noventa segundos, como el arranque medido: todavía nada da la espera
  // por fallida.
  await pasan(page, 90 - (COLD_WAIT_SECONDS.stillWaking + 5))
  await expect(hilo).toContainText('Mabel sigue despertando')
  await expect(page.locator('.chat-thread')).not.toContainText(FALLIDA)
  await expect(pildora).not.toHaveText(FALLIDA)
  await sinCifrasEnRegionesVivas(page)

  // Llega el saludo: la espera termina.
  m.saludo.soltar()
  await expect(page.locator('.chat-thread')).toContainText(SALUDO, { timeout: 10000 })
  await expect(page.locator('.chat-thread .streaming-countdown')).toHaveCount(0)
  await expect(page.locator('.chat-thread')).not.toContainText('despertando')
})

test('el saludo en Voz se muestra como espera', async ({ page }) => {
  const m = await preparar(page, { ruta: 'voice', retenerSalud: false, retenerSaludo: true })
  const pildora = page.locator('section.voice-area-avatar [role="status"]')
  const hablar = page.getByRole('button', { name: /^hablar$/i })

  // Mientras se genera el saludo: una espera, no una invitación a hablar. El
  // micrófono espera al saludo (decisión del PO del 2026-09-26).
  await expect(pildora).toHaveText('Mabel está despertando…', { timeout: 15000 })
  await expect(pildora).not.toHaveText('Toca el micrófono para hablar')
  await expect(hablar, 'se puede hablar encima de un saludo que no llegó').toBeDisabled()
  await expect(page.locator('section.voice-area-avatar [data-thinking-stage]')).toHaveCount(1)

  // La espera cuenta: pasado el minuto, Mabel sigue despertando. En reposo
  // la píldora diría «Mabel está despertando…» para siempre.
  await pasan(page, COLD_WAIT_SECONDS.stillWaking + 5)
  await expect(pildora, 'la espera del saludo no se marca en Voz').toHaveText(
    'Mabel sigue despertando…',
  )
  await expect(hablar).toBeDisabled()
  await sinCifrasEnRegionesVivas(page)

  // Llega el saludo: se puede hablar.
  m.saludo.soltar()
  await expect(hablar).toBeEnabled({ timeout: 10000 })
  await expect(pildora).not.toHaveText('Mabel sigue despertando…')
})

test('en Voz, el micrófono espera desde que se abre, hasta saber si habrá saludo', async ({
  page,
}) => {
  // Antes de pedir el saludo, Voz carga la conversación para saber si hace
  // falta. Hasta el 2026-09-26, en ese hueco «Hablar» ya estaba habilitado:
  // quien lo pulsaba empezaba a hablar, y el saludo llegaba encima.
  const m = await preparar(page, {
    ruta: 'voice',
    retenerSalud: false,
    retenerSaludo: true,
    retenerCarga: true,
  })
  const pildora = page.locator('section.voice-area-avatar [role="status"]')
  const hablar = page.getByRole('button', { name: /^hablar$/i })

  await expect(hablar).toBeVisible({ timeout: 15000 })
  await expect(hablar, 'se puede hablar antes de saber si habrá saludo').toBeDisabled()
  await expect(pildora).not.toHaveText('Toca el micrófono para hablar')
  await sinCifrasEnRegionesVivas(page)

  // Hay check-in y ningún mensaje: toca saludo, y el micrófono sigue esperando.
  m.carga.soltar()
  await expect(pildora).toHaveText('Mabel está despertando…', { timeout: 10000 })
  await expect(hablar).toBeDisabled()

  m.saludo.soltar()
  await expect(hablar).toBeEnabled({ timeout: 10000 })
})

test('un error del servidor corta la espera en frío con el aviso de siempre', async ({ page }) => {
  const m = await preparar(page, { ruta: 'chat', retenerSalud: false, retenerSaludo: false })
  const caja = page.locator('textarea:visible').first()
  const hilo = page.locator('.chat-thread')

  // Sin saludo (`greeting: null`): el chat espera a que el estudiante escriba.
  await expect(caja).toHaveAttribute('placeholder', /cuéntame/i, { timeout: 15000 })
  await expect(caja).toBeEnabled()
  await caja.fill('hola mabel')
  await page
    .getByRole('button', { name: /enviar mensaje/i })
    .first()
    .click()

  await expect(hilo.locator('[aria-live]').first()).toContainText('Mabel está despertando', {
    timeout: 10000,
  })

  // El adaptador espera el arranque hasta su plazo; hasta entonces, nada da
  // la espera por fallida: la interfaz aguanta 15 s más.
  await pasan(page, PLAZO_DEL_ADAPTADOR)
  await expect(hilo.locator('[aria-live]').first()).toContainText('Mabel sigue despertando')
  await expect(hilo).not.toContainText(FALLIDA)
  await sinCifrasEnRegionesVivas(page)

  // El servidor responde con error: la espera termina y se ve su aviso.
  m.respuesta.soltar()
  await expect(
    page.getByText(ERROR_DEL_SERVIDOR),
    'no se mostró el aviso del servidor',
  ).toBeVisible({
    timeout: 10000,
  })
  await expect(hilo, 'la espera siguió después del error').not.toContainText('despertando')
  await expect(hilo.locator('.streaming-countdown')).toHaveCount(0)
  // El aviso del servidor también se anuncia: sin cifras.
  await sinCifrasEnRegionesVivas(page)
  await expect(caja).toBeEnabled()
})

test('un saludo que el proxy corta termina la espera en Chat con el aviso de siempre', async ({
  page,
}) => {
  const m = await preparar(page, { ruta: 'chat', retenerSalud: false, retenerSaludo: true })
  m.saludoTermina = 'cortado por el proxy'
  const hilo = page.locator('.chat-thread')

  await expect(hilo.locator('[aria-live]').first()).toContainText('Mabel está despertando', {
    timeout: 15000,
  })
  // Hasta que el proxy corta, la espera sigue siendo la de un arranque normal.
  await pasan(page, CORTE_DEL_PROXY)
  await expect(hilo.locator('[aria-live]').first()).toContainText('Mabel sigue despertando')
  await expect(hilo).not.toContainText(FALLIDA)
  await sinCifrasEnRegionesVivas(page)

  m.saludo.soltar()
  await expect(
    page.getByText('Mabel no pudo iniciar el saludo. Escríbele un mensaje para comenzar.'),
    'el saludo cortado no avisó',
  ).toBeVisible({ timeout: 10000 })
  await expect(hilo, 'la espera siguió después del corte').not.toContainText('despertando')
  const caja = page.locator('textarea:visible').first()
  await expect(caja).toHaveAttribute('placeholder', /cuéntame/i)
  await expect(caja).toBeEnabled()
})

test('un saludo cuyo stream se corta tras los latidos termina la espera con el aviso', async ({
  page,
}) => {
  // Con latido, el proxy ya no corta un saludo en frío (cambio
  // `saludo-con-latido`), pero la conexión se puede caer con el stream abierto.
  // Lo que queda no es «no hay saludo»: la espera termina con el mismo aviso.
  const m = await preparar(page, { ruta: 'chat', retenerSalud: false, retenerSaludo: true })
  m.saludoTermina = 'cortado tras los latidos'
  const hilo = page.locator('.chat-thread')

  await expect(hilo.locator('[aria-live]').first()).toContainText('Mabel está despertando', {
    timeout: 15000,
  })
  await pasan(page, CORTE_DEL_PROXY)
  await expect(hilo.locator('[aria-live]').first()).toContainText('Mabel sigue despertando')

  m.saludo.soltar()
  await expect(
    page.getByText('Mabel no pudo iniciar el saludo. Escríbele un mensaje para comenzar.'),
    'el stream cortado no avisó',
  ).toBeVisible({ timeout: 10000 })
  await expect(hilo, 'la espera siguió después del corte').not.toContainText('despertando')
  const caja = page.locator('textarea:visible').first()
  await expect(caja).toHaveAttribute('placeholder', /cuéntame/i)
  await expect(caja).toBeEnabled()
})

test('un saludo que el proxy corta termina la espera en Voz con aviso', async ({ page }) => {
  const m = await preparar(page, { ruta: 'voice', retenerSalud: false, retenerSaludo: true })
  m.saludoTermina = 'cortado por el proxy'
  const pildora = page.locator('section.voice-area-avatar [role="status"]')
  const hablar = page.getByRole('button', { name: /^hablar$/i })

  await expect(hablar).toBeDisabled({ timeout: 15000 })
  // Antes de adelantar el reloj, el saludo tiene que estar en vuelo, con la
  // espera contando. «Hablar» está deshabilitado desde el montaje, así que
  // no basta: bajo carga el reloj saltaba antes de que la espera empezara, y
  // la píldora seguía en «está despertando» (validación de
  // `flujo-del-estudiante`; lo mismo que hace «el saludo en Voz se muestra
  // como espera»).
  await expect(pildora).toHaveText('Mabel está despertando…', { timeout: 15000 })
  await expect(page.locator('section.voice-area-avatar [data-thinking-stage]')).toHaveCount(1)
  await pasan(page, CORTE_DEL_PROXY)
  await expect(pildora).toHaveText('Mabel sigue despertando…')
  await sinCifrasEnRegionesVivas(page)

  // Hasta el 2026-09-26 este fallo era silencioso en Voz: la píldora volvía
  // a su estado de reposo sin decir que el saludo no iba a llegar.
  m.saludo.soltar()
  await expect(
    page.getByText('Mabel no pudo iniciar el saludo. Toca «Hablar» para comenzar.'),
    'el saludo cortado no avisó en Voz',
  ).toBeVisible({ timeout: 10000 })
  await expect(hablar, 'el micrófono sigue esperando un saludo que no va a llegar').toBeEnabled()
  await expect(pildora).not.toHaveText('Mabel sigue despertando…')
})

/**
 * El proveedor falla al saludar (tercera revisión de código, 2026-10-18). El
 * servidor respondía `{"greeting": null}`, «ya se dio», y la espera terminaba sin
 * saludo y sin aviso. Ahora manda `{"error": …}`: con `null`, el aviso de siempre;
 * con el motor activo sin configurar, el del chat, porque «escríbele un mensaje»
 * sería falso.
 */
const AVISO_DE_CONFIGURACION =
  'Configuración del modelo no válida. Avisa al administrador. Si necesitas ayuda ahora mismo, pulsa el botón SOS.'

test('un saludo que falla en el proveedor termina la espera en Chat con el aviso de siempre', async ({
  page,
}) => {
  const m = await preparar(page, { ruta: 'chat', retenerSalud: false, retenerSaludo: true })
  m.saludoTermina = 'el proveedor falla'
  const hilo = page.locator('.chat-thread')

  await expect(hilo.locator('[aria-live]').first()).toContainText('Mabel está despertando', {
    timeout: 15000,
  })
  m.saludo.soltar()
  await expect(
    page.getByText('Mabel no pudo iniciar el saludo. Escríbele un mensaje para comenzar.'),
    'un saludo que falló en el proveedor no avisó',
  ).toBeVisible({ timeout: 10000 })
  await expect(hilo, 'la espera siguió después del fallo').not.toContainText('despertando')
  await expect(page.locator('textarea:visible').first()).toBeEnabled()
})

for (const ruta of ['chat', 'voice'] as const) {
  test(`con el motor sin configurar, el saludo que falla avisa como el chat (${ruta})`, async ({
    page,
  }) => {
    const m = await preparar(page, { ruta, retenerSalud: false, retenerSaludo: true })
    m.saludoTermina = 'el proveedor falla'
    m.avisoDelProveedor = AVISO_DE_CONFIGURACION

    m.saludo.soltar()
    await expect(
      page.getByText(AVISO_DE_CONFIGURACION),
      'no se vio el aviso que mandó el servidor',
    ).toBeVisible({ timeout: 15000 })
    await expect(page.getByText(/no pudo iniciar el saludo/)).toHaveCount(0)
  })
}
