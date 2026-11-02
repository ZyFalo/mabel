import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'

import { Pestanas, PanelDePestana } from '../Pestanas'

/**
 * Las pestañas del panel (cambio `repaso-del-panel`).
 *
 * Qué protege. Métricas y el conmutador de la cola declaraban `role="tab"` sin
 * las teclas que ese rol promete. Un lector de pantalla anuncia «pestaña 1 de
 * 5» y quien prueba las flechas espera moverse: si no pasa nada, cree que se
 * ha roto.
 */
const CUATRO = [
  { clave: 'usage', etiqueta: 'Uso' },
  { clave: 'wellbeing', etiqueta: 'Bienestar' },
  { clave: 'technical', etiqueta: 'Rendimiento' },
  { clave: 'safety', etiqueta: 'Seguridad' },
] as const

type Clave = (typeof CUATRO)[number]['clave']

function Prueba() {
  const [activa, setActiva] = useState<Clave>('usage')
  return (
    <>
      <Pestanas
        pestanas={[...CUATRO]}
        activa={activa}
        alCambiar={setActiva}
        nombre="Secciones de métricas"
        idBase="metricas"
      />
      <PanelDePestana idBase="metricas" clave={activa}>
        Contenido de {activa}
      </PanelDePestana>
    </>
  )
}

describe('Pestanas', () => {
  afterEach(() => cleanup())

  it('solo la activa está en el orden del tabulador', () => {
    render(<Prueba />)
    const pestanas = screen.getAllByRole('tab')
    expect(pestanas.map((p) => p.getAttribute('tabindex'))).toEqual(['0', '-1', '-1', '-1'])
  })

  it('las flechas mueven la selección y el foco, y dan la vuelta', async () => {
    const u = userEvent.setup()
    render(<Prueba />)
    screen.getByRole('tab', { name: 'Uso' }).focus()
    await u.keyboard('{ArrowRight}')
    expect(screen.getByRole('tab', { name: 'Bienestar' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: 'Bienestar' })).toHaveFocus()
    await u.keyboard('{End}')
    expect(screen.getByRole('tab', { name: 'Seguridad' })).toHaveAttribute('aria-selected', 'true')
    await u.keyboard('{ArrowRight}')
    expect(screen.getByRole('tab', { name: 'Uso' }), 'no dio la vuelta').toHaveFocus()
    await u.keyboard('{ArrowLeft}{Home}')
    expect(screen.getByRole('tab', { name: 'Uso' })).toHaveAttribute('aria-selected', 'true')
  })

  it('el panel se nombra por su pestaña, y la pestaña apunta a él', () => {
    render(<Prueba />)
    const panel = screen.getByRole('tabpanel', { name: 'Uso' })
    expect(panel).toHaveTextContent('Contenido de usage')
    expect(screen.getByRole('tab', { name: 'Uso' })).toHaveAttribute('aria-controls', panel.id)
  })

  it('en el móvil, cuatro pestañas van de dos en dos y no de tres y una', () => {
    // Desde que Métricas se quedó con cuatro (decisión 63): con columnas de
    // ancho mínimo cabían tres a 390 px, y la cuarta quedaba sola debajo.
    render(<Prueba />)
    const grupo = screen.getByRole('tablist', { name: 'Secciones de métricas' })
    expect(grupo.style.getPropertyValue('--pestanas-columnas')).toBe('2')
  })

  it('el grupo tiene nombre', () => {
    render(<Prueba />)
    expect(screen.getByRole('tablist', { name: 'Secciones de métricas' })).toBeInTheDocument()
  })
})
