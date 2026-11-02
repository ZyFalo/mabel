import { test, expect, type APIRequestContext, type Page } from './fixtures'
import { rellenarCambioDeContrasena } from './apoyo'

/**
 * Cambiar la contraseña cierra las demás sesiones, y el dispositivo que la
 * cambia sigue dentro (SEG-07, 2026-10-17).
 *
 * Hasta ese día el token no tenía estado ni versión: quien cambiaba su
 * contraseña porque se la habían robado dejaba abierta la sesión del ladrón
 * hasta 7 días. Ahora cada cuenta lleva una versión de sesión que el token
 * firma, y cambiar la contraseña la sube: todo token anterior responde 401.
 * El servidor devuelve un token nuevo para el dispositivo que pidió el cambio,
 * y el diálogo lo guarda.
 *
 * La costura que solo se ve aquí: el navegador de verdad guarda el token nuevo
 * y sigue haciendo peticiones con él, y el otro navegador, con su sesión de
 * antes, ve «Sesión expirada» en cuanto vuelve a hablar con el servidor. Las
 * pruebas del servidor (`backend/tests/test_sesiones_revocables.py`) y del
 * diálogo (`cambio-de-contrasena.test.tsx`) miran cada lado por separado.
 *
 * Con una cuenta creada para la prueba, nunca la compartida de `cuenta-de-pruebas.json`:
 * cambiarle la contraseña a esa dejaría sin entrar a las demás pruebas. Al
 * terminar se borra.
 */

const API = 'http://localhost:8000/api/v1'
// Valores de prueba: cumplen las reglas de contraseña del servidor.
const CLAVE = 'Prueba2026.Cambio'
const NUEVA = 'Nueva2026.Cambio!'

interface Cuenta {
  correo: string
  token: string
  usuario: unknown
}

async function entrar(request: APIRequestContext, correo: string, clave: string): Promise<Cuenta> {
  const acceso = await request.post(`${API}/auth/login`, {
    data: { email: correo, password: clave },
  })
  expect(acceso.ok(), `no pude entrar: ${acceso.status()} ${await acceso.text()}`).toBe(true)
  const { access_token: token, user: usuario } = await acceso.json()
  return { correo, token, usuario }
}

/** Registra una cuenta de estudiante con su consentimiento y sus preferencias, lista para Inicio. */
async function crearCuenta(request: APIRequestContext): Promise<Cuenta> {
  const correo = `e2e.cambio.${Date.now()}@academia.umb.edu.co`
  const alta = await request.post(`${API}/auth/register`, {
    data: { email: correo, password: CLAVE, display_name: 'Prueba Cambio' },
  })
  expect(alta.ok(), `no pude registrar la cuenta: ${alta.status()} ${await alta.text()}`).toBe(true)
  const cuenta = await entrar(request, correo, CLAVE)
  const cabeceras = { Authorization: `Bearer ${cuenta.token}` }

  const activa = await request.get(`${API}/consent-versions/active`, { headers: cabeceras })
  expect(activa.ok(), `no pude leer la versión activa: ${activa.status()}`).toBe(true)
  const firma = await request.post(`${API}/consents`, {
    headers: cabeceras,
    data: { consent_version_id: (await activa.json()).id, scope: 'solo_uso' },
  })
  expect(firma.ok(), `no pude firmar el consentimiento: ${firma.status()}`).toBe(true)
  // Sin preferencias, Inicio desvía al onboarding.
  const preferencias = await request.put(`${API}/preferences`, {
    headers: cabeceras,
    data: { ui_language: 'es' },
  })
  expect(preferencias.ok(), `no pude guardar las preferencias: ${preferencias.status()}`).toBe(true)
  return cuenta
}

/**
 * Deja la sesión en el navegador UNA vez, y abre Inicio.
 *
 * No con `addInitScript`, que es lo que hace `entrarComoEstudiante`: correría
 * en cada carga y volvería a poner el token viejo encima del nuevo al recargar.
 */
async function abrirSesion(page: Page, cuenta: Cuenta) {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/login')
  await page.evaluate(
    ([t, u]) => {
      localStorage.setItem('mabel_token', t)
      localStorage.setItem('mabel_user', u)
    },
    [cuenta.token, JSON.stringify(cuenta.usuario)],
  )
  await page.goto('/home')
  await expect(page.getByRole('button', { name: /crisis sos/i }).first()).toBeVisible({
    timeout: 15000,
  })
}

const tokenDe = (page: Page) => page.evaluate(() => localStorage.getItem('mabel_token'))

async function estadoCon(request: APIRequestContext, token: string | null) {
  const respuesta = await request.get(`${API}/users/me`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  return respuesta.status()
}

/**
 * Borra la cuenta de la prueba con la sesión vigente o, si ya no vale porque
 * la prueba cayó a medias, entrando con cualquiera de sus dos contraseñas.
 * No lanza: un fallo aquí no puede tapar el de la prueba; se anota.
 */
async function borrarCuenta(request: APIRequestContext, correo: string, token: string | null) {
  const borrar = async (t: string) =>
    (
      await request.delete(`${API}/users/me`, {
        headers: { Authorization: `Bearer ${t}` },
        data: { confirmation: 'ELIMINAR' },
      })
    ).ok()
  if (token && (await borrar(token))) return
  for (const clave of [NUEVA, CLAVE]) {
    const acceso = await request.post(`${API}/auth/login`, {
      data: { email: correo, password: clave },
    })
    if (acceso.ok() && (await borrar((await acceso.json()).access_token))) return
  }
  test.info().annotations.push({
    type: 'aviso',
    description: `no se pudo borrar la cuenta de la prueba ${correo}`,
  })
}

/** La cuenta que la prueba creó y su sesión vigente, para borrarla al terminar. */
let pendiente: { correo: string; token: string | null } | null = null

// Con el contexto de API propio de la limpieza, no con los de los navegadores
// de la prueba: si la prueba agota su plazo, Playwright los cierra antes.
test.afterEach(async ({ request }) => {
  if (pendiente) await borrarCuenta(request, pendiente.correo, pendiente.token)
  pendiente = null
})

test('cambiar la contraseña cierra la sesión del otro navegador, y este sigue dentro', async ({
  browser,
}) => {
  // Dos navegadores, una cuenta nueva y cuatro bcrypt de coste 12 (alta, dos
  // inicios de sesión y el cambio): los 30 s por defecto no bastan con la
  // máquina cargada.
  test.setTimeout(120_000)
  const contextoA = await browser.newContext()
  const contextoB = await browser.newContext()
  const a = await contextoA.newPage()
  const b = await contextoB.newPage()
  const cuenta = await crearCuenta(a.request)
  const porBorrar = { correo: cuenta.correo, token: cuenta.token as string | null }
  pendiente = porBorrar
  // Dos sesiones de la misma cuenta, una por navegador, como dos dispositivos.
  const sesionB = await entrar(b.request, cuenta.correo, CLAVE)

  try {
    await abrirSesion(a, cuenta)
    await abrirSesion(b, sesionB)

    // A cambia la contraseña desde Ajustes → Cuenta.
    await a.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await a.keyboard.press('Control+Comma')
    await a
      .locator('.settings-nav-list > *')
      .filter({ hasText: /^Cuenta/ })
      .click()
    await a.getByRole('button', { name: 'Cambiar contraseña' }).click()
    const dialogo = a.getByRole('dialog', { name: 'Cambiar contraseña' })
    await rellenarCambioDeContrasena(dialogo, CLAVE, NUEVA)
    const respuesta = a.waitForResponse('**/api/v1/auth/change-password')
    await dialogo.getByRole('button', { name: 'Cambiar contraseña' }).click()
    expect((await respuesta).status()).toBe(200)
    await expect(a.getByText('Contraseña actualizada')).toBeVisible()

    // A guardó el token nuevo, y es el único de A que sigue valiendo.
    const vigente = await tokenDe(a)
    porBorrar.token = vigente
    expect(vigente, 'el diálogo no guardó el token nuevo').not.toBe(cuenta.token)
    expect(await estadoCon(a.request, vigente), 'el token nuevo no abre la sesión').toBe(200)
    expect(
      await estadoCon(a.request, cuenta.token),
      'el token de antes del cambio sigue valiendo',
    ).toBe(401)

    // A sigue dentro al volver a cargar.
    await a.goto('/home')
    await expect(a.getByRole('button', { name: /crisis sos/i }).first()).toBeVisible({
      timeout: 15000,
    })
    await expect(
      a.getByRole('dialog', { name: 'Sesión expirada' }),
      'el dispositivo que cambió la contraseña se quedó fuera',
    ).toHaveCount(0)

    // B, con su sesión de antes, sale en cuanto vuelve a hablar con el servidor.
    await b.reload()
    await expect(
      b.getByRole('dialog', { name: 'Sesión expirada' }),
      'la sesión del otro navegador sigue abierta tras cambiar la contraseña',
    ).toBeVisible({ timeout: 15000 })
    expect(await tokenDe(b), 'el otro navegador conserva un token que ya no vale').toBeNull()
  } finally {
    await contextoA.close()
    await contextoB.close()
  }
})
