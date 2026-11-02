import { test, expect } from './fixtures'
import { entrarComoEstudiante } from './apoyo'

const CORREO = process.env.E2E_EMAIL ?? 'estudiante@est.umb.edu.co'
const CLAVE = process.env.E2E_PASSWORD ?? 'Estudiante2026'

/**
 * Privacidad y Voz se guardan al tocarlas, sin botón.
 *
 * Lo que se prueba aquí no es que el interruptor cambie de color —eso es
 * estado local y se vería igual si la petición no saliera nunca— sino que
 * el valor sobrevive a cerrar el panel y volver a abrirlo, que es
 * exactamente el recorrido en el que antes se perdía.
 */
test.describe('Las preferencias se guardan solas', () => {
  test('un interruptor de Privacidad sobrevive a cerrar y reabrir Ajustes', async ({ page }) => {
    await entrarComoEstudiante(page, CORREO, CLAVE)
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto('/home')

    await page.getByRole('button', { name: /menú de cuenta/i }).click()
    await page.getByRole('menuitem', { name: /^Privacidad$/i }).click()

    const check = page.getByRole('switch', { name: /check-in emocional/i })
    await expect(check).toBeVisible({ timeout: 10000 })
    const antes = (await check.getAttribute('aria-checked')) === 'true'

    await check.click()
    // El aviso confirma que la petición salió y volvió bien.
    await expect(page.getByText('Preferencias guardadas')).toBeVisible({ timeout: 10000 })

    // Cerrar y reabrir: aquí es donde el valor se perdía cuando había que
    // pulsar «Guardar cambios».
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: /menú de cuenta/i }).click()
    await page.getByRole('menuitem', { name: /^Privacidad$/i }).click()

    const despues = (await check.getAttribute('aria-checked')) === 'true'
    expect(despues, 'el cambio no sobrevivió a cerrar el panel').toBe(!antes)

    // Dejarlo como estaba, que la cuenta es compartida con otras pruebas.
    await check.click()
    await expect(page.getByText('Preferencias guardadas')).toBeVisible({ timeout: 10000 })
  })

  test('ya no hay botón «Guardar cambios» en Privacidad', async ({ page }) => {
    await entrarComoEstudiante(page, CORREO, CLAVE)
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto('/home')
    await page.getByRole('button', { name: /menú de cuenta/i }).click()
    await page.getByRole('menuitem', { name: /^Privacidad$/i }).click()

    await expect(page.getByRole('switch', { name: /check-in emocional/i })).toBeVisible({
      timeout: 10000,
    })
    await expect(page.getByRole('button', { name: /guardar cambios/i })).toHaveCount(0)
  })

  /**
   * El aviso no puede taparle el SOS a nadie.
   *
   * `SosButton` se compromete por escrito a estar visible en todo momento;
   * es el acceso a las líneas de crisis. Los avisos salían a 16 px del
   * borde superior, justo encima de él, y ahora que cada interruptor lanza
   * uno, eso pasaría muchas más veces al día que antes.
   *
   * Se mide en escritorio, que es donde se observó. Basta con un tamaño:
   * los dos elementos son `fixed` y lo que los separa es una distancia
   * vertical constante —el alto de la barra— - que no depende del ancho.
   */
  test('el aviso no tapa el botón SOS', async ({ page }) => {
    await entrarComoEstudiante(page, CORREO, CLAVE)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/home')

    await page.getByRole('button', { name: /menú de cuenta/i }).click()
    await page.getByRole('menuitem', { name: /^Privacidad$/i }).click()
    const check = page.getByRole('switch', { name: /check-in emocional/i })
    await expect(check).toBeVisible({ timeout: 10000 })
    await check.click()
    await expect(page.getByText('Preferencias guardadas').first()).toBeVisible({ timeout: 10000 })

    const medida = await page.evaluate(() => {
      const sos = document.querySelector('[aria-label*="crisis SOS" i]')
      const aviso = [...document.querySelectorAll('div.fade-up')].find((d) =>
        d.textContent?.includes('Preferencias guardadas'),
      )
      if (!sos || !aviso) return { sos: !!sos, aviso: !!aviso, area: -1 }
      const a = sos.getBoundingClientRect()
      const b = aviso.getBoundingClientRect()
      const w = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left))
      const h = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))
      return { sos: true, aviso: true, area: Math.round(w * h) }
    })

    expect(medida.sos, 'no encontré el botón SOS').toBe(true)
    expect(medida.aviso, 'no encontré el aviso').toBe(true)
    expect(medida.area, `el aviso tapa ${medida.area}px² del botón SOS`).toBe(0)

    await check.click() // dejarlo como estaba
    await expect(page.getByText('Preferencias guardadas').first()).toBeVisible({ timeout: 10000 })
  })

  /**
   * Apagar «Voz de Mabel» silencia; no borra lo que cuelga de ella.
   *
   * Hasta el 2026-09-17 esta prueba exigía lo contrario: que el maestro
   * escribiera `false` en las tres dependientes. Eso protegía de un estado
   * que `Chat.tsx` leía como permiso para hablar —voz apagada con lectura
   * automática encendida—, pero lo hacía destruyendo la elección del
   * estudiante: quien apagaba la voz y volvía a encenderla se quedaba sin
   * modo voz, sin el botón en la cabecera y con `/voice` expulsándolo.
   * Medido en producción el 2026-09-15.
   *
   * El permiso se decide ahora donde se consume la preferencia —Chat y Home
   * exigen `voice_enabled` además de `tts_enabled`—, así que aquí se guarda
   * la intención tal cual. La prueba que cuida el otro lado, que con la voz
   * apagada nadie hable, vive en `voz-y-silencio.spec.ts`.
   */
  test('apagar la voz silencia, sin borrar lo que depende de ella', async ({ page }) => {
    const { token } = await entrarComoEstudiante(page, CORREO, CLAVE)
    await page.setViewportSize({ width: 1280, height: 900 })

    // Partir de un estado conocido: todo encendido.
    await page.request.put('http://localhost:8000/api/v1/preferences', {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        accessibility: {
          voice_enabled: true,
          voice_mode_enabled: true,
          tts_enabled: true,
        },
      },
    })

    await page.goto('/home')
    await page.getByRole('button', { name: /menú de cuenta/i }).click()
    await page.getByRole('menuitem', { name: /^Voz$/i }).click()

    const maestro = page.getByRole('switch', { name: /voz de mabel/i })
    await expect(maestro).toBeVisible({ timeout: 10000 })
    await expect(maestro).toHaveAttribute('aria-checked', 'true')

    await maestro.click()
    await expect(page.getByText('Preferencias guardadas').first()).toBeVisible({ timeout: 10000 })

    const guardado = await page.request.get('http://localhost:8000/api/v1/preferences/me', {
      headers: { Authorization: `Bearer ${token}` },
    })
    const acc = (await guardado.json()).accessibility
    expect(acc.voice_enabled, 'el maestro no se guardó apagado').toBe(false)
    expect(acc.tts_enabled, 'apagar la voz borró la lectura en el chat').toBe(true)
    expect(acc.voice_mode_enabled, 'apagar la voz borró el modo voz').toBe(true)
    // El resaltado de palabras ya no es una preferencia: está siempre encendido
    // en el chat (decisión 49), y el servidor no guarda su clave.
    expect(acc.subtitles, 'el servidor volvió a guardar una preferencia retirada').toBeUndefined()

    // Y al volver a encenderla, el estudiante recupera lo que tenía.
    await maestro.click()
    await expect
      .poll(
        async () => {
          const r = await page.request.get('http://localhost:8000/api/v1/preferences/me', {
            headers: { Authorization: `Bearer ${token}` },
          })
          return (await r.json()).accessibility
        },
        { message: 'encender la voz no devolvió lo que había', timeout: 10000 },
      )
      .toMatchObject({ voice_enabled: true, voice_mode_enabled: true, tts_enabled: true })

    // Devolver la cuenta a como estaba.
    await page.request.put('http://localhost:8000/api/v1/preferences', {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        accessibility: {
          voice_enabled: true,
          voice_mode_enabled: true,
          tts_enabled: true,
        },
      },
    })
  })

  /**
   * El menú de cuenta anuncia «Ajustes ⌘,» desde hace meses y esa tecla no
   * hacía nada. Ahora sí.
   */
  test('Cmd+, abre Ajustes', async ({ page }) => {
    await entrarComoEstudiante(page, CORREO, CLAVE)
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto('/home')
    // Esperar a que el layout esté montado: es quien escucha el atajo, y
    // una tecla pulsada antes no la oye nadie.
    await expect(page.getByRole('button', { name: /menú de cuenta/i })).toBeVisible({
      timeout: 10000,
    })
    // Los atajos globales se ignoran dentro de campos de texto, y el
    // composer de Home arranca enfocado.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    // Con Control y no con Cmd: en macOS, Cmd+, es un atajo del sistema y
    // el navegador se lo queda antes de que llegue a la página. El hook
    // acepta los dos (`metaKey || ctrlKey`), así que esto ejercita el
    // mismo camino.
    await page.keyboard.press('Control+Comma')
    // «Mis datos» solo existe dentro de Ajustes, así que verlo es
    // ver el panel abierto — sin depender de en qué pestaña abre.
    await expect(page.getByText('Mis datos', { exact: true }).first()).toBeVisible({
      timeout: 10000,
    })
  })
})
