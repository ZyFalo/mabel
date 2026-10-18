import { expect, test, type Page } from './fixtures'
import {
  PAGINAS,
  encabezados,
  entrarComoPersonal,
  esperarQuietud,
  saltosDeNivel,
  violacionesAxe,
} from './apoyo-panel'

/**
 * El panel de administración, página por página: accesibilidad y estructura.
 *
 * La Fase 5 de la reforma del panel partió el 2026-09-22 de 271 nodos con
 * fallo de axe en 22 pantallas —208 de ellos de contraste, 46 de tamaño de
 * objetivo—, de un título de pestaña que decía «Mabel» en las ocho páginas y
 * de cinco pestañas de Métricas que saltaban de h1 a h3. Todo quedó en cero;
 * esto es lo que impide que vuelva.
 *
 * Requiere el entorno local levantado (ver playwright.config.ts) y una cuenta
 * activa de cada rol de personal en la base: ver `apoyo-panel.ts`.
 */

for (const ancho of [1440, 768]) {
  test.describe(`a ${ancho} px`, () => {
    test.use({ viewport: { width: ancho, height: 900 } })

    for (const { ruta, nombre, rol } of PAGINAS) {
      const quien = rol === 'clinical_reviewer' ? ' · revisión clínica' : ''
      test(`${nombre}${quien}`, async ({ page }) => {
        await entrarComoPersonal(page, rol)
        await page.goto(ruta)
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

        // La pestaña dice dónde se está (WCAG 2.4.2).
        await expect(page).toHaveTitle(`${nombre} · Panel administrativo · Mabel IA`)

        const hs = await encabezados(page)
        expect(
          hs.filter((h) => h.nivel === 1),
          'exactamente un h1',
        ).toHaveLength(1)
        expect(saltosDeNivel(hs), 'sin saltos de nivel entre encabezados').toEqual([])

        const v = await violacionesAxe(page)
        expect(v, `\n${v.join('\n')}\n`).toEqual([])
      })
    }
  })
}

test.describe('Métricas, pestaña por pestaña', () => {
  // La primera pestaña ya la mide la prueba de la página. Estas cuatro
  // pintan gráficas y tablas distintas, y cuatro de las cinco saltaban de h1
  // a h3 porque `ChartCard` fijaba siempre el nivel.
  for (const pestana of ['Bienestar', 'Rendimiento', 'Seguridad']) {
    test(pestana, async ({ page }) => {
      await entrarComoPersonal(page, 'admin')
      await page.goto('/admin/metrics')
      await page.getByRole('tab', { name: pestana }).click()
      await expect(page.getByRole('tab', { name: pestana })).toHaveAttribute(
        'aria-selected',
        'true',
      )

      expect(saltosDeNivel(await encabezados(page)), 'sin saltos de nivel').toEqual([])
      const v = await violacionesAxe(page)
      expect(v, `\n${v.join('\n')}\n`).toEqual([])
    })
  }
})

test.describe('El arnés de axe', () => {
  /** Mete un elemento, hecho con el DOM, al principio de la página. */
  async function meter(page: Page, crear: () => void) {
    await entrarComoPersonal(page, 'admin')
    await page.goto('/admin/users')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await page.evaluate(crear)
  }

  test('ve un aria-label que el lector no lee', async ({ page }) => {
    // El defecto de ⑬-N2 en pequeño: axe lo deja en «incompleto», y con
    // `resultTypes: ['violations']` el arnés no lo veía (mutación D1P-M9).
    await meter(page, () => {
      const distintivo = document.createElement('span')
      distintivo.setAttribute('aria-label', '4 — Alta')
      distintivo.textContent = '4'
      document.querySelector('.pagina-del-panel')?.prepend(distintivo)
    })
    const v = await violacionesAxe(page)
    expect(v.join('\n')).toMatch(/aria-prohibited-attr \(incompleto\)/)
  })

  test('no cuenta un contraste que axe no sabe medir', async ({ page }) => {
    // Sobre un degradado, axe deja el contraste en «incompleto»: no es un
    // fallo del panel, y el arnés no lo cuenta.
    await meter(page, () => {
      const parrafo = document.createElement('p')
      parrafo.textContent = 'Un texto sobre una imagen de fondo'
      parrafo.style.backgroundImage = 'linear-gradient(#a51916, #1a1110)'
      parrafo.style.color = '#ffffff'
      parrafo.style.padding = '8px'
      document.querySelector('.pagina-del-panel')?.prepend(parrafo)
    })
    const v = await violacionesAxe(page)
    expect(v.join('\n')).not.toMatch(/color-contrast/)
    // Y axe sí lo dejó en «incompleto»: si no, esta prueba no probaría nada.
    const incompletos = await page.evaluate(async () => {
      const axe = (
        window as unknown as {
          axe: {
            run: (
              contexto: Document,
              opciones: object,
            ) => Promise<{ incomplete: Array<{ id: string }> }>
          }
        }
      ).axe
      const r = await axe.run(document, {
        runOnly: { type: 'rule', values: ['color-contrast'] },
        resultTypes: ['incomplete'],
      })
      return r.incomplete.map((i) => i.id)
    })
    expect(incompletos).toContain('color-contrast')
  })
})

test('el primer tabulador ofrece saltar al contenido, y el salto llega', async ({ page }) => {
  // Sin esto, antes de la primera fila de una tabla había que atravesar el
  // menú entero, la miga de pan y el botón de salir, en cada página.
  await entrarComoPersonal(page, 'admin')
  await page.goto('/admin/users')
  await esperarQuietud(page)

  await page.keyboard.press('Tab')
  const salto = page.getByRole('link', { name: 'Saltar al contenido principal' })
  await expect(salto).toBeFocused()
  await expect(salto, 'escondido hasta recibir el foco, y visible al recibirlo').toBeInViewport()

  await page.keyboard.press('Enter')
  await expect(page.locator('main#contenido-principal')).toBeFocused()
})

test('las utilidades de Tailwind llegan a botones y campos', async ({ page }) => {
  // `index.css` tuvo hasta el 2026-09-22 un reset de controles SIN capa
  // (`button, input, select, textarea { font: inherit; color: inherit }`).
  // Lo que no tiene capa gana a todas las utilidades, así que ningún
  // `text-*` ni `font-*` puesto en un control hacía nada: los botones
  // primarios se pintaban con texto casi negro sobre rojo, a 2,4:1.
  //
  // Se mide con dos gemelos colgados DEL MISMO PADRE que el control: uno
  // con sus clases y otro sin ninguna. Si las clases cambian una propiedad
  // respecto al gemelo desnudo, es que la piden, y entonces el control tiene
  // que pintarla igual. Si no la cambian, se hereda y no se mide: la primera
  // versión de esta prueba comparaba contra el <body> y denunció como
  // anulados el rojo y el peso que las «×» de Configuración heredan de su
  // píldora a propósito.
  await entrarComoPersonal(page, 'admin')
  for (const ruta of ['/admin/metrics', '/admin/config']) {
    await page.goto(ruta)
    await esperarQuietud(page)
    const anuladas = await page.evaluate(() => {
      const PROPIEDADES = ['color', 'font-size', 'font-weight', 'font-family']
      const fuera: string[] = []
      for (const el of document.querySelectorAll<HTMLElement>('button, input, select, textarea')) {
        const clases = [...el.classList].filter((c) => /^(text|font)-/.test(c))
        if (clases.length === 0 || !el.parentElement) continue
        const conClases = document.createElement('span')
        conClases.className = clases.join(' ')
        const desnudo = document.createElement('span')
        el.parentElement.append(conClases, desnudo)
        const pide = getComputedStyle(conClases)
        const hereda = getComputedStyle(desnudo)
        const pinta = getComputedStyle(el)
        for (const p of PROPIEDADES) {
          const quiere = pide.getPropertyValue(p)
          if (quiere === hereda.getPropertyValue(p)) continue // no la piden las clases
          if (el.style.getPropertyValue(p)) continue // el estilo en línea manda, a propósito
          if (quiere !== pinta.getPropertyValue(p)) {
            const nombre = (el.textContent || el.getAttribute('aria-label') || el.tagName).trim()
            fuera.push(
              `«${nombre.slice(0, 30)}» ${p}: pide ${quiere}, pinta ${pinta.getPropertyValue(p)}`,
            )
          }
        }
        conClases.remove()
        desnudo.remove()
      }
      return fuera
    })
    expect(anuladas, `${ruta}:\n${anuladas.join('\n')}`).toEqual([])
  }
})
