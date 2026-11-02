import { test, expect, type Page, type Vigilancia } from './fixtures'
import { crearSesion, entrarComoEstudiante } from './apoyo'
import { entrarComoPersonal, esperarQuietud } from './apoyo-panel'

/**
 * La aplicación servida como en producción cumple su propia política de contenido
 * (SEG-08b, D9 de `sesion-y-cabeceras`).
 *
 * Solo corre en el proyecto `build` (el `chromium` la ignora en la configuración): el
 * servidor de Vite no pone ninguna cabecera, así que ahí no hay nada que medir. Se prepara con
 * `E2E_BUILD=1` y el build en `backend/static` (`docs/TESTING_STRATEGY.md` §4.6).
 *
 * Qué mide, y por qué con un navegador. La política es `script-src 'self'` sin
 * `blob:` ni scripts en línea, estilos propios y de Google con `'unsafe-inline'`,
 * fuentes de Google también en `connect-src` (las descarga el service worker) y
 * poco más. Lo peligroso de ponerla es lo que se rompe SIN que ninguna prueba
 * funcional se entere: una fuente que no carga, el medidor de voz cayendo a su plan
 * B, un `<style>` de un diálogo que no se aplica. El navegador lo cuenta con un
 * `securitypolicyviolation` por cada bloqueo, y `fixtures.ts` hace que TODA prueba
 * lo vigile y falle si hay uno. Esta prueba recorre lo que tiene riesgo —chat,
 * voz, SOS, Ajustes, el panel con los diálogos que llevan `<style>`— y prueba
 * que el detector detecta, que sin eso un «cero violaciones» no vale nada.
 *
 * Con los service workers permitidos: es justo lo que se mide aquí.
 */
test.use({
  serviceWorkers: 'allow',
  // Micrófono de pruebas del propio Chromium, para el modo voz: sin él `getUserMedia` falla y el
  // medidor ni arranca. (`launchOptions` no puede ir dentro de un `describe`.)
  permissions: ['microphone'],
  launchOptions: {
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  },
})

const CORREO = process.env.E2E_EMAIL ?? 'estudiante@est.umb.edu.co'
const CLAVE = process.env.E2E_PASSWORD ?? 'Estudiante2026'

/**
 * Da por vista la violación que la prueba provocó a propósito y la borra del vigilante.
 *
 * Espera también al aviso de la consola: llega por otro camino, un poco después, y si se
 * `limpiar()` antes de que llegue, aparecería al terminar la prueba y la haría fallar.
 */
async function darPorVista(vigilancia: Vigilancia) {
  await expect
    .poll(() => vigilancia.violaciones.length, 'el detector no vio la violación')
    .toBeGreaterThan(0)
  await expect
    .poll(() => vigilancia.consola.size, 'la consola no avisó de la violación')
    .toBeGreaterThan(0)
  vigilancia.limpiar()
}

/** Pide un archivo del origen con el navegador del contexto y devuelve sus cabeceras. */
async function cabecerasDe(page: Page, ruta: string) {
  const respuesta = await page.request.get(ruta)
  expect(respuesta.ok(), `${ruta} dio ${respuesta.status()}`).toBe(true)
  return respuesta.headers()
}

test.describe('Las cabeceras llegan', () => {
  for (const ruta of ['/', '/api/v1/health', '/sw.js', '/rms-meter-worklet.js']) {
    test(`${ruta} lleva las cabeceras de seguridad`, async ({ page }) => {
      const h = await cabecerasDe(page, ruta)

      expect(h['x-content-type-options']).toBe('nosniff')
      expect(h['referrer-policy']).toBe('same-origin')
      expect(h['x-frame-options']).toBe('DENY')
      expect(h['content-security-policy']).toContain("script-src 'self';")
      expect(h['content-security-policy']).toContain("frame-ancestors 'none'")
      // HSTS solo existe con CANONICAL_HOST en el servidor: en local no, y en producción sin
      // `includeSubDomains` ni `preload`. Aquí solo se vigila su forma, si está.
      const hsts = h['strict-transport-security']
      if (hsts) expect(hsts).toMatch(/^max-age=\d+$/)
    })
  }

  test('el procesador del medidor de voz se sirve como JavaScript', async ({ page }) => {
    // Con `nosniff`, un tipo que no sea de JavaScript lo rechazaría `addModule`.
    const h = await cabecerasDe(page, '/rms-meter-worklet.js')
    expect(h['content-type']).toMatch(/javascript/)
  })
})

test.describe('El detector detecta', () => {
  test('un script en línea es una violación', async ({ page, vigilanteDeLaPolitica }) => {
    await page.goto('/login')
    await page.evaluate(() => {
      const s = document.createElement('script')
      s.textContent = 'window.__no_deberia = 1'
      document.head.append(s)
    })

    await expect
      .poll(() => vigilanteDeLaPolitica.violaciones.map((v) => v.directiva))
      .toContain('script-src-elem')
    expect(
      await page.evaluate(() => (window as unknown as Record<string, unknown>).__no_deberia),
    ).toBeUndefined()
    await darPorVista(vigilanteDeLaPolitica)
  })

  // Chromium bloquea este `addModule` y NO lo informa: ni `securitypolicyviolation` en el documento (la
  // violación ocurre en el ámbito del worklet) ni aviso en la consola, medido el 2026-10-17. Por eso el
  // detector no puede vigilar el medidor de voz, y por eso el modo voz (más abajo) mira la llamada a
  // `addModule` en lugar de esperar una violación: el `catch` del hook se traga el fallo y degrada a un
  // analizador sin que se vea nada.
  test('un worklet desde blob: falla bajo la política, sin avisar a nadie', async ({ page }) => {
    await page.goto('/login')
    const error = await page.evaluate(async () => {
      const url = URL.createObjectURL(
        new Blob(['registerProcessor("x", class {})'], { type: 'text/javascript' }),
      )
      try {
        await new AudioContext().audioWorklet.addModule(url)
        return null
      } catch (e) {
        return String(e)
      }
    })

    expect(error, 'addModule con blob: debía fallar bajo script-src sin blob:').toMatch(
      /AbortError/,
    )
  })

  test('una imagen de otro origen es una violación', async ({ page, vigilanteDeLaPolitica }) => {
    await page.goto('/login')
    await page.evaluate(() => {
      const img = new Image()
      img.src = 'https://ejemplo.invalid/pixel.png'
      document.body.append(img)
    })

    await expect
      .poll(() => vigilanteDeLaPolitica.violaciones.map((v) => v.directiva))
      .toContain('img-src')
    await darPorVista(vigilanteDeLaPolitica)
  })
})

test.describe('El estudiante', () => {
  test('recorre la aplicación sin violar la política', async ({ page, vigilanteDeLaPolitica }) => {
    const { token } = await entrarComoEstudiante(page, CORREO, CLAVE)
    const id = await crearSesion(page, token)
    await page.setViewportSize({ width: 1280, height: 900 })

    await page.goto('/home')
    await expect(page.getByRole('button', { name: /crisis sos/i }).first()).toBeVisible({
      timeout: 15000,
    })
    await page.waitForLoadState('networkidle')

    // El panel SOS.
    await page
      .getByRole('button', { name: /crisis sos/i })
      .first()
      .click()
    await expect(page.getByRole('button', { name: /continuar con mabel/i })).toBeVisible()
    await page.keyboard.press('Escape')

    // Ajustes.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page.keyboard.press('Control+Comma')
    await expect(page.getByText('Mis datos', { exact: true }).first()).toBeVisible({
      timeout: 10000,
    })
    await page.keyboard.press('Escape')

    // El chat y el modo voz, con su avatar y sus fuentes.
    await page.goto(`/session/${id}/chat`)
    await page.waitForLoadState('networkidle')
    await page.goto(`/session/${id}/voice`)
    await page.waitForLoadState('networkidle')

    expect(vigilanteDeLaPolitica.violaciones, 'el estudiante violó la política').toEqual([])
  })

  test('las fuentes de Google se piden y no se bloquean', async ({ page }) => {
    const pedidas: string[] = []
    page.on('request', (r) => {
      if (/fonts\.(googleapis|gstatic)\.com/.test(r.url())) pedidas.push(r.url())
    })
    await page.goto('/login')
    await page.waitForLoadState('networkidle')

    // Sin red a Google (el CI, un avión) la petición falla igual, pero se intenta: lo que no puede
    // pasar es que la política la corte antes de salir, y eso lo cuenta el vigilante.
    expect(
      pedidas.length,
      'la hoja de estilos de Google Fonts ni se intentó pedir',
    ).toBeGreaterThan(0)
  })

  test('el medidor de voz carga su procesador del propio origen', async ({ page }) => {
    await page.goto('/login')
    const resultado = await page.evaluate(async () => {
      try {
        const contexto = new AudioContext()
        await contexto.audioWorklet.addModule('/rms-meter-worklet.js')
        // Si el nodo se crea, el procesador quedó registrado con el nombre que usa el hook.
        new AudioWorkletNode(contexto, 'rms-meter')
        await contexto.close()
        return 'ok'
      } catch (e) {
        return String(e)
      }
    })

    expect(resultado).toBe('ok')
  })
})

test.describe('El modo voz', () => {
  test.describe.configure({ mode: 'serial', timeout: 90000 })

  const API = 'http://localhost:8000/api/v1'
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

  // El medidor es lo que se rompería en silencio con `script-src` sin `blob:`: el hook crea el
  // procesador, `addModule` falla, el `catch` lo traga y el medidor cae a un analizador. Aquí se
  // mira la llamada real del hook, con Mabel hablando, y se exige que el navegador la acepte.
  test('al hablar Mabel, el medidor carga su procesador del propio origen y el navegador lo acepta', async ({
    page,
  }) => {
    await page.request.put(`${API}/preferences`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        accessibility: {
          ...original,
          voice_enabled: true,
          voice_mode_enabled: true,
          subtitles: true,
        },
      },
    })
    const { token: acceso } = await entrarComoEstudiante(page, CORREO, CLAVE)
    await page.addInitScript(() => {
      localStorage.removeItem('mabel_voice_muted')
      localStorage.setItem('mabel_barge_in', 'true')
      const w = window as unknown as Record<string, unknown>
      // Lo que el hook le pide a `audioWorklet.addModule`, y cómo acabó.
      const cargas: { url: string; ok: boolean | null; error?: string }[] = []
      w.__cargasDelWorklet = cargas
      const original = AudioWorklet.prototype.addModule
      AudioWorklet.prototype.addModule = function (url: string | URL, opciones?: WorkletOptions) {
        const carga: { url: string; ok: boolean | null; error?: string } = {
          url: String(url),
          ok: null,
        }
        cargas.push(carga)
        return original.call(this, url, opciones).then(
          (r) => {
            carga.ok = true
            return r
          },
          (e) => {
            carga.ok = false
            carga.error = String(e)
            throw e
          },
        )
      }
      // Mabel «habla» durante cuatro segundos: el tiempo que el detector de voz necesita encendido.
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
            setTimeout(() => u.onstart?.call(u, {} as SpeechSynthesisEvent), 20)
            setTimeout(() => u.onend?.call(u, {} as SpeechSynthesisEvent), 4000)
          },
        },
      })
      let arranques = 0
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
          arranques += 1
          const dice = arranques === 1
          setTimeout(() => {
            this.onstart?.()
            if (dice) {
              setTimeout(() => {
                const r = Object.assign([{ transcript: 'hola mabel', confidence: 0.9 }], {
                  isFinal: true,
                })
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
    })
    await page.route(
      (url) => url.pathname.startsWith('/api/v1/') && url.pathname.endsWith('/greeting'),
      (r) => r.fulfill({ json: { greeting: null } }),
    )
    await page.route('**/api/v1/sessions/*/messages', (r) => {
      if (r.request().method() !== 'POST') return r.fallback()
      return r.fulfill({
        status: 200,
        headers: { 'content-type': 'text/event-stream' },
        body:
          `data: ${JSON.stringify({ token: 'Te escucho con calma y sin prisa hoy' })}\n\n` +
          `data: ${JSON.stringify({ done: true, message_id: null })}\n\n`,
      })
    })

    const id = await crearSesion(page, acceso)
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto(`/session/${id}/voice`)
    const hablar = page.getByRole('button', { name: /^hablar$/i })
    await expect(hablar).toBeVisible({ timeout: 15000 })
    await hablar.click()

    await expect
      .poll(
        () =>
          page.evaluate(
            () => (window as unknown as Record<string, unknown[]>).__cargasDelWorklet.length,
          ),
        { message: 'el medidor de voz nunca pidió su procesador', timeout: 20000 },
      )
      .toBeGreaterThan(0)
    await expect
      .poll(
        () =>
          page.evaluate(
            () =>
              (window as unknown as Record<string, { ok: boolean | null }[]>).__cargasDelWorklet[0]
                .ok,
          ),
        { message: 'el navegador no terminó de cargar el procesador', timeout: 10000 },
      )
      .not.toBeNull()

    const cargas = await page.evaluate(
      () => (window as unknown as Record<string, unknown[]>).__cargasDelWorklet,
    )
    expect(cargas).toEqual([{ url: '/rms-meter-worklet.js', ok: true }])
  })
})

test.describe('El service worker', () => {
  test('se activa bajo la política y puede pedir las fuentes de Google', async ({
    page,
    context,
  }) => {
    await page.goto('/login')
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
    await expect.poll(() => context.serviceWorkers().length).toBeGreaterThan(0)
    const worker = context.serviceWorkers()[0]

    // Dentro del service worker, un `fetch` a cada origen. Lo que se mira no es si hay red (puede
    // no haberla) sino si la política lo corta: eso dispara `securitypolicyviolation` en el worker.
    const veredicto = (url: string) =>
      worker.evaluate(
        (destino) =>
          new Promise<string>((resolver) => {
            self.addEventListener(
              'securitypolicyviolation',
              (e) => resolver(`violación: ${e.effectiveDirective}`),
              {
                once: true,
              },
            )
            fetch(destino, { mode: 'no-cors' }).then(
              () => resolver('sin violación'),
              () => setTimeout(() => resolver('sin violación'), 800),
            )
          }),
        url,
      )

    expect(await veredicto('https://fonts.googleapis.com/css2?family=Nunito')).toBe('sin violación')
    expect(await veredicto('https://fonts.gstatic.com/s/nunito/v1/x.woff2')).toBe('sin violación')
    // La contraprueba: el mismo mecanismo ve el bloqueo de un origen que la política no admite.
    expect(await veredicto('https://ejemplo.invalid/')).toBe('violación: connect-src')
  })
})

test.describe('El panel de administración', () => {
  test.beforeEach(async ({ page }) => {
    await entrarComoPersonal(page, 'admin')
    await page.setViewportSize({ width: 1280, height: 900 })
  })

  test('sus pantallas no violan la política', async ({ page, vigilanteDeLaPolitica }) => {
    for (const ruta of [
      '/admin',
      '/admin/users',
      '/admin/reports',
      '/admin/safety-events',
      '/admin/metrics',
      '/admin/config',
      '/admin/logs',
    ]) {
      await page.goto(ruta)
      await esperarQuietud(page)
    }

    expect(vigilanteDeLaPolitica.violaciones).toEqual([])
  })

  // Cuatro diálogos llevan un `<style>` en línea con un `@keyframes spin`
  // (`BulkActionModal`, `ChangeRoleModal`, `DisableUserModal`, `EnableUserModal`):
  // por eso `style-src` admite `'unsafe-inline'`. Quitarlo sin mover el `@keyframes`
  // a `index.css` rompería el giro del indicador, sin que ninguna otra prueba lo viera.
  test('los diálogos que llevan <style> se abren sin violar la política', async ({
    page,
    vigilanteDeLaPolitica,
  }) => {
    await page.goto('/admin/users')
    await esperarQuietud(page)

    // La ficha: deshabilitar y cambiar de rol.
    await page
      .getByRole('button', { name: /abrir la ficha/ })
      .first()
      .click()
    const ficha = page.getByRole('dialog', { name: /Detalle de usuario/ })
    await expect(ficha).toBeVisible()
    // Las acciones viven en «Acciones sobre la cuenta» desde el 2026-10-17 (P10).
    const acciones = ficha.getByRole('button', { name: 'Acciones sobre la cuenta' })
    for (const accion of ['Deshabilitar cuenta', /revisión clínica/]) {
      await acciones.click()
      await ficha.getByRole('button', { name: accion }).click()
      await expect(page.getByRole('dialog')).toHaveCount(2)
      await page.keyboard.press('Escape')
      await expect(page.getByRole('dialog')).toHaveCount(1)
    }
    await page.keyboard.press('Escape')

    // La acción masiva.
    await page.locator('tbody input[type=checkbox]:not([disabled])').first().check()
    await page.getByRole('button', { name: 'Acciones' }).click()
    await page.getByRole('button', { name: /Deshabilitar seleccionados/ }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await esperarQuietud(page)

    expect(vigilanteDeLaPolitica.violaciones).toEqual([])
  })

  test('reactivar una cuenta (el diálogo de habilitar) no viola la política', async ({
    page,
    vigilanteDeLaPolitica,
  }) => {
    // La ficha real, pero desactivada: se le pone `disabled_at` en el camino.
    await page.route(/\/api\/v1\/admin\/users\/[0-9a-f-]{36}$/, async (ruta) => {
      const real = await ruta.fetch()
      await ruta.fulfill({
        response: real,
        json: { ...(await real.json()), disabled_at: '2026-09-01T10:00:00Z' },
      })
    })
    await page.goto('/admin/users')
    await page
      .getByRole('button', { name: /abrir la ficha/ })
      .first()
      .click()
    const ficha = page.getByRole('dialog', { name: /Detalle de usuario/ })
    await expect(ficha).toBeVisible()

    await ficha.getByRole('button', { name: 'Acciones sobre la cuenta' }).click()
    await ficha.getByRole('button', { name: 'Reactivar cuenta' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(2)
    await esperarQuietud(page)

    expect(vigilanteDeLaPolitica.violaciones).toEqual([])
  })
})
