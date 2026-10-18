import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import AuthShell from '../AuthShell'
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

  it('en el móvil, un retrato circular que cuelga de la franja roja', () => {
    montar()
    const franja = screen.getByRole('banner')
    const circulo = franja.querySelector('.entrada-circulo')
    expect(circulo).not.toBeNull()
    expect(circulo).toHaveAttribute('aria-hidden', 'true')
    expect(capasDe(circulo as Element).length).toBeGreaterThan(5)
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

  it('el formulario reserva lo que asoma el círculo, y cada pieza se pinta solo donde cabe', () => {
    montar()
    expect(screen.getByRole('main')).toHaveClass('entrada-principal')
    const inicio = cssFuente.indexOf('/* La entrada con Mabel')
    expect(inicio, 'no está el bloque de la entrada en index.css').toBeGreaterThan(-1)
    const css = cssFuente.slice(inicio, cssFuente.indexOf('/* ===', inicio + 10))
    // La lámina, solo en escritorio y con alto para ella.
    expect(css).toMatch(/\.entrada-lamina\s*\{\s*display:\s*none;/)
    expect(css).toMatch(/@media \(min-width: 768px\) and \(min-height: \d+px\)/)
    // El círculo, fuera en un móvil girado: no hay alto que darle.
    expect(css).toMatch(
      /@media \(max-height: \d+px\)[^}]*\{\s*\.entrada-circulo\s*\{\s*display:\s*none;/,
    )
    // El `<main>` del móvil arranca debajo de lo que asoma: la franja mide
    // 73 px (sin la muesca) y el círculo cuelga `bottom: -N px` de ella.
    const relleno = Number(
      /\.entrada-principal\s*\{\s*padding-top:\s*calc\(var\(--safe-top\) \+ (\d+)px\)/.exec(
        css,
      )?.[1],
    )
    const asoma = Number(/\.entrada-circulo\s*\{[^}]*bottom:\s*-(\d+)px/.exec(css)?.[1])
    expect(asoma).toBeGreaterThan(0)
    expect(relleno, 'el formulario arranca detrás del círculo').toBeGreaterThanOrEqual(73 + asoma)
    // Y el foco, al subir con el tabulador, se para debajo de los dos.
    expect(css).toMatch(/body:has\(\.entrada-principal\)\s*\{\s*scroll-padding-top:/)
  })
})
