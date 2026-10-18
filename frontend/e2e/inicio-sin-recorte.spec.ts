import { test, expect } from '@playwright/test'
import { entrarComoEstudiante } from './apoyo'

const CORREO = process.env.E2E_EMAIL ?? 'estudiante@est.umb.edu.co'
const CLAVE = process.env.E2E_PASSWORD ?? 'Estudiante2026'

/**
 * Inicio no se corta por arriba en el móvil (DEF-02, 2026-10-17).
 *
 * La columna de Inicio centraba con `justify-content: center` un contenido más
 * alto que la pantalla, y lo que sobraba quedaba por ENCIMA del borde, donde
 * no se llega desplazando: con la altura de un iPhone 14 la cara de Mabel se
 * cortaba 84 px, y 242 a 320 × 568. `responsive.spec.ts` medía Inicio a 320 y
 * a 375 de ancho, pero con alturas en las que cabía, así que no lo vio.
 *
 * Se mide lo que se ve: con el contenedor arriba del todo, nada empieza por
 * encima de él; y desplazando hasta el fondo, el pie se alcanza.
 */
for (const tamano of [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
]) {
  test(`Inicio arranca arriba y se recorre entero · ${tamano.width} × ${tamano.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(tamano)
    await entrarComoEstudiante(page, CORREO, CLAVE)
    await page.goto('/home')
    await page.waitForSelector('h1')
    await page.waitForTimeout(600)

    const medida = await page.evaluate(() => {
      const h1 = document.querySelector('h1') as HTMLElement
      let columna = h1.parentElement as HTMLElement
      while (columna && getComputedStyle(columna).overflowY !== 'auto') {
        columna = columna.parentElement as HTMLElement
      }
      columna.scrollTop = 0
      const borde = columna.getBoundingClientRect().top
      // Lo primero de la columna: el retrato de Mabel (o el escudo, si se
      // ocultó), sin contar los flotantes (el SOS) ni la capa de «Conectando».
      const flujo = [...columna.querySelectorAll<HTMLElement>('*')].filter((el) => {
        const cs = getComputedStyle(el)
        return cs.position !== 'fixed' && cs.position !== 'absolute' && el.getBoundingClientRect().height > 0
      })
      const arriba = Math.min(...flujo.map((el) => el.getBoundingClientRect().top))
      columna.scrollTop = columna.scrollHeight
      const pie = [...columna.querySelectorAll('span')].find((s) =>
        s.textContent?.includes('Mabel no reemplaza la atención profesional'),
      ) as HTMLElement
      const fondo = pie.getBoundingClientRect().bottom
      return { recorte: Math.round(borde - arriba), sobraAbajo: Math.round(fondo - window.innerHeight) }
    })

    expect(medida.recorte, `el contenido empieza ${medida.recorte} px por encima del borde`).toBeLessThanOrEqual(0)
    expect(medida.sobraAbajo, 'desplazando hasta el fondo no se llega al pie').toBeLessThanOrEqual(0)
  })
}
