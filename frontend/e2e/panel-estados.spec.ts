import { expect, test, type Page } from '@playwright/test'
import { entrarComoPersonal, esperarQuietud, violacionesAxe } from './apoyo-panel'

/**
 * El panel con sus capas abiertas, y lo que se hace con el teclado.
 *
 * `panel-accesibilidad.spec.ts` mide las páginas en reposo. Aquí se miden los
 * ESTADOS, que es donde más se escondían los fallos: el verde y el ámbar de
 * la pestaña Estudio solo se pintan con datos del estudio, los diálogos de
 * reactivar y eliminar solo con una cuenta desactivada, y el aviso ámbar del
 * cambio de rol solo al abrirlo.
 *
 * La segunda mitad mide lo que axe no ve: que la ficha de un estudiante se
 * pueda abrir sin ratón, que un desplegable se cierre con Escape y devuelva
 * el foco, que la ayuda responda al teclado.
 *
 * Nada de esto escribe en la base. Los estados que necesitan datos que la base
 * local no tiene —una cuenta desactivada, resultados del estudio, un servidor
 * caído— se simulan en el navegador, respondiendo en lugar del backend.
 */

async function sinViolaciones(page: Page) {
  const v = await violacionesAxe(page)
  expect(v, `\n${v.join('\n')}\n`).toEqual([])
}

/** Abre la ficha de la primera cuenta de estudiante del listado. */
async function abrirFicha(page: Page) {
  await page
    .getByRole('button', { name: /abrir la ficha/ })
    .first()
    .click()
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

const RESULTADOS_DEL_ESTUDIO = {
  sus_distribution: [
    { bucket: '0-25', count: 1 },
    { bucket: '26-50', count: 3 },
    { bucket: '51-75', count: 10 },
    { bucket: '76-100', count: 16 },
  ],
  sus_mean_vs_target: { mean: 74.2, target: 70 },
  empathy_distribution: [
    { bucket: '1', count: 0 },
    { bucket: '2', count: 1 },
    { bucket: '3', count: 4 },
    { bucket: '4', count: 12 },
    { bucket: '5', count: 13 },
  ],
  pct_empathy_4_or_above: 83.3,
  cohens_d_estimate: 0.62,
  // Un grupo por cada estado de color: efecto grande (0,82), mediano (0,55),
  // pequeño (0,35) e insignificante (0,12) según la convención de Cohen,
  // diferencias a los dos lados, significativo y no, y un grupo sin prueba.
  wellbeing_pre_post_comparison: [
    {
      group: 'ánimo',
      n_paired: 28,
      n_excluded: 2,
      mean_pre: 5.1,
      mean_post: 6.4,
      diff: 1.3,
      cohens_d: 0.82,
      p_value: 0.003,
      test_used: 'paired_t',
      shapiro_p: 0.21,
      test_skipped_reason: null,
    },
    {
      group: 'energía',
      n_paired: 27,
      n_excluded: 3,
      mean_pre: 4.8,
      mean_post: 5.2,
      diff: 0.4,
      cohens_d: 0.35,
      p_value: 0.08,
      test_used: 'wilcoxon',
      shapiro_p: 0.02,
      test_skipped_reason: null,
    },
    {
      group: 'agobio',
      n_paired: 28,
      n_excluded: 2,
      mean_pre: 6.2,
      mean_post: 5.1,
      diff: -1.1,
      cohens_d: -0.55,
      p_value: 0.01,
      test_used: 'paired_t',
      shapiro_p: 0.4,
      test_skipped_reason: null,
    },
    {
      group: 'compañía',
      n_paired: 28,
      n_excluded: 2,
      mean_pre: 5.9,
      mean_post: 6.0,
      diff: 0.1,
      cohens_d: 0.12,
      p_value: 0.61,
      test_used: 'paired_t',
      shapiro_p: 0.3,
      test_skipped_reason: null,
    },
    {
      group: 'sueño',
      n_paired: 4,
      n_excluded: 26,
      mean_pre: null,
      mean_post: null,
      diff: null,
      cohens_d: null,
      p_value: null,
      test_used: null,
      shapiro_p: null,
      test_skipped_reason: 'Menos de 10 pares',
    },
  ],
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

  for (const accion of ['Cambiar correo', 'Deshabilitar cuenta', /revisión clínica/]) {
    test(`la ficha · ${accion}`, async ({ page }) => {
      await page.goto('/admin/users')
      const ficha = await abrirFicha(page)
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
      test.skip((await desplegar.count()) === 0, `la base local no tiene filas en ${nombre}`)
      await desplegar.click()
      await expect(page.locator('tbody button[aria-expanded="true"]')).toHaveCount(1)
      await sinViolaciones(page)
    })
  }
})

test.describe('Eventos de seguridad', () => {
  test('un grupo desplegado', async ({ page }) => {
    await entrarComoPersonal(page, 'admin')
    await page.goto('/admin/safety-events')
    await esperarQuietud(page)
    const grupo = page.locator('main button[aria-expanded="false"]').first()
    test.skip((await grupo.count()) === 0, 'la base local no tiene eventos de seguridad')
    await grupo.click()
    await sinViolaciones(page)
  })

  test('la vista de lista', async ({ page }) => {
    await entrarComoPersonal(page, 'admin')
    await page.goto('/admin/safety-events')
    await page.getByRole('tab', { name: 'Lista de eventos' }).click()
    await expect(page.getByRole('tab', { name: 'Lista de eventos' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    await sinViolaciones(page)
  })

  test('el servidor caído: explica el fallo y NO dice que no haya riesgo', async ({ page }) => {
    // El hallazgo más grave del review del 2026-09-21. La vista por sesión no
    // usa DataTable, así que la guarda de error de la tabla no la cubría, y
    // debajo del banner rojo se leía que nadie estaba en riesgo. Lo prueba
    // también `cola-de-crisis-al-fallar.test.tsx` en jsdom; aquí, en un
    // navegador, con el backend de verdad sustituido solo en esa ruta.
    await entrarComoPersonal(page, 'admin')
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

  test('la ficha del estudiante, vista por revisión clínica', async ({ page }) => {
    await entrarComoPersonal(page, 'clinical_reviewer')
    await page.goto('/admin/safety-events')
    await esperarQuietud(page)
    const verFicha = page.getByRole('button', { name: /Ver ficha del estudiante/ }).first()
    if ((await verFicha.count()) === 0) {
      await page.locator('main button[aria-expanded="false"]').first().click()
    }
    test.skip((await verFicha.count()) === 0, 'ningún evento de la base local tiene estudiante')
    await verFicha.click()
    await expect(
      page.getByRole('dialog', { name: 'Ficha del estudiante', exact: true }),
    ).toBeVisible()
    await sinViolaciones(page)
  })
})

test.describe('Otras capas', () => {
  test('Métricas · la pestaña Estudio con resultados', async ({ page }) => {
    // En local no hay resultados del estudio, así que sin esto las píldoras
    // de tamaño del efecto y los valores p no se pintan nunca, y nunca se
    // miden. Eran verde y ámbar a 3,2 y 2,2:1.
    await entrarComoPersonal(page, 'admin')
    await page.route('**/api/v1/admin/metrics/study?*', (r) =>
      r.fulfill({ json: RESULTADOS_DEL_ESTUDIO }),
    )
    await page.goto('/admin/metrics')
    await page.getByRole('tab', { name: 'Estudio' }).click()
    await expect(page.getByText('ánimo', { exact: true })).toBeVisible()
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

  test('Configuración · el texto completo desplegado', async ({ page }) => {
    await entrarComoPersonal(page, 'admin')
    await page.goto('/admin/config')
    await page
      .getByRole('button', { name: /Ver texto completo/ })
      .first()
      .click()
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

test.describe('Con el teclado', () => {
  test('la ficha de un estudiante se abre sin ratón, retiene el foco y lo devuelve', async ({
    page,
  }) => {
    // Hasta el 2026-09-22 la única forma de abrirla era pulsar la fila con el
    // ratón: una fila no recibe el foco. Y la ficha, aunque se declaraba
    // `aria-modal`, dejaba recorrer con el tabulador la tabla de detrás.
    await entrarComoPersonal(page, 'admin')
    await page.goto('/admin/users')
    await esperarQuietud(page)

    const correo = page.getByRole('button', { name: /abrir la ficha/ }).first()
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
    await page
      .getByRole('button', { name: /abrir la ficha/ })
      .first()
      .focus()
    await page.keyboard.press('Enter')
    const ficha = page.getByRole('dialog', { name: /Detalle de usuario/ })
    await expect(ficha).toBeVisible()
    await esperarQuietud(page)

    const cambiarCorreo = ficha.getByRole('button', { name: 'Cambiar correo' })
    await cambiarCorreo.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('dialog')).toHaveCount(2)
    await page.keyboard.press('Escape')
    await expect(
      page.getByRole('dialog'),
      'Escape debe cerrar solo el diálogo de encima',
    ).toHaveCount(1)
    await expect(cambiarCorreo, 'el foco no volvió al botón que abrió el diálogo').toBeFocused()
  })

  test('las dos fichas se anuncian con un nombre que no cambia mientras cargan', async ({
    page,
  }) => {
    // El nombre de un diálogo se anuncia cuando entra el foco, y el foco entra
    // ANTES de que lleguen los datos. Un nombre que incluya el título cargado
    // se oye como «Detalle de usuario, Cargando…» y ya no se corrige.
    await entrarComoPersonal(page, 'admin')
    await page.goto('/admin/users')
    await page
      .getByRole('button', { name: /abrir la ficha/ })
      .first()
      .click()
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
    // otro. Ahora el botón es el título y su capa cubre la tarjeta.
    await entrarComoPersonal(page, 'admin')
    await page.goto('/admin')
    await esperarQuietud(page)
    await page.getByRole('button', { name: 'Reportes sin atender' }).focus()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/admin\/reports$/)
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
