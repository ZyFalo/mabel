import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, cleanup, within } from '@testing-library/react'

import PaginaDelPanel, { CabeceraDePagina } from '../PaginaDelPanel'

/**
 * El contenedor y la cabecera comunes de las ocho páginas (DEF-11, cambio
 * `repaso-del-panel`).
 *
 * Qué protege. Cada página centraba su propio ancho y escribía su propia
 * cabecera, y ya no coincidían: el título saltaba al pasar de una a otra, y el
 * Resumen titulaba a 30 px mientras las demás lo hacían a 28. Aquí se fija la
 * estructura; dónde cae el título en la pantalla lo mide la e2e de la matriz.
 */
describe('PaginaDelPanel', () => {
  afterEach(() => cleanup())

  it('envuelve la página en el contenedor común', () => {
    render(
      <PaginaDelPanel>
        <p>Contenido</p>
      </PaginaDelPanel>,
    )
    const contenedor = screen.getByText('Contenido').parentElement
    expect(contenedor).toHaveClass('pagina-del-panel')
    // Sin estilos en línea: el ancho, el centrado y el margen viven en
    // `panel.css`, que es donde se adaptan al ancho de la pantalla.
    expect(contenedor?.getAttribute('style')).toBeNull()
  })
})

describe('CabeceraDePagina', () => {
  afterEach(() => cleanup())

  it('un solo h1 con el título, y el antetítulo y la descripción como texto', () => {
    render(
      <CabeceraDePagina
        antetitulo="Vista general"
        titulo="Resumen"
        descripcion="Lo que pide atención hoy."
        acciones={<button type="button">Actualizar</button>}
      />,
    )
    const cabecera = screen.getByRole('banner')
    expect(within(cabecera).getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(within(cabecera).getByRole('heading', { level: 1 })).toHaveTextContent('Resumen')
    expect(within(cabecera).getByText('Vista general')).toBeInTheDocument()
    expect(within(cabecera).getByText('Lo que pide atención hoy.')).toBeInTheDocument()
    expect(within(cabecera).getByRole('button', { name: 'Actualizar' })).toBeInTheDocument()
  })

  it('sin acciones, no deja una caja vacía', () => {
    render(<CabeceraDePagina antetitulo="Auditoría" titulo="Bitácora" />)
    expect(document.querySelector('.cabecera-de-pagina__acciones')).toBeNull()
  })
})
