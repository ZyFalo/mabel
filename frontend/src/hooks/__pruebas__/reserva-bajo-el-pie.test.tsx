import { afterEach, describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { useRef } from 'react'
import useReservaBajoElPie from '../useReservaBajoElPie'

/**
 * `useReservaBajoElPie`: el contenedor que se desplaza reserva el alto del pie
 * pegado abajo, y lo sigue cuando cambia (matriz de la decisión 51).
 *
 * jsdom no mide, así que el alto del pie se declara a mano y el observador se
 * sustituye por uno que guarda con qué se le pidió observar y deja disparar
 * el aviso de cambio de tamaño.
 */

interface Observado {
  objetivo: Element
  opciones?: ResizeObserverOptions
  avisar: () => void
}
let observados: Observado[] = []
const ObservadorOriginal = globalThis.ResizeObserver

function sustituirObservador() {
  observados = []
  globalThis.ResizeObserver = class {
    private readonly avisar: () => void
    constructor(cb: ResizeObserverCallback) {
      this.avisar = () => cb([], this as unknown as ResizeObserver)
    }
    observe(objetivo: Element, opciones?: ResizeObserverOptions) {
      observados.push({ objetivo, opciones, avisar: this.avisar })
    }
    unobserve() {}
    disconnect() {
      observados = observados.filter((o) => o.avisar !== this.avisar)
    }
  } as never
}

afterEach(() => {
  globalThis.ResizeObserver = ObservadorOriginal
})

function Pantalla({ montado, alto }: { montado: boolean; alto: number }) {
  const pieRef = useRef<HTMLElement>(null)
  useReservaBajoElPie(pieRef, 'main', montado)
  return (
    <main data-testid="contenedor">
      <p>Lo que se desplaza</p>
      {montado && (
        <footer
          ref={(el) => {
            pieRef.current = el
            if (el) Object.defineProperty(el, 'offsetHeight', { configurable: true, value: alto })
          }}
        >
          Pie
        </footer>
      )}
    </main>
  )
}

describe('useReservaBajoElPie', () => {
  it('reserva el alto del pie y 8 px más en el contenedor que se desplaza', () => {
    sustituirObservador()
    const { getByTestId } = render(<Pantalla montado alto={96} />)
    expect(getByTestId('contenedor').style.scrollPaddingBottom).toBe('104px')
  })

  it('observa la caja entera del pie, donde va la zona segura de la muesca', () => {
    sustituirObservador()
    render(<Pantalla montado alto={96} />)
    expect(observados).toHaveLength(1)
    expect(observados[0].objetivo.tagName).toBe('FOOTER')
    expect(observados[0].opciones).toEqual({ box: 'border-box' })
  })

  it('sigue al pie cuando crece, como al girar un teléfono con muesca', () => {
    sustituirObservador()
    const { getByTestId } = render(<Pantalla montado alto={117} />)
    const pie = getByTestId('contenedor').querySelector('footer') as HTMLElement
    Object.defineProperty(pie, 'offsetHeight', { configurable: true, value: 130 })
    observados[0].avisar()
    expect(getByTestId('contenedor').style.scrollPaddingBottom).toBe('138px')
  })

  it('no reserva nada mientras el pie no está, y lo retira al desmontarse', () => {
    sustituirObservador()
    const { getByTestId, rerender, unmount } = render(<Pantalla montado={false} alto={96} />)
    expect(getByTestId('contenedor').style.scrollPaddingBottom).toBe('')
    rerender(<Pantalla montado alto={96} />)
    const contenedor = getByTestId('contenedor')
    expect(contenedor.style.scrollPaddingBottom).toBe('104px')
    unmount()
    expect(contenedor.style.scrollPaddingBottom).toBe('')
    expect(observados).toHaveLength(0)
  })
})
