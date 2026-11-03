import { describe, it, expect, vi } from 'vitest'
import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Cargando from '../components/ui/Cargando'
import AuthShell from '../components/auth/AuthShell'
import { violacionesDeAccesibilidad } from './render'

/**
 * Lo que pasa mientras la pantalla todavía no tiene nada que mostrar.
 *
 * La aplicación tenía siete ruedas giratorias y solo una anunciaba algo.
 * Para quien usa lector de pantalla, las otras seis eran una pantalla
 * vacía y en silencio: sin saber si carga, si falló, o si no hay nada.
 * Se detectó el 2026-09-15 al escribir estas pruebas, no antes.
 */
describe('Indicador de carga', () => {
  it('se anuncia como estado, sin robar el foco', () => {
    const { container } = render(<Cargando />)
    const status = container.querySelector('[role="status"]')
    expect(status, 'sin role="status" el lector no anuncia nada').not.toBeNull()
    expect(status?.getAttribute('tabindex'), 'un estado no debe capturar el foco').toBeNull()
  })

  it('dice en palabras qué está pasando', () => {
    const { getByText } = render(<Cargando texto="Comprobando el enlace…" />)
    expect(getByText('Comprobando el enlace…')).toBeInTheDocument()
  })

  it('oculta el texto a la vista pero no al lector', () => {
    const { getByText } = render(<Cargando texto="Cargando…" />)
    const t = getByText('Cargando…')
    const e = t.getAttribute('style') ?? ''
    // `display:none` y `visibility:hidden` lo esconderían TAMBIÉN del
    // árbol de accesibilidad, que es justo lo contrario de lo buscado.
    expect(e).not.toMatch(/display:\s*none/)
    expect(e).not.toMatch(/visibility:\s*hidden/)
    expect(e, 'debe salir del flujo visual por recorte, no ocultándose').toMatch(
      /clip|position:\s*absolute/,
    )
  })

  it('no duplica el anuncio con la rueda', () => {
    const { container } = render(<Cargando />)
    expect(container.querySelector('.animate-spin')?.getAttribute('aria-hidden')).toBe('true')
  })
})

/**
 * El armazón de las ocho pantallas públicas. Se prueba aquí y no en cada
 * vista porque el defecto que tuvo —ningún landmark— era suyo, no de
 * ellas: 47 fallos de accesibilidad repartidos entre cuatro pantallas
 * que venían todos del mismo sitio.
 */
describe('Armazón de las pantallas públicas', () => {
  const montar = () =>
    render(
      <MemoryRouter>
        <AuthShell side={<h1>Mabel</h1>}>
          <form>
            <label htmlFor="c">Correo</label>
            <input id="c" />
          </form>
        </AuthShell>
      </MemoryRouter>,
    )

  it('declara un <main> con la tarea de la pantalla', () => {
    const { container } = montar()
    const main = container.querySelectorAll('main')
    expect(main.length, 'debe haber exactamente un <main>').toBe(1)
    expect(main[0].querySelector('form'), 'el formulario es la tarea, va dentro').not.toBeNull()
  })

  it('pone la columna de marca en un <aside> con nombre', () => {
    const { container } = montar()
    const aside = container.querySelector('aside')
    expect(aside, 'el contenido complementario necesita su landmark').not.toBeNull()
    expect(
      aside?.getAttribute('aria-label'),
      'un landmark sin nombre no orienta a nadie',
    ).toBeTruthy()
  })

  it('deja todo el contenido dentro de algún landmark', async () => {
    const { container } = montar()
    const v = await violacionesDeAccesibilidad(container)
    expect(v, `\n${v.join('\n')}\n`).toEqual([])
  })
})

vi.mock('../api/client', () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))
