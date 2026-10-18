import { test, expect } from '@playwright/test'
import { crearSesion, entrarComoEstudiante, respuestaDelSaludo } from './apoyo'

/**
 * Cuando un turno se queda sin respuesta, el aviso vive dentro de la
 * conversación, con «Reintentar» (P01 del lote de D1).
 *
 * Antes era un aviso rojo arriba, donde está el SOS, que se iba solo. Se mide en
 * el chat del móvil, que es donde el aviso flotante tapaba el SOS (DEF-01): el
 * aviso va en el hilo, debajo del mensaje, y el SOS se puede pulsar. El primer
 * envío se simula como el cierre con error del servidor; «Reintentar» va al
 * servidor de verdad y dice que es un reintento.
 */

const CORREO = process.env.E2E_EMAIL ?? 'estudiante@est.umb.edu.co'
const CLAVE = process.env.E2E_PASSWORD ?? 'Estudiante2026'
const MENSAJE = 'Hoy no me concentro en nada y me siento muy cansada.'
const AVISO =
  'Mabel no llegó a responderte esta vez. Vuelve a escribirle cuando quieras. Si necesitas ayuda ahora mismo, pulsa el botón SOS.'

test.describe.configure({ timeout: 90000 })

for (const [ancho, alto] of [
  [390, 844],
  [320, 568],
] as const) {
  test(`a ${ancho}px el aviso va en el hilo, el SOS se puede pulsar y «Reintentar» no duplica el mensaje`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: ancho, height: alto })
    const { token } = await entrarComoEstudiante(page, CORREO, CLAVE)
    const id = await crearSesion(page, token)
    await page.route(
      (url) => url.pathname.endsWith('/greeting'),
      (r) => r.fulfill(respuestaDelSaludo(null)),
    )

    // El primer envío se queda sin respuesta, como lo cierra el servidor.
    const cuerpos: Array<Record<string, unknown>> = []
    let envios = 0
    await page.route(
      (url) => url.pathname === `/api/v1/sessions/${id}/messages`,
      async (r) => {
        if (r.request().method() !== 'POST') return r.continue()
        cuerpos.push(JSON.parse(r.request().postData() ?? '{}'))
        envios += 1
        if (envios === 1) {
          return r.fulfill({
            status: 200,
            contentType: 'text/event-stream',
            body: `data: ${JSON.stringify({ error: AVISO })}\n\n`,
          })
        }
        return r.continue()
      },
    )

    await page.goto(`/session/${id}/chat`)
    const cuadro = page.getByRole('textbox', { name: 'Mensaje para Mabel' })
    await expect(cuadro).toBeEnabled({ timeout: 20000 })
    await cuadro.fill(MENSAJE)
    await page.getByRole('button', { name: 'Enviar mensaje' }).click()

    const aviso = page.getByRole('alert').filter({ hasText: 'pulsa el botón SOS' })
    await expect(aviso).toBeVisible({ timeout: 15000 })
    expect(
      await aviso.evaluate((el) => !!el.closest('.chat-thread')),
      'el aviso no está en el hilo',
    ).toBe(true)
    // El SOS de la cabecera se puede pulsar: nada lo tapa.
    const sos = page.getByRole('button', { name: /crisis sos/i }).first()
    const caja = await sos.boundingBox()
    expect(caja).not.toBeNull()
    const encima = await page.evaluate(
      ({ x, y }) =>
        (document.elementFromPoint(x, y) as HTMLElement | null)
          ?.closest('button')
          ?.getAttribute('aria-label') ?? '',
      { x: caja!.x + caja!.width / 2, y: caja!.y + caja!.height / 2 },
    )
    expect(encima, `sobre el SOS manda «${encima}»`).toMatch(/crisis sos/i)

    await page.getByRole('button', { name: 'Reintentar' }).click()
    await expect(page.locator('.chat-thread')).toContainText('Respuesta de prueba', {
      timeout: 20000,
    })
    expect(cuerpos).toHaveLength(2)
    expect(cuerpos[1]).toMatchObject({ content: MENSAJE, reintento: true })
    expect(cuerpos[0].reintento, 'el primer envío no es un reintento').toBeUndefined()
    // Una sola burbuja del estudiante con el mensaje: el reintento no la repite.
    await expect(page.locator('.chat-thread').getByText(MENSAJE, { exact: true })).toHaveCount(1)
    await expect(page.getByRole('button', { name: 'Reintentar' })).toHaveCount(0)
  })
}
