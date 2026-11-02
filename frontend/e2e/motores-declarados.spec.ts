import { test, expect, type Page } from '@playwright/test'
import { entrarComoPersonal, violacionesAxe } from './apoyo-panel'

/**
 * La sección «Modelo de lenguaje» de Configuración, contra el servidor de verdad
 * (cambio `motores-declarados`, 2026-10-17).
 *
 * Cada motor es una ficha declarada en el servidor
 * (`backend/app/services/llm/motores.py`), y el panel no conoce ninguno: esta
 * prueba tampoco. Lee las fichas de `GET /admin/llm-info` y comprueba que la
 * página enseña esas, que deja activar otra (preguntando si la ficha declara un
 * aviso) y volver, y que nada de eso tiene violaciones de accesibilidad, con el
 * contraste medido en un navegador de verdad.
 *
 * Cambia `system_config.llm_provider_active` de la base local, así que lo deja
 * como estaba al terminar, falle lo que falle: las e2e del chat cuentan con el
 * motor que haya.
 */

const API = 'http://localhost:8000/api/v1'

interface Ficha {
  id: string
  name: string
  active: boolean
  warning_on_select: string | null
}

async function fichasDelServidor(page: Page, cabeceras: Record<string, string>): Promise<Ficha[]> {
  const respuesta = await page.request.get(`${API}/admin/llm-info`, { headers: cabeceras })
  expect(respuesta.ok(), `/admin/llm-info respondió ${respuesta.status()}`).toBe(true)
  return (await respuesta.json()).engines as Ficha[]
}

async function activar(page: Page, ficha: Ficha) {
  await page.getByRole('button', { name: `Activar «${ficha.name}»` }).click()
  if (ficha.warning_on_select) {
    const dialogo = page.getByRole('dialog', { name: `¿Activar «${ficha.name}»?` })
    await expect(dialogo).toContainText(ficha.warning_on_select)
    await dialogo.getByRole('button', { name: 'Activar' }).click()
  }
  await expect(
    page.getByRole('region', { name: `Ficha del motor activo: ${ficha.name}` }),
  ).toBeVisible()
}

test.describe('Configuración · Modelo de lenguaje', () => {
  test('enseña las fichas que declara el servidor, deja activar otra y volver, sin violaciones', async ({
    page,
  }) => {
    // Dos pasadas de axe y dos cambios de motor, cada uno con su recarga: con los
    // 30 s de siempre, una máquina cargada cortaba la prueba, y con ella el
    // `finally` que devuelve el motor activo (2026-10-17).
    test.setTimeout(120_000)
    await entrarComoPersonal(page, 'admin')
    await page.goto('/admin/config')
    const token = await page.evaluate(() => localStorage.getItem('mabel_token'))
    const cabeceras = { Authorization: `Bearer ${token}` }
    const fichas = await fichasDelServidor(page, cabeceras)
    expect(fichas.length, 'el registro declara al menos dos motores').toBeGreaterThanOrEqual(2)
    const activa = fichas.find((ficha) => ficha.active)!
    const otra = fichas.find((ficha) => !ficha.active)!

    try {
      const lista = page.getByRole('list', { name: 'Motores declarados' })
      await expect(lista.getByRole('listitem')).toHaveCount(fichas.length)
      for (const ficha of fichas) {
        await expect(lista.getByRole('heading', { name: ficha.name })).toBeVisible()
      }
      await expect(
        page.getByRole('region', { name: `Ficha del motor activo: ${activa.name}` }),
      ).toBeVisible()
      expect(await violacionesAxe(page)).toEqual([])

      // El aviso, si la ficha lo declara, se lee en un diálogo de verdad.
      if (otra.warning_on_select) {
        await page.getByRole('button', { name: `Activar «${otra.name}»` }).click()
        await expect(page.getByRole('dialog', { name: `¿Activar «${otra.name}»?` })).toBeVisible()
        expect(await violacionesAxe(page)).toEqual([])
        await page.getByRole('dialog').getByRole('button', { name: 'Cancelar' }).click()
        await expect(page.getByRole('dialog')).toHaveCount(0)
        expect((await fichasDelServidor(page, cabeceras)).find((f) => f.active)!.id).toBe(activa.id)
      }

      await activar(page, otra)
      await expect(
        page.getByText(`Motor activo: ${otra.name}. Aplica al próximo mensaje.`),
      ).toBeVisible()
      expect((await fichasDelServidor(page, cabeceras)).find((f) => f.active)!.id).toBe(otra.id)

      await activar(page, activa)
      expect((await fichasDelServidor(page, cabeceras)).find((f) => f.active)!.id).toBe(activa.id)
    } finally {
      // Falle lo que falle, el motor activo vuelve a ser el de antes.
      await page.request.patch(`${API}/admin/config/llm_provider_active`, {
        headers: cabeceras,
        data: { value: activa.id },
      })
    }
  })

  test('en un móvil, las fichas caben sin desplazar la página de lado', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await entrarComoPersonal(page, 'admin')
    await page.goto('/admin/config')

    await expect(page.getByRole('list', { name: 'Motores declarados' })).toBeVisible()
    const desborda = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    )
    expect(desborda, 'la página se desplaza de lado a 390 px').toBe(false)
    expect(await violacionesAxe(page)).toEqual([])
  })
})
