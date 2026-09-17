import { test, expect } from '@playwright/test'
import { entrarComoEstudiante } from './apoyo'

const CORREO = process.env.E2E_EMAIL ?? 'estudiante@est.umb.edu.co'
const CLAVE = process.env.E2E_PASSWORD ?? 'Estudiante2026'

/**
 * En móvil, el aviso de preferencias no puede tapar los controles de Ajustes.
 *
 * El contenedor de avisos se sitúa a `var(--header-height) + 8px` del borde,
 * y en móvil esa cabecera de 64 px no existe: `StudentLayout` solo pinta la
 * banda del notch y el botón flotante del menú. El aviso cae entonces sobre
 * la tira de pestañas de Ajustes —«Voz» y «Mis datos» quedan debajo— y
 * además bloqueaba el toque, porque el contenedor no declaraba
 * `pointer-events: none`.
 *
 * Se mide con `elementFromPoint` y no con rectángulos que se cruzan: un
 * informe de QA ya reportó un falso «botón tapado» midiendo geometría.
 */
test('el aviso no tapa las pestañas ni la X de Ajustes en móvil', async ({ page }) => {
  await entrarComoEstudiante(page, CORREO, CLAVE)
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/home')
  await expect(page.getByRole('button', { name: /crisis sos/i }).first()).toBeVisible({
    timeout: 15000,
  })

  // En móvil el menú de cuenta vive dentro del cajón, que está cerrado: se
  // abre Ajustes con el atajo, igual que `ajustes-navegables.spec.ts`.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('Control+Comma')
  await expect(page.getByText('Mis datos', { exact: true }).first()).toBeVisible({ timeout: 10000 })
  await page
    .locator('.settings-nav-list > *')
    .filter({ hasText: /^Privacidad/ })
    .click()

  const interruptor = page.getByRole('switch', { name: /check-in emocional/i })
  await expect(interruptor).toBeVisible({ timeout: 10000 })
  const antes = await interruptor.getAttribute('aria-checked')
  await interruptor.click()
  await expect(page.getByText('Preferencias guardadas').first()).toBeVisible({ timeout: 10000 })

  const tapados = await page.evaluate(() => {
    const puntos: { control: string; manda: string }[] = []
    const mirar = (el: Element | null, control: string) => {
      if (!el) return
      const r = el.getBoundingClientRect()
      // El centro no sirve: la tira de pestañas se desplaza en horizontal, así
      // que una pestaña puede estar medio fuera de la vista y su centro caer
      // en otro sitio. Se mira el centro de la PARTE VISIBLE.
      const x = Math.max(
        0,
        Math.min(
          window.innerWidth,
          (Math.max(0, r.left) + Math.min(window.innerWidth, r.right)) / 2,
        ),
      )
      const y = Math.max(
        0,
        Math.min(
          window.innerHeight,
          (Math.max(0, r.top) + Math.min(window.innerHeight, r.bottom)) / 2,
        ),
      )
      if (r.right <= 0 || r.left >= window.innerWidth) return
      const enPunto = document.elementFromPoint(x, y)
      const nombre =
        enPunto?.closest('[role="status"]') !== null
          ? 'el aviso'
          : enPunto?.getAttribute('aria-label') ||
            enPunto?.textContent?.trim().slice(0, 20) ||
            enPunto?.tagName ||
            '—'
      if (!el.contains(enPunto) && enPunto !== el) puntos.push({ control, manda: nombre })
    }
    document
      .querySelectorAll('.settings-nav-list > *')
      .forEach((p) => mirar(p, `pestaña «${p.textContent?.trim().slice(0, 12)}»`))
    mirar(
      document.querySelector('.settings-mobile-close, [aria-label="Cerrar"]'),
      'la X de Ajustes',
    )
    return puntos
  })

  expect(
    tapados,
    `hay controles de Ajustes que no responden con el aviso en pantalla: ${JSON.stringify(tapados)}`,
  ).toEqual([])

  // Dejar la preferencia como estaba.
  await interruptor.click()
  await expect(interruptor).toHaveAttribute('aria-checked', antes ?? 'true')
})
