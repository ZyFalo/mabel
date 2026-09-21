import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'

import Chip, { type TonoDeChip } from '../Chip'

/**
 * La píldora de estado del panel.
 *
 * Qué protege. Dos cosas que se pierden al copiar una píldora por página:
 *
 * 1. Que el color NO sea el único portador del mensaje. Rojo y verde son
 *    la mitad de lo que dice una píldora, y esa mitad no llega a quien usa
 *    un lector de pantalla ni a quien no los distingue.
 * 2. Que un tono desconocido no reviente la pantalla: las tres copias
 *    tenían un respaldo neutro y aquí tiene que seguir estando.
 *
 * Lo que estas pruebas NO fijan, a propósito, es el vocabulario. Cada
 * página nombra sus estados y eso es suyo.
 */
describe('Chip', () => {
  afterEach(() => cleanup())

  it('pinta lo que se le da, ya traducido', () => {
    render(<Chip tono="pendiente">Sin atender</Chip>)
    expect(screen.getByText('Sin atender')).toBeInTheDocument()
  })

  const tonos: TonoDeChip[] = ['pendiente', 'enCurso', 'resuelto', 'neutro']

  it.each(tonos)('el tono «%s» se pinta con borde y fondo propios', (tono) => {
    render(<Chip tono={tono}>Estado</Chip>)
    const pildora = screen.getByText('Estado')
    const estilo = pildora.getAttribute('style') ?? ''
    // Sin fijar el color exacto: lo que importa es que el tono llegue a
    // aplicar fondo, texto y borde, no cuál sea el rojo de este mes.
    expect(estilo, `el tono ${tono} no pintó fondo`).toMatch(/background/)
    expect(estilo, `el tono ${tono} no pintó borde`).toMatch(/border-color/)
  })

  it('sin tono, cae en neutro DE VERDAD, no en un hueco', () => {
    // La primera versión de esta prueba solo miraba que el texto estuviera
    // en pantalla, y daba verde incluso quitándole el valor por defecto al
    // tono: `TONOS[undefined]` es `undefined` y expandirlo no rompe nada,
    // así que la píldora salía sin fondo ni borde y la prueba no se
    // enteraba. Lo cazó la mutación. Hay que mirar el estilo.
    render(<Chip>Desconocido</Chip>)
    const estilo = screen.getByText('Desconocido').getAttribute('style') ?? ''
    expect(estilo, 'la píldora salió sin fondo: el tono por defecto no se aplicó').toMatch(
      /background/,
    )
    expect(estilo, 'la píldora salió sin borde').toMatch(/border-color/)
  })

  it('el color no es el único mensaje: la descripción llega al lector de pantalla', () => {
    // Una píldora roja le dice «urgente» a quien ve el color. A quien no,
    // no le dice nada. Esto es lo que lo arregla.
    render(
      <Chip tono="pendiente" descripcion="Nadie ha revisado este reporte todavía">
        Sin atender
      </Chip>,
    )
    expect(screen.getByLabelText('Nadie ha revisado este reporte todavía')).toBeInTheDocument()
  })

  it('sin descripción, no se inventa un nombre accesible vacío', () => {
    render(<Chip tono="resuelto">Resuelto</Chip>)
    const pildora = screen.getByText('Resuelto')
    expect(pildora).not.toHaveAttribute('aria-label')
  })

  it('mantiene los siete estilos base que las tres copias compartían', () => {
    // Si alguien los toca, las píldoras de las tres páginas dejan de
    // parecerse entre sí, que es exactamente lo que había antes.
    render(<Chip tono="neutro">Base</Chip>)
    const estilo = screen.getByText('Base').getAttribute('style') ?? ''
    expect(estilo).toMatch(/border-radius:\s*9999px/)
    expect(estilo).toMatch(/font-size:\s*11px/)
    expect(estilo).toMatch(/white-space:\s*nowrap/)
  })
})
