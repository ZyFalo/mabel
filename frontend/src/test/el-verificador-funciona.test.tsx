import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import { violacionesDeAccesibilidad } from './render'

/**
 * Comprueba que el comprobador comprueba.
 *
 * Sin esto, una prueba de accesibilidad que pasa no distingue entre «la
 * vista está bien» y «axe no se está ejecutando». Las dos dan verde. Si
 * alguien rompe la configuración —el conjunto de reglas, el entorno de
 * jsdom, la versión de axe—, estas tres pruebas se caen antes que
 * ninguna otra y dicen exactamente por qué.
 *
 * Los tres defectos son deliberados y de los más básicos que existen.
 */
describe('el verificador de accesibilidad realmente detecta defectos', () => {
  it('encuentra un botón sin nombre accesible', async () => {
    const { container } = render(<button type="button" />)
    const v = await violacionesDeAccesibilidad(container)
    expect(
      v.length,
      `debería haber encontrado algo, devolvió: ${JSON.stringify(v)}`,
    ).toBeGreaterThan(0)
    expect(v.join(' ')).toContain('button-name')
  })

  it('encuentra una imagen sin texto alternativo', async () => {
    const { container } = render(<img src="/x.png" />)
    const v = await violacionesDeAccesibilidad(container)
    expect(v.join(' ')).toContain('image-alt')
  })

  it('encuentra un campo sin etiqueta', async () => {
    const { container } = render(<input type="text" />)
    const v = await violacionesDeAccesibilidad(container)
    expect(v.join(' ')).toMatch(/label|form-field/)
  })
})
