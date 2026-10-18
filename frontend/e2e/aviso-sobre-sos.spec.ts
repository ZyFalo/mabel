import { test, expect, type Page } from './fixtures'
import { entrarComoEstudiante, crearSesion, respuestaDelSaludo } from './apoyo'

const CORREO = process.env.E2E_EMAIL ?? 'estudiante@est.umb.edu.co'
const CLAVE = process.env.E2E_PASSWORD ?? 'Estudiante2026'

/**
 * Un aviso no tapa el botón SOS en el chat del móvil (DEF-01, 2026-10-17).
 *
 * Los avisos arrancaban a 64 px del borde y la cabecera de la conversación,
 * en el móvil, medía 105: el aviso rojo de un turno fallido se pintaba encima
 * del SOS durante cuatro segundos, justo cuando el estudiante más podía
 * necesitarlo. Medido por la revisión D1: 1 177 px² a 390 y a 320 px. Ninguna
 * de las e2e de apilamiento lo cubría, porque miden controles contra
 * controles y no un aviso contra el SOS.
 *
 * El aviso se provoca con el botón de la voz del compositor y un guardado que
 * falla: es el camino más corto hasta un aviso de error en el chat, y no
 * depende de cómo se presente un turno fallido (eso es P01).
 */

const SOS = 'Abrir línea de crisis SOS'
const AVISO = 'No pudimos cambiar la voz. Revisa tu conexión.'

async function abrirChatConAviso(page: Page) {
  const { token } = await entrarComoEstudiante(page, CORREO, CLAVE)
  const sesionId = await crearSesion(page, token)
  await page.route(
    (url) => url.pathname.startsWith('/api/v1/') && url.pathname.endsWith('/greeting'),
    (r) => r.fulfill(respuestaDelSaludo(null)),
  )
  // La voz encendida, para que el compositor ofrezca su botón…
  await page.route('**/api/v1/preferences/me', async (r) => {
    const respuesta = await r.fetch()
    const preferencias = await respuesta.json()
    preferencias.accessibility = { ...(preferencias.accessibility ?? {}), voice_enabled: true }
    await r.fulfill({ response: respuesta, json: preferencias })
  })
  // …y que su guardado falle.
  await page.route('**/api/v1/preferences', (r) =>
    r.request().method() === 'PUT' ? r.fulfill({ status: 500, body: '{}' }) : r.continue(),
  )
  await page.goto(`/session/${sesionId}/chat`)
  await expect(page.getByRole('button', { name: SOS })).toBeVisible()
  await page.getByRole('button', { name: /^(Activar|Silenciar) voz de Mabel$/ }).click()
  await expect(page.getByText(AVISO)).toBeVisible()
}

for (const tamano of [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
]) {
  test(`un aviso no tapa el SOS en el chat del móvil · ${tamano.width} × ${tamano.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(tamano)
    await abrirChatConAviso(page)

    const caja = async (texto: string) => {
      const r = await page
        .getByText(texto)
        .evaluate((el) => (el.parentElement as HTMLElement).getBoundingClientRect().toJSON())
      return r as { left: number; right: number; top: number; bottom: number }
    }
    const aviso = await caja(AVISO)
    const sos = (await page.getByRole('button', { name: SOS }).boundingBox())!
    const ancho = Math.min(aviso.right, sos.x + sos.width) - Math.max(aviso.left, sos.x)
    const alto = Math.min(aviso.bottom, sos.y + sos.height) - Math.max(aviso.top, sos.y)
    const solape = ancho > 0 && alto > 0 ? Math.round(ancho * alto) : 0
    expect(solape, `el aviso tapa ${solape} px² del botón SOS`).toBe(0)

    // Y lo que hay pintado en el centro del SOS y en el medio de cada borde, 4 px
    // hacia dentro, es el SOS: que no lo tape nada, ni el aviso ni otra capa. En
    // las esquinas no: el SOS es una píldora, y el navegador respeta el radio al
    // buscar qué hay en un punto, así que en una esquina está lo de detrás.
    const [cx, cy] = [sos.x + sos.width / 2, sos.y + sos.height / 2]
    const puntos = [
      [cx, cy],
      [sos.x + 4, cy],
      [sos.x + sos.width - 4, cy],
      [cx, sos.y + 4],
      [cx, sos.y + sos.height - 4],
    ]
    for (const [x, y] of puntos) {
      const encima = await page.evaluate(
        ([px, py]) =>
          document.elementFromPoint(px, py)?.closest('button')?.getAttribute('aria-label'),
        [x, y],
      )
      expect(encima, `en (${Math.round(x)}, ${Math.round(y)}) no está el SOS`).toBe(SOS)
    }
  })
}
