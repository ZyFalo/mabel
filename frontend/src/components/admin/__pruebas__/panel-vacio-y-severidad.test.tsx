import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'

import PanelVacio from '../PanelVacio'
import { DistintivoDeSeveridad, LeyendaDeSeveridad } from '../Severidad'

/**
 * Las dos piezas que salen de las páginas grandes en la Fase 3.
 *
 * Qué protegen. `PanelVacio` es el componente más usado del panel —diez
 * veces solo en Métricas— y vivía encerrado en `Metrics.tsx`. La severidad
 * es la columna con la que se decide a quién se atiende primero en la cola
 * de crisis, y su leyenda es el único sitio donde se explica qué significa
 * cada nivel.
 */
describe('PanelVacio', () => {
  afterEach(() => cleanup())

  it('ocupa exactamente la altura de la gráfica que sustituye', () => {
    // Si encogiera, la página daría un salto cuando los datos aparecen o
    // desaparecen, y quien está leyendo pierde el sitio.
    render(<PanelVacio altura={170}>Nadie indicó cómo se sentía.</PanelVacio>)
    const hueco = screen.getByText('Nadie indicó cómo se sentía.').parentElement
    expect(hueco?.getAttribute('style')).toMatch(/height:\s*170px/)
  })

  it('el texto lo pone quien lo usa, y explica POR QUÉ está vacío', () => {
    render(
      <PanelVacio altura={220}>
        La pregunta es reciente: las conversaciones anteriores no la incluían.
      </PanelVacio>,
    )
    expect(screen.getByText(/La pregunta es reciente/)).toBeInTheDocument()
  })
})

describe('DistintivoDeSeveridad', () => {
  afterEach(() => cleanup())

  it('sin nivel pinta un guion, no la palabra «null»', () => {
    // Los eventos que no analizan contenido —mostrar las líneas de ayuda—
    // no tienen severidad. Antes salía el texto «null» y parecía un fallo.
    render(<DistintivoDeSeveridad severidad={null} />)
    expect(screen.getByText('—')).toBeInTheDocument()
  })

  it('el número no es el único mensaje: dice en voz alta qué significa', () => {
    // Quien llega nuevo ve números de colores. Sin nombre accesible, un «4»
    // no le dice si es mucho o poco.
    render(<DistintivoDeSeveridad severidad={4} />)
    const distintivo = screen.getByText('4')
    expect(distintivo.getAttribute('aria-label'), 'el distintivo no tiene nombre').toBeTruthy()
  })

  it('el nivel crítico se distingue del resto, y no solo por el color', () => {
    render(<DistintivoDeSeveridad severidad={5} />)
    expect(screen.getByText('⚠')).toBeInTheDocument()
  })

  it('el 5 va en rojo SÓLIDO, no en el rojo claro de los demás', () => {
    // Esto es lo que casi pierdo al extraer el componente: copié por error
    // la escala de Reportes, donde el 5 es `danger-50` clarito. En la cola
    // de crisis eso lo confunde con la píldora «Activo», que comparte
    // familia de color. Una coincidencia de ideación crítica tiene que
    // gritar: es la columna con la que se decide a quién se atiende antes.
    render(<DistintivoDeSeveridad severidad={5} />)
    const estilo = screen.getByText('5').getAttribute('style') ?? ''
    expect(estilo, 'el 5 perdió el fondo sólido').toMatch(/background:\s*var\(--danger-700\)/)
    expect(estilo, 'el 5 perdió el texto blanco').toMatch(/color:\s*(#fff|rgb\(255, 255, 255\))/)
  })

  it('el 4 NO va en sólido: solo el crítico grita', () => {
    render(<DistintivoDeSeveridad severidad={4} />)
    const estilo = screen.getByText('4').getAttribute('style') ?? ''
    expect(estilo).not.toMatch(/background:\s*var\(--danger-700\)/)
  })

  it('un nivel fuera de escala no revienta', () => {
    render(<DistintivoDeSeveridad severidad={9} />)
    expect(screen.getByText('9')).toBeInTheDocument()
  })
})

describe('LeyendaDeSeveridad', () => {
  afterEach(() => cleanup())

  it('explica los cinco niveles, no solo los nombra', () => {
    render(<LeyendaDeSeveridad />)
    // Los cinco distintivos aparecen dos veces: en el resumen plegado y en
    // la lista desplegable.
    for (const n of ['1', '2', '3', '4', '5']) {
      expect(screen.getAllByText(n).length, `falta el nivel ${n}`).toBeGreaterThan(0)
    }
  })

  it('deja claro que no es un diagnóstico', () => {
    // Lo lee personal de bienestar. Confundir una señal automática con un
    // diagnóstico clínico sería un problema, no un matiz.
    render(<LeyendaDeSeveridad />)
    expect(screen.getByText(/No\s*es un diagnóstico/)).toBeInTheDocument()
  })

  it('va plegada para no empujar la cola de crisis hacia abajo', () => {
    render(<LeyendaDeSeveridad />)
    const detalle = document.querySelector('details')
    expect(detalle, 'la leyenda no es plegable').toBeTruthy()
    expect(detalle).not.toHaveAttribute('open')
  })
})
