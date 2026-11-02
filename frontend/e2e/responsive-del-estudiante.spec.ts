import { test, expect, type BrowserContext, type Page } from './fixtures'
import { respuestaDelSaludo } from './apoyo'

/**
 * Todas las pantallas del estudiante se ven bien en todos los tamaños (decisión
 * 51 del PO, cambio `pulido-del-estudiante`).
 *
 * Cada pantalla y estado se abre una vez por modo y se recorren los 17 tamaños
 * cambiando el viewport: teléfonos en vertical y en horizontal, tabletas,
 * portátiles y escritorio. Cuatro modos: el normal; instalada (`display-mode:
 * standalone`, emulado desde la página: ver `emularInstalada`); instalada con
 * muesca, la de un iPhone (las
 * `--safe-*` a 47 px arriba y 34 abajo en vertical; 47 a los lados y 21 abajo en
 * horizontal); y la misma muesca en el navegador, sin instalar, donde la banda
 * de la muesca no se pinta (CR-C3) pero los botones flotantes sí bajan con ella.
 * Y en cada uno se mide, sin mirar:
 *
 * - **sin desplazamiento lateral**: ni el documento ni ningún contenedor que se
 *   desplace es más ancho que la pantalla (salvo las filas que se deslizan a
 *   propósito, `DESLIZABLES`);
 * - **nada pisa a nada**: dos controles no comparten más de 24 px², el criterio
 *   de `buscarSolapamientos`, salvo lo que pasa por debajo de una barra fija
 *   (`sticky` o `fixed`, como el pie del check-in) y sale de ella al llevarlo a la
 *   vista; y el SOS, mirado en su centro y en el medio de cada borde con
 *   `elementFromPoint`, no lo tapa nada (salvo una capa modal abierta, que es su
 *   sitio);
 * - **nada inalcanzable**: con cada contenedor arriba del todo, nada empieza por
 *   encima de él; al fondo, el último control queda a la vista; ningún
 *   `overflow: hidden` esconde un control a medias; y ningún control, llevado a
 *   la vista como al enfocarlo con el tabulador, queda bajo una barra pegada o
 *   fija (WCAG 2.4.11);
 * - **sin texto cortado**: ningún texto recorta su contenido sin puntos
 *   suspensivos declarados;
 * - **zonas táctiles**: todo control visible mide al menos 24 × 24 px (o lo
 *   alcanza con su capa `::before`, como mide `medirZonaPulsable`). Los enlaces
 *   dentro de una frase quedan fuera, como en WCAG 2.5.8.
 *
 * Solo Chromium: el repositorio no declara WebKit ni está instalado (D22).
 *
 * `E2E_API`, `E2E_EMAIL`, `E2E_PASSWORD` y `E2E_BASE` permiten correrla contra
 * otra instancia; `CAPTURAS_DIR` guarda una captura por pantalla a 390 × 844,
 * 768 × 1024 y 1440 × 900.
 */

const API = process.env.E2E_API ?? 'http://localhost:8000/api/v1'
const CORREO = process.env.E2E_EMAIL ?? 'estudiante@est.umb.edu.co'
const CLAVE = process.env.E2E_PASSWORD ?? 'Estudiante2026'
const CAPTURAS = process.env.CAPTURAS_DIR
if (process.env.E2E_BASE) test.use({ baseURL: process.env.E2E_BASE })

const TAMANOS = [
  ['móvil 320', 320, 568],
  ['móvil 360', 360, 640],
  ['móvil 375', 375, 667],
  ['móvil 390', 390, 844],
  ['móvil 412', 412, 915],
  ['móvil 430', 430, 932],
  ['móvil girado 667', 667, 375],
  ['móvil girado 844', 844, 390],
  ['tableta 768', 768, 1024],
  ['tableta 820', 820, 1180],
  ['tableta 1024', 1024, 1366],
  ['tableta girada 1180', 1180, 820],
  ['portátil 1280', 1280, 800],
  ['portátil 1366', 1366, 768],
  ['escritorio 1440', 1440, 900],
  ['escritorio 1920', 1920, 1080],
  ['escritorio 2560', 2560, 1440],
] as const

type Modo = 'normal' | 'instalada' | 'instalada con muesca' | 'navegador con muesca'
const MODOS: Modo[] = ['normal', 'instalada', 'instalada con muesca', 'navegador con muesca']
const CON_MUESCA: Modo[] = ['instalada con muesca', 'navegador con muesca']
const INSTALADA: Modo[] = ['instalada', 'instalada con muesca']

/**
 * Las filas que se deslizan a propósito y lo declaran (`data-deslizable`): las
 * sugerencias de Inicio en el móvil. Las mismas que salta `buscarDesbordes`.
 */
const DESLIZABLES = '[data-deslizable]'

/** La muesca de un iPhone: 47 px arriba y 34 abajo en vertical; 47 a los lados y 21 abajo en horizontal. */
const ESTILO_DE_MUESCA = `
@media (orientation: portrait) and (max-width: 1024px) {
  :root { --safe-top: 47px !important; --safe-bottom: 34px !important; }
}
@media (orientation: landscape) and (max-height: 500px) {
  :root { --safe-left: 47px !important; --safe-right: 47px !important; --safe-bottom: 21px !important; }
}`

/**
 * La aplicación instalada, emulada desde dentro de la página.
 *
 * `Emulation.setEmulatedMedia` de CDP acepta `display-mode` y no hace nada: con
 * el Chromium de Playwright (153), `matchMedia('(display-mode: standalone)')`
 * seguía en falso y la banda de la muesca no se pintaba. Así que se reescriben
 * las consultas de las hojas de estilo según llegan (Vite las inyecta al cargar
 * cada módulo): `standalone` pasa a ser verdadera y `browser`, falsa. Y
 * `matchMedia` contesta lo mismo al código (`useIsPWA`). `recorrer` comprueba
 * que ha surtido efecto antes de medir nada.
 */
function emularInstalada() {
  const reescribir = (texto: string) =>
    texto
      .replace(/\(\s*display-mode\s*:\s*standalone\s*\)/g, '(min-width: 0px)')
      .replace(/\(\s*display-mode\s*:\s*browser\s*\)/g, '(max-width: 0px)')
  const recorrerReglas = (reglas: CSSRuleList) => {
    for (const regla of Array.from(reglas)) {
      if (regla instanceof CSSMediaRule) {
        const nuevo = reescribir(regla.media.mediaText)
        if (nuevo !== regla.media.mediaText) regla.media.mediaText = nuevo
      }
      const hijas = (regla as CSSGroupingRule).cssRules
      if (hijas) recorrerReglas(hijas)
    }
  }
  const repasar = () => {
    for (const hoja of Array.from(document.styleSheets)) {
      try {
        recorrerReglas(hoja.cssRules)
      } catch {
        // Una hoja de otro origen no deja leer sus reglas; la aplicación no las usa.
      }
    }
  }
  const esHoja = (n: Node | null) => !!n && (n.nodeName === 'STYLE' || n.nodeName === 'LINK')
  new MutationObserver((cambios) => {
    if (
      cambios.some(
        (c) =>
          esHoja(c.target) || esHoja(c.target.parentNode) || Array.from(c.addedNodes).some(esHoja),
      )
    )
      repasar()
  }).observe(document, { childList: true, subtree: true, characterData: true })
  document.addEventListener('load', (e) => esHoja(e.target as Node) && repasar(), true)
  const original = window.matchMedia.bind(window)
  window.matchMedia = (consulta: string) => original(reescribir(consulta))
}

interface Datos {
  token: string
  usuario: string
  activa: string
  terminada: string
  accesibilidad: Record<string, unknown>
  guardarHistorial: boolean
}

let datos: Datos

async function llamar(metodo: string, ruta: string, token?: string, cuerpo?: unknown) {
  const r = await fetch(`${API}${ruta}`, {
    method: metodo,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  })
  const texto = await r.text()
  if (!r.ok) throw new Error(`${metodo} ${ruta}: ${r.status} ${texto.slice(0, 200)}`)
  try {
    return JSON.parse(texto)
  } catch {
    return texto
  }
}

test.beforeAll(async () => {
  const login = await llamar('POST', '/auth/login', undefined, { email: CORREO, password: CLAVE })
  const token = login.access_token as string
  const preferencias = await llamar('GET', '/preferences/me', token)
  const accesibilidad = (preferencias.accessibility ?? {}) as Record<string, unknown>
  // El modo voz solo se abre con la voz y el modo voz permitidos; y el aviso
  // de ocultar el historial, con el historial encendido.
  await llamar('PUT', '/preferences', token, {
    save_history: true,
    accessibility: { ...accesibilidad, voice_enabled: true, voice_mode_enabled: true },
  })
  // Una conversación terminada, para el detalle y el cierre, y otra abierta.
  const terminada = (await llamar('POST', '/sessions', token, { checkin_payload: { mood: 6 } })).id
  await llamar('POST', `/sessions/${terminada}/messages`, token, {
    content: 'Hoy tuve un día largo y quiero contártelo con calma.',
  })
  await llamar('PATCH', `/sessions/${terminada}`, token, { action: 'end' })
  const activa = (await llamar('POST', '/sessions', token, { checkin_payload: { mood: 6 } })).id
  await llamar('POST', `/sessions/${activa}/messages`, token, {
    content: 'Mañana tengo un parcial de cálculo y no he dormido bien esta semana.',
  })
  datos = {
    token,
    usuario: JSON.stringify(login.user),
    activa,
    terminada,
    accesibilidad,
    guardarHistorial: preferencias.save_history !== false,
  }
})

test.afterAll(async () => {
  if (!datos) return
  await llamar('PUT', '/preferences', datos.token, {
    save_history: datos.guardarHistorial,
    accessibility: datos.accesibilidad,
  })
  // Las dos conversaciones eran de la prueba: que no se queden en la barra
  // lateral de las demás.
  for (const id of [datos.activa, datos.terminada])
    await llamar('DELETE', `/sessions/${id}`, datos.token).catch(() => undefined)
})

interface Pantalla {
  nombre: string
  sinSesion?: boolean
  abrir: (page: Page) => Promise<void>
}

async function abrirChat(page: Page) {
  await page.route(
    (url) => url.pathname.endsWith('/greeting'),
    (r) => r.fulfill(respuestaDelSaludo(null)),
  )
  await page.goto(`/session/${datos.activa}/chat`)
  await expect(page.getByRole('textbox', { name: 'Mensaje para Mabel' })).toBeEnabled({
    timeout: 20000,
  })
}

/** Ajustes, abierto con su atajo desde Inicio, en una sección. */
async function abrirAjustes(page: Page, seccion: string) {
  await page.goto('/home')
  await expect(page.locator('h1').first()).toBeVisible({ timeout: 15000 })
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('Control+Comma')
  const secciones = page.getByRole('navigation', { name: 'Secciones de configuración' })
  await expect(secciones).toBeVisible({ timeout: 10000 })
  const pestana = secciones.getByRole('button', { name: new RegExp(`^${seccion}`) })
  // La que ya está abierta no se pulsa (Cuenta, la primera).
  if ((await pestana.getAttribute('aria-current')) !== 'page')
    await pestana.click({ timeout: 15000 })
  await expect(pestana).toHaveAttribute('aria-current', 'page')
}

async function enviarEnElChat(page: Page, texto: string) {
  await page.getByRole('textbox', { name: 'Mensaje para Mabel' }).fill(texto)
  await page.getByRole('button', { name: 'Enviar mensaje' }).click()
}

const PANTALLAS: Pantalla[] = [
  {
    nombre: 'portada',
    sinSesion: true,
    abrir: async (page) => {
      await page.goto('/')
      await expect(page.locator('main h1')).toBeVisible({ timeout: 15000 })
    },
  },
  {
    nombre: 'registro',
    sinSesion: true,
    abrir: async (page) => {
      await page.goto('/register')
      await expect(page.locator('main h1')).toBeVisible({ timeout: 15000 })
    },
  },
  {
    nombre: 'entrar',
    sinSesion: true,
    abrir: async (page) => {
      await page.goto('/login')
      await expect(page.locator('main h1')).toBeVisible({ timeout: 15000 })
    },
  },
  {
    nombre: 'recuperar la contraseña',
    sinSesion: true,
    abrir: async (page) => {
      await page.goto('/forgot-password')
      await expect(page.locator('main h1')).toBeVisible({ timeout: 15000 })
    },
  },
  {
    nombre: 'consentimiento',
    abrir: async (page) => {
      await page.goto('/consent')
      await expect(page.locator('h1').first()).toBeVisible({ timeout: 15000 })
    },
  },
  {
    nombre: 'onboarding',
    abrir: async (page) => {
      // Sin preferencias guardadas, como quien acaba de llegar: si las tiene, el
      // onboarding manda a Inicio.
      await page.route(
        (url) => url.pathname.endsWith('/preferences/me'),
        (r) =>
          r.request().method() === 'GET'
            ? r.fulfill({ status: 404, contentType: 'application/json', body: '{"detail":"x"}' })
            : r.continue(),
      )
      await page.goto('/onboarding')
      await expect(page.locator('h1').first()).toBeVisible({ timeout: 15000 })
    },
  },
  {
    nombre: 'inicio',
    abrir: async (page) => {
      await page.goto('/home')
      await expect(page.locator('h1').first()).toBeVisible({ timeout: 15000 })
    },
  },
  {
    nombre: 'check-in',
    abrir: async (page) => {
      await page.goto('/checkin/new')
      await expect(page.getByRole('radiogroup').first()).toBeVisible({ timeout: 15000 })
    },
  },
  { nombre: 'chat', abrir: abrirChat },
  {
    nombre: 'chat esperando la respuesta',
    abrir: async (page) => {
      await abrirChat(page)
      // La respuesta no llega nunca: el chat se queda esperándola.
      await page.route(
        (url) => url.pathname.endsWith(`/sessions/${datos.activa}/messages`),
        (r) => (r.request().method() === 'POST' ? undefined : r.continue()),
      )
      await enviarEnElChat(page, 'Me cuesta concentrarme cuando estudio de noche.')
      await page.waitForTimeout(800)
    },
  },
  {
    nombre: 'chat con un turno sin respuesta',
    abrir: async (page) => {
      await abrirChat(page)
      await page.route(
        (url) => url.pathname.endsWith(`/sessions/${datos.activa}/messages`),
        (r) =>
          r.request().method() === 'POST'
            ? r.fulfill({
                status: 200,
                contentType: 'text/event-stream',
                body: `data: ${JSON.stringify({
                  error:
                    'Mabel no llegó a responderte esta vez. Vuelve a escribirle cuando quieras. Si necesitas ayuda ahora mismo, pulsa el botón SOS.',
                })}\n\n`,
              })
            : r.continue(),
      )
      await enviarEnElChat(page, 'No sé por dónde empezar con todo lo que tengo.')
      await expect(page.getByRole('button', { name: 'Reintentar' })).toBeVisible({ timeout: 15000 })
    },
  },
  {
    nombre: 'confirmar el fin de la conversación',
    abrir: async (page) => {
      await abrirChat(page)
      await page.getByRole('button', { name: 'Más opciones', exact: true }).click()
      await page.getByRole('menuitem', { name: /finalizar conversación/i }).click()
      await expect(page.getByRole('dialog', { name: /finalizar la conversación/i })).toBeVisible()
    },
  },
  {
    nombre: 'panel SOS',
    abrir: async (page) => {
      await page.goto('/home')
      await page
        .getByRole('button', { name: /crisis sos/i })
        .first()
        .click()
      await expect(page.getByRole('dialog').first()).toBeVisible()
    },
  },
  { nombre: 'ajustes', abrir: (page) => abrirAjustes(page, 'Cuenta') },
  ...(
    [
      ['cambiar la contraseña', 'Cuenta', 'Cambiar contraseña'],
      ['eliminar la cuenta', 'Cuenta', 'Eliminar cuenta'],
      ['ocultar el historial', 'Privacidad', null],
      ['ver mis datos', 'Mis datos', 'Ver mis datos'],
      ['revocar el consentimiento', 'Mis datos', 'Cambiar o revocar'],
      ['borrar conversaciones', 'Mis datos', 'Borrar conversaciones'],
    ] as const
  ).map(
    ([nombre, seccion, boton]): Pantalla => ({
      nombre: `Ajustes, ${nombre}`,
      abrir: async (page) => {
        await abrirAjustes(page, seccion)
        if (boton) await page.getByRole('button', { name: boton, exact: true }).click()
        else await page.getByRole('switch', { name: 'Guardar historial de conversaciones' }).click()
        // El diálogo se abre encima de Ajustes, que también es modal.
        await expect(page.locator('[aria-modal="true"]')).toHaveCount(2, { timeout: 10000 })
      },
    }),
  ),
  {
    nombre: 'modo voz',
    abrir: async (page) => {
      await page.route(
        (url) => url.pathname.endsWith('/greeting'),
        (r) => r.fulfill(respuestaDelSaludo(null)),
      )
      await page.goto(`/session/${datos.activa}/voice`)
      await expect(page.getByRole('button', { name: /^hablar$/i })).toBeVisible({ timeout: 20000 })
    },
  },
  {
    nombre: 'detalle de una conversación',
    abrir: async (page) => {
      await page.goto(`/session/${datos.terminada}/detail`)
      await expect(page.locator('h1').first()).toBeVisible({ timeout: 15000 })
    },
  },
  {
    nombre: 'cierre de una conversación',
    abrir: async (page) => {
      await page.goto(`/session/${datos.terminada}/end`)
      await expect(page.locator('h1').first()).toBeVisible({ timeout: 15000 })
    },
  },
]

/** Lo que se ve mal en este tamaño: una frase por problema. */
async function medir(page: Page): Promise<string[]> {
  const problemas = await page.evaluate((deslizables) => {
    const salida: string[] = []
    const nombre = (el: Element) =>
      (
        el.getAttribute('aria-label') ||
        (el as HTMLInputElement).labels?.[0]?.innerText.trim().slice(0, 30) ||
        el.getAttribute('placeholder') ||
        (el as HTMLElement).innerText?.trim().slice(0, 30) ||
        el.tagName.toLowerCase() +
          (el.className && typeof el.className === 'string' ? `.${el.className.split(' ')[0]}` : '')
      ).replace(/\s+/g, ' ')
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect()
      if (r.width === 0 || r.height === 0) return false
      if (el.closest('[aria-hidden="true"], [inert]')) return false
      return typeof (el as HTMLElement).checkVisibility === 'function'
        ? (el as HTMLElement).checkVisibility({ opacityProperty: true, visibilityProperty: true })
        : true
    }
    const enPantalla = (r: DOMRect) =>
      r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth
    // La parte que se ve de verdad: el rectángulo, recortado por cada contenedor
    // que no deja ver lo que se sale (`overflow` distinto de `visible`), hasta
    // una capa fija, que escapa a los de fuera. Un control que queda más abajo en
    // una lista que se desplaza tiene su rectángulo donde no se ve, encima del pie
    // del diálogo: sin recortar, contaba como si pisara los botones del pie.
    const aLaVista = (el: Element): DOMRect | null => {
      const r = el.getBoundingClientRect()
      let [izq, arr, der, aba] = [r.left, r.top, r.right, r.bottom]
      for (let n: Element = el; n.parentElement; n = n.parentElement) {
        if (getComputedStyle(n).position === 'fixed') break
        const p = n.parentElement
        // El `overflow` de `body` y `html` es el de la ventana, no el de su caja.
        if (p === document.body || p === document.documentElement) break
        const cs = getComputedStyle(p)
        const q = p.getBoundingClientRect()
        if (cs.overflowX !== 'visible') [izq, der] = [Math.max(izq, q.left), Math.min(der, q.right)]
        if (cs.overflowY !== 'visible') [arr, aba] = [Math.max(arr, q.top), Math.min(aba, q.bottom)]
      }
      return der - izq > 0.5 && aba - arr > 0.5 ? new DOMRect(izq, arr, der - izq, aba - arr) : null
    }
    const controles = [
      ...document.querySelectorAll<HTMLElement>(
        'button, a[href], input:not([type="hidden"]), textarea, select, [role="button"], [role="switch"], [role="radio"], [role="tab"], [role="menuitem"]',
      ),
    ].filter((el) => {
      if (!visible(el)) return false
      const r = aLaVista(el)
      return !!r && enPantalla(r)
    })

    // Con una capa modal abierta, lo de detrás no cuenta.
    const capas = [...document.querySelectorAll('[aria-modal="true"]')].filter(
      (d) => visible(d) && enPantalla(d.getBoundingClientRect()),
    )
    const capa = capas[capas.length - 1] ?? null
    const enJuego = capa ? controles.filter((el) => capa.contains(el)) : controles

    // 1. Sin desplazamiento lateral.
    const doc = document.scrollingElement as HTMLElement
    if (doc.scrollWidth > doc.clientWidth + 1)
      salida.push(`la página se desplaza de lado (${doc.scrollWidth} > ${doc.clientWidth})`)
    // `body` también: en las pantallas de la entrada es él quien se desplaza.
    for (const el of [document.body, ...document.querySelectorAll<HTMLElement>('body *')]) {
      const cs = getComputedStyle(el)
      if (cs.overflowX !== 'auto' && cs.overflowX !== 'scroll') continue
      if (el.scrollWidth <= el.clientWidth + 1 || !visible(el)) continue
      if (el.matches(deslizables) || el.closest(deslizables)) continue
      if (!enPantalla(el.getBoundingClientRect())) continue
      salida.push(`«${nombre(el)}» se desplaza de lado (${el.scrollWidth} > ${el.clientWidth})`)
    }

    // 2. El SOS: nada encima, en su centro y en sus esquinas.
    if (!capa) {
      for (const sos of controles.filter((el) =>
        /crisis sos/i.test(el.getAttribute('aria-label') ?? ''),
      )) {
        const r = sos.getBoundingClientRect()
        // El centro y el medio de cada borde, 4 px hacia dentro. No las esquinas: el
        // SOS es una píldora y el navegador respeta el radio al buscar qué hay en un
        // punto, así que una esquina «tapada» sería el fondo de detrás.
        const cx = r.left + r.width / 2
        const cy = r.top + r.height / 2
        const puntos = [
          [cx, cy],
          [r.left + 4, cy],
          [r.right - 4, cy],
          [cx, r.top + 4],
          [cx, r.bottom - 4],
        ]
        for (const [x, y] of puntos) {
          if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue
          const arriba = document.elementFromPoint(x, y)
          if (arriba && !sos.contains(arriba) && arriba !== sos) {
            salida.push(
              `el SOS queda tapado por «${nombre(arriba)}» en (${Math.round(x)}, ${Math.round(y)})`,
            )
            break
          }
        }
      }
    }

    // 3. Nada inalcanzable.
    const desplazables = [
      doc,
      ...[document.body, ...document.querySelectorAll<HTMLElement>('body *')].filter((el) => {
        const cs = getComputedStyle(el)
        return (
          (cs.overflowY === 'auto' || cs.overflowY === 'scroll') &&
          el.scrollHeight > el.clientHeight + 1 &&
          visible(el) &&
          enPantalla(el.getBoundingClientRect())
        )
      }),
    ].filter((c) => !capa || capa.contains(c) || c === doc)
    // El contenedor que de verdad desplaza a un elemento: el más cercano que se
    // desplaza en vertical, o el documento.
    const suDesplazable = (el: Element) => {
      for (let p = el.parentElement; p; p = p.parentElement)
        if (desplazables.includes(p as HTMLElement)) return p
      return doc
    }
    for (const c of desplazables) {
      const antes = c.scrollTop
      c.scrollTop = 0
      const cajaArriba = c === doc ? { top: 0 } : c.getBoundingClientRect()
      for (const el of c.querySelectorAll<HTMLElement>(
        'h1, h2, h3, p, button, a[href], input, textarea, label',
      )) {
        if (!visible(el) || suDesplazable(el) !== c) continue
        if (capa && !capa.contains(el)) continue
        const r = el.getBoundingClientRect()
        if (r.right <= 0 || r.left >= innerWidth) continue
        // El cajón lateral cerrado y lo que va en una capa fija no cuentan.
        if (getComputedStyle(el).position === 'fixed' || el.closest('[style*="position: fixed"]'))
          continue
        if (r.bottom < cajaArriba.top - 1 && r.bottom > -2000) {
          salida.push(`«${nombre(el)}» queda por encima de donde se puede desplazar`)
          break
        }
      }
      c.scrollTop = c.scrollHeight
      const ultimos = [
        ...c.querySelectorAll<HTMLElement>('button, a[href], input, textarea'),
      ].filter((el) => visible(el) && suDesplazable(el) === c && (!capa || capa.contains(el)))
      const ultimo = ultimos[ultimos.length - 1]
      if (ultimo) {
        const r = ultimo.getBoundingClientRect()
        const fondo =
          c === doc ? innerHeight : Math.min(c.getBoundingClientRect().bottom, innerHeight)
        if (r.top > fondo + 1 && getComputedStyle(ultimo).position !== 'fixed')
          salida.push(`«${nombre(ultimo)}» no se alcanza desplazando hasta el fondo`)
      }
      c.scrollTop = antes
    }
    for (const el of enJuego) {
      const r = el.getBoundingClientRect()
      if (r.width <= 2 || r.height <= 2) continue
      if (el.closest(deslizables)) continue
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const cs = getComputedStyle(p)
        // Dentro de algo que se desplaza, quedar fuera de lo de más arriba es
        // estar más abajo en la lista: eso lo mide el desplazamiento, arriba.
        if (['auto', 'scroll'].includes(cs.overflowY) || ['auto', 'scroll'].includes(cs.overflowX))
          break
        if (
          cs.overflowX !== 'hidden' &&
          cs.overflowY !== 'hidden' &&
          cs.overflowX !== 'clip' &&
          cs.overflowY !== 'clip'
        )
          continue
        const q = p.getBoundingClientRect()
        const fuera =
          (cs.overflowX !== 'visible' && (r.left < q.left - 2 || r.right > q.right + 2)) ||
          (cs.overflowY !== 'visible' && (r.top < q.top - 2 || r.bottom > q.bottom + 2))
        if (fuera) {
          salida.push(`«${nombre(el)}» queda medio escondido por «${nombre(p)}»`)
          break
        }
      }
    }

    // 4. Sin texto cortado.
    for (const el of document.querySelectorAll<HTMLElement>('body *')) {
      const conTexto = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim())
      if (!conTexto || !visible(el) || !enPantalla(el.getBoundingClientRect())) continue
      if (capa && !capa.contains(el)) continue
      const cs = getComputedStyle(el)
      // El texto solo para lectores de pantalla (1 × 1 px, recortado) se oculta a
      // la vista a propósito: «Preparando tus datos…», en `Cargando`.
      const r = el.getBoundingClientRect()
      if ((r.width <= 1 && r.height <= 1) || cs.clip === 'rect(0px, 0px, 0px, 0px)') continue
      const cortaAncho =
        (cs.overflowX === 'hidden' || cs.overflowX === 'clip') &&
        el.scrollWidth > el.clientWidth + 1 &&
        cs.textOverflow !== 'ellipsis'
      const cortaAlto =
        (cs.overflowY === 'hidden' || cs.overflowY === 'clip') &&
        el.scrollHeight > el.clientHeight + 1 &&
        cs.webkitLineClamp === 'none' &&
        cs.textOverflow !== 'ellipsis'
      if (cortaAncho || cortaAlto) salida.push(`el texto «${nombre(el)}» se corta`)
    }

    // 2 bis. Dos controles no se pisan. Lo que pasa por debajo de una barra fija
    // al desplazarse no cuenta si, llevado a la vista, la barra ya no lo tapa: el
    // pie del check-in va encima de las preguntas a propósito (P03).
    const apagado = (el: Element) => {
      for (let p: Element | null = el; p; p = p.parentElement) {
        const cs = getComputedStyle(p)
        if (Number(cs.opacity) <= 0.05 || cs.pointerEvents === 'none') return true
      }
      return false
    }
    const suBarra = (el: Element) => {
      for (let p: Element | null = el; p && p !== document.body; p = p.parentElement) {
        const pos = getComputedStyle(p).position
        if (pos === 'sticky' || pos === 'fixed') return p
      }
      return null
    }
    const comparten = (a: DOMRect, b: DOMRect) => {
      const ancho = Math.min(a.right, b.right) - Math.max(a.left, b.left)
      const alto = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
      return ancho > 0 && alto > 0 ? ancho * alto : 0
    }
    const pisables = enJuego.filter((el) => !apagado(el))
    for (let i = 0; i < pisables.length; i++) {
      for (let j = i + 1; j < pisables.length; j++) {
        const [x, y] = [pisables[i], pisables[j]]
        if (x.contains(y) || y.contains(x)) continue
        const [rx, ry] = [aLaVista(x), aLaVista(y)]
        if (!rx || !ry) continue
        const area = comparten(rx, ry)
        if (area < 24) continue
        const [bx, by] = [suBarra(x), suBarra(y)]
        const debajo = bx && !by ? y : by && !bx ? x : null
        const barra = bx && !by ? bx : by && !bx ? by : null
        let detalle = ''
        if (debajo && barra) {
          const guardados: [Element, number, number][] = []
          for (let p: Element | null = debajo.parentElement; p; p = p.parentElement)
            guardados.push([p, p.scrollTop, p.scrollLeft])
          debajo.scrollIntoView({ block: 'nearest', inline: 'nearest' })
          const d = aLaVista(debajo) ?? new DOMRect()
          const b = barra.getBoundingClientRect()
          const sigue = comparten(d, b)
          for (const [p, t, l] of guardados) {
            p.scrollTop = t
            p.scrollLeft = l
          }
          if (sigue < 24) continue
          detalle = `; llevado a la vista, la barra aún le tapa ${Math.round(sigue)} px² (${Math.round(d.top)}–${Math.round(d.bottom)} bajo ${Math.round(b.top)}–${Math.round(b.bottom)})`
        }
        salida.push(`«${nombre(x)}» y «${nombre(y)}» se pisan (${Math.round(area)} px²${detalle})`)
      }
    }

    // 3 bis. Lo que se alcanza con el tabulador no queda bajo una barra fija
    // (WCAG 2.4.11). Se lleva cada control a la vista como lo hace el navegador
    // al enfocarlo, lo más cerca posible (`scrollIntoView`), y se mide cuánto
    // le tapa cada barra pegada (`sticky`) o fija y ancha (la mitad de la
    // pantalla o más; los botones flotantes ya los mide «nada pisa a nada»).
    const barras = [...document.querySelectorAll<HTMLElement>('body *')].filter((el) => {
      const pos = getComputedStyle(el).position
      if (pos !== 'sticky' && pos !== 'fixed') return false
      const r = el.getBoundingClientRect()
      if (!visible(el) || !enPantalla(r)) return false
      return pos === 'sticky' || r.width >= innerWidth / 2
    })
    if (barras.length > 0) {
      const enfocables = [
        ...document.querySelectorAll<HTMLElement>(
          'button:not(:disabled), a[href], input:not([type="hidden"]):not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])',
        ),
      ].filter((el) => visible(el) && !apagado(el) && (!capa || capa.contains(el)))
      for (const el of enfocables) {
        const tapan = barras.filter((b) => !b.contains(el) && !el.contains(b))
        if (tapan.length === 0) continue
        const guardados: [Element, number, number][] = []
        for (let p: Element | null = el.parentElement; p; p = p.parentElement)
          guardados.push([p, p.scrollTop, p.scrollLeft])
        el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        const r = aLaVista(el)
        // Lo que ni así entra en la pantalla está guardado (el cajón cerrado).
        if (r && enPantalla(r)) {
          for (const b of tapan) {
            const q = b.getBoundingClientRect()
            const tapado = comparten(r, q)
            // Un control que cabe junto a la barra no debe quedar tapado; uno más
            // alto que el sitio que deja (la conversación entera, en el móvil
            // girado) solo falla si queda tapado del todo, como pide 2.4.11.
            const cabe = r.height <= innerHeight - q.height
            const aLaVista =
              Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)) *
              Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0))
            if (cabe ? tapado >= 24 : tapado >= aLaVista - 1) {
              salida.push(
                `al llegar con el tabulador, «${nombre(el)}» queda bajo «${nombre(b)}» (${Math.round(tapado)} px²)`,
              )
              break
            }
          }
        }
        for (const [p, t, l] of guardados) {
          p.scrollTop = t
          p.scrollLeft = l
        }
      }
    }

    // 5. Zonas táctiles de 24 × 24 como mínimo.
    const recorte = (v: string) => (v === 'auto' || v === '' ? 0 : parseFloat(v) || 0)
    for (const el of enJuego) {
      // Un enlace dentro de una frase queda fuera (WCAG 2.5.8, excepción en línea).
      if (el.tagName === 'A' && getComputedStyle(el).display === 'inline') continue
      const r = el.getBoundingClientRect()
      const capaPrevia = getComputedStyle(el, '::before')
      const conCapa = capaPrevia.content !== 'none' && capaPrevia.position === 'absolute'
      const alto = r.height - (conCapa ? recorte(capaPrevia.top) + recorte(capaPrevia.bottom) : 0)
      const ancho = r.width - (conCapa ? recorte(capaPrevia.left) + recorte(capaPrevia.right) : 0)
      if (alto >= 23.5 && ancho >= 23.5) continue
      // La excepción de espacio de WCAG 2.5.8: un control más pequeño vale si el
      // círculo de 24 px centrado en él no toca ningún otro control (un campo de
      // texto de 21 px de alto entre su etiqueta y la siguiente, por ejemplo).
      const cx = r.left + r.width / 2
      const cy = r.top + r.height / 2
      const toca = enJuego.some((otro) => {
        if (otro === el || otro.contains(el) || el.contains(otro)) return false
        const q = otro.getBoundingClientRect()
        const dx = Math.max(q.left - cx, 0, cx - q.right)
        const dy = Math.max(q.top - cy, 0, cy - q.bottom)
        return dx * dx + dy * dy < 12 * 12
      })
      if (toca) salida.push(`«${nombre(el)}» mide ${Math.round(ancho)} × ${Math.round(alto)} px`)
    }
    return salida
  }, DESLIZABLES)

  return problemas
}

async function recorrer(
  context: BrowserContext,
  page: Page,
  pantalla: Pantalla,
  modo: Modo,
): Promise<string[]> {
  // Los scripts de inicio valen para los documentos que se abran después: la
  // página de la prueba aún no ha navegado.
  if (!pantalla.sinSesion) {
    await context.addInitScript(
      ([t, u]) => {
        localStorage.setItem('mabel_token', t)
        localStorage.setItem('mabel_user', u)
      },
      [datos.token, datos.usuario],
    )
  }
  if (CON_MUESCA.includes(modo)) {
    await context.addInitScript((css) => {
      const poner = () => {
        const estilo = document.createElement('style')
        estilo.textContent = css
        document.head.appendChild(estilo)
      }
      if (document.head) poner()
      else document.addEventListener('DOMContentLoaded', poner)
    }, ESTILO_DE_MUESCA)
  }
  if (INSTALADA.includes(modo)) await context.addInitScript(emularInstalada)

  await page.setViewportSize({ width: 390, height: 844 })
  await pantalla.abrir(page)
  if (INSTALADA.includes(modo)) {
    const instalada = await page.evaluate(() => ({
      consulta: matchMedia('(display-mode: standalone)').matches,
      hoja: [...document.styleSheets].some((h) => {
        try {
          return [...h.cssRules].some(
            (r) => r.cssText.includes('pwa-notch-band') && r.cssText.includes('min-width: 0px'),
          )
        } catch {
          return false
        }
      }),
    }))
    expect(instalada, 'la emulación de la aplicación instalada no surtió efecto').toEqual({
      consulta: true,
      hoja: true,
    })
  }
  const problemas: string[] = []
  for (const [nombre, ancho, alto] of TAMANOS) {
    await page.setViewportSize({ width: ancho, height: alto })
    await page.waitForTimeout(250)
    for (const p of await medir(page)) problemas.push(`${nombre} (${ancho}×${alto}): ${p}`)
    if (CAPTURAS && modo === 'normal' && [390, 768, 1440].includes(ancho)) {
      // «Ajustes, ver mis datos» → `matriz-ajustes-ver-mis-datos-390.png`.
      const archivo = pantalla.nombre
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
      await page.screenshot({ path: `${CAPTURAS}/matriz-${archivo}-${ancho}.png` })
    }
  }
  return problemas
}

// Sin `serial`: que una pantalla falle no deja de medir las demás.
test.describe.configure({ timeout: 3 * 60_000 })

for (const pantalla of PANTALLAS) {
  for (const modo of MODOS) {
    test(`${pantalla.nombre} · ${modo}: 17 tamaños sin desbordes, solapes, recortes ni zonas pequeñas`, async ({
      context,
      page,
    }) => {
      const problemas = await recorrer(context, page, pantalla, modo)
      // Una lista por pantalla y modo: dice de una vez todo lo que se ve mal.
      expect(problemas, `\n${problemas.join('\n')}\n`).toEqual([])
    })
  }
}
