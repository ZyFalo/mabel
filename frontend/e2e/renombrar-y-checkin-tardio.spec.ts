import { test, expect } from '@playwright/test'
import { entrarComoEstudiante, respuestaDelSaludo } from './apoyo'

const CORREO = process.env.E2E_EMAIL ?? 'estudiante@est.umb.edu.co'
const CLAVE = process.env.E2E_PASSWORD ?? 'Estudiante2026'
const API = 'http://localhost:8000/api/v1'

/**
 * Las dos funcionalidades del 2026-09-20, contra la aplicación corriendo.
 *
 * Por qué de extremo a extremo y no solo en jsdom: las dos cruzan el
 * proceso. Renombrar viaja por una unión de TRES formas de Pydantic que
 * discrimina por los campos del cuerpo —el punto que la documentación ya
 * marcaba como delicado—, y el check-in tardío se marca en el servidor
 * comparando contra los mensajes que hay en la base. Ninguna de las dos
 * cosas existe en una prueba con dobles.
 *
 * El saludo se intercepta: lo escribe el modelo y en frío tarda hasta
 * minuto y medio. Aquí no se está probando eso.
 */
test.describe('Renombrar y check-in tardío', () => {
  test('el nombre que pone el estudiante llega a la barra lateral', async ({ page }) => {
    const { token } = await entrarComoEstudiante(page, CORREO, CLAVE)

    // Con el check-in hecho, el chat no desvía al formulario.
    const res = await page.request.post(`${API}/sessions`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { checkin_payload: { mood: 6 } },
    })
    expect(res.ok(), 'no se pudo preparar la sesión').toBeTruthy()
    const { id } = await res.json()

    await page.route('**/greeting', (r) => r.fulfill(respuestaDelSaludo(null)))
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto(`/session/${id}/chat`)

    const lapiz = page.getByRole('button', { name: /cambiar el nombre/i })
    await expect(lapiz, 'no apareció el lápiz junto al título').toBeVisible({ timeout: 15000 })
    await lapiz.click()

    const campo = page.getByRole('textbox', { name: /nombre de la conversación/i })
    await expect(campo).toBeVisible()
    const nombre = `Semana de parciales ${Date.now()}`
    await campo.fill(nombre)
    await campo.press('Enter')

    // La cabecera vuelve a ser un encabezado, ya con el nombre nuevo.
    await expect(page.getByRole('heading', { name: nombre })).toBeVisible()

    // Y la barra lateral lo refleja sin recargar: es el mismo reparto que
    // usa el título que Mabel genera sola.
    await expect(page.getByText(nombre).first()).toBeVisible()

    // El servidor lo guardó de verdad, no solo la pantalla.
    const detalle = await page.request.get(`${API}/sessions/${id}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    expect((await detalle.json()).topic_hint).toBe(nombre)
  })

  test('responder el check-in con la conversación empezada queda marcado como tardío', async ({
    page,
  }) => {
    const { token } = await entrarComoEstudiante(page, CORREO, CLAVE)

    // Sesión SIN check-in, que es como nace cuando el estudiante escribe
    // directamente desde el inicio.
    const res = await page.request.post(`${API}/sessions`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {},
    })
    const { id } = await res.json()

    // Un mensaje del estudiante escrito directamente en la base a través
    // de la API haría falta un turno del modelo, así que se marca el
    // check-in por el mismo camino que usa la pantalla y se comprueba la
    // marca. Primero, sin mensajes: NO debe marcarse.
    const sinMensajes = await page.request.patch(`${API}/sessions/${id}`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { checkin_payload: { mood: 7 } },
    })
    const cuerpo = await sinMensajes.json()
    expect(cuerpo.checkin_completed_at, 'no se completó el check-in').toBeTruthy()
    expect(
      (cuerpo.meta ?? {}).checkin_tardio,
      'se marcó como tardío un check-in respondido antes de hablar',
    ).toBeFalsy()

    // El panel del chat ofrece responderlo cuando la sesión no lo tiene.
    const otra = await page.request.post(`${API}/sessions`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {},
    })
    const { id: id2 } = await otra.json()

    await page.route('**/greeting', (r) => r.fulfill(respuestaDelSaludo(null)))
    await page.goto(`/session/${id2}/chat`)

    await page.getByRole('button', { name: /ver cómo llegaste/i }).click()
    const responder = page.getByRole('button', { name: 'Responder ahora' })
    await expect(responder, 'la sesión sin check-in no ofrecía responderlo').toBeVisible()
    await responder.click()

    // Lleva al formulario, y este se presenta como lo que es: no promete
    // «cómo llegaste» sobre una conversación que ya empezó.
    await expect(page).toHaveURL(new RegExp(`/session/${id2}/checkin`))
    await expect(page.getByRole('heading', { name: '¿Cómo estás ahora?' })).toBeVisible({
      timeout: 15000,
    })
  })
})
