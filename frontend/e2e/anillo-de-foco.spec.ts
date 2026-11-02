import { test, expect, type Page } from './fixtures'
import { entrarComoEstudiante, crearSesion, respuestaDelSaludo, CLAVE, CORREO } from './apoyo'

/**
 * Quien navega con el teclado ve dónde está.
 *
 * Es WCAG 2.4.7. Hasta el 2026-09-17 no había ninguna regla global de
 * `:focus-visible`: solo cuatro componentes dibujaban el foco y el resto se
 * quedaba con lo que diera el navegador, que en más de sesenta sitios está
 * apagado con `outline: none`. El botón SOS, los ánimos del check-in y los
 * controles del modo voz no marcaban nada.
 *
 * Va en extremo a extremo y no en una prueba unitaria porque **jsdom no
 * implementa `:focus-visible`**: allí la regla no se aplica nunca y el caso
 * daría verde sin medir nada. Aquí hay un navegador de verdad.
 *
 * **Qué cuenta como marca** (2026-10-18). Que el foco cambie el contorno o la
 * sombra de la parada (o de sus capas `::before` y `::after`) o de su contenedor
 * más cercano (hasta tres niveles), medidos con foco y otra vez cuando el foco
 * ya se fue, con las transiciones terminadas. Antes se miraba solo si la parada
 * tenía un contorno o una sombra suyos, y eso fallaba a ratos en el chat («sin
 * marca de foco: Mensaje para Mabel»): el cuadro donde se escribe no dibuja nada
 * él mismo, lo dibuja la caja que lo envuelve (su anillo, con una transición de
 * 220 ms); y el recorrido solo llegaba al cuadro cuando ya estaba habilitado
 * —mientras Mabel saluda, y con su voz encendida mientras lee el saludo, está
 * deshabilitado y el tabulador lo salta—, más a menudo contra el build, que es
 * más rápido. Medir el cambio es además más estricto que medir lo que hay: una
 * sombra que el control lleva siempre ya no pasa por marca de foco.
 */
async function recorrerConTeclado(page: Page, pasos: number, hasta?: string) {
  const sinAnillo: string[] = []
  const paradas: string[] = []
  // Con `hasta`, `pasos` es un tope: se tabula hasta la parada con ese nombre, que
  // también se juzga, y se corta ahí (`llego`). Sin él, son exactamente `pasos`.
  let llego = false
  // Una pulsación más: cada parada se juzga en la siguiente, cuando ya no
  // tiene el foco y se puede comparar.
  for (let i = 0; i <= pasos; i++) {
    const cierre = i === pasos || llego
    if (!cierre) await page.keyboard.press('Tab')
    else await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    const { juzgada, actual } = await page.evaluate(async (ultima) => {
      type Anterior = { cadena: Element[]; conFoco: string[]; nombre: string }
      const w = window as unknown as { __paradaDeFoco?: Anterior | null }
      const cadena = (el: Element) => {
        const c: Element[] = []
        for (let p: Element | null = el; p && c.length < 4; p = p.parentElement) c.push(p)
        return c
      }
      // Las transiciones (la caja del chat tarda 220 ms en dibujar su anillo),
      // terminadas; con un tope, por si alguna animación no acaba nunca.
      const asentar = async (els: Element[]) => {
        const animaciones = els.flatMap((e) => e.getAnimations())
        await Promise.race([
          Promise.all(animaciones.map((a) => a.finished.catch(() => null))),
          new Promise((r) => setTimeout(r, 1000)),
        ])
      }
      const trazo = (cs: CSSStyleDeclaration) => {
        const contorno =
          cs.outlineStyle === 'none' || parseFloat(cs.outlineWidth) === 0
            ? 'sin contorno'
            : `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor} ${cs.outlineOffset}`
        // El contorno y la sombra, lo mismo que se miraba antes. El color del
        // borde no: un borde que solo cambia de tono no basta como marca.
        return `${contorno} | ${cs.boxShadow}`
      }
      // La parada con sus capas `::before` y `::after` (un anillo puede ir en
      // una de ellas), y sus contenedores.
      const foto = (els: Element[]) =>
        els.map((e, i) => {
          const propio = trazo(getComputedStyle(e))
          if (i > 0) return propio
          const capas = ['::before', '::after'].map((capa) => {
            const cs = getComputedStyle(e, capa)
            return cs.content === 'none' ? 'sin capa' : `${cs.content} ${cs.opacity} ${trazo(cs)}`
          })
          return [propio, ...capas].join(' || ')
        })

      let juzgada: { nombre: string; marcada: boolean } | null = null
      const anterior = w.__paradaDeFoco
      if (anterior) {
        await asentar(anterior.cadena)
        const sinFoco = foto(anterior.cadena)
        juzgada = {
          nombre: anterior.nombre,
          marcada: anterior.conFoco.some((f, i) => f !== sinFoco[i]),
        }
      }
      w.__paradaDeFoco = null
      const el = document.activeElement as HTMLElement | null
      if (ultima || !el || el === document.body) return { juzgada, actual: null }
      const c = cadena(el)
      await asentar(c)
      const nombre =
        el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 28) || el.tagName
      w.__paradaDeFoco = { cadena: c, conFoco: foto(c), nombre }
      return { juzgada, actual: nombre }
    }, cierre)
    if (juzgada && !juzgada.marcada) sinAnillo.push(juzgada.nombre)
    if (actual) paradas.push(actual)
    if (hasta !== undefined && actual === hasta) llego = true
    if (cierre) break
  }
  return { sinAnillo, paradas, llego }
}

test('en Inicio, cada parada del tabulador se ve', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await entrarComoEstudiante(page, CORREO, CLAVE)
  await page.goto('/home')
  await expect(page.getByRole('button', { name: /crisis sos/i }).first()).toBeVisible({
    timeout: 15000,
  })
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())

  const { sinAnillo } = await recorrerConTeclado(page, 14)
  expect(sinAnillo, `sin marca de foco: ${sinAnillo.join(' · ')}`).toEqual([])
})

// Las paradas que se le dan al tabulador para llegar al cuadro del mensaje: un tope, no
// una cuenta. Antes eran 12 fijas, y con muchas conversaciones en la barra lateral el
// recorrido terminaba antes de llegar al cuadro y la prueba pasaba sin haberlo medido.
const TOPE_DE_PARADAS = 150

test('en el chat, cada parada del tabulador se ve', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1280, height: 900 })
  const { token } = await entrarComoEstudiante(page, CORREO, CLAVE)
  const id = await crearSesion(page, token)
  // Sin saludo que esperar: mientras Mabel saluda el cuadro está deshabilitado y el
  // tabulador lo salta, y entonces no se llegaría a él por una razón que no es la medida.
  await page.route(
    (url) => url.pathname.startsWith('/api/v1/') && url.pathname.endsWith('/greeting'),
    (r) => r.fulfill(respuestaDelSaludo(null)),
  )
  const saludo = page.waitForResponse((r) => r.url().endsWith('/greeting'))
  await page.goto(`/session/${id}/chat`)
  await saludo
  await expect(page.getByRole('button', { name: /crisis sos/i }).first()).toBeVisible({
    timeout: 15000,
  })
  await expect(page.getByRole('textbox', { name: 'Mensaje para Mabel' })).toBeEnabled({
    timeout: 20000,
  })
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())

  const { sinAnillo, paradas, llego } = await recorrerConTeclado(
    page,
    TOPE_DE_PARADAS,
    'Mensaje para Mabel',
  )
  // Hay que haber llegado: el cuadro donde se escribe es la parada que más importa, y sin
  // esta exigencia, una barra lateral larga hacía que el recorrido acabara antes de él.
  expect(
    llego,
    `no llegó al campo del mensaje en ${TOPE_DE_PARADAS} paradas del tabulador; recorrió: ${paradas.join(' · ')}`,
  ).toBe(true)
  expect(sinAnillo, `sin marca de foco: ${sinAnillo.join(' · ')}`).toEqual([])
})

test('en el chat, el cuadro donde se escribe se ve al llegar con el tabulador', async ({
  page,
}) => {
  // El recorrido de arriba solo pasa por el cuadro si ya está habilitado cuando
  // llega a él: mientras Mabel saluda —y, con su voz encendida, mientras lee el
  // saludo— está deshabilitado y el tabulador lo salta. Aquí se llega a él
  // siempre: sin saludo que esperar (aquí no se mide), se enfoca, se retrocede
  // una parada y se avanza con el tabulador.
  await page.setViewportSize({ width: 1280, height: 900 })
  const { token } = await entrarComoEstudiante(page, CORREO, CLAVE)
  const id = await crearSesion(page, token)
  await page.route(
    (url) => url.pathname.startsWith('/api/v1/') && url.pathname.endsWith('/greeting'),
    (r) => r.fulfill(respuestaDelSaludo(null)),
  )
  const saludo = page.waitForResponse((r) => r.url().endsWith('/greeting'))
  await page.goto(`/session/${id}/chat`)
  await saludo
  const cuadro = page.getByRole('textbox', { name: 'Mensaje para Mabel' })
  await expect(cuadro).toBeEnabled({ timeout: 20000 })
  await cuadro.focus()
  await expect(cuadro).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(cuadro).not.toBeFocused()

  const { sinAnillo, paradas } = await recorrerConTeclado(page, 1)
  expect(paradas).toEqual(['Mensaje para Mabel'])
  expect(sinAnillo, `sin marca de foco: ${sinAnillo.join(' · ')}`).toEqual([])
})
