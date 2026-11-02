import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import type { APIRequestContext, Locator, Page } from '@playwright/test'

/**
 * La cuenta de pruebas: una sola, en `cuenta-de-pruebas.json`.
 *
 * Es el único sitio de `frontend/e2e/` que la conoce. La leen la siembra de la
 * base (`backend/scripts/sembrar_e2e.py`), que la crea, y todas las pruebas, que
 * entran con ella; `backend/tests/test_sembrar_e2e.py` comprueba que cumple las
 * mismas reglas que el registro y que ningún otro archivo declara la suya. Hasta
 * el 2026-11-02 cada una de las 26 specs repetía una cuenta que el registro de
 * hoy rechaza (dominio retirado, contraseña sin carácter especial).
 *
 * `E2E_EMAIL` y `E2E_PASSWORD` pueden sustituirla, por ejemplo para medir contra
 * un backend local que tenga otra. Nada más las lee.
 */
export interface CuentaDePruebas {
  email: string
  password: string
  display_name: string
  segundo_estudiante: { email: string; display_name: string; cohort: string }
}

export const CUENTA: CuentaDePruebas = JSON.parse(
  readFileSync(new URL('./cuenta-de-pruebas.json', import.meta.url), 'utf8'),
)
export const CORREO = process.env.E2E_EMAIL ?? CUENTA.email
export const CLAVE = process.env.E2E_PASSWORD ?? CUENTA.password

/**
 * El backend contra el que corren las pruebas: el que arranca Playwright en el 8000
 * (`playwright.config.ts`), el de la base que acaba de sembrarse. La comprobación de
 * `preparar-la-base.ts` usa esta misma URL y la cuenta sembrada, no `CORREO`/`CLAVE`.
 */
export const API_DE_LAS_E2E = 'http://localhost:8000/api/v1'

/**
 * Los anchos que de verdad importan para el piloto.
 *
 * El listado no es arbitrario: 320 es el iPhone SE de primera generación,
 * el dispositivo más estrecho que sigue en uso y donde todo se rompe
 * primero; 360 es el Android más común en Colombia; 390 y 430 son los
 * iPhone actuales; 768 es la frontera donde la aplicación cambia de
 * disposición y por tanto donde más fácil se cuela un fallo.
 */
export const TAMANOS = [
  { nombre: 'iPhone SE (320)', width: 320, height: 568 },
  { nombre: 'Android común (360)', width: 360, height: 800 },
  { nombre: 'iPhone SE 2/3 (375)', width: 375, height: 667 },
  { nombre: 'iPhone 14/15 (390)', width: 390, height: 844 },
  { nombre: 'iPhone Pro Max (430)', width: 430, height: 932 },
  { nombre: 'Frontera de diseño (768)', width: 768, height: 1024 },
] as const

const AXE = createRequire(import.meta.url).resolve('axe-core/axe.min.js')
let fuenteDeAxe: string | undefined

/**
 * Pone axe-core en la página (`window.axe`).
 *
 * Con `page.evaluate` y no con `page.addScriptTag`: este crea un `<script>` en
 * línea, y la política de contenido de la aplicación servida (`script-src 'self'`,
 * proyecto `build`) lo bloquea. `evaluate` va por el protocolo del navegador, que
 * la política no limita, y funciona igual contra el servidor de Vite.
 */
export async function inyectarAxe(page: Page) {
  fuenteDeAxe ??= readFileSync(AXE, 'utf8')
  await page.evaluate(fuenteDeAxe)
}

/** Entra con una cuenta de estudiante sembrando el token, sin pasar por el formulario. */
export async function entrarComoEstudiante(page: Page, email: string, password: string) {
  const res = await page.request.post(`${API_DE_LAS_E2E}/auth/login`, {
    data: { email, password },
  })
  if (!res.ok()) throw new Error(`login falló: ${res.status()} ${await res.text()}`)
  const { access_token: token, user } = await res.json()
  await page.addInitScript(
    ([t, u]) => {
      localStorage.setItem('mabel_token', t as string)
      localStorage.setItem('mabel_user', u as string)
    },
    [token, JSON.stringify(user)],
  )
  return { token, user }
}

/** Las preferencias de una cuenta tal como las devuelve `GET /preferences/me`. */
export interface Preferencias {
  save_history: boolean
  ui_language: string
  tts_voice: string | null
  accessibility: Record<string, unknown> | null
  checkin_enabled: boolean
  preferred_chat_mode: string
}

/** Las preferencias de la cuenta de pruebas ahora mismo, leídas por la API. */
export async function leerPreferencias(request: APIRequestContext): Promise<Preferencias> {
  const acceso = await request.post(`${API_DE_LAS_E2E}/auth/login`, {
    data: { email: CORREO, password: CLAVE },
  })
  if (!acceso.ok()) throw new Error(`login falló: ${acceso.status()} ${await acceso.text()}`)
  const { access_token: token } = await acceso.json()
  const lectura = await request.get(`${API_DE_LAS_E2E}/preferences/me`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!lectura.ok()) throw new Error(`no se pudieron leer las preferencias: ${lectura.status()}`)
  return (await lectura.json()) as Preferencias
}

/**
 * Deja las preferencias de la cuenta de pruebas como estaban en `instantanea`.
 *
 * `PUT /preferences` ignora los campos nulos, así que un `tts_voice` nulo no se
 * escribe: la cuenta sembrada no lo tiene, y ninguna prueba lo cambia.
 */
export async function devolverPreferencias(request: APIRequestContext, instantanea: Preferencias) {
  const acceso = await request.post(`${API_DE_LAS_E2E}/auth/login`, {
    data: { email: CORREO, password: CLAVE },
  })
  if (!acceso.ok()) throw new Error(`login falló: ${acceso.status()} ${await acceso.text()}`)
  const { access_token: token } = await acceso.json()
  const { tts_voice: voz, ...resto } = instantanea
  const respuesta = await request.put(`${API_DE_LAS_E2E}/preferences`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { ...resto, ...(voz === null ? {} : { tts_voice: voz }) },
  })
  if (!respuesta.ok())
    throw new Error(`no se pudieron devolver las preferencias: ${respuesta.status()}`)
}

/** Lo único que `conservarLasPreferencias` pide de `test`: sus dos ganchos, con las fixtures `page` y `request`. */
interface PruebaConGanchos {
  beforeEach(gancho: (args: { request: APIRequestContext }) => Promise<void>): void
  afterEach(gancho: (args: { page: Page; request: APIRequestContext }) => Promise<void>): void
}

/**
 * Las pruebas de este archivo (o de este `describe`) que cambian las preferencias de
 * la cuenta compartida las dejan como estaban, pase o falle la prueba (Q-6).
 *
 * Lee las preferencias por la API antes de cada prueba y las devuelve después, en
 * `afterEach`, que Playwright ejecuta aunque la prueba falle. Hasta el 2026-11-02
 * cinco pruebas de tres archivos (`autoguardado`, `aviso-sobre-ajustes`,
 * `objetivos-tactiles`) deshacían su cambio en las últimas líneas del cuerpo: si
 * fallaban antes, la cuenta quedaba en el estado contrario al que esperan las
 * siguientes, y el fallo se contagiaba. Va en serie (`workers: 1`) precisamente
 * porque comparten esta cuenta.
 *
 * **Restaura con la página cerrada** (revisión de `ci-completo`, H6). `afterEach` corre
 * antes de que Playwright cierre la página de la prueba: con ella viva, un autoguardado
 * pendiente (el de Ajustes espera 700 ms) escribe DESPUÉS de la restauración y la pisa.
 * Cerrarla primero mata el temporizador de la página. Y `instantanea` se vacía al
 * empezar cada prueba: si la lectura de `beforeEach` falla, `afterEach` no «devuelve» la
 * de la prueba anterior.
 *
 * Recibe `test` y no lo importa para que `apoyo.ts` siga cargándose desde el
 * `globalSetup`, donde no hay pruebas.
 */
export function conservarLasPreferencias(prueba: PruebaConGanchos) {
  let instantanea: Preferencias | undefined
  prueba.beforeEach(async ({ request }) => {
    instantanea = undefined
    instantanea = await leerPreferencias(request)
  })
  prueba.afterEach(async ({ page, request }) => {
    await page.close()
    if (instantanea) await devolverPreferencias(request, instantanea)
  })
}

/**
 * Rellena los tres campos de «Cambiar contraseña», sin enviar.
 *
 * `exact` en los tres: «Contraseña actual» también aparece dentro del
 * requisito «Distinta de tu contraseña actual», que lleva su propia etiqueta.
 */
export async function rellenarCambioDeContrasena(dialogo: Locator, actual: string, nueva: string) {
  await dialogo.getByLabel('Contraseña actual', { exact: true }).fill(actual)
  await dialogo.getByLabel('Nueva contraseña', { exact: true }).fill(nueva)
  await dialogo.getByLabel('Confirmar nueva contraseña', { exact: true }).fill(nueva)
}

export interface Solapamiento {
  a: string
  b: string
  area: number
}

/**
 * Busca elementos INTERACTIVOS que se pisan unos a otros.
 *
 * Solo interactivos —botones, enlaces, campos— porque un solapamiento
 * decorativo es cuestión de gusto, pero uno que tapa un botón impide
 * usar la aplicación. Y en esta, uno de esos botones es el SOS.
 *
 * Se ignoran los que se contienen legítimamente (un botón dentro de su
 * contenedor) quedándose solo con parejas que NO son ancestro una de
 * otra, y se exige un solape mínimo para no marcar bordes que se rozan
 * por un píxel de redondeo.
 */
export async function buscarSolapamientos(page: Page, minimoPx = 24): Promise<Solapamiento[]> {
  return page.evaluate((minimo) => {
    const visibles = [
      ...document.querySelectorAll<HTMLElement>(
        'button, a[href], input, textarea, select, [role="button"]',
      ),
    ].filter((el) => {
      const r = el.getBoundingClientRect()
      const cs = getComputedStyle(el)
      // `checkVisibility` mira TODA la cadena de ancestros; leer
      // `opacity` del propio elemento no sirve, porque un botón dentro de
      // un panel con `opacity: 0` sigue declarando la suya en 1.
      //
      // Este detector dio tres falsos positivos antes de llegar aquí, y
      // los tres eran lo mismo: contar como visible algo que el
      // estudiante no ve. El panel lateral colapsado se esconde así, con
      // opacidad heredada, no con `display: none`.
      const visible =
        typeof el.checkVisibility === 'function'
          ? el.checkVisibility({
              opacityProperty: true,
              visibilityProperty: true,
              contentVisibilityAuto: true,
            })
          : cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05
      if (!visible || r.width === 0 || r.height === 0) return false

      // Y si algún ancestro lo apaga con opacidad o lo vuelve inerte,
      // tampoco cuenta aunque él se declare visible.
      for (let p: HTMLElement | null = el; p; p = p.parentElement) {
        const pcs = getComputedStyle(p)
        if (Number(pcs.opacity) <= 0.05 || pcs.pointerEvents === 'none') return false
      }

      // Dentro del viewport POR LOS CUATRO LADOS. Sin esto se cuelan los
      // elementos del cajón lateral cerrado, que sigue en el árbol
      // desplazado fuera de pantalla: la primera versión de este detector
      // marcó la lista de sesiones pisando el menú de cuenta en las seis
      // medidas, y en pantalla no había nada.
      const dentro =
        r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth
      if (!dentro) return false

      // Nada de `elementFromPoint` para descartar lo tapado: un botón
      // tapado por OTRO BOTÓN es exactamente el defecto que se busca, y
      // ese filtro lo hacía desaparecer. Lo detectó la prueba de
      // mutación de este mismo detector, no una revisión.
      //
      // Lo que sí hay que excluir es lo que queda detrás de una capa
      // deliberada —un diálogo abierto, un cajón desplegado—: ahí el
      // fondo inerte no es un fallo de maquetación. Se resuelve por
      // pertenencia, no por geometría.
      if (!(el instanceof Element)) return false
      if (el.closest('[aria-hidden="true"], [inert]')) return false
      return true
    })

    // Con una capa modal ABIERTA, solo cuenta lo que vive dentro de ella.
    //
    // «Abierta» quiere decir a la vista, no presente en el árbol. Hasta el
    // 2026-09-15 bastaba con que existiera cualquier `role="dialog"` para que
    // el detector mirara solo dentro de él y dejara de ver la página entera.
    // Y en móvil siempre existe uno: el cajón «Menú de navegación», que
    // cerrado no se oculta sino que se desplaza a `left: -272px`. Todas las
    // medidas de móvil de Home, chat y voz miraron dentro de ese cajón
    // cerrado desde que se escribió esta función, y así pasó en verde una
    // cabecera en la que el chip de estado tapaba 1188 px² del botón SOS.
    //
    // Por eso no basta con que la capa sea visible: el cajón cerrado lo es,
    // y tiene ancho. Tiene que estar además dentro de la pantalla, con el
    // mismo criterio que se aplica arriba a cada elemento. Se toma la última
    // capa que cumpla, porque las que se abren encima se montan después.
    const capas = [
      ...document.querySelectorAll<HTMLElement>('[role="dialog"], [role="alertdialog"]'),
    ].filter((d) => {
      const r = d.getBoundingClientRect()
      const visible =
        typeof d.checkVisibility === 'function'
          ? d.checkVisibility({ opacityProperty: true, visibilityProperty: true })
          : getComputedStyle(d).display !== 'none'
      const enPantalla =
        r.right > 0 && r.left < window.innerWidth && r.bottom > 0 && r.top < window.innerHeight
      // Un diálogo que se declara oculto para la tecnología de apoyo tampoco
      // es una capa abierta, esté donde esté.
      const declaradoOculto = !!d.closest('[aria-hidden="true"], [inert]')
      return visible && enPantalla && !declaradoOculto && r.width > 0 && r.height > 0
    })
    const capa = capas.length > 0 ? capas[capas.length - 1] : null
    const enJuego = capa ? visibles.filter((el) => capa.contains(el)) : visibles

    const nombre = (el: HTMLElement) =>
      (el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 28) || el.tagName).replace(
        /\s+/g,
        ' ',
      )

    const fuera: { a: string; b: string; area: number }[] = []
    for (let i = 0; i < enJuego.length; i++) {
      for (let j = i + 1; j < enJuego.length; j++) {
        const [x, y] = [enJuego[i], enJuego[j]]
        if (x.contains(y) || y.contains(x)) continue
        const a = x.getBoundingClientRect()
        const b = y.getBoundingClientRect()
        const ancho = Math.min(a.right, b.right) - Math.max(a.left, b.left)
        const alto = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
        if (ancho > 0 && alto > 0 && ancho * alto >= minimo) {
          fuera.push({ a: nombre(x), b: nombre(y), area: Math.round(ancho * alto) })
        }
      }
    }
    return fuera
  }, minimoPx)
}

/**
 * Elementos interactivos que se salen del viewport por los lados.
 *
 * Solo cuenta lo que está PARCIALMENTE dentro: un elemento entero fuera de
 * pantalla no se ha desbordado, está guardado. Es el caso del cajón
 * lateral cerrado, cuyos botones viven en `left: -260`, exactamente donde
 * deben. La primera versión los marcaba como desbordes en las cinco
 * medidas de móvil.
 *
 * Tampoco cuenta lo que va en una fila que se desliza a propósito y lo declara
 * con `data-deslizable` (las sugerencias de Inicio en el móvil, P02): la última
 * asoma a medias por la derecha para decir que hay más.
 */
export async function buscarDesbordes(page: Page) {
  return page.evaluate(() => {
    const fuera: { elemento: string; izq: number; der: number }[] = []
    for (const el of document.querySelectorAll<HTMLElement>('button, a[href], input, textarea')) {
      const r = el.getBoundingClientRect()
      if (r.width === 0 || r.height === 0) continue
      if (
        typeof el.checkVisibility === 'function' &&
        !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      )
        continue
      let apagado = false
      for (let p: HTMLElement | null = el; p; p = p.parentElement) {
        const pcs = getComputedStyle(p)
        if (Number(pcs.opacity) <= 0.05 || pcs.pointerEvents === 'none') {
          apagado = true
          break
        }
      }
      if (apagado) continue
      if (el.closest('[data-deslizable]')) continue
      // Enteramente fuera por un lado: no es desborde, es que está guardado.
      if (r.right <= 0 || r.left >= window.innerWidth) continue
      if (r.bottom <= 0 || r.top >= window.innerHeight) continue
      if (r.left < -1 || r.right > window.innerWidth + 1) {
        fuera.push({
          elemento: (
            el.getAttribute('aria-label') ||
            el.textContent?.trim().slice(0, 24) ||
            el.tagName
          ).replace(/\s+/g, ' '),
          izq: Math.round(r.left),
          der: Math.round(r.right),
        })
      }
    }
    return fuera
  })
}

/** Crea una conversación vacía y devuelve su id. */
/**
 * Crea una sesión lista para abrir el chat.
 *
 * Con el check-in HECHO, y no es un detalle: si la cuenta tiene el check-in
 * activado y la sesión nace sin él, `Chat.tsx` desvía a `/checkin`. Hasta el
 * 2026-09-15 esta función creaba la sesión vacía, así que los seis casos
 * «Chat» de `responsive.spec.ts` medían en realidad el formulario de
 * check-in y dieron por buena una cabecera móvil en la que el chip de estado
 * tapaba el botón SOS.
 */
export async function crearSesion(page: Page, token: string): Promise<string> {
  const res = await page.request.post(`${API_DE_LAS_E2E}/sessions`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { checkin_payload: { mood: 6 } },
  })
  if (!res.ok()) throw new Error(`no se pudo crear la sesión: ${res.status()}`)
  return (await res.json()).id as string
}

/**
 * Lo que responde `POST /sessions/{id}/greeting`, para simularlo con `route.fulfill`.
 *
 * Desde el cambio `saludo-con-latido` es un stream de eventos: latidos
 * (`: keepalive`) mientras el modelo no responde, y un solo evento `data:` con
 * `{"greeting": …}`. Una simulación con el JSON de antes ya no es el contrato,
 * y el cliente la toma por un stream cortado: avisa de que Mabel no pudo
 * saludar.
 */
export function respuestaDelSaludo(greeting: unknown) {
  return {
    status: 200,
    contentType: 'text/event-stream',
    body: `: keepalive\n\ndata: ${JSON.stringify({ greeting })}\n\n`,
  }
}

/** El evento del saludo leído del cuerpo de su stream, como lo lee el cliente. */
export function eventoDelSaludo(cuerpo: string): unknown {
  const eventos = cuerpo
    .split('\n')
    .filter((linea) => linea.startsWith('data: '))
    .map((linea) => JSON.parse(linea.slice(6)))
  if (eventos.length !== 1) {
    throw new Error(`el stream del saludo trajo ${eventos.length} eventos: ${cuerpo}`)
  }
  return eventos[0]
}

/**
 * Mide la zona que de verdad responde al dedo, no el rectángulo del dibujo.
 *
 * WCAG 2.5.8 pide 24×24 px. Varios controles de la aplicación son iconos
 * pequeños que se agrandan con una capa invisible (`::before` con `inset`
 * negativo), así que medir `getBoundingClientRect()` a secas los daría por
 * demasiado pequeños aunque se puedan pulsar. Mismo método que estrenó
 * `ajustes-estructura.spec.ts` con los interruptores.
 */
export async function medirZonaPulsable(locator: Locator) {
  return locator.evaluate((el) => {
    const propio = el.getBoundingClientRect()
    const capa = getComputedStyle(el, '::before')
    const recorte = (v: string) => (v === 'auto' || v === '' ? 0 : parseFloat(v) || 0)
    const tieneCapa = capa.content !== 'none' && capa.position === 'absolute'
    return {
      alto: propio.height - (tieneCapa ? recorte(capa.top) + recorte(capa.bottom) : 0),
      ancho: propio.width - (tieneCapa ? recorte(capa.left) + recorte(capa.right) : 0),
    }
  })
}
