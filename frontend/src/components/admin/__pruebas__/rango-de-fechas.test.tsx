import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import RangoDeFechas from '../RangoDeFechas'

/**
 * El par «desde / hasta» de los filtros del panel.
 *
 * Qué protege. Sustituye a cinco copias con `id` fijos y sin ninguna
 * comprobación del rango. Lo que se fija aquí es justo lo que las cinco no
 * hacían: que dos rangos puedan convivir sin pisarse las etiquetas, y que un
 * rango imposible se explique en vez de parecer una base de datos vacía.
 */
describe('RangoDeFechas', () => {
  afterEach(() => cleanup())

  function pintar(props: Partial<React.ComponentProps<typeof RangoDeFechas>> = {}) {
    const onCambiar = vi.fn()
    render(<RangoDeFechas desde="" hasta="" onCambiar={onCambiar} {...props} />)
    return { onCambiar }
  }

  it('cada campo tiene su etiqueta, y la etiqueta lo encuentra', () => {
    pintar({ etiquetaDesde: 'Registro desde', etiquetaHasta: 'Registro hasta' })
    expect(screen.getByLabelText('Registro desde')).toBeInTheDocument()
    expect(screen.getByLabelText('Registro hasta')).toBeInTheDocument()
  })

  it('dos rangos en la misma pantalla NO se pisan los identificadores', () => {
    // Las cinco copias usaban `id` fijos: `filter-from` cuatro veces y
    // `metrics-from` una. Hoy no conviven, pero el día que lo hagan, pulsar
    // una etiqueta llevaría el foco al campo de la otra — y eso no se ve
    // mirando la pantalla, solo se sufre con teclado o lector.
    const onCambiar = vi.fn()
    render(
      <>
        <RangoDeFechas desde="" hasta="" onCambiar={onCambiar} etiquetaDesde="Registro desde" />
        <RangoDeFechas desde="" hasta="" onCambiar={onCambiar} etiquetaDesde="Evento desde" />
      </>,
    )
    const uno = screen.getByLabelText('Registro desde')
    const otro = screen.getByLabelText('Evento desde')
    expect(uno.id, 'los dos campos comparten identificador').not.toBe(otro.id)
    expect(uno.id).toBeTruthy()
  })

  it('avisa a quien cambió y con qué valor', async () => {
    const usuario = userEvent.setup()
    const { onCambiar } = pintar()

    await usuario.type(screen.getByLabelText('Desde'), '2026-09-21')
    expect(onCambiar).toHaveBeenCalledWith('desde', '2026-09-21')
  })

  describe('cuando el rango está invertido', () => {
    const invertido = { desde: '2026-09-21', hasta: '2026-09-01' }

    it('lo explica en vez de dejar la pantalla vacía sin motivo', () => {
      pintar(invertido)
      expect(screen.getByRole('alert')).toHaveTextContent(
        'La fecha inicial es posterior a la final',
      )
    })

    it('los dos campos quedan marcados como no válidos', () => {
      pintar(invertido)
      expect(screen.getByLabelText('Desde')).toHaveAttribute('aria-invalid', 'true')
      expect(screen.getByLabelText('Hasta')).toHaveAttribute('aria-invalid', 'true')
    })

    it('el aviso está enlazado a los campos, no suelto en la página', () => {
      pintar(invertido)
      const campo = screen.getByLabelText('Desde')
      const idAviso = campo.getAttribute('aria-describedby')
      expect(idAviso, 'el campo no apunta a ningún aviso').toBeTruthy()
      expect(document.getElementById(idAviso!)).toHaveTextContent(/posterior a la final/)
    })
  })

  describe('cuando el rango es correcto', () => {
    const correcto = { desde: '2026-09-01', hasta: '2026-09-21' }

    it('no hay aviso', () => {
      pintar(correcto)
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })

    it('el navegador ya impide invertirlo: cada campo acota al otro', () => {
      // La versión que no hace falta leer. `max` en el inicio y `min` en el
      // fin hacen que el calendario nativo no deje elegir un rango imposible.
      pintar(correcto)
      expect(screen.getByLabelText('Desde')).toHaveAttribute('max', '2026-09-21')
      expect(screen.getByLabelText('Hasta')).toHaveAttribute('min', '2026-09-01')
    })
  })

  it('con el rango vacío no acota nada: si no, no se podría empezar a elegir', () => {
    pintar()
    expect(screen.getByLabelText('Desde')).not.toHaveAttribute('max')
    expect(screen.getByLabelText('Hasta')).not.toHaveAttribute('min')
  })
})
