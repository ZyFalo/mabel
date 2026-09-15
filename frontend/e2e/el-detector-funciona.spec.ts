import { test, expect } from '@playwright/test'
import { buscarSolapamientos, buscarDesbordes } from './apoyo'

/**
 * Comprueba que el detector detecta.
 *
 * Sin esto, una prueba de solapamientos en verde no distingue entre «nada
 * se pisa» y «el detector está roto». Las dos dan lo mismo. Y este
 * detector ya se equivocó dos veces mientras se escribía —marcaba como
 * solapado el cajón lateral cerrado, y como desbordados sus botones—, así
 * que la duda es razonable.
 */
test('encuentra dos botones superpuestos', async ({ page }) => {
  await page.setContent(`
    <body style="margin:0">
      <button style="position:absolute;left:20px;top:20px;width:120px;height:44px">Uno</button>
      <button style="position:absolute;left:60px;top:30px;width:120px;height:44px">Dos</button>
    </body>
  `)
  const solapes = await buscarSolapamientos(page)
  expect(solapes.length, 'debería haber encontrado el solapamiento').toBeGreaterThan(0)
})

test('NO marca dos botones que solo se rozan', async ({ page }) => {
  await page.setContent(`
    <body style="margin:0">
      <button style="position:absolute;left:20px;top:20px;width:100px;height:44px">Uno</button>
      <button style="position:absolute;left:120px;top:20px;width:100px;height:44px">Dos</button>
    </body>
  `)
  expect(await buscarSolapamientos(page)).toEqual([])
})

test('encuentra un botón que se sale por la derecha', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 600 })
  await page.setContent(`
    <body style="margin:0">
      <button style="position:absolute;left:340px;top:20px;width:120px;height:44px">Se sale</button>
    </body>
  `)
  const fuera = await buscarDesbordes(page)
  expect(fuera.length, 'debería haber encontrado el desborde').toBeGreaterThan(0)
})

test('NO marca lo que está entero fuera de pantalla (un cajón cerrado)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 600 })
  await page.setContent(`
    <body style="margin:0">
      <button style="position:absolute;left:-260px;top:20px;width:240px;height:44px">Guardado</button>
    </body>
  `)
  expect(await buscarDesbordes(page)).toEqual([])
})
