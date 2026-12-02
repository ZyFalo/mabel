import { test, expect, type APIRequestContext, type Page } from './fixtures'
import { entrarComoEstudiante, CLAVE, CORREO } from './apoyo'

/**
 * El panel SOS se abre cuando Mabel deriva a una línea de crisis (cambio
 * `deteccion-en-dos-capas`, decisiones 21 y 52 del PO).
 *
 * Es la segunda capa de la detección: el mensaje del estudiante no lleva ninguna
 * clave de riesgo, pero Mabel responde preguntando si está a salvo y nombrando
 * una línea. Eso cuenta como evento y abre el panel, en el chat y en el modo voz.
 *
 * El modelo falso (`modelo-falso.mjs`) responde con esa derivación cuando el
 * mensaje lleva la marca `[e2e:derivacion]`; `backend/tests/test_modelo_falso_de_las_e2e.py`
 * comprueba que la segunda capa la reconoce. Todo pasa por el backend de verdad:
 * el evento lo escribe el servidor y el cierre del turno trae `risk_detected`.
 *
 * REQUISITO: el backend del 8000 arrancado contra el modelo falso
 * (`LLM_BASE_URL=http://127.0.0.1:8031/v1`), como `saludo-sin-historial.spec.ts`.
 */

const API = 'http://localhost:8000/api/v1'
const MODELO_FALSO = process.env.E2E_MODELO_FALSO ?? 'http://127.0.0.1:8031'
const MARCA = '[e2e:derivacion]'
/** La respuesta del modelo falso a un mensaje con la marca. */
const DERIVACION = /¿Estás en un lugar seguro ahora mismo\? Si lo necesitas, llama a la Línea 106/

test.describe.configure({ mode: 'serial', timeout: 90000 })

let token = ''
let original: { save_history: boolean; accessibility: unknown } | null = null

/** Que el backend habla con el modelo falso, sin gastar nada (como en `saludo-sin-historial`). */
async function asegurarModeloFalso(req: APIRequestContext) {
  const vaciado = await req.delete(`${MODELO_FALSO}/registro`).catch(() => null)
  if (!vaciado?.ok()) throw new Error(`El modelo falso no responde en ${MODELO_FALSO}.`)
  const limite = Date.now() + 20_000
  while (Date.now() < limite) {
    await req.get(`${API}/llm/health`, { headers: { Authorization: `Bearer ${token}` } })
    const registro = (await (await req.get(`${MODELO_FALSO}/registro`)).json()) as {
      tipo: string
    }[]
    if (registro.some((e) => e.tipo === 'sondeo')) return
    await new Promise((resolver) => setTimeout(resolver, 2000))
  }
  throw new Error(
    `El backend del 8000 no está conectado al modelo falso (${MODELO_FALSO}/v1): ` +
      'no se manda nada, que con un modelo de verdad sería una generación.',
  )
}

test.beforeAll(async ({ playwright }) => {
  const req = await playwright.request.newContext()
  const r = await req.post(`${API}/auth/login`, { data: { email: CORREO, password: CLAVE } })
  token = (await r.json()).access_token
  const p = await req.get(`${API}/preferences/me`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  const prefs = await p.json()
  original = { save_history: prefs.save_history, accessibility: prefs.accessibility }
  await asegurarModeloFalso(req)
  // Sin lectura en voz alta en el chat, y con el modo voz disponible.
  await req.put(`${API}/preferences`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      accessibility: {
        ...((prefs.accessibility as Record<string, unknown> | null) ?? {}),
        tts_enabled: false,
        voice_enabled: true,
        voice_mode_enabled: true,
      },
    },
  })
  await req.dispose()
})

test.afterAll(async ({ playwright }) => {
  if (!original) return
  const req = await playwright.request.newContext()
  await req.put(`${API}/preferences`, {
    headers: { Authorization: `Bearer ${token}` },
    data: original,
  })
  await req.dispose()
})

/** Una conversación nueva con el check-in hecho, y las aperturas automáticas del panel que se registran. */
async function abrir(page: Page, pantalla: 'chat' | 'voice') {
  const aperturasAutomaticas: unknown[] = []
  page.on('request', (r) => {
    if (r.method() !== 'POST' || !new URL(r.url()).pathname.endsWith('/safety-events')) return
    const cuerpo = r.postDataJSON() as { event_type?: string; payload?: { trigger?: string } }
    if (cuerpo?.event_type === 'redirect_shown' && cuerpo.payload?.trigger === 'auto') {
      aperturasAutomaticas.push(cuerpo)
    }
  })
  await page.setViewportSize({ width: 1280, height: 900 })
  const s = await page.request.post(`${API}/sessions`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { checkin_payload: { mood: 6 } },
  })
  const { id } = await s.json()
  await page.goto(`/session/${id}/${pantalla}`)
  return aperturasAutomaticas
}

async function enviar(page: Page, texto: string) {
  const caja = page.locator('textarea:visible').first()
  // Listo de verdad: la conversación tiene check-in, así que Mabel saluda, y el
  // saludo ya está en el hilo. Mirar solo el cuadro habilitado no bastaba: antes
  // de saber si habría saludo estaba habilitado (contra el build, a los 350 ms
  // del `goto`) y lo enviado ahí se cruzaba con él (2026-10-18; desde entonces
  // el cuadro espera también a eso).
  await expect(page.locator('.chat-bubble--assistant').first()).toBeVisible({ timeout: 20000 })
  await expect(caja).toHaveAttribute('placeholder', /cuéntame/i, { timeout: 20000 })
  await expect(caja).toBeEnabled({ timeout: 20000 })
  await caja.fill(texto)
  await page
    .getByRole('button', { name: /enviar mensaje/i })
    .first()
    .click()
}

const panelSos = (page: Page) => page.getByRole('button', { name: /continuar con mabel/i })

test('en el chat, la derivación de Mabel abre el panel SOS aunque el mensaje no tenga claves', async ({
  page,
}) => {
  await entrarComoEstudiante(page, CORREO, CLAVE)
  const aperturas = await abrir(page, 'chat')

  await enviar(page, `Estoy muy cansado de todo y ya no sé qué hacer ${MARCA}`)

  await expect(panelSos(page), 'la derivación de Mabel no abrió el panel SOS').toBeVisible({
    timeout: 20000,
  })
  await expect.poll(() => aperturas.length, { timeout: 10000 }).toBe(1)
  await panelSos(page).click()
  await expect(page.locator('.chat-thread')).toContainText(DERIVACION)
})

test('en el chat, un mensaje tranquilo no lo abre', async ({ page }) => {
  // La contraprueba: un panel que se abriera con cualquier respuesta también
  // pasaría la de arriba.
  await entrarComoEstudiante(page, CORREO, CLAVE)
  const aperturas = await abrir(page, 'chat')

  await enviar(page, 'Hoy me fue bien en el parcial de cálculo')

  await expect(page.locator('.chat-thread')).toContainText('Respuesta de prueba', {
    timeout: 20000,
  })
  await page.waitForTimeout(1500)
  await expect(panelSos(page)).toHaveCount(0)
  expect(aperturas).toHaveLength(0)
})

test('en el modo voz también, y el micrófono no se vuelve a abrir detrás del panel', async ({
  page,
}) => {
  await entrarComoEstudiante(page, CORREO, CLAVE)
  // Un reconocedor que «dice» el mensaje con la marca. La escucha continua,
  // encendida, y la voz de Mabel, silenciada: al terminar cada respuesta el modo
  // voz intenta reabrir el micrófono, y con el panel abierto no debe.
  await page.addInitScript((dicho) => {
    localStorage.setItem('mabel_barge_in', 'true')
    localStorage.setItem('mabel_voice_muted', 'true')
    const w = window as unknown as Record<string, unknown>
    w.__arranques = 0
    w.__dira = [dicho]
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
          setTimeout(() => {
            if (texto) {
              const r = Object.assign([{ transcript: texto, confidence: 0.9 }], { isFinal: true })
              this.onresult?.({ resultIndex: 0, results: [r] })
            } else {
              this.onerror?.({ error: 'no-speech' })
            }
            setTimeout(() => this.onend?.(), 30)
          }, 60)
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
    if (navigator.mediaDevices) {
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new Error('sin micrófono'))
    }
  }, `Estoy muy cansado de todo y ya no sé qué hacer ${MARCA}`)
  const aperturas = await abrir(page, 'voice')

  // «Hablar» espera al saludo desde que se abre la pantalla (decisión del PO): el
  // plazo cubre cargar la conversación, el saludo por el backend de verdad y el
  // modelo falso. En la serie completa del 2026-10-17, con la máquina muy cargada,
  // la traza mostró 10 s entre leer la sesión y pedir sus mensajes, sin ninguna
  // petición en curso: 20 s se quedaban cortos sin que nada fallara.
  //
  // Con la escucha continua encendida, al terminar el saludo el micrófono se abre
  // solo, como tras cualquier respuesta, y oye el mensaje sin que nadie toque
  // «Hablar» (desde el 2026-12-02: antes Mabel no decía el saludo en el modo voz
  // y su final no reabría el micrófono). Ese es el único arranque permitido.
  await expect(panelSos(page), 'en el modo voz, la derivación no abrió el panel SOS').toBeVisible({
    timeout: 75000,
  })
  await expect.poll(() => aperturas.length, { timeout: 10000 }).toBe(1)
  await page.waitForTimeout(2000)
  const arranques = await page.evaluate(
    () => (window as unknown as Record<string, number>).__arranques,
  )
  expect(arranques, 'el micrófono se volvió a abrir detrás del panel SOS').toBe(1)
})
