import { expect, test, type Page } from './fixtures'
import { rellenarCambioDeContrasena } from './apoyo'
import {
  botonDeLaFichaDelSegundoEstudiante,
  entrarComoPersonal,
  esperarQuietud,
  violacionesAxe,
} from './apoyo-panel'

/**
 * El panel con sus capas abiertas, y lo que se hace con el teclado.
 *
 * `panel-accesibilidad.spec.ts` mide las páginas en reposo. Aquí se miden los
 * ESTADOS, que es donde más se escondían los fallos: los diálogos de
 * reactivar y eliminar solo se pintan con una cuenta desactivada, y el aviso
 * ámbar del cambio de rol solo al abrirlo.
 *
 * La segunda mitad mide lo que axe no ve: que la ficha de un estudiante se
 * pueda abrir sin ratón, que un desplegable se cierre con Escape y devuelva
 * el foco, que la ayuda responda al teclado.
 *
 * Nada de esto escribe en la base. Los estados que necesitan datos que la base
 * sembrada no tiene —una cuenta desactivada, un servidor caído— se simulan en
 * el navegador, respondiendo en lugar del backend. Lo que la siembra sí deja
 * (un reporte, un evento con estudiante, filas de bitácora, un segundo
 * estudiante con grupo) se exige: si falta, la prueba falla y dice qué falta;
 * antes se saltaba sin medir nada. Y las fichas se abren por el correo del
 * segundo estudiante, no por ser la primera fila del listado, que cambia con
 * cada cuenta que se da de alta.
 */

async function sinViolaciones(page: Page) {
  const v = await violacionesAxe(page)
  expect(v, `\n${v.join('\n')}\n`).toEqual([])
}

/** Abre la ficha del segundo estudiante de la siembra, buscada por su correo y no por ser la primera fila. */
async function abrirFicha(page: Page) {
  await (await botonDeLaFichaDelSegundoEstudiante(page)).click()
  const ficha = page.getByRole('dialog', { name: /Detalle de usuario/ })
  await expect(ficha).toBeVisible()
  return ficha
}

/** La ficha real, pero desactivada: se le pone `disabled_at` en el camino. */
async function simularFichaDesactivada(page: Page) {
  await page.route(/\/api\/v1\/admin\/users\/[0-9a-f-]{36}$/, async (ruta) => {
    const real = await ruta.fetch()
    await ruta.fulfill({
      response: real,
      json: { ...(await real.json()), disabled_at: '2026-09-01T10:00:00Z' },
    })
  })
}

/** El servidor responde 500 a esa ruta del API. */
async function simularCaida(page: Page, ruta: string) {
  await page.route(`**/api/v1${ruta}*`, (r) =>
    r.fulfill({ status: 500, json: { detail: 'caída simulada del servidor' } }),
  )
}

/**
 * La cola tal como le llega al administrador desde el 2026-10-13 (cambio
 * `eventos-sin-llaves`): el día y no la hora, un evento que nace de un reporte
 * sin su conversación, y una nota de revisión clínica sin su texto. La base
 * local puede no tener ninguna de las tres cosas, así que se responde en lugar
 * del backend. Desde `eventos-sueltos` (2026-10-13) ningún evento le llega al
 * administrador con su conversación.
 */
const COLA_SIN_LLAVES = {
  items: [
    {
      id: '00000000-0000-4000-8000-000000000001',
      event_type: 'user_report',
      session_id_truncated: null,
      severity: null,
      status: 'active',
      created_at: null,
      created_on: '2026-10-13',
      payload: {},
      notes_history: [],
      student: null,
    },
    {
      id: '00000000-0000-4000-8000-000000000002',
      event_type: 'risk_detected',
      session_id_truncated: null,
      severity: 4,
      status: 'reviewed',
      created_at: null,
      created_on: '2026-10-13',
      payload: { severity: 4, keywords: ['no puedo más'], filter: 'pre' },
      notes_history: [
        {
          at: '2026-10-14T15:00:00Z',
          status: 'reviewed',
          note: null,
          note_hidden: true,
          by_role: 'clinical_reviewer',
        },
      ],
      student: null,
    },
  ],
  total: 2,
  page: 1,
  page_size: 100,
}

/**
 * Dos reportes, uno con la severidad que eligió el estudiante y otro sin
 * ella: la base local no tiene por qué tener los dos.
 */
const REPORTES_CON_Y_SIN_SEVERIDAD = {
  items: [
    {
      id: '00000000-0000-4000-8000-0000000000a1',
      message_id: '00000000-0000-4000-8000-0000000000a2',
      reporter_id: '00000000-0000-4000-8000-0000000000a3',
      reporter_id_truncated: 'a1b2c3d4',
      reason: 'harmful',
      severity: 4,
      status: 'open',
      created_at: '2026-10-13T15:00:00Z',
      triaged_at: null,
      reporter_context: null,
      notes_history: [],
    },
    {
      id: '00000000-0000-4000-8000-0000000000b1',
      message_id: '00000000-0000-4000-8000-0000000000b2',
      reporter_id: '00000000-0000-4000-8000-0000000000b3',
      reporter_id_truncated: 'e5f6a7b8',
      reason: 'other',
      severity: null,
      status: 'triaged',
      created_at: '2026-10-12T15:00:00Z',
      triaged_at: '2026-10-12T16:00:00Z',
      reporter_context: 'No me ayudó con lo que pregunté.',
      notes_history: [],
    },
  ],
  total: 2,
  page: 1,
  page_size: 20,
}

/** Un consentimiento de cuarenta párrafos: más largo que la caja que lo muestra. */
const CONSENTIMIENTO_LARGO = Array.from(
  { length: 40 },
  (_, i) =>
    `${i + 1}. Tus datos se tratan según la Ley 1581 de 2012: puedes conocerlos, ` +
    'actualizarlos, rectificarlos y pedir que se supriman cuando quieras.',
).join('\n\n')

async function simularColaSinLlaves(page: Page) {
  // Con `?`: el contador de pendientes del menú cuelga de la misma ruta.
  await page.route('**/api/v1/admin/safety-events?*', (r) => r.fulfill({ json: COLA_SIN_LLAVES }))
}

test.describe('Usuarios', () => {
  test.beforeEach(async ({ page }) => {
    await entrarComoPersonal(page, 'admin')
  })

  test('la ficha, abierta', async ({ page }) => {
    await page.goto('/admin/users')
    await abrirFicha(page)
    await sinViolaciones(page)
  })

  // Las acciones viven en «Acciones sobre la cuenta» desde el 2026-10-17 (P10).
  for (const accion of ['Cambiar correo', 'Deshabilitar cuenta', /revisión clínica/]) {
    test(`la ficha · ${accion}`, async ({ page }) => {
      await page.goto('/admin/users')
      const ficha = await abrirFicha(page)
      await ficha.getByRole('button', { name: 'Acciones sobre la cuenta' }).click()
      await ficha.getByRole('button', { name: accion }).click()
      await expect(page.getByRole('dialog')).toHaveCount(2)
      await sinViolaciones(page)
    })
  }

  for (const accion of ['Reactivar cuenta', 'Eliminar permanentemente']) {
    test(`la ficha de una cuenta desactivada · ${accion}`, async ({ page }) => {
      await simularFichaDesactivada(page)
      await page.goto('/admin/users')
      const ficha = await abrirFicha(page)
      await ficha.getByRole('button', { name: 'Acciones sobre la cuenta' }).click()
      await ficha.getByRole('button', { name: accion }).click()
      await expect(page.getByRole('dialog')).toHaveCount(2)
      await sinViolaciones(page)
    })
  }

  test('la acción masiva', async ({ page }) => {
    await page.goto('/admin/users')
    await page.locator('tbody input[type=checkbox]:not([disabled])').first().check()
    await page.getByRole('button', { name: 'Acciones' }).click()
    await page.getByRole('button', { name: /Deshabilitar seleccionados/ }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await sinViolaciones(page)
  })

  test('una búsqueda sin resultados', async ({ page }) => {
    await page.goto('/admin/users')
    await page.getByPlaceholder(/Email o nombre/).fill('zzzz-no-existe-zzzz')
    await expect(page.locator('tbody tr')).toHaveCount(1)
    await sinViolaciones(page)
  })

  test('el servidor caído', async ({ page }) => {
    await simularCaida(page, '/admin/users?')
    await page.goto('/admin/users')
    await expect(page.getByRole('alert')).toBeVisible()
    await sinViolaciones(page)
  })

  // Cambio `alcances-del-admin` (2026-10-17): el correo solo cambia dentro del
  // dominio institucional (decisión 17b), y la revisión clínica se da de alta
  // desde la cabecera (decisión 36).
  test('Cambiar correo · un dominio de fuera no deja enviar', async ({ page }) => {
    await page.goto('/admin/users')
    const ficha = await abrirFicha(page)
    await ficha.getByRole('button', { name: 'Acciones sobre la cuenta' }).click()
    await ficha.getByRole('button', { name: 'Cambiar correo' }).click()
    const dialogo = page.getByRole('dialog', { name: /Cambiar el correo/ })
    await dialogo.getByLabel('Correo nuevo').fill('persona@gmail.com')
    await dialogo.getByLabel('Motivo').fill('Prueba de extremo a extremo, no se envía')
    await expect(dialogo.getByText(/Tiene que ser un correo @academia\.umb\.edu\.co/)).toBeVisible()
    await expect(dialogo.getByLabel('Correo nuevo')).toHaveAttribute('aria-invalid', 'true')
    await expect(dialogo.getByRole('button', { name: 'Cambiar correo' })).toBeDisabled()
    await sinViolaciones(page)
  })

  test('el alta de revisión clínica, abierta', async ({ page }) => {
    await page.goto('/admin/users')
    await page.getByRole('button', { name: 'Dar de alta a revisión clínica' }).click()
    const dialogo = page.getByRole('dialog', { name: 'Dar de alta a revisión clínica' })
    await expect(dialogo).toBeVisible()
    await sinViolaciones(page)
  })

  test('el alta de revisión clínica, al terminar, avisa y abre la ficha', async ({ page }) => {
    // Sin escribir en la base: el alta se responde en el navegador con el id
    // de una cuenta que ya existe, y sin correo, que es el aviso que más pesa.
    const listado = page.waitForResponse((r) => /\/api\/v1\/admin\/users\?/.test(r.url()))
    await page.goto('/admin/users')
    const { items } = (await (await listado).json()) as { items: { id: string }[] }
    let pedido: unknown = null
    await page.route('**/api/v1/admin/users/clinical-reviewers', async (r) => {
      pedido = r.request().postDataJSON()
      await r.fulfill({ status: 201, json: { id: items[0].id, invitation_sent: false } })
    })
    await page.getByRole('button', { name: 'Dar de alta a revisión clínica' }).click()
    const dialogo = page.getByRole('dialog', { name: 'Dar de alta a revisión clínica' })
    await dialogo.getByLabel('Correo').fill('laura.gomez@bienestar.example.org')
    await dialogo.getByLabel('Nombre').fill('Laura Gómez')
    await dialogo.getByLabel('Motivo').fill('Psicóloga de Bienestar asignada al piloto')
    await dialogo.getByRole('button', { name: 'Dar de alta' }).click()

    await expect(page.getByText(/Cuenta creada, pero el correo no salió/)).toBeVisible()
    await expect(page).toHaveURL(new RegExp(`[?&]user=${items[0].id}`))
    await expect(page.getByRole('dialog', { name: /Detalle de usuario/ })).toBeVisible()
    expect(pedido).toEqual({
      email: 'laura.gomez@bienestar.example.org',
      display_name: 'Laura Gómez',
      reason: 'Psicóloga de Bienestar asignada al piloto',
    })
    await sinViolaciones(page)
  })
})

test.describe('Reportes', () => {
  test('con y sin severidad', async ({ page }) => {
    // La severidad de un reporte la elige el estudiante, y puede no traerla:
    // entonces es un guion con su motivo, no «null» ni un hueco.
    await entrarComoPersonal(page, 'admin')
    await page.route('**/api/v1/admin/reports?*', (r) =>
      r.fulfill({ json: REPORTES_CON_Y_SIN_SEVERIDAD }),
    )
    await page.goto('/admin/reports')
    const lista = page.locator('main')
    await expect(lista.getByRole('img', { name: /^4 — / })).toBeVisible()
    await expect(
      lista.getByRole('img', { name: 'Sin severidad: el estudiante no la indicó' }),
    ).toBeVisible()
    await sinViolaciones(page)
  })

  test('«Ver ficha» abre la ficha de quien reportó', async ({ page }) => {
    await entrarComoPersonal(page, 'admin')
    await page.goto('/admin/reports')
    await esperarQuietud(page)
    const verFicha = page.getByRole('link', { name: /Ver ficha del estudiante/ }).first()
    await expect(
      verFicha,
      'Reportes no tiene ningún reporte: la siembra debería haber dejado el del segundo estudiante',
    ).toBeVisible()
    await verFicha.click()
    await expect(page).toHaveURL(/\/admin\/users\?user=/)
    await expect(page.getByRole('dialog', { name: /Detalle de usuario/ })).toBeVisible()
    await sinViolaciones(page)
  })
})

test.describe('Filas desplegadas', () => {
  for (const [nombre, ruta] of [
    ['Reportes', '/admin/reports'],
    ['Bitácora', '/admin/logs'],
  ]) {
    test(nombre, async ({ page }) => {
      await entrarComoPersonal(page, 'admin')
      await page.goto(ruta)
      await esperarQuietud(page)
      const desplegar = page.locator('tbody button[aria-expanded="false"]').first()
      await expect(
        desplegar,
        `${nombre} no tiene ninguna fila que desplegar: la siembra debería haber dejado alguna`,
      ).toBeVisible()
      await desplegar.click()
      await expect(page.locator('tbody button[aria-expanded="true"]')).toHaveCount(1)
      await sinViolaciones(page)
    })
  }
})

test.describe('Eventos de seguridad', () => {
  // La vista por conversaciones, y su conmutador, son de revisión clínica: el
  // administrador no recibe la conversación de ningún evento (`eventos-sueltos`).
  test('un grupo desplegado', async ({ page }) => {
    await entrarComoPersonal(page, 'clinical_reviewer')
    await page.goto('/admin/safety-events')
    await esperarQuietud(page)
    const grupo = page.locator('main button[aria-expanded="false"]').first()
    await expect(
      grupo,
      'la cola no tiene ningún evento de seguridad: la siembra debería haber dejado el del segundo estudiante',
    ).toBeVisible()
    await grupo.click()
    await sinViolaciones(page)
  })

  for (const rol of ['clinical_reviewer', 'admin'] as const) {
    test(`la cola en un móvil: el contador y el primer evento a la vista (${rol})`, async ({
      page,
    }) => {
      // P09: en el teléfono, lo primero es cuánto falta por revisar y el
      // primer evento; los filtros se pliegan. Antes había que bajar 900 px.
      await page.setViewportSize({ width: 390, height: 844 })
      await entrarComoPersonal(page, rol)
      await page.goto('/admin/safety-events')
      await esperarQuietud(page)
      const contador = page.locator('.cola-estado__cifra')
      await expect(contador).toContainText('sin revisar')
      await expect(contador).toBeInViewport()
      await expect(page.getByRole('button', { name: /^Filtros/ })).toHaveAttribute(
        'aria-expanded',
        'false',
      )
      const primero = page
        .locator('main button[aria-expanded="false"]:not(.filtros-plegables__boton)')
        .first()
      await expect(
        primero,
        'la cola no tiene ningún evento de seguridad: la siembra debería haber dejado el del segundo estudiante',
      ).toBeVisible()
      await expect(primero).toBeInViewport()
      await sinViolaciones(page)
    })
  }

  test('la vista de lista', async ({ page }) => {
    await entrarComoPersonal(page, 'clinical_reviewer')
    await page.goto('/admin/safety-events')
    await page.getByRole('tab', { name: 'Lista de eventos' }).click()
    await expect(page.getByRole('tab', { name: 'Lista de eventos' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    await sinViolaciones(page)
  })

  test('sueltos: el administrador ve la lista, sin conmutador y sin horas', async ({ page }) => {
    await entrarComoPersonal(page, 'admin')
    await simularColaSinLlaves(page)
    await page.goto('/admin/safety-events')
    const filas = page.getByRole('button', { name: 'Expandir fila' })
    await expect(filas).toHaveCount(2)
    await expect(page.getByRole('tablist', { name: 'Vista' })).toHaveCount(0)
    await expect(page.getByText(/Sin conversación asociada|sin sesión/i)).toHaveCount(0)
    await filas.first().click()
    // Al desplegarse, el botón cambia de nombre.
    await expect(page.getByRole('button', { name: 'Colapsar fila' })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
    await expect(page.getByRole('columnheader', { name: /Sesión/ })).toHaveCount(0)
    // El día que mandó el servidor, y ninguna hora: ni en la fila ni dentro.
    const cola = page.locator('main')
    await expect(cola).toContainText('13/10/2026')
    await expect(cola).not.toContainText(/\d{1,2}:\d{2}/)
    await sinViolaciones(page)
  })

  test('sin llaves: la nota que no es para quien mira se dice como tal', async ({ page }) => {
    await entrarComoPersonal(page, 'admin')
    await simularColaSinLlaves(page)
    await page.goto('/admin/safety-events')
    // La cabecera es un botón de ordenar: su nombre accesible lleva la acción.
    await expect(
      page.getByRole('columnheader', { name: 'Fecha: ordenar', exact: true }),
    ).toBeVisible()
    await expect(page.getByRole('columnheader', { name: /hora/i })).toHaveCount(0)
    await page.getByRole('button', { name: 'Expandir fila' }).nth(1).click()
    await expect(page.getByText(/Hay una nota de revisión clínica/)).toBeVisible()
    await expect(page.getByText(/sin dejar nota/i)).toHaveCount(0)
    await sinViolaciones(page)
  })

  // Con los dos roles: revisión clínica entra en la vista por conversaciones,
  // y el administrador, en la lista.
  for (const rol of ['clinical_reviewer', 'admin'] as const) {
    test(`el servidor caído: explica el fallo y NO dice que no haya riesgo (${rol})`, async ({
      page,
    }) => {
      // El hallazgo más grave del review del 2026-09-21. La vista por sesión no
      // usa DataTable, así que la guarda de error de la tabla no la cubría, y
      // debajo del banner rojo se leía que nadie estaba en riesgo. Lo prueba
      // también `cola-de-crisis-al-fallar.test.tsx` en jsdom; aquí, en un
      // navegador, con el backend de verdad sustituido solo en esa ruta.
      await entrarComoPersonal(page, rol)
      await simularCaida(page, '/admin/safety-events?')
      await page.goto('/admin/safety-events')
      await expect(page.getByRole('alert')).toBeVisible()
      for (const frase of [
        'Ninguna señal de riesgo',
        'no ha detectado nada preocupante',
        'Todavía no hay',
        'Sin resultados',
      ]) {
        await expect(page.getByText(frase), `con el servidor caído dice «${frase}»`).toHaveCount(0)
      }
      await sinViolaciones(page)
    })
  }

  test('la ficha del estudiante, vista por revisión clínica', async ({ page }) => {
    await entrarComoPersonal(page, 'clinical_reviewer')
    await page.goto('/admin/safety-events')
    await esperarQuietud(page)
    const verFicha = page.getByRole('button', { name: /Ver ficha del estudiante/ }).first()
    if ((await verFicha.count()) === 0) {
      const grupo = page.locator('main button[aria-expanded="false"]').first()
      await expect(
        grupo,
        'la cola no tiene ningún evento de seguridad: la siembra debería haber dejado el del segundo estudiante',
      ).toBeVisible()
      await grupo.click()
    }
    // La identidad llega con su propia petición al desplegar.
    await expect(
      verFicha,
      'ningún evento tiene estudiante: la siembra debería haber dejado el del segundo estudiante',
    ).toBeVisible()
    await verFicha.click()
    await expect(
      page.getByRole('dialog', { name: 'Ficha del estudiante', exact: true }),
    ).toBeVisible()
    await sinViolaciones(page)
  })
})

test.describe('Otras capas', () => {
  test('Métricas · Rendimiento con un solo día', async ({ page }) => {
    // Con un solo día no hay línea que dibujar y salen tres fichas: P50 y P95
    // iban en los colores 600 de las gráficas, a 3,77:1 y 3,19:1 (CAL2-03).
    await entrarComoPersonal(page, 'admin')
    await page.route('**/api/v1/admin/metrics/technical?*', (r) =>
      r.fulfill({
        json: {
          latency_percentiles_per_day: [{ date: '2026-10-17', p50: 1250, p95: 18400, p99: 26000 }],
          pct_turns_under_20s: 92.5,
          tokens_per_day: [],
        },
      }),
    )
    await page.goto('/admin/metrics?tab=technical')
    await expect(page.getByText('18,40 s')).toBeVisible()
    await sinViolaciones(page)
  })

  test('Métricas · Seguridad con un grupo elegido muestra el aviso', async ({ page }) => {
    // R2-1: con un grupo pequeño, la pestaña diría qué estudiante tuvo cada
    // evento. No se filtra, y lo dice. El grupo va en la URL: no hace falta
    // que exista en la base local.
    await entrarComoPersonal(page, 'admin')
    const pedidas: string[] = []
    page.on('request', (r) => {
      if (r.url().includes('/api/v1/admin/metrics/safety')) pedidas.push(r.url())
    })
    await page.goto('/admin/metrics?tab=safety&cohort=grupo-e2e')
    const aviso = page.getByRole('note', { name: 'Seguridad no se filtra por grupo' })
    await expect(aviso).toBeVisible()
    await expect(aviso).toContainText('grupo-e2e')
    await expect(page.getByText('no aplica a Seguridad')).toBeVisible()
    // El aviso se pinta ya mientras carga, antes de que salga la petición:
    // se espera a que salga en vez de mirarlo una sola vez.
    await expect
      .poll(() => pedidas.length, { message: 'la pestaña no pidió sus datos' })
      .toBeGreaterThan(0)
    for (const url of pedidas) {
      expect(new URL(url).searchParams.has('cohort'), `pidió Seguridad con grupo: ${url}`).toBe(
        false,
      )
    }
    await sinViolaciones(page)
  })

  test('Métricas · Bienestar dice por qué no hay check-in, y no ofrece CSV', async ({ page }) => {
    // Cambio `alcances-del-admin` (decisión 35): el panel no lee el check-in.
    await entrarComoPersonal(page, 'admin')
    await page.goto('/admin/metrics?tab=wellbeing')
    const aviso = page.getByRole('note', { name: 'Qué muestra esta pestaña' })
    await expect(aviso).toContainText('El check-in no se muestra en el panel.')
    await expect(page.getByText('Calificación promedio')).toBeVisible()
    await expect(page.getByRole('button', { name: /Exportar CSV/ })).toHaveCount(0)
    await expect(page.getByText('Ánimo por día')).toHaveCount(0)
    await sinViolaciones(page)
  })

  test('Resumen · sin «Cómo se sienten»', async ({ page }) => {
    await entrarComoPersonal(page, 'admin')
    await page.goto('/admin')
    await expect(page.getByText('Señales de riesgo detectadas')).toBeVisible()
    await expect(page.getByText('Cómo se sienten')).toHaveCount(0)
    await sinViolaciones(page)
  })

  test('Configuración · el texto completo desplegado', async ({ page }) => {
    // Con un texto más largo que su caja, que la base local puede no tener:
    // la caja se desplaza, entra en el orden del tabulador y tiene nombre
    // (CAL2-03). Solo se alarga el texto de la respuesta real.
    await entrarComoPersonal(page, 'admin')
    await page.route(
      (url) => url.pathname.endsWith('/api/v1/admin/consent-versions'),
      async (ruta) => {
        const real = await ruta.fetch()
        const datos = await real.json()
        const versiones = Array.isArray(datos) ? datos : (datos.items ?? [])
        for (const v of versiones) v.body = CONSENTIMIENTO_LARGO
        await ruta.fulfill({ response: real, json: datos })
      },
    )
    await page.goto('/admin/config')
    await page
      .getByRole('button', { name: /Ver texto completo/ })
      .first()
      .click()
    const visor = page.getByRole('region', { name: /^Texto completo del consentimiento/ }).first()
    await expect(visor).toHaveAttribute('tabindex', '0')
    expect(
      await visor.evaluate((el) => el.scrollHeight > el.clientHeight),
      'el texto cabe en la caja: la prueba no mide nada',
    ).toBe(true)
    await sinViolaciones(page)
  })

  test('Resumen · con pendientes, cada uno con su camino', async ({ page }) => {
    // P11: lo que pide atención va primero y grande, y cada cifra lleva a
    // su sección. Se fijan las dos cifras sobre la respuesta real.
    await entrarComoPersonal(page, 'admin')
    await page.route('**/api/v1/admin/dashboard*', async (ruta) => {
      const real = await ruta.fetch()
      const datos = await real.json()
      const kpis = datos.kpis ?? datos
      kpis.safety_events_active = 12
      kpis.reports_pending = 3
      await ruta.fulfill({ response: real, json: datos })
    })
    await page.goto('/admin')
    const eventos = page.getByRole('region', { name: 'Eventos sin revisar' })
    const reportes = page.getByRole('region', { name: 'Reportes sin atender' })
    await expect(eventos).toContainText('12')
    await expect(reportes).toContainText('3')
    await expect(eventos.getByRole('link')).toHaveAttribute('href', /\/admin\/safety-events/)
    await expect(reportes.getByRole('link')).toHaveAttribute('href', /\/admin\/reports/)
    await sinViolaciones(page)
  })

  test('Resumen · la línea de 20 s se ve aunque la media quede por debajo', async ({ page }) => {
    // Revisión de código, hallazgo 2: el eje se calculaba solo con los datos;
    // con una media de 12 s acababa en 15 s, y Recharts descarta la línea de
    // referencia que queda fuera. El objetivo dejaba de verse justo cuando
    // se cumplía.
    await entrarComoPersonal(page, 'admin')
    await page.route('**/api/v1/admin/dashboard*', async (ruta) => {
      const real = await ruta.fetch()
      const datos = await real.json()
      const serie = [11200, 12400, 9800, 12000, 10600].map((avg_ms, i) => ({
        date: `2026-10-1${i}`,
        avg_ms,
      }))
      datos.latency_per_day_30d = serie
      if (datos.kpis) datos.kpis.latency_avg_ms = 12000
      else datos.latency_avg_ms = 12000
      await ruta.fulfill({ response: real, json: datos })
    })
    await page.goto('/admin')
    const servicio = page.getByRole('region', { name: 'Cómo responde Mabel' })
    await expect(servicio.locator('.recharts-line')).toHaveCount(1)
    await expect(servicio.locator('.recharts-reference-line')).toHaveCount(1)
    // Y su etiqueta entera dentro del dibujo: a la derecha de la línea, el
    // margen de 16 px la cortaba en «20».
    // Recharts 3 pinta las etiquetas en su propia capa, fuera de la línea.
    const etiqueta = servicio.locator('text.recharts-label', { hasText: '20 s' })
    await expect(etiqueta).toHaveCount(1)
    const caja = await etiqueta.boundingBox()
    const lienzo = await servicio.locator('svg.recharts-surface').first().boundingBox()
    expect(caja!.x + caja!.width, 'la etiqueta de 20 s se sale del dibujo').toBeLessThanOrEqual(
      lienzo!.x + lienzo!.width,
    )
    await sinViolaciones(page)
  })

  test('Resumen · el servidor caído', async ({ page }) => {
    await entrarComoPersonal(page, 'admin')
    await simularCaida(page, '/admin/dashboard')
    await page.goto('/admin')
    await expect(page.getByRole('alert').first()).toBeVisible()
    await sinViolaciones(page)
  })

  test('el menú de navegación abierto en un móvil', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await entrarComoPersonal(page, 'admin')
    await page.goto('/admin/users')
    await page.getByRole('button', { name: 'Abrir menú lateral' }).click()
    await sinViolaciones(page)
  })
})

test.describe('Cambiar contraseña', () => {
  // Hasta el 2026-10-13 el personal no tenía dónde cambiarla: el diálogo solo
  // estaba en los Ajustes del estudiante, adonde `RoleGuard` no le deja
  // entrar. Ahora se abre desde el pie del menú, para los dos roles.
  for (const rol of ['admin', 'clinical_reviewer'] as const) {
    const quien = rol === 'clinical_reviewer' ? ' · revisión clínica' : ''
    test(`el diálogo, abierto desde el pie del menú${quien}`, async ({ page }) => {
      await entrarComoPersonal(page, rol)
      await page.goto('/admin/safety-events')
      await page.getByRole('button', { name: 'Cambiar contraseña' }).click()
      await expect(page.getByRole('dialog', { name: 'Cambiar contraseña' })).toBeVisible()
      await sinViolaciones(page)
    })
  }

  test('en un móvil cierra el menú, ocupa la pantalla y devuelve el foco a un botón que se ve', async ({
    page,
  }) => {
    // En móvil el menú es un cajón con `transform`, en la capa 60. Dos formas
    // de romperlo, y las dos pasan en jsdom: pintar el diálogo DENTRO del
    // cajón (un `position: fixed` se mide entonces contra el cajón, de 220 px)
    // o dejar el cajón abierto (taparía el diálogo, que va en la capa 50).
    await page.setViewportSize({ width: 390, height: 844 })
    await entrarComoPersonal(page, 'admin')
    await page.goto('/admin/users')
    const abrirMenu = page.getByRole('button', { name: 'Abrir menú lateral' })
    await abrirMenu.click()
    await page.getByRole('button', { name: 'Cambiar contraseña' }).click()

    const dialogo = page.getByRole('dialog', { name: 'Cambiar contraseña' })
    await expect(dialogo).toBeVisible()
    await esperarQuietud(page)
    const medida = await dialogo.evaluate((d) => {
      const caja = d.getBoundingClientRect()
      const encima = document.elementFromPoint(
        caja.left + caja.width / 2,
        caja.top + caja.height / 2,
      )
      return { ancho: Math.round(caja.width), tapado: !(encima && d.contains(encima)) }
    })
    expect(medida.ancho, 'el diálogo se midió contra el cajón, no contra la pantalla').toBe(342)
    expect(medida.tapado, 'algo se pinta encima del diálogo').toBe(false)
    await sinViolaciones(page)

    await page.keyboard.press('Escape')
    await expect(dialogo).toBeHidden()
    await expect(abrirMenu, 'el foco quedó en el menú, fuera de la pantalla').toBeFocused()
  })

  test('al guardar avisa y se cierra', async ({ page }) => {
    // Sin escribir en la base: responde el navegador en lugar del backend, y
    // las dos contraseñas son valores de prueba que no salen de aquí.
    const actual = 'Actual-de-prueba-1'
    const nueva = 'Nueva-de-prueba-2!'
    const pedidos: { metodo: string; cuerpo: unknown }[] = []
    await page.route('**/api/v1/auth/change-password', async (ruta) => {
      pedidos.push({ metodo: ruta.request().method(), cuerpo: ruta.request().postDataJSON() })
      await ruta.fulfill({ json: { message: 'ok' } })
    })
    await entrarComoPersonal(page, 'admin')
    await page.goto('/admin')
    await page.getByRole('button', { name: 'Cambiar contraseña' }).click()
    const dialogo = page.getByRole('dialog', { name: 'Cambiar contraseña' })
    await rellenarCambioDeContrasena(dialogo, actual, nueva)
    await dialogo.getByRole('button', { name: 'Cambiar contraseña' }).click()

    // El aviso lo pinta la aplicación, no el panel: aquí se ve que también
    // llega a quien está dentro de `/admin`.
    await expect(page.getByText('Contraseña actualizada')).toBeVisible()
    await expect(dialogo).toBeHidden()
    expect(pedidos).toEqual([
      { metodo: 'PUT', cuerpo: { current_password: actual, new_password: nueva } },
    ])
  })

  test('con la actual equivocada lo dice, y la sesión del personal sigue abierta', async ({
    page,
  }) => {
    // Lo que responde el servidor desde el 2026-10-13. Antes era un 401, y el
    // cliente lo tomaba por una sesión caducada: sacaba del panel a quien se
    // equivocaba al escribir. Simulado, porque la contraseña de una cuenta de
    // personal no se escribe en el código; contra el servidor de verdad lo
    // mide `contrasena-actual-incorrecta.spec.ts`, con la del estudiante.
    await page.route('**/api/v1/auth/change-password', (ruta) =>
      ruta.fulfill({ status: 403, json: { detail: 'Contraseña actual incorrecta' } }),
    )
    await entrarComoPersonal(page, 'clinical_reviewer')
    await page.goto('/admin/safety-events')
    await page.getByRole('button', { name: 'Cambiar contraseña' }).click()
    const dialogo = page.getByRole('dialog', { name: 'Cambiar contraseña' })
    await rellenarCambioDeContrasena(dialogo, 'No-es-la-actual-1!', 'Nueva-de-prueba-2!')
    await dialogo.getByRole('button', { name: 'Cambiar contraseña' }).click()

    await expect(dialogo.getByText(/La contraseña actual no es correcta/)).toBeVisible()
    await expect(page.getByRole('dialog', { name: 'Sesión expirada' })).toHaveCount(0)
    expect(await page.evaluate(() => localStorage.getItem('mabel_token'))).not.toBeNull()
    await sinViolaciones(page)
  })
})

test.describe('Con el teclado', () => {
  test('apagar la detección: el diálogo empieza en lo seguro y Escape lo deshace todo', async ({
    page,
  }) => {
    // C-4: el diálogo declaraba `aria-modal` sin trampa de foco. Ahora el foco
    // empieza en «Mantener la detección activa», Escape cierra, el interruptor
    // vuelve a encendido y el foco vuelve a él. No se confirma nada: la base
    // no cambia.
    await entrarComoPersonal(page, 'admin')
    await page.goto('/admin/config')
    const interruptor = page.getByRole('switch', {
      name: 'Detección de riesgo y filtro de respuestas',
    })
    await expect(interruptor).toBeVisible()
    // Lo fijan las migraciones: la detección encendida y sin el bloqueo de estudio.
    await expect(
      interruptor,
      'el bloqueo de estudio está puesto en la base: las migraciones lo dejan quitado',
    ).toBeEnabled()
    await expect(
      interruptor,
      'la detección está apagada en la base: las migraciones la dejan encendida',
    ).toHaveAttribute('aria-checked', 'true')
    await interruptor.focus()
    await page.keyboard.press('Space')
    await expect(interruptor).toHaveAttribute('aria-checked', 'false')
    await page.keyboard.press('Tab')
    // El «Aplicar» de al lado del interruptor: la página tiene otros.
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.textContent?.trim()))
      .toBe('Aplicar')
    await page.keyboard.press('Enter')

    const dialogo = page.getByRole('dialog')
    await expect(dialogo).toBeVisible()
    await expect(
      dialogo.getByRole('button', { name: 'Mantener la detección activa' }),
    ).toBeFocused()
    await sinViolaciones(page)

    await page.keyboard.press('Escape')
    await expect(dialogo).toHaveCount(0)
    await expect(interruptor).toHaveAttribute('aria-checked', 'true')
    await expect(interruptor).toBeFocused()
  })

  test('la ficha de un estudiante se abre sin ratón, retiene el foco y lo devuelve', async ({
    page,
  }) => {
    // Hasta el 2026-09-22 la única forma de abrirla era pulsar la fila con el
    // ratón: una fila no recibe el foco. Y la ficha, aunque se declaraba
    // `aria-modal`, dejaba recorrer con el tabulador la tabla de detrás.
    await entrarComoPersonal(page, 'admin')
    await page.goto('/admin/users')
    await esperarQuietud(page)

    const correo = await botonDeLaFichaDelSegundoEstudiante(page)
    await expect(
      correo,
      'ninguna fila ofrece un botón para abrir la ficha con el teclado',
    ).toBeVisible()
    await correo.focus()
    await page.keyboard.press('Enter')
    const ficha = page.getByRole('dialog', { name: /Detalle de usuario/ })
    await expect(ficha).toBeVisible()
    await expect
      .poll(() => ficha.evaluate((d) => d.contains(document.activeElement)), {
        message: 'el foco no entró en la ficha',
      })
      .toBe(true)

    for (let i = 1; i <= 12; i++) {
      await page.keyboard.press('Tab')
      expect(
        await ficha.evaluate((d) => d.contains(document.activeElement)),
        `el tabulador ${i} se escapó a la página de detrás`,
      ).toBe(true)
    }

    await page.keyboard.press('Escape')
    await expect(ficha).toBeHidden()
    await expect(correo, 'el foco no volvió a quien abrió la ficha').toBeFocused()
  })

  test('al cerrar un diálogo abierto desde la ficha, el foco vuelve a su botón', async ({
    page,
  }) => {
    // Hallado en la revisión del 2026-09-22. Con la ficha convertida en
    // diálogo, abrir encima «Cambiar correo» la desactivaba, y su limpieza
    // devolvía el foco a la tabla de DETRÁS. El sub-diálogo apuntaba ese sitio
    // como su origen y, al cerrarse, mandaba el foco allí: la ficha seguía
    // abierta, pero quien usa teclado ya no estaba en ella.
    await entrarComoPersonal(page, 'admin')
    await page.goto('/admin/users')
    await esperarQuietud(page)
    await (await botonDeLaFichaDelSegundoEstudiante(page)).focus()
    await page.keyboard.press('Enter')
    const ficha = page.getByRole('dialog', { name: /Detalle de usuario/ })
    await expect(ficha).toBeVisible()
    await esperarQuietud(page)

    // Desde el 2026-10-17 «Cambiar correo» vive en «Acciones sobre la cuenta»
    // (P10): el desplegable devuelve el foco a su botón antes de abrir el
    // diálogo, y es ahí adonde tiene que volver.
    const acciones = ficha.getByRole('button', { name: 'Acciones sobre la cuenta' })
    await acciones.focus()
    await page.keyboard.press('Enter')
    await page.keyboard.press('Tab')
    await expect(ficha.getByRole('button', { name: 'Cambiar correo' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('dialog')).toHaveCount(2)
    await page.keyboard.press('Escape')
    await expect(
      page.getByRole('dialog'),
      'Escape debe cerrar solo el diálogo de encima',
    ).toHaveCount(1)
    await expect(acciones, 'el foco no volvió al botón que abrió el diálogo').toBeFocused()
  })

  test('las dos fichas se anuncian con un nombre que no cambia mientras cargan', async ({
    page,
  }) => {
    // El nombre de un diálogo se anuncia cuando entra el foco, y el foco entra
    // ANTES de que lleguen los datos. Un nombre que incluya el título cargado
    // se oye como «Detalle de usuario, Cargando…» y ya no se corrige.
    await entrarComoPersonal(page, 'admin')
    await page.goto('/admin/users')
    await (await botonDeLaFichaDelSegundoEstudiante(page)).click()
    await expect(
      page.getByRole('dialog', { name: 'Detalle de usuario', exact: true }),
    ).toBeVisible()
  })

  test('al cerrar la acción masiva, el foco vuelve a «Acciones»', async ({ page }) => {
    // El botón que abre el diálogo vive dentro del desplegable, que se cierra
    // al elegir: el foco caía al <body> y, al cerrar el diálogo, volvía allí.
    // El siguiente tabulador reempezaba desde el enlace de salto.
    await entrarComoPersonal(page, 'admin')
    await page.goto('/admin/users')
    await page.locator('tbody input[type=checkbox]:not([disabled])').first().check()
    const acciones = page.getByRole('button', { name: 'Acciones' })
    await acciones.focus()
    await page.keyboard.press('Enter')
    await page.keyboard.press('Tab')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(acciones, 'el foco no volvió a «Acciones»').toBeFocused()
  })

  test('«Acciones» se recorre con Tab y se cierra con Escape, sin prometer un menú', async ({
    page,
  }) => {
    // Declaraba `role="menu"` sin atender a las flechas: al lector de
    // pantalla le prometía una navegación que no existía.
    await entrarComoPersonal(page, 'admin')
    await page.goto('/admin/users')
    await page.locator('tbody input[type=checkbox]:not([disabled])').first().check()

    const acciones = page.getByRole('button', { name: 'Acciones' })
    await acciones.focus()
    await page.keyboard.press('Enter')
    await expect(acciones).toHaveAttribute('aria-expanded', 'true')
    await expect(page.locator('[role="menu"], [role="menuitem"]')).toHaveCount(0)

    await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name: /Deshabilitar seleccionados/ })).toBeFocused()

    await page.keyboard.press('Escape')
    await expect(acciones).toHaveAttribute('aria-expanded', 'false')
    await expect(acciones, 'el foco no volvió al botón que abrió el panel').toBeFocused()
  })

  test('la ayuda se abre al recibir el foco y se cierra con Escape', async ({ page }) => {
    await entrarComoPersonal(page, 'admin')
    await page.goto('/admin/metrics')
    await esperarQuietud(page)
    await page.locator('.pista-info').first().focus()
    await expect(page.getByRole('tooltip')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('tooltip')).toHaveCount(0)
  })

  test('una tarjeta del Resumen lleva a su sección con el teclado', async ({ page }) => {
    // La tarjeta era un <button> con la ayuda dentro: un control dentro de
    // otro. Después, el botón fue el título. Desde el 2026-10-17 es un enlace
    // —navega— con el texto de adónde lleva, y su capa cubre la tarjeta.
    await entrarComoPersonal(page, 'admin')
    await page.goto('/admin')
    await esperarQuietud(page)
    await page
      .getByRole('region', { name: 'Reportes sin atender' })
      .getByRole('link', { name: /Abrir los reportes/ })
      .focus()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/admin\/reports$/)
  })

  test('«Cambiar contraseña» se abre sin ratón, retiene el foco y lo devuelve', async ({
    page,
  }) => {
    await entrarComoPersonal(page, 'clinical_reviewer')
    await page.goto('/admin/safety-events')
    await esperarQuietud(page)
    const boton = page.getByRole('button', { name: 'Cambiar contraseña' })
    await boton.focus()
    await page.keyboard.press('Enter')
    const dialogo = page.getByRole('dialog', { name: 'Cambiar contraseña' })
    await expect(dialogo).toBeVisible()

    // Una vuelta completa de tabulador no sale del diálogo.
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab')
      expect(
        await dialogo.evaluate((d) => d.contains(document.activeElement)),
        `el foco salió del diálogo en la pulsación ${i + 1}`,
      ).toBe(true)
    }

    await page.keyboard.press('Escape')
    await expect(dialogo).toBeHidden()
    await expect(boton, 'el foco no volvió al botón que abrió el diálogo').toBeFocused()
  })

  test('en un móvil, el menú cerrado no recibe el foco del teclado, y abierto sí', async ({
    page,
  }) => {
    // Cerrado, el menú no desaparece: se desplaza fuera de la pantalla. Medido
    // el 2026-10-13 a 390 px: 10 de las 14 primeras pulsaciones del tabulador
    // caían en enlaces que no se ven. Es el defecto que tuvo el cajón del
    // estudiante (`foco-cajon.spec.ts`), con el mismo arreglo: `inert`
    // mientras está cerrado.
    const contarEnElMenu = async (tecla: 'Tab' | 'Shift+Tab', pulsaciones: number) => {
      let dentro = 0
      for (let i = 0; i < pulsaciones; i++) {
        await page.keyboard.press(tecla)
        const enElMenu = await page.evaluate(() => {
          const menu = document.querySelector('aside.admin-sidebar')
          return !!(menu && document.activeElement && menu.contains(document.activeElement))
        })
        if (enElMenu) dentro++
      }
      return dentro
    }
    await page.setViewportSize({ width: 390, height: 844 })
    await entrarComoPersonal(page, 'admin')
    await page.goto('/admin/users')
    await esperarQuietud(page)
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())

    expect(await contarEnElMenu('Tab', 14), 'el foco entró en el menú cerrado').toBe(0)

    // El contrapunto: sin él, un menú inerte siempre pasaría lo de arriba y
    // se quedaría sin teclado también abierto. El menú va antes que su botón
    // en el documento, así que desde el botón se entra hacia atrás.
    const abrirMenu = page.getByRole('button', { name: 'Abrir menú lateral' })
    await abrirMenu.click()
    await esperarQuietud(page)
    await abrirMenu.focus()
    expect(
      await contarEnElMenu('Shift+Tab', 3),
      'el menú abierto no recibe el foco',
    ).toBeGreaterThan(0)
  })

  test('en un móvil, al cerrarse el menú con el foco dentro, el foco pasa al botón que lo abre', async ({
    page,
  }) => {
    // Cerrado, el menú es inerte, y lo inerte no puede tener el foco: sin
    // llevarlo antes al botón, el navegador lo soltaba en el documento.
    await page.setViewportSize({ width: 390, height: 844 })
    await entrarComoPersonal(page, 'admin')
    await page.goto('/admin/users')
    const abrirMenu = page.getByRole('button', { name: 'Abrir menú lateral' })
    const metricas = page.getByRole('link', { name: 'Métricas' })

    // Con Escape.
    await abrirMenu.click()
    await metricas.focus()
    await page.keyboard.press('Escape')
    await expect(abrirMenu, 'Escape dejó el foco en el menú cerrado').toBeFocused()

    // Y al navegar desde un enlace del menú, que también lo cierra.
    await abrirMenu.click()
    await metricas.focus()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/admin\/metrics$/)
    await expect(abrirMenu, 'navegar dejó el foco en el menú cerrado').toBeFocused()
  })

  test('el revisor clínico no entra en las páginas del administrador', async ({ page }) => {
    await entrarComoPersonal(page, 'clinical_reviewer')
    // `RoleGuard` lo manda a /403 a propósito: es una ruta de solo
    // administrador, y quien llega ahí por un enlace debe saber que no tiene
    // acceso, no aterrizar en otra página sin explicación.
    await page.goto('/admin/users')
    await expect(page).toHaveURL(/\/403$/)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Acceso denegado')
  })
})
