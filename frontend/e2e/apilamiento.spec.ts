import { test, expect } from '@playwright/test'
import { entrarComoEstudiante, respuestaDelSaludo } from './apoyo'

const CORREO = process.env.E2E_EMAIL ?? 'estudiante@est.umb.edu.co'
const CLAVE = process.env.E2E_PASSWORD ?? 'Estudiante2026'

/**
 * Lo que se abre desde la barra del chat tiene que quedar POR ENCIMA de la
 * conversación.
 *
 * El PO mandó una captura el 2026-09-15 con una burbuja roja atravesando el
 * popover de «Contexto inicial», tapando la mitad del texto. La causa no
 * estaba en el popover —que ya pedía `z-index: 30`— sino en la barra que lo
 * contiene: su `backdrop-filter` abre un contexto de apilamiento, y dentro
 * de él ese 30 solo ordena respecto a sus hermanos. Fuera, la barra valía
 * `auto`, y el hilo de mensajes, que va después en el documento, se pintaba
 * encima.
 *
 * Por eso esto no se puede comprobar con geometría: el popover y las
 * burbujas SE PISAN a propósito, eso es lo que hace un popover. Lo que se
 * comprueba es quién gana, y eso solo lo dice `elementFromPoint`, que
 * devuelve el elemento realmente pintado en cada punto.
 */
test.describe('Lo que flota sobre el chat no lo tapa la conversación', () => {
  test('el popover de contexto inicial se pinta sobre el hilo', async ({ page }) => {
    const { token } = await entrarComoEstudiante(page, CORREO, CLAVE)

    // Con el check-in ya hecho, el chat no desvía al formulario.
    const res = await page.request.post('http://localhost:8000/api/v1/sessions', {
      headers: { Authorization: `Bearer ${token}` },
      data: { checkin_payload: { mood: 6 } },
    })
    expect(res.ok(), 'no se pudo preparar la sesión de prueba').toBeTruthy()
    const { id } = await res.json()

    // El saludo lo escribe el modelo y puede tardar minuto y medio en frío.
    // Aquí no se está probando eso.
    await page.route('**/greeting', (r) => r.fulfill(respuestaDelSaludo(null)))

    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto(`/session/${id}/chat`)

    const boton = page.getByRole('button', { name: /cómo llegaste/i })
    await expect(boton, 'no apareció el botón de contexto en la barra').toBeVisible({
      timeout: 15000,
    })

    // Una burbuja de mentira, colocada justo donde se abre el popover. Es la
    // condición del fallo sin depender de que el modelo conteste.
    await page.evaluate(() => {
      const hilo = document.querySelector('.chat-thread')
      if (!hilo) throw new Error('no hay hilo donde poner la burbuja')
      const d = document.createElement('div')
      d.id = 'burbuja-de-prueba'
      d.className = 'chat-bubble chat-bubble--user'
      d.style.cssText =
        'position:fixed;top:60px;right:20px;width:420px;height:400px;background:#A51916;'
      hilo.appendChild(d)
    })

    await boton.click()
    const popover = page.getByRole('dialog', { name: /cómo llegaste/i })
    await expect(popover).toBeVisible()

    const tapados = await page.evaluate(() => {
      const pop = document.querySelector('[role="dialog"][aria-label*="llegaste"]')
      if (!pop) return ['no se encontró el popover']
      const r = pop.getBoundingClientRect()
      const fallos: string[] = []
      for (const fx of [0.15, 0.5, 0.85]) {
        for (const fy of [0.15, 0.5, 0.85]) {
          const x = r.left + r.width * fx
          const y = r.top + r.height * fy
          const el = document.elementFromPoint(x, y)
          if (!el || !pop.contains(el)) {
            const quien = el ? el.id || el.className?.toString().slice(0, 40) || el.tagName : 'nada'
            fallos.push(`(${Math.round(x)},${Math.round(y)}) lo tapa «${quien}»`)
          }
        }
      }
      return fallos
    })

    expect(tapados, 'hay puntos del popover que el hilo pinta por encima').toEqual([])
  })
})
