import { test, expect, type APIRequestContext, type Page } from '@playwright/test'
import {
  buscarDesbordes,
  buscarSolapamientos,
  entrarComoEstudiante,
  eventoDelSaludo,
} from './apoyo'

/**
 * El saludo sin historial, por el camino real: sin interceptar `/greeting`.
 *
 * Las demás e2e responden al saludo con `{greeting: null}` desde el propio
 * navegador —siete sitios, con `respuestaDelSaludo`—, así que ninguna recorría
 * lo que hace el backend con él. Aquí el saludo lo pide el cliente, lo genera
 * el backend llamando a un modelo y vuelve, en el stream con latido del cambio
 * `saludo-con-latido`. El modelo es `e2e/modelo-falso.mjs`: habla el mismo
 * protocolo que Modal, responde siempre lo mismo y anota lo que recibe, que es
 * como se comprueba cuántas veces se le pidió un saludo (diseño de
 * `flujo-del-estudiante`, decisión 3).
 *
 * También lo que viene después, con el historial apagado: la conversación
 * abierta recuerda lo hablado (el modelo recibe los turnos firmados que
 * devuelve el cliente), tras recargar no hay un segundo saludo, y el aviso
 * permanente explica el hilo vacío y cabe en el móvil más estrecho
 * (decisiones 2, 2.bis y 2.ter).
 *
 * REQUISITO: el backend del 8000 tiene que estar arrancado contra el modelo
 * falso (`LLM_BASE_URL=http://127.0.0.1:8031/v1`). Cómo, en
 * `docs/TESTING_STRATEGY.md`. Antes de pedir nada se comprueba que es así:
 * contra un modelo de verdad, un saludo sería una generación en GPU (y en
 * Modal, un arranque en frío pagado).
 */

const API = 'http://localhost:8000/api/v1'
const MODELO_FALSO = process.env.E2E_MODELO_FALSO ?? 'http://127.0.0.1:8031'
const CORREO = process.env.E2E_EMAIL ?? 'estudiante@est.umb.edu.co'
const CLAVE = process.env.E2E_PASSWORD ?? 'Estudiante2026'
/** Lo que responde el modelo falso a un saludo (`modelo-falso.mjs`). */
const SALUDO = 'Hola, soy Mabel. Gracias por contarme cómo llegas hoy. ¿Qué te gustaría conversar?'

// Todas cambian las preferencias de la misma cuenta y leen el mismo registro.
test.describe.configure({ mode: 'serial', timeout: 90000 })

let token = ''
let original: { save_history: boolean; accessibility: unknown } | null = null

interface Entrada {
  tipo: 'saludo' | 'mensaje' | 'titulo' | 'sondeo'
  mensajes: { role: string; content: string }[]
}

async function registro(req: APIRequestContext): Promise<Entrada[]> {
  return (await req.get(`${MODELO_FALSO}/registro`)).json()
}

async function saludosPedidosAlModelo(req: APIRequestContext): Promise<number> {
  return (await registro(req)).filter((e) => e.tipo === 'saludo').length
}

/**
 * Comprueba, sin gastar nada, que el backend habla con el modelo falso.
 *
 * `/llm/health` sondea `GET {LLM_BASE_URL}/models`, que es gratis, y el modelo
 * falso anota cada sondeo. El backend guarda el resultado 15 s, así que se
 * insiste hasta 20. Si en ese tiempo no llega ningún sondeo, el backend está
 * conectado a otro modelo y la prueba se detiene antes de pedir un saludo.
 */
async function asegurarModeloFalso(req: APIRequestContext) {
  const vaciado = await req.delete(`${MODELO_FALSO}/registro`).catch(() => null)
  if (!vaciado?.ok()) {
    throw new Error(
      `El modelo falso no responde en ${MODELO_FALSO}. Playwright lo arranca solo ` +
        '(playwright.config.ts, webServer); si lo lanzaste a mano, en el 8031.',
    )
  }
  const limite = Date.now() + 20_000
  while (Date.now() < limite) {
    await req.get(`${API}/llm/health`, { headers: { Authorization: `Bearer ${token}` } })
    if ((await registro(req)).some((e) => e.tipo === 'sondeo')) return
    await new Promise((resolver) => setTimeout(resolver, 2000))
  }
  throw new Error(
    'El backend del 8000 no está conectado al modelo falso: su sondeo de salud no llegó a ' +
      `${MODELO_FALSO}. Arráncalo con LLM_BASE_URL=${MODELO_FALSO}/v1 (docs/TESTING_STRATEGY.md). ` +
      'No se pidió ningún saludo: con otro modelo habría sido una generación de verdad.',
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
  // Historial apagado, que es lo que se prueba, y sin lectura en voz alta.
  await req.put(`${API}/preferences`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      save_history: false,
      accessibility: {
        ...((prefs.accessibility as Record<string, unknown> | null) ?? {}),
        tts_enabled: false,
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

/** Una conversación nueva con el check-in hecho: la que pide saludo al abrirse. */
async function abrirConversacion(
  page: Page,
): Promise<{ id: string; saludosPedidos: () => number }> {
  let saludos = 0
  page.on('request', (r) => {
    if (r.method() === 'POST' && new URL(r.url()).pathname.endsWith('/greeting')) saludos += 1
  })
  await entrarComoEstudiante(page, CORREO, CLAVE)
  await page.setViewportSize({ width: 1280, height: 900 })
  const s = await page.request.post(`${API}/sessions`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { checkin_payload: { mood: 6 } },
  })
  const { id } = await s.json()
  await page.request.delete(`${MODELO_FALSO}/registro`)
  await page.goto(`/session/${id}/chat`)
  return { id, saludosPedidos: () => saludos }
}

test('el saludo aparece sin interceptar /greeting', async ({ page }) => {
  const { id } = await abrirConversacion(page)

  await expect(page.locator('.chat-thread')).toContainText(SALUDO, { timeout: 20000 })

  expect(await saludosPedidosAlModelo(page.request), 'el modelo no generó el saludo una vez').toBe(
    1,
  )
  const guardados = await page.request.get(`${API}/sessions/${id}/messages`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  expect(await guardados.json(), 'con el historial apagado se guardó un mensaje').toEqual([])
  const almacenado = await page.evaluate(() =>
    JSON.stringify([Object.values(localStorage), Object.values(sessionStorage)]),
  )
  expect(almacenado, 'el saludo quedó en el almacenamiento del navegador').not.toContain(
    'Gracias por contarme',
  )
})

test('no vuelve a pedir el saludo al volver a entrar', async ({ page }) => {
  const { id, saludosPedidos } = await abrirConversacion(page)
  await expect(page.locator('.chat-thread')).toContainText(SALUDO, { timeout: 20000 })

  // Sale a Inicio y vuelve a la misma conversación, sin recargar la página.
  await page.getByRole('link', { name: 'Mabel — ir al inicio' }).click()
  await expect(page).toHaveURL(/\/home$/)
  // Inicio tiene que llegar a pintarse. React Router navega dentro de una
  // transición: si se vuelve atrás antes, React no llega a desmontar el chat
  // y no hay reentrada que medir.
  await expect(page.getByRole('list', { name: 'Sugerencias para empezar' })).toBeVisible()
  // Al volver, el chat recarga el hilo y ahí decide si pide saludo. Se espera
  // a esa carga y a un respiro después: `waitForLoadState` no sirve, porque
  // volver atrás no cambia de documento y el estado de carga ya estaba en
  // reposo. Sin esta espera, la prueba contaba antes de que la reentrada
  // hubiera tenido ocasión de pedir nada.
  const recarga = page.waitForResponse(
    (r) => r.request().method() === 'GET' && r.url().endsWith(`/sessions/${id}/messages`),
  )
  await page.goBack()
  await expect(page).toHaveURL(new RegExp(`/session/${id}/chat$`))
  await recarga
  await page.waitForTimeout(1500)

  await expect(page.locator('.chat-thread')).toContainText(SALUDO)
  expect(saludosPedidos(), 'el cliente volvió a pedir un saludo que el hilo ya tenía').toBe(1)
  expect(await saludosPedidosAlModelo(page.request)).toBe(1)
})

/** Escribe en el compositor del chat y envía. */
async function enviar(page: Page, texto: string) {
  const caja = page.locator('textarea:visible').first()
  await expect(caja).toBeEnabled({ timeout: 20000 })
  await caja.fill(texto)
  await page
    .getByRole('button', { name: /enviar mensaje/i })
    .first()
    .click()
}

test('el tercer mensaje llega con contexto', async ({ page }) => {
  const { id } = await abrirConversacion(page)
  const hilo = page.locator('.chat-thread')
  await expect(hilo).toContainText(SALUDO, { timeout: 20000 })

  await enviar(page, 'Primer mensaje de la prueba')
  await expect(hilo).toContainText('Respuesta de prueba 1', { timeout: 20000 })
  await enviar(page, 'Segundo mensaje de la prueba')
  await expect(hilo, 'el segundo mensaje llegó al modelo sin el primero').toContainText(
    'Respuesta de prueba 2',
    { timeout: 20000 },
  )
  await enviar(page, 'Tercer mensaje de la prueba')
  // El modelo falso cuenta los turnos del estudiante que recibió. Sin la
  // memoria firmada, cada mensaje llegaba solo y el tercero decía «1».
  await expect(hilo, 'el tercer mensaje llegó al modelo sin los anteriores').toContainText(
    'Respuesta de prueba 3',
    { timeout: 20000 },
  )

  const mensajes = (await registro(page.request)).filter((e) => e.tipo === 'mensaje')
  expect(mensajes, 'el modelo no recibió los tres mensajes').toHaveLength(3)
  const tercero = mensajes[2].mensajes.map((m) => `${m.role}: ${m.content}`).join('\n')
  expect(tercero, 'faltó el primer mensaje en el contexto').toContain('Primer mensaje de la prueba')
  expect(tercero, 'faltó el segundo mensaje en el contexto').toContain(
    'Segundo mensaje de la prueba',
  )
  expect(tercero, 'faltó la respuesta anterior de Mabel').toContain(
    'assistant: Respuesta de prueba 2',
  )
  expect(tercero, 'faltó el saludo con el que Mabel abrió la conversación').toContain(
    `assistant: ${SALUDO}`,
  )

  // Recordar no es guardar: la base sigue sin ningún mensaje.
  const guardados = await page.request.get(`${API}/sessions/${id}/messages`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  expect(await guardados.json(), 'con el historial apagado se guardó un mensaje').toEqual([])
})

test('tras recargar no hay segundo saludo y se ve el aviso', async ({ page }) => {
  await abrirConversacion(page)
  const hilo = page.locator('.chat-thread')
  await expect(hilo).toContainText(SALUDO, { timeout: 20000 })
  await expect(page.getByRole('note')).toContainText('Tu historial está apagado')

  // Al recargar, el hilo en memoria se pierde y el cliente pregunta otra vez.
  const segundo = page.waitForResponse(
    (r) => r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith('/greeting'),
  )
  await page.reload()
  const respuesta = await segundo
  // Un stream de eventos con un solo evento (cambio `saludo-con-latido`).
  expect(respuesta.headers()['content-type']).toContain('text/event-stream')
  expect(eventoDelSaludo(await respuesta.text()), 'el servidor volvió a dar un saludo').toEqual({
    greeting: null,
  })
  expect(
    await saludosPedidosAlModelo(page.request),
    'tras recargar se generó un segundo saludo',
  ).toBe(1)

  // El hilo empieza vacío, y el aviso explica por qué.
  await expect(page.locator('textarea:visible').first()).toBeEnabled({ timeout: 20000 })
  await expect(hilo).not.toContainText(SALUDO)
  await expect(page.getByRole('note'), 'tras recargar no se explica el hilo vacío').toContainText(
    'empezará de cero si recargas o sales',
  )
})

/**
 * En el chat, el aviso va sobre el compositor: en el móvil más estrecho se ve
 * entero y no pisa la caja de texto.
 */
test('en el chat, el aviso cabe sobre la caja de texto a 320 px', async ({ page }) => {
  await abrirConversacion(page)
  await expect(page.locator('.chat-thread')).toContainText(SALUDO, { timeout: 20000 })
  await page.setViewportSize({ width: 320, height: 568 })

  const dentro = (c: { x: number; y: number; width: number; height: number } | null) =>
    !!c && c.x >= 0 && c.x + c.width <= 321 && c.y >= 0 && c.y + c.height <= 569
  const aviso = await page.getByRole('note').boundingBox()
  const caja = await page.locator('textarea:visible').first().boundingBox()
  expect(dentro(aviso), `el aviso se sale en el chat: ${JSON.stringify(aviso)}`).toBe(true)
  expect(dentro(caja), `la caja de texto se sale: ${JSON.stringify(caja)}`).toBe(true)
  expect(aviso!.y + aviso!.height, 'el aviso pisa la caja de texto').toBeLessThanOrEqual(caja!.y)

  const solapes = await buscarSolapamientos(page)
  expect(solapes, `se pisan: ${JSON.stringify(solapes)}`).toEqual([])
  const desbordes = await buscarDesbordes(page)
  expect(desbordes, `se salen: ${JSON.stringify(desbordes)}`).toEqual([])
})

/** Por debajo de este alto, la figura de Mabel ya no deja ver una cara. */
const MABEL_MINIMA_PX = 56

/** Los tamaños en los que se mide Voz: móviles corrientes y escritorio. */
const TAMANOS_DE_VOZ = [
  { nombre: '320x568', width: 320, height: 568 },
  { nombre: '360x640', width: 360, height: 640 },
  { nombre: '375x667', width: 375, height: 667 },
  { nombre: '390x844', width: 390, height: 844 },
  { nombre: '1280x800', width: 1280, height: 800 },
]

/** Dónde quedan, pintados, Mabel, su nombre, su píldora, el aviso y la barra. */
async function medirVoz(page: Page) {
  return page.evaluate(() => {
    const caja = (el: Element | null) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }
    }
    // ¿Lo que se pinta en su centro es él? Si otra cosa lo tapa, no se ve.
    const seVe = (el: Element | null) => {
      if (!el) return false
      const r = el.getBoundingClientRect()
      const encima = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      return !!encima && (encima === el || el.contains(encima))
    }
    const nombre = document.querySelector('#nombre-mabel')
    const pildora = document.querySelector('section.voice-area-avatar [role="status"]')
    const aviso = document.querySelector('[role="note"]')
    return {
      alto: window.innerHeight,
      ancho: window.innerWidth,
      cabecera: caja(document.querySelector('header')),
      marco: caja(document.querySelector('.voice-avatar-frame')),
      nombre: caja(nombre),
      pildora: caja(pildora),
      aviso: caja(aviso),
      barra: caja(document.querySelector('.voice-controls')),
      franja: caja(document.querySelector('.voice-area-transcript')),
      turnos: document.querySelectorAll('ol[aria-label="Turnos de la conversación"] > li').length,
      seVen: { nombre: seVe(nombre), pildora: seVe(pildora), aviso: seVe(aviso) },
    }
  })
}

type Caja = { top: number; bottom: number; left: number; right: number } | null
const seCruzan = (a: Caja, b: Caja) =>
  !!a && !!b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

/**
 * En Voz, el aviso no le quita sitio a Mabel (validación, I1).
 *
 * Iba bajo la barra, y su altura se la comía la zona de Mabel: en un móvil
 * corriente la cara pasaba bajo la cabecera y la conversación tapaba su
 * nombre y la píldora donde se cuenta la espera. La prueba anterior no lo
 * veía: entraba en Voz recargando, así que medía una conversación sin turnos,
 * y solo miraba lo que se pulsa. Esta entra desde el chat, sin recargar, con
 * dos turnos a la vista, y mide lo que se lee.
 *
 * Con `E2E_CAPTURAS=<carpeta>` guarda una captura por tamaño.
 */
test('en Voz, con dos turnos, el aviso no le quita sitio a Mabel', async ({ page }) => {
  await abrirConversacion(page)
  const hilo = page.locator('.chat-thread')
  await expect(hilo).toContainText(SALUDO, { timeout: 20000 })
  await enviar(page, 'Hoy dormí poco y mañana tengo un parcial de cálculo que me preocupa mucho')
  await expect(hilo).toContainText('Respuesta de prueba 1', { timeout: 20000 })

  await page.getByRole('button', { name: 'Abrir modo voz' }).click()
  await expect(page).toHaveURL(/\/voice$/)
  await expect(page.getByRole('button', { name: /^hablar$/i })).toBeEnabled({ timeout: 20000 })

  for (const t of TAMANOS_DE_VOZ) {
    await page.setViewportSize({ width: t.width, height: t.height })
    await page.waitForTimeout(500)
    const m = await medirVoz(page)
    const donde = `a ${t.nombre}: ${JSON.stringify(m)}`

    expect(m.turnos, `no hay dos turnos a la vista ${donde}`).toBeGreaterThanOrEqual(2)
    expect(m.marco!.top, `la cara de Mabel pasa bajo la cabecera ${donde}`).toBeGreaterThanOrEqual(
      m.cabecera!.bottom - 1,
    )
    // Y que le quede cara: encogerse es la red de seguridad, no esconderla.
    expect(
      m.marco!.bottom - m.marco!.top,
      `Mabel se encogió hasta perder la cara ${donde}`,
    ).toBeGreaterThanOrEqual(MABEL_MINIMA_PX)
    expect(m.seVen.nombre, `algo tapa el nombre de Mabel ${donde}`).toBe(true)
    expect(m.seVen.pildora, `algo tapa la píldora de estado de Mabel ${donde}`).toBe(true)
    expect(m.seVen.aviso, `algo tapa el aviso ${donde}`).toBe(true)
    expect(
      m.aviso!.top >= 0 && m.aviso!.bottom <= m.alto + 1 && m.aviso!.right <= m.ancho + 1,
      `el aviso se sale de la pantalla ${donde}`,
    ).toBe(true)
    expect(seCruzan(m.aviso, m.barra), `el aviso pisa la barra ${donde}`).toBe(false)
    // Dentro de la franja de la conversación, que tiene su altura reservada:
    // así el aviso no le quita alto a la zona de Mabel.
    expect(
      m.aviso!.top >= m.franja!.top - 1 && m.aviso!.bottom <= m.franja!.bottom + 1,
      `el aviso no va en la franja de la conversación: le quita sitio a Mabel ${donde}`,
    ).toBe(true)
    expect(
      seCruzan(m.aviso, m.nombre) || seCruzan(m.aviso, m.pildora),
      `el aviso pisa a Mabel ${donde}`,
    ).toBe(false)

    const desbordes = await buscarDesbordes(page)
    expect(desbordes, `se salen ${donde}: ${JSON.stringify(desbordes)}`).toEqual([])
    const solapes = await buscarSolapamientos(page)
    expect(solapes, `se pisan ${donde}: ${JSON.stringify(solapes)}`).toEqual([])

    if (process.env.E2E_CAPTURAS) {
      console.log(
        `${t.nombre}: Mabel mide ${Math.round(m.marco!.bottom - m.marco!.top)} px de alto`,
      )
      await page.screenshot({
        path: `${process.env.E2E_CAPTURAS}/voz-sin-historial-${t.nombre}.png`,
      })
    }
  }
})
