import { test, expect } from '@playwright/test'
import {
  TAMANOS,
  entrarComoEstudiante,
  crearSesion,
  buscarSolapamientos,
  buscarDesbordes,
  respuestaDelSaludo,
} from './apoyo'

const CORREO = process.env.E2E_EMAIL ?? 'estudiante@est.umb.edu.co'
const CLAVE = process.env.E2E_PASSWORD ?? 'Estudiante2026'

/**
 * Que nada tape a nada, en los anchos en los que se va a usar.
 *
 * El piloto será mayoritariamente en móvil y hasta ahora todo se había
 * validado en escritorio. El PO reportó dos solapamientos —el popover de
 * contexto inicial sobre la cabecera, y los botones de la cabecera
 * apretados entre sí— y estas pruebas buscan esos y los que no se han
 * visto todavía.
 *
 * Importa especialmente que no se tape el SOS: es el acceso a las líneas
 * de crisis, y un botón tapado ahí no es un defecto estético.
 */
test.describe('Sin solapamientos en móvil', () => {
  for (const t of TAMANOS) {
    test(`Inicio · ${t.nombre}`, async ({ page }) => {
      await page.setViewportSize({ width: t.width, height: t.height })
      await entrarComoEstudiante(page, CORREO, CLAVE)
      await page.goto('/home')
      await page.waitForSelector('h1', { timeout: 10_000 })
      await page.waitForTimeout(600)

      const solapes = await buscarSolapamientos(page)
      expect(solapes, `se pisan:\n${solapes.map((s) => `  «${s.a}» × «${s.b}» (${s.area}px²)`).join('\n')}`).toEqual([])

      const desbordes = await buscarDesbordes(page)
      expect(desbordes, `se salen de la pantalla:\n${JSON.stringify(desbordes, null, 2)}`).toEqual([])
    })
  }
})

/**
 * Chat y modo voz: donde el PO vio los solapamientos.
 *
 * Se prueban con el popover de contexto ABIERTO, que es la situación que
 * reportó: la cabecera lleva SOS, «Modo voz», el botón de información y
 * el menú, y en pantallas estrechas compiten por la misma esquina.
 */
test.describe('Chat y voz sin solapamientos', () => {
  for (const t of TAMANOS) {
    test(`Chat · ${t.nombre}`, async ({ page }) => {
      await page.setViewportSize({ width: t.width, height: t.height })
      const { token } = await entrarComoEstudiante(page, CORREO, CLAVE)
      const sesionId = await crearSesion(page, token)

      // El saludo lo escribe el modelo y aquí no se mide.
      await page.route(
        (url) => url.pathname.startsWith('/api/v1/') && url.pathname.endsWith('/greeting'),
        (r) => r.fulfill(respuestaDelSaludo(null)),
      )
      await page.goto(`/session/${sesionId}/chat`)
      await page.waitForTimeout(1200)
      // Si la vista desvía a otra ruta, lo que sigue mediría otra pantalla y
      // pasaría en verde sin haber mirado esta.
      expect(page.url(), 'la vista desvió a otra ruta: no se está midiendo la pantalla indicada').toContain(
        `/session/${sesionId}/chat`,
      )

      const solapes = await buscarSolapamientos(page)
      expect(solapes, `se pisan:\n${solapes.map((s) => `  «${s.a}» × «${s.b}» (${s.area}px²)`).join('\n')}`).toEqual([])

      const desbordes = await buscarDesbordes(page)
      expect(desbordes, `se salen:\n${JSON.stringify(desbordes, null, 2)}`).toEqual([])
    })

    test(`Modo voz · ${t.nombre}`, async ({ page }) => {
      await page.setViewportSize({ width: t.width, height: t.height })
      const { token } = await entrarComoEstudiante(page, CORREO, CLAVE)
      const sesionId = await crearSesion(page, token)

      // El saludo lo escribe el modelo y aquí no se mide.
      await page.route(
        (url) => url.pathname.startsWith('/api/v1/') && url.pathname.endsWith('/greeting'),
        (r) => r.fulfill(respuestaDelSaludo(null)),
      )
      await page.goto(`/session/${sesionId}/voice`)
      await page.waitForTimeout(1200)
      // Si la vista desvía a otra ruta, lo que sigue mediría otra pantalla y
      // pasaría en verde sin haber mirado esta.
      expect(page.url(), 'la vista desvió a otra ruta: no se está midiendo la pantalla indicada').toContain(
        `/session/${sesionId}/voice`,
      )

      const solapes = await buscarSolapamientos(page)
      expect(solapes, `se pisan:\n${solapes.map((s) => `  «${s.a}» × «${s.b}» (${s.area}px²)`).join('\n')}`).toEqual([])

      const desbordes = await buscarDesbordes(page)
      expect(desbordes, `se salen:\n${JSON.stringify(desbordes, null, 2)}`).toEqual([])
    })
  }
})
