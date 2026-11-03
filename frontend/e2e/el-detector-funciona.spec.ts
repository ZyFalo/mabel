import { test, expect } from './fixtures'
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

/**
 * Un diálogo presente pero cerrado no puede dejar ciego al detector.
 *
 * Es el defecto que tuvo hasta el 2026-09-15: bastaba con que existiera
 * cualquier `role="dialog"` en el árbol para que solo se mirara dentro de
 * él. En móvil siempre existe uno —el cajón «Menú de navegación», que
 * cerrado se desplaza fuera de la pantalla en vez de ocultarse—, así que
 * las medidas de móvil de Home, chat y voz nunca vieron nada. Se descubrió
 * porque una cabecera con el chip de estado tapando el botón SOS pasó en
 * verde.
 */
test('encuentra el solapamiento aunque haya un cajón cerrado fuera de pantalla', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 600 })
  await page.setContent(`
    <body style="margin:0">
      <div role="dialog" aria-label="Menú de navegación"
           style="position:fixed;top:0;left:0;width:272px;height:600px;transform:translateX(-272px)">
        <button>Nueva sesión</button>
      </div>
      <button style="position:absolute;left:150px;top:20px;width:90px;height:30px">Chip</button>
      <button style="position:absolute;left:180px;top:18px;width:70px;height:32px">SOS</button>
    </body>
  `)
  const solapes = await buscarSolapamientos(page)
  expect(solapes.length, 'un cajón cerrado dejó ciego al detector').toBeGreaterThan(0)
})

test('encuentra el solapamiento aunque haya un diálogo oculto en el árbol', async ({ page }) => {
  await page.setContent(`
    <body style="margin:0">
      <div role="dialog" style="display:none"><button>Dentro</button></div>
      <button style="position:absolute;left:20px;top:20px;width:120px;height:44px">Uno</button>
      <button style="position:absolute;left:60px;top:30px;width:120px;height:44px">Dos</button>
    </body>
  `)
  expect(
    (await buscarSolapamientos(page)).length,
    'un diálogo oculto dejó ciego al detector',
  ).toBeGreaterThan(0)
})

test('con un diálogo abierto de verdad, lo que queda detrás no cuenta', async ({ page }) => {
  // El contrapunto: sin él, «ignorar los diálogos siempre» pasaría las dos
  // pruebas de arriba y volvería a marcar como fallo el fondo inerte de un
  // modal abierto.
  await page.setContent(`
    <body style="margin:0">
      <button style="position:absolute;left:20px;top:20px;width:120px;height:44px">Fondo uno</button>
      <button style="position:absolute;left:60px;top:30px;width:120px;height:44px">Fondo dos</button>
      <div role="dialog" style="position:fixed;left:200px;top:200px;width:300px;height:200px">
        <button>Aceptar</button>
      </div>
    </body>
  `)
  expect(await buscarSolapamientos(page)).toEqual([])
})
