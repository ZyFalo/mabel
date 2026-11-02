import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import AuthShell from '../AuthShell'
import { renderEnRuta } from '../../../test/render'
import Landing from '../../../pages/Landing'
import Login from '../../../pages/Login'
import ForgotPassword from '../../../pages/ForgotPassword'
import Register from '../../../pages/Register'
import { violacionesDeAccesibilidad } from '../../../test/render'
// `?raw` trae la hoja como texto, como en `tokens-de-color.test.ts`.
import cssFuente from '../../../index.css?raw'

/**
 * La entrada conserva el rojo UMB y enseña a Mabel (P08b, pedida por el PO el
 * 2026-10-17 en lugar de la P08 original, que pasaba la entrada a papel).
 *
 * Todo el resto de la aplicación tiene a Mabel a lápiz; la entrada, que es lo
 * primero que ve cada estudiante, solo tenía el escudo. En escritorio, una
 * lámina de papel con su retrato prendida al panel rojo, encima del lema; en
 * el móvil, un retrato circular que asoma por el borde de la franja roja. Es
 * decorativa: el nombre ya está en el texto, y un lector de pantalla no tiene
 * nada que anunciar. Lo que se ve en un navegador —que no tape nada, también
 * a 320 px— lo mide la matriz de la decisión 51.
 */

function montar() {
  return render(
    <AuthShell side={<p>Un espacio seguro para hablar de ti.</p>}>
      <h1>Hola, bienvenido/a</h1>
      <button type="button">Iniciar sesión</button>
    </AuthShell>,
  )
}

vi.mock('../../../api/client', () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))

/** Las capas del retrato: las mismas de `LayeredMabelAvatar`, de `public/avatar/capasAvatar`. */
function capasDe(el: Element) {
  return [...el.querySelectorAll('img')].map((i) => i.getAttribute('src') ?? '')
}

describe('P08b · Mabel en la entrada', () => {
  it('en escritorio, una lámina en el panel rojo, encima del lema', () => {
    montar()
    const panel = screen.getByRole('complementary', { name: /Mabel IA/ })
    const lamina = panel.querySelector('.entrada-lamina')
    expect(lamina).not.toBeNull()
    expect(lamina).toHaveAttribute('aria-hidden', 'true')
    const capas = capasDe(lamina as Element)
    expect(capas.length).toBeGreaterThan(5)
    for (const src of capas) expect(src).toMatch(/^\/avatar\/capasAvatar\/.+\.svg$/)
    // Encima del lema: antes que él en el documento.
    const lema = screen.getByText('Un espacio seguro para hablar de ti.')
    expect(lamina!.compareDocumentPosition(lema) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('en el móvil, la franja roja con el escudo y sin el círculo de Mabel (decisión 79)', () => {
    montar()
    const franja = screen.getByRole('banner')
    expect(franja.querySelector('.entrada-circulo')).toBeNull()
    expect(franja.querySelector('.mabel-portrait'), 'su cara sigue en la franja').toBeNull()
    expect(
      franja.querySelector('img[src*="shield"]'),
      'falta el escudo en la franja',
    ).not.toBeNull()
  })

  it('no le anuncia nada a un lector de pantalla y no rompe la accesibilidad', async () => {
    const { container } = montar()
    // Las únicas imágenes con nombre son los escudos de la UMB, como antes.
    const nombres = screen.getAllByRole('img').map((i) => i.getAttribute('alt'))
    expect(new Set(nombres)).toEqual(new Set(['Escudo Universidad Manuela Beltrán']))
    // El nombre que lleva la lámina al pie, dentro de lo oculto.
    for (const pie of screen.queryAllByText('Mabel', { exact: true }))
      expect(pie.closest('[aria-hidden="true"]')).not.toBeNull()
    expect(await violacionesDeAccesibilidad(container)).toEqual([])
  })

  it('el formulario arranca debajo de la franja, y la lámina se pinta solo donde cabe', () => {
    montar()
    expect(screen.getByRole('main')).toHaveClass('entrada-principal')
    const inicio = cssFuente.indexOf('/* La entrada con Mabel')
    expect(inicio, 'no está el bloque de la entrada en index.css').toBeGreaterThan(-1)
    const css = cssFuente.slice(inicio, cssFuente.indexOf('/* ===', inicio + 10))
    // La lámina, solo en escritorio y con alto para ella.
    expect(css).toMatch(/\.entrada-lamina\s*\{\s*display:\s*none;/)
    expect(css).toMatch(/@media \(min-width: 768px\) and \(min-height: \d+px\)/)
    // Ningún resto del círculo (decisión 79).
    expect(css).not.toMatch(/\.entrada-circulo/)
    // El `<main>` del móvil arranca debajo de la franja, que mide 73 px sin la muesca.
    const relleno = Number(
      /\.entrada-principal\s*\{\s*padding-top:\s*calc\(var\(--safe-top\) \+ (\d+)px\)/.exec(
        css,
      )?.[1],
    )
    expect(relleno, 'el formulario arranca detrás de la franja').toBeGreaterThanOrEqual(73)
    // Y el foco, al subir con el tabulador, se para debajo de ella.
    expect(css).toMatch(/body:has\(\.entrada-principal\)\s*\{\s*scroll-padding-top:/)
  })

  it('la lámina va centrada en el panel rojo (petición del PO, 2026-10-18)', () => {
    const inicio = cssFuente.indexOf('/* La entrada con Mabel')
    const css = cssFuente.slice(inicio, cssFuente.indexOf('/* ===', inicio + 10))
    expect(css).toMatch(/\.entrada-lamina\s*\{[^}]*margin:\s*0 auto \d+px;/)
  })

  it.each([
    ['la portada', Landing, '/'],
    ['«Iniciar sesión»', Login, '/login'],
    ['«Recuperar contraseña»', ForgotPassword, '/forgot-password'],
    ['el registro', Register, '/register'],
  ])('%s reparte la pantalla mitad y mitad (decisión 79)', (_, Pagina, ruta) => {
    renderEnRuta(<Pagina />, { ruta })
    const panel = screen.getByRole('complementary', { name: /Mabel IA/ })
    expect(panel.style.maxWidth, 'el panel rojo sigue con tope').toBe('')
    expect(panel.style.flex).not.toMatch(/42%/)
  })
})

describe('El escudo encima del título, en escritorio (decisión 79)', () => {
  const retrato = (container: HTMLElement) => container.querySelector('.entrada-bienvenida')

  it.each([
    ['la portada', Landing, '/'],
    ['«Iniciar sesión»', Login, '/login'],
    ['«Recuperar contraseña»', ForgotPassword, '/forgot-password'],
  ])(
    '%s lleva el escudo encima del título, decorativo, y el título se centra con él',
    (_, Pagina, ruta) => {
      const { container } = renderEnRuta(<Pagina />, { ruta })
      const cara = retrato(container)
      expect(cara, 'no está el escudo de bienvenida').not.toBeNull()
      expect(cara).toHaveAttribute('aria-hidden', 'true')
      expect(cara!.querySelector('img[src*="shield"]'), 'no es el escudo').not.toBeNull()
      expect(cara!.querySelector('.mabel-portrait'), 'sigue la cara de Mabel').toBeNull()
      const titulo = screen.getByRole('heading', { level: 1 })
      // Encima del título, y el título dentro del bloque que se centra.
      expect(cara!.compareDocumentPosition(titulo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(titulo.closest('.entrada-encabezado')).not.toBeNull()
    },
  )

  it('el registro no la lleva: a 1366 × 768 bajaría «Crear mi cuenta» de la pantalla', () => {
    const { container } = renderEnRuta(<Register />, { ruta: '/register' })
    expect(retrato(container)).toBeNull()
  })

  it('solo en escritorio y con alto, como la lámina; en el móvil el escudo va en la franja', () => {
    const inicio = cssFuente.indexOf('/* La entrada con Mabel')
    const css = cssFuente.slice(inicio, cssFuente.indexOf('/* ===', inicio + 10))
    expect(css).toMatch(/\.entrada-bienvenida\s*\{\s*display:\s*none;/)
    expect(css).toMatch(
      /@media \(min-width: 768px\) and \(min-height: \d+px\)\s*\{\s*\.entrada-bienvenida\s*\{\s*display:\s*block;/,
    )
  })
})
