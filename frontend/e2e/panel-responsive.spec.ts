import { expect, test, type Page } from './fixtures'
import {
  botonDeLaFichaDelSegundoEstudiante,
  entrarComoPersonal,
  esperarQuietud,
  type RolDePersonal,
} from './apoyo-panel'
import {
  TAMANOS_DEL_PANEL,
  defectos,
  medirPantalla,
  ponerTamano,
  type Medidas,
  type Tamano,
} from './medidas-de-pantalla'

/**
 * El panel entero, en los 17 tamaños de la decisión 51 del PO: del teléfono
 * de 320 px a la pantalla de 2560 (cambio `repaso-del-panel`, 2026-10-18).
 *
 * Cada pantalla se carga una vez, se lleva al estado que se mide (una fila
 * desplegada, la ficha con su desplegable, el menú del móvil) y se recorren
 * los tamaños cambiando la ventana: el panel responde al cambio con
 * `useMediaQuery` y `ResizeObserver`, como respondería al girar el teléfono.
 * En cada tamaño, las seis mediciones de `medidas-de-pantalla.ts`.
 *
 * Lo primero que encontró, el 2026-10-18: en Configuración, bajo 640 px, las
 * filas de «Líneas de crisis» y la tabla de «Estado del sistema» no cabían,
 * y la sección, que recorta para redondear sus esquinas, escondía el botón
 * «Eliminar» y medio valor. No había desplazamiento lateral que lo delatara,
 * ni axe lo ve.
 *
 * Solo Chromium: WebKit no está instalado ni declarado en `playwright.config.ts`.
 * Requiere la base sembrada (`backend/scripts/sembrar_e2e.py`, que `npx
 * playwright test` lanza antes de la primera prueba) y el personal entra con un
 * token firmado: ver `apoyo-panel.ts`. Las pantallas que necesitan una fila (un
 * evento, un reporte) la tienen siempre: si falta, la prueba falla y dice cuál,
 * en vez de saltarse y dejar en verde algo que no se midió.
 */

interface Pantalla {
  nombre: string
  rol: RolDePersonal
  ruta: string
  /** Lo que se hace, con la página cargada, para llegar al estado que se mide. */
  preparar?: (page: Page) => Promise<void>
  /** Hasta qué ancho se mide: el menú del móvil no existe por encima de 768 px. */
  hasta?: number
}

/** Pasa la cola a la lista y espera a que la lista esté pintada. */
async function verLaLista(page: Page) {
  const pestana = page.getByRole('tab', { name: 'Lista de eventos' })
  await pestana.click()
  await expect(pestana).toHaveAttribute('aria-selected', 'true')
  await esperarQuietud(page)
}

/** Despliega la primera fila de la tabla, o el primer grupo de la cola. */
async function desplegarLaPrimera(page: Page) {
  // El botón de los filtros plegados también lleva `aria-expanded`.
  const fila = page
    .locator('main button[aria-expanded="false"]:not(.filtros-plegables__boton)')
    .first()
  await expect(
    fila,
    'la pantalla no tiene ninguna fila que desplegar: la siembra debería haber dejado alguna',
  ).toBeVisible()
  await fila.click()
  await esperarQuietud(page)
}

const PANTALLAS: Pantalla[] = [
  { nombre: 'Resumen', rol: 'admin', ruta: '/admin' },
  {
    nombre: 'Eventos de seguridad, con una fila desplegada',
    rol: 'admin',
    ruta: '/admin/safety-events',
    preparar: desplegarLaPrimera,
  },
  {
    nombre: 'Reportes, con una fila desplegada',
    rol: 'admin',
    ruta: '/admin/reports',
    preparar: desplegarLaPrimera,
  },
  { nombre: 'Usuarios', rol: 'admin', ruta: '/admin/users' },
  {
    nombre: 'Usuarios, con la ficha y su desplegable abiertos',
    rol: 'admin',
    ruta: '/admin/users',
    preparar: async (page) => {
      await (await botonDeLaFichaDelSegundoEstudiante(page)).click()
      const ficha = page.getByRole('dialog', { name: /Detalle de usuario/ })
      await expect(ficha).toBeVisible()
      await ficha.getByRole('button', { name: 'Acciones sobre la cuenta' }).click()
      await expect(ficha.getByRole('button', { name: 'Cambiar correo' })).toBeVisible()
    },
  },
  ...['Uso', 'Bienestar', 'Rendimiento', 'Seguridad'].map(
    (pestana): Pantalla => ({
      nombre: `Métricas, pestaña ${pestana}`,
      rol: 'admin',
      ruta: '/admin/metrics',
      preparar: async (page) => {
        await page.getByRole('tab', { name: pestana }).click()
        await expect(page.getByRole('tab', { name: pestana })).toHaveAttribute(
          'aria-selected',
          'true',
        )
        await esperarQuietud(page)
      },
    }),
  ),
  { nombre: 'Configuración', rol: 'admin', ruta: '/admin/config' },
  { nombre: 'Bitácora', rol: 'admin', ruta: '/admin/logs' },
  {
    nombre: 'el menú del móvil, abierto',
    rol: 'admin',
    ruta: '/admin/users',
    hasta: 768,
    preparar: async (page) => {
      await page.getByRole('button', { name: 'Abrir menú lateral' }).click()
      await esperarQuietud(page)
    },
  },
  {
    nombre: 'la cola, con una conversación desplegada',
    rol: 'clinical_reviewer',
    ruta: '/admin/safety-events',
    preparar: desplegarLaPrimera,
  },
  {
    nombre: 'la cola en lista',
    rol: 'clinical_reviewer',
    ruta: '/admin/safety-events',
    preparar: async (page) => {
      await verLaLista(page)
    },
  },
  {
    nombre: 'la ficha del estudiante',
    rol: 'clinical_reviewer',
    ruta: '/admin/safety-events',
    preparar: async (page) => {
      await verLaLista(page)
      await desplegarLaPrimera(page)
      // La identidad llega con su propia petición al desplegar.
      const verFicha = page.getByRole('button', { name: /Ver ficha del estudiante/ }).first()
      await expect(
        verFicha,
        'el primer evento de la cola no tiene estudiante: todos los que deja la siembra lo tienen',
      ).toBeVisible({ timeout: 10_000 })
      await verFicha.click()
      await expect(
        page.getByRole('dialog', { name: 'Ficha del estudiante', exact: true }),
      ).toBeVisible()
      await esperarQuietud(page)
    },
  },
]

/** Entra, abre la pantalla en el primer tamaño y la deja en el estado que se mide. */
async function abrir(page: Page, p: Pantalla, inicial: Tamano) {
  await page.setViewportSize({ width: inicial.ancho, height: inicial.alto })
  await entrarComoPersonal(page, p.rol)
  await page.goto(p.ruta)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await esperarQuietud(page)
  if (p.preparar) await p.preparar(page)
}

test('los títulos caen en el mismo sitio en las siete páginas', async ({ page }) => {
  // DEF-11: cada página tenía su contenedor, de 1440, 1200 o 1180 px, y al
  // pasar de una a otra el título saltaba 10 o 20 px. Se mide en escritorio
  // y en un teléfono, donde el margen también depende del ancho.
  test.setTimeout(120_000)
  await entrarComoPersonal(page, 'admin')
  for (const t of [
    { ancho: 1440, alto: 900 },
    { ancho: 390, alto: 844 },
  ]) {
    await page.setViewportSize({ width: t.ancho, height: t.alto })
    const sitios: string[] = []
    for (const ruta of [
      '/admin',
      '/admin/safety-events',
      '/admin/reports',
      '/admin/users',
      '/admin/metrics',
      '/admin/config',
      '/admin/logs',
    ]) {
      await page.goto(ruta)
      const titulo = page.getByRole('heading', { level: 1 })
      await expect(titulo).toBeVisible()
      await esperarQuietud(page)
      const caja = await titulo.boundingBox()
      sitios.push(`${Math.round(caja?.x ?? -1)}`)
    }
    expect(new Set(sitios).size, `a ${t.ancho} px el título empieza en ${sitios.join(', ')}`).toBe(
      1,
    )
  }
})

test('el documento no se desplaza en vertical: lo que desplaza es <main>', async ({ page }) => {
  // Barrido del 2026-12-02: a 390×844, el texto `sr-only` de cada tarjeta de
  // Usuarios se colocaba respecto a la página, fuera de <main>, y estiraba el
  // documento hasta 3970 px; al acabar la lista, la página seguía bajando en
  // blanco. La matriz de los 17 tamaños mide el desplazamiento lateral, no
  // este. Se mide en el teléfono y en la tableta, donde las tablas son
  // tarjetas, y en escritorio.
  test.setTimeout(120_000)
  await entrarComoPersonal(page, 'admin')
  const crecen: string[] = []
  for (const t of [
    { ancho: 390, alto: 844 },
    { ancho: 768, alto: 1024 },
    { ancho: 1440, alto: 900 },
  ]) {
    await page.setViewportSize({ width: t.ancho, height: t.alto })
    for (const ruta of [
      '/admin',
      '/admin/safety-events',
      '/admin/reports',
      '/admin/users',
      '/admin/metrics',
      '/admin/config',
      '/admin/logs',
    ]) {
      await page.goto(ruta)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await esperarQuietud(page)
      const sobra = await page.evaluate(
        () => document.documentElement.scrollHeight - document.documentElement.clientHeight,
      )
      if (sobra > 1) crecen.push(`${t.ancho}×${t.alto} ${ruta}: ${sobra} px de más`)
    }
  }
  expect(crecen, `\n${crecen.join('\n')}\n`).toEqual([])
})

test('en el móvil, el menú cerrado no asoma por el borde', async ({ page }) => {
  // Guardado a la izquierda, el cajón dejaba asomar su sombra: una franja
  // gris de 24 px en el borde de cada página. Abierto, la sombra sí va.
  await page.setViewportSize({ width: 390, height: 844 })
  await entrarComoPersonal(page, 'admin')
  await page.goto('/admin')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await esperarQuietud(page)
  const menu = page.locator('.admin-sidebar')
  expect(await menu.evaluate((el) => getComputedStyle(el).boxShadow)).toBe('none')
  await page.getByRole('button', { name: 'Abrir menú lateral' }).click()
  await esperarQuietud(page)
  expect(await menu.evaluate((el) => getComputedStyle(el).boxShadow)).not.toBe('none')
})

test.describe('Los 17 tamaños', () => {
  for (const p of PANTALLAS) {
    const quien = p.rol === 'clinical_reviewer' ? ' · revisión clínica' : ''
    test(`${p.nombre}${quien}`, async ({ page }) => {
      test.setTimeout(180_000)
      const tamanos = TAMANOS_DEL_PANEL.filter((t) => !p.hasta || t.ancho <= p.hasta)
      // Se abre en escritorio, donde está todo a la vista, y se recorre la
      // matriz; el menú del móvil, en su primer tamaño, porque solo existe ahí.
      await abrir(page, p, p.hasta ? tamanos[0] : { ancho: 1440, alto: 900 })
      const fallos: string[] = []
      for (const t of tamanos) {
        await ponerTamano(page, t)
        const encontrados = defectos(await medirPantalla(page, t))
        fallos.push(...encontrados.map((d) => `${t.ancho}×${t.alto} · ${d}`))
      }
      expect(fallos, `\n${fallos.join('\n')}\n`).toEqual([])
    })
  }
})

/**
 * Cada medición, contra su defecto metido en una pantalla de verdad. Sin
 * esto, una medición que no ve nada daría la matriz entera en verde: la
 * primera versión no veía las filas de Configuración por mirar un antepasado
 * que no las recortaba (mutaciones D1P-M34).
 */
test.describe('Las mediciones ven el defecto', () => {
  /**
   * Mete el HTML al principio de la página del panel y mide en ese tamaño.
   *
   * Los estilos van en `data-estilo` y se ponen con `style.cssText`: un
   * atributo `style` escrito en el HTML lo bloquea la política de contenido
   * del build (`E2E_BUILD=1`), y lo que se pone por el CSSOM no.
   * `estiloDeLaPagina` se le añade al contenedor de la página.
   */
  async function medirConDefecto(
    page: Page,
    t: Tamano,
    html: string,
    estiloDeLaPagina = '',
  ): Promise<Medidas> {
    await page.setViewportSize({ width: t.ancho, height: t.alto })
    await entrarComoPersonal(page, 'admin')
    await page.goto('/admin/users')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await esperarQuietud(page)
    await page.evaluate(
      ([h, estilo]) => {
        const pagina = document.querySelector<HTMLElement>('.pagina-del-panel')
        if (!pagina) throw new Error('no hay .pagina-del-panel')
        const caja = document.createElement('div')
        caja.innerHTML = h
        for (const el of caja.querySelectorAll<HTMLElement>('[data-estilo]')) {
          el.style.cssText = el.dataset.estilo ?? ''
        }
        pagina.prepend(caja)
        pagina.style.cssText += estilo
      },
      [html, estiloDeLaPagina],
    )
    await ponerTamano(page, t)
    return medirPantalla(page, t)
  }

  const MOVIL = { ancho: 390, alto: 844 }

  test('el desplazamiento lateral', async ({ page }) => {
    const m = await medirConDefecto(
      page,
      MOVIL,
      '<div data-estilo="width: 2000px; height: 8px"></div>',
    )
    expect(m.lateral.join('\n')).toMatch(/<main[.>].*: 2\d{3} px de contenido/)
  })

  test('dos controles que se pisan', async ({ page }) => {
    const m = await medirConDefecto(
      page,
      MOVIL,
      `<div data-estilo="position: relative; height: 48px">
        <button data-estilo="position: absolute; left: 0; top: 0; width: 140px; height: 40px">Uno inyectado</button>
        <button data-estilo="position: absolute; left: 60px; top: 6px; width: 140px; height: 40px">Dos inyectado</button>
      </div>`,
    )
    expect(m.solapes.join('\n')).toMatch(/Uno inyectado.*Dos inyectado.*se pisan/)
  })

  test('un texto cortado, y la elipsis con su título no lo es', async ({ page }) => {
    const m = await medirConDefecto(
      page,
      MOVIL,
      `<p data-estilo="width: 90px; overflow: hidden; white-space: nowrap">Un texto que no cabe en su caja</p>
       <p title="Otro texto que lleva su título" data-estilo="width: 90px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis">Otro texto que lleva su título</p>`,
    )
    const cortados = m.cortado.join('\n')
    expect(cortados).toMatch(/Un texto que no cabe.*se corta de lado/)
    expect(cortados).not.toContain('Otro texto que lleva su título')
  })

  test('un control recortado, y otro antes del principio de lo que desplaza', async ({ page }) => {
    const m = await medirConDefecto(
      page,
      MOVIL,
      `<div data-estilo="position: relative; overflow: hidden; width: 160px; height: 44px">
        <button data-estilo="position: absolute; left: 110px; top: 2px; width: 100px; height: 40px">Recortado</button>
      </div>
      <div data-estilo="display: flex; justify-content: center; overflow-x: auto; width: 160px">
        <button data-estilo="flex: none; width: 320px; height: 40px">Centrado y más ancho</button>
      </div>`,
    )
    const inalcanzables = m.inalcanzable.join('\n')
    expect(inalcanzables).toMatch(/Recortado.*queda recortado/)
    expect(inalcanzables).toMatch(/Centrado y más ancho.*antes del principio/)
  })

  test('una zona táctil pequeña, y el enlace dentro de una frase no lo es', async ({ page }) => {
    const m = await medirConDefecto(
      page,
      MOVIL,
      `<div data-estilo="display: flex; gap: 2px">
        <button aria-label="Pequeño uno" data-estilo="width: 16px; height: 16px; padding: 0; min-width: 0; min-height: 0"></button>
        <button aria-label="Pequeño dos" data-estilo="width: 16px; height: 16px; padding: 0; min-width: 0; min-height: 0"></button>
      </div>
      <p>Se lee <a href="#frase">el enlace de la frase</a> y se sigue leyendo.</p>`,
    )
    const tactiles = m.tactil.join('\n')
    expect(tactiles).toMatch(/Pequeño uno.*16×16 px/)
    expect(tactiles).not.toContain('el enlace de la frase')
  })

  test('a 2560 px, una página que se estira', async ({ page }) => {
    const m = await medirConDefecto(
      page,
      { ancho: 2560, alto: 1440 },
      '',
      'max-width: none; margin: 0;',
    )
    expect(m.ancho.join('\n')).toMatch(/la página mide \d{4} px/)
  })
})
