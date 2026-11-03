import { test, expect, type Page } from './fixtures'

/**
 * La valoración de una conversación, de punta a punta (A-3 de `capas-y-transacciones`).
 *
 * Qué mide que las pruebas del servidor no pueden: que los corazones de la
 * cabecera del chat y los del detalle de la conversación guardan de verdad, y
 * que al recargar se ve lo guardado. Las pruebas por HTTP de
 * `backend/tests/test_valoracion_de_sesiones.py` fijan el contrato (quién, qué
 * queda en la base y en la bitácora); esta, que el cliente y la ruta se
 * entienden después de llevar las valoraciones a un servicio.
 *
 * **Con una cuenta creada para la prueba**, como `supresion-del-historial.spec.ts`:
 * la valoración se queda en la base, y la cuenta compartida es de otras pruebas.
 * Se crea por la API con una conversación terminada (los corazones solo salen en
 * una conversación terminada) y se elimina al terminar.
 */

const API = 'http://localhost:8000/api/v1'
const CLAVE = 'Prueba2026.Valoracion'

interface Cuenta {
  token: string
  sesion: string
}

/** Crea la cuenta con su consentimiento, sus preferencias y una conversación terminada. */
async function crearCuenta(page: Page): Promise<Cuenta> {
  const correo = `e2e.valoracion.${Date.now()}@academia.umb.edu.co`
  const alta = await page.request.post(`${API}/auth/register`, {
    data: { email: correo, password: CLAVE, display_name: 'Prueba Valoración' },
  })
  expect(alta.ok(), `no pude registrar la cuenta: ${alta.status()} ${await alta.text()}`).toBe(true)

  const acceso = await page.request.post(`${API}/auth/login`, {
    data: { email: correo, password: CLAVE },
  })
  const { access_token: token, user } = await acceso.json()
  const cabeceras = { Authorization: `Bearer ${token}` }

  const activa = await page.request.get(`${API}/consent-versions/active`, { headers: cabeceras })
  expect(activa.ok(), `no pude leer la versión activa: ${activa.status()}`).toBe(true)
  const firma = await page.request.post(`${API}/consents`, {
    headers: cabeceras,
    data: { consent_version_id: (await activa.json()).id, scope: 'solo_uso' },
  })
  expect(firma.ok(), `no pude firmar el consentimiento: ${firma.status()}`).toBe(true)

  // Sin preferencias, el guardián de onboarding desvía a /onboarding.
  const prefs = await page.request.put(`${API}/preferences`, {
    headers: cabeceras,
    data: { save_history: true, checkin_enabled: false, preferred_chat_mode: 'chat' },
  })
  expect(prefs.ok(), `no pude crear las preferencias: ${prefs.status()}`).toBe(true)

  const nueva = await page.request.post(`${API}/sessions`, { headers: cabeceras, data: {} })
  expect(nueva.ok(), `no pude crear la conversación: ${nueva.status()}`).toBe(true)
  const sesion = (await nueva.json()).id as string
  const fin = await page.request.patch(`${API}/sessions/${sesion}`, {
    headers: cabeceras,
    data: { action: 'end' },
  })
  expect(fin.ok(), `no pude terminar la conversación: ${fin.status()}`).toBe(true)

  await page.addInitScript(
    ([t, u]) => {
      localStorage.setItem('mabel_token', t as string)
      localStorage.setItem('mabel_user', u as string)
    },
    [token, JSON.stringify(user)],
  )
  return { token, sesion }
}

/** Elimina la cuenta de prueba, por la API, para no dejar basura en la base local. */
async function eliminarCuenta(page: Page, cuenta: Cuenta | null) {
  if (!cuenta) return
  await page.request.delete(`${API}/users/me`, {
    headers: { Authorization: `Bearer ${cuenta.token}` },
    data: { confirmation: 'ELIMINAR' },
  })
}

/** Los corazones de la página, ya cargados (deshabilitados mientras leen la valoración). */
async function corazones(page: Page) {
  const grupo = page.getByRole('radiogroup', { name: 'Calificar conversación de 1 a 5 corazones' })
  await expect(grupo).toBeVisible({ timeout: 15000 })
  await expect(grupo.getByRole('radio', { name: '1 de 5 corazones' })).toBeEnabled()
  return grupo
}

/** Pulsa un corazón y espera a que el servidor conteste el `PUT`. */
async function valorar(page: Page, valor: number) {
  const grupo = await corazones(page)
  const guardado = page.waitForResponse(
    (r) => r.request().method() === 'PUT' && r.url().endsWith('/rating'),
  )
  await grupo.getByRole('radio', { name: `${valor} de 5 corazones` }).click()
  const respuesta = await guardado
  expect(respuesta.status(), `el servidor no guardó la valoración: ${await respuesta.text()}`).toBe(
    200,
  )
}

test.describe('La valoración de una conversación', () => {
  let cuenta: Cuenta | null = null

  test.afterEach(async ({ page }) => {
    await eliminarCuenta(page, cuenta)
    cuenta = null
  })

  test('se valora en el chat, se ve al recargar y se cambia desde el detalle', async ({ page }) => {
    cuenta = await crearCuenta(page)

    // En la cabecera del chat de una conversación terminada.
    await page.goto(`/session/${cuenta.sesion}/chat`)
    await valorar(page, 4)
    await page.reload()
    const enElChat = await corazones(page)
    await expect(enElChat.getByRole('radio', { name: '4 de 5 corazones' })).toHaveAttribute(
      'aria-checked',
      'true',
    )

    // Desde el detalle de la conversación, se cambia.
    await page.goto(`/session/${cuenta.sesion}/detail`)
    const enElDetalle = await corazones(page)
    await expect(enElDetalle.getByRole('radio', { name: '4 de 5 corazones' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    await valorar(page, 2)
    await page.reload()
    const trasCambiar = await corazones(page)
    await expect(trasCambiar.getByRole('radio', { name: '2 de 5 corazones' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    await expect(trasCambiar.getByRole('radio', { name: '4 de 5 corazones' })).toHaveAttribute(
      'aria-checked',
      'false',
    )

    // Y la API dice lo mismo que la pantalla.
    const leida = await page.request.get(`${API}/sessions/${cuenta.sesion}/rating`, {
      headers: { Authorization: `Bearer ${cuenta.token}` },
    })
    expect((await leida.json()).rating).toBe(2)
  })
})
