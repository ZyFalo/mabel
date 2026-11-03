import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import Scrollable from '../../components/ui/Scrollable'

/**
 * El consentimiento tiene que poder darse con el teclado.
 *
 * No es una preferencia de accesibilidad: sin esto, quien navega sin ratón
 * NO PUEDE CONSENTIR. La caja del texto legal es una región desplazable
 * sin nada enfocable dentro —así que no entra en el orden de tabulación de
 * Chrome ni de Safari— y el botón «Acepto y continuar» está bloqueado
 * hasta haber llegado al final del texto. Sin forma de desplazar, no hay
 * forma de aceptar.
 *
 * El defecto estaba latente cuando se encontró, el 2026-09-15: el
 * consentimiento activo en producción tiene 10 caracteres y cabe sin
 * desplazarse, así que el botón se habilitaba solo. Se habría activado el
 * día de publicar la versión 3.0 —7 075 caracteres—, o sea justo cuando
 * empieza a importar. De ahí esta prueba.
 */
describe('Región desplazable alcanzable con teclado', () => {
  it('entra en el orden de tabulación cuando se le pide', () => {
    const { container } = render(
      <Scrollable keyboardScrollable ariaLabel="Texto del consentimiento informado">
        <p>Texto legal largo…</p>
      </Scrollable>,
    )
    const vista = container.querySelector('.scrollable__viewport')
    expect(vista?.getAttribute('tabindex'), 'sin tabindex no se puede desplazar con teclado').toBe(
      '0',
    )
    expect(
      vista?.getAttribute('aria-label'),
      'una parada de tabulación sin nombre no dice a qué llegaste',
    ).toBeTruthy()
  })

  it('NO añade parada de tabulación cuando no se pide', () => {
    // Donde ya hay botones o enlaces dentro, la región es alcanzable a
    // través de ellos: un `tabIndex` extra solo añadiría una parada que no
    // lleva a ninguna acción.
    const { container } = render(
      <Scrollable>
        <button type="button">Algo enfocable</button>
      </Scrollable>,
    )
    expect(container.querySelector('.scrollable__viewport')?.getAttribute('tabindex')).toBeNull()
  })
})
