import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import FilterBar from '../FilterBar'

/**
 * Los filtros, plegados en una pantalla estrecha (P09, cambio
 * `repaso-del-panel`).
 *
 * Qué protege. En el teléfono, la cola de eventos enseñaba una pantalla
 * entera de filtros antes del primer evento. Plegarlos no puede esconder que
 * hay filtros puestos: el botón lo dice, y «Quitar los filtros y ver todo» queda a la vista.
 */
function simularPantalla(estrecha: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: estrecha && query.includes('max-width: 767px'),
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }),
  })
}

function pintar(aplicados: number, onReset = vi.fn()) {
  render(
    <FilterBar aplicados={aplicados} onReset={onReset} extra={<p>Escala de severidad</p>}>
      <label>
        Estado
        <select>
          <option>Todos</option>
        </select>
      </label>
    </FilterBar>,
  )
}

describe('FilterBar en una pantalla estrecha', () => {
  beforeEach(() => simularPantalla(true))
  afterEach(() => {
    cleanup()
    simularPantalla(false)
  })

  it('empieza plegada, y el botón dice cuántos filtros hay puestos', () => {
    pintar(2)
    const boton = screen.getByRole('button', { name: /Filtros · 2 aplicados/ })
    expect(boton).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByLabelText('Estado')).not.toBeInTheDocument()
    expect(screen.queryByText('Escala de severidad')).not.toBeInTheDocument()
  })

  it('con filtros puestos, «Quitar los filtros y ver todo» se ve aunque esté plegada', async () => {
    const u = userEvent.setup()
    const limpiar = vi.fn()
    pintar(1, limpiar)
    await u.click(screen.getByRole('button', { name: 'Quitar los filtros y ver todo' }))
    expect(limpiar).toHaveBeenCalledTimes(1)
  })

  it('sin filtros lo dice, y no ofrece limpiar', () => {
    pintar(0)
    expect(screen.getByRole('button', { name: /Filtros · ninguno aplicado/ })).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Quitar los filtros y ver todo' }),
    ).not.toBeInTheDocument()
  })

  it('al pulsar el botón aparecen los campos y lo que los acompaña', async () => {
    const u = userEvent.setup()
    pintar(0)
    const boton = screen.getByRole('button', { name: /Filtros/ })
    await u.click(boton)
    expect(boton).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByLabelText('Estado')).toBeInTheDocument()
    expect(screen.getByText('Escala de severidad')).toBeInTheDocument()
    expect(document.getElementById(boton.getAttribute('aria-controls') ?? '')).not.toBeNull()
  })
})

describe('FilterBar en una pantalla ancha', () => {
  beforeEach(() => simularPantalla(false))
  afterEach(() => cleanup())

  it('no hay botón de plegar: los campos están a la vista', () => {
    pintar(2)
    expect(screen.queryByRole('button', { name: /^Filtros/ })).not.toBeInTheDocument()
    expect(screen.getByLabelText('Estado')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Filtros' })).toHaveTextContent('2 aplicados')
  })
})
