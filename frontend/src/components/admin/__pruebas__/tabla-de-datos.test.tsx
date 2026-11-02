import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import DataTable, { type DataTableColumn } from '../DataTable'

/**
 * La tabla del panel.
 *
 * Qué protege. Tres defectos que no se ven mirando la pantalla y que por eso
 * sobrevivieron a toda la reforma del panel: ordenar era imposible sin ratón,
 * ninguna tabla tenía nombre ni encabezados declarados, y un fallo del
 * servidor se anunciaba como «no hay datos».
 *
 * Ese tercero es el que más engaña. Las cuatro páginas pasan
 * `rows={data?.items ?? []}`, así que bajo el banner rojo se leía «Todavía no
 * hay ninguna cuenta registrada en Mabel IA». Quien mira concluye que la
 * plataforma está vacía y se va.
 */

interface Fila {
  id: string
  nombre: string
  sesiones: number
}

const FILAS: Fila[] = [
  { id: '1', nombre: 'Carolina', sesiones: 7 },
  { id: '2', nombre: 'Andrés', sesiones: 2 },
  { id: '3', nombre: 'Beatriz', sesiones: 9 },
]

const COLUMNAS: DataTableColumn<Fila>[] = [
  { key: 'nombre', header: 'Nombre', sortable: true, accessor: (f) => f.nombre },
  { key: 'sesiones', header: 'Sesiones', sortable: true, accessor: (f) => f.sesiones },
  { key: 'notas', header: 'Notas', accessor: () => '—' },
]

function pintar(props: Partial<React.ComponentProps<typeof DataTable<Fila>>> = {}) {
  render(
    <DataTable<Fila>
      columns={COLUMNAS}
      rows={FILAS}
      rowKey={(f) => f.id}
      titulo="Cuentas registradas en Mabel IA"
      {...props}
    />,
  )
}

/** Los nombres de las filas, en el orden en que están pintadas. */
function nombresEnPantalla(): string[] {
  const filas = screen.getAllByRole('row').slice(1) // fuera el encabezado
  return filas.map((f) => within(f).getAllByRole('cell')[0].textContent ?? '')
}

describe('DataTable', () => {
  afterEach(() => cleanup())

  describe('la tabla tiene nombre y sus encabezados están declarados', () => {
    it('el título va en un caption, que se oye aunque no se vea', () => {
      pintar()
      // `getByRole('table', {name})` lee precisamente el caption.
      expect(
        screen.getByRole('table', { name: 'Cuentas registradas en Mabel IA' }),
      ).toBeInTheDocument()
    })

    it('cada encabezado declara que gobierna su columna', () => {
      // Sin `scope`, un lector de pantalla lee la fila como una ristra de
      // valores sueltos, sin decir de qué es cada uno.
      pintar()
      for (const th of screen.getAllByRole('columnheader')) {
        expect(th, `«${th.textContent?.trim()}» no declara scope`).toHaveAttribute('scope', 'col')
      }
    })

    it('sin título, no se inventa un caption vacío', () => {
      pintar({ titulo: undefined })
      expect(document.querySelector('caption')).toBeNull()
    })
  })

  describe('ordenar sin ratón', () => {
    it('el encabezado ordenable se alcanza con el tabulador', async () => {
      const usuario = userEvent.setup()
      pintar()

      await usuario.tab()
      expect(
        document.activeElement,
        'el primer tabulador no llegó a ningún encabezado ordenable',
      ).toHaveAccessibleName('Nombre: ordenar')
    })

    it('se activa con el teclado y ordena de verdad', async () => {
      const usuario = userEvent.setup()
      pintar()
      expect(nombresEnPantalla()).toEqual(['Carolina', 'Andrés', 'Beatriz'])

      await usuario.tab()
      await usuario.keyboard('{Enter}')

      expect(nombresEnPantalla()).toEqual(['Andrés', 'Beatriz', 'Carolina'])
    })

    it('la segunda pulsación invierte el orden', async () => {
      const usuario = userEvent.setup()
      pintar()

      await usuario.tab()
      await usuario.keyboard('{Enter}')
      await usuario.keyboard('{Enter}')

      expect(nombresEnPantalla()).toEqual(['Carolina', 'Beatriz', 'Andrés'])
    })

    it('anuncia cómo está ordenada la columna', async () => {
      const usuario = userEvent.setup()
      pintar()

      await usuario.click(screen.getByRole('button', { name: 'Nombre: ordenar' }))
      expect(screen.getByRole('columnheader', { name: /Nombre/ })).toHaveAttribute(
        'aria-sort',
        'ascending',
      )
    })

    it('una columna no ordenable no ofrece botón', () => {
      pintar()
      expect(screen.queryByRole('button', { name: 'Notas: ordenar' })).not.toBeInTheDocument()
    })
  })

  describe('«falló» no es «no hay nada»', () => {
    it('con error, la tabla CALLA en vez de afirmar que está vacía', () => {
      // Este es el defecto exacto de las cuatro páginas.
      pintar({
        rows: [],
        error: true,
        emptyMessage: 'Todavía no hay ninguna cuenta registrada en Mabel IA',
      })
      expect(
        screen.queryByText('Todavía no hay ninguna cuenta registrada en Mabel IA'),
        'la tabla afirmó que no hay cuentas cuando lo cierto es que no se pudo preguntar',
      ).not.toBeInTheDocument()
    })

    it('sin error y sin filas, sí dice que no hay nada', () => {
      pintar({ rows: [], emptyMessage: 'Todavía no hay ninguna cuenta registrada' })
      expect(screen.getByText('Todavía no hay ninguna cuenta registrada')).toBeInTheDocument()
    })

    it('mientras carga, tampoco afirma nada', () => {
      pintar({ rows: [], loading: true, emptyMessage: 'No hay cuentas' })
      expect(screen.queryByText('No hay cuentas')).not.toBeInTheDocument()
      expect(screen.getByText('Cargando…')).toBeInTheDocument()
    })
  })

  it('pinta las filas que recibe', () => {
    pintar()
    expect(screen.getByText('Carolina')).toBeInTheDocument()
    expect(screen.getByText('Beatriz')).toBeInTheDocument()
  })

  it('avisa al pulsar una fila, si alguien lo pidió', async () => {
    const usuario = userEvent.setup()
    const alPulsar = vi.fn()
    pintar({ onRowClick: alPulsar })

    await usuario.click(screen.getByText('Carolina'))
    expect(alPulsar).toHaveBeenCalledWith(FILAS[0])
  })
})

/**
 * Las tarjetas de una pantalla estrecha (cambio `repaso-del-panel`).
 *
 * Qué protege. En el móvil la tabla de Usuarios enseñaba dos columnas y
 * escondía seis a la derecha; la de Reportes escondía la severidad y el
 * estado. Ahora, cuando el contenedor mide menos que el ancho mínimo de la
 * tabla, cada fila es una tarjeta con todos sus datos. jsdom no hace
 * maquetación: el ancho del contenedor se simula.
 */
describe('DataTable en un contenedor estrecho', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  function simularAncho(ancho: number) {
    const original = Element.prototype.getBoundingClientRect
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      if (this.classList?.contains('contenedor-de-tabla')) {
        return {
          width: ancho,
          height: 400,
          top: 0,
          left: 0,
          right: ancho,
          bottom: 400,
          x: 0,
          y: 0,
          toJSON() {},
        } as DOMRect
      }
      return original.call(this)
    })
  }

  it('con el contenedor estrecho, cada fila es una tarjeta', () => {
    simularAncho(360)
    pintar({ anchoMinimoDeTabla: 720 })
    expect(screen.queryByRole('table'), 'sigue pintando la tabla').not.toBeInTheDocument()
    const lista = screen.getByRole('list', { name: 'Cuentas registradas en Mabel IA' })
    const tarjetas = within(lista).getAllByRole('listitem')
    expect(tarjetas).toHaveLength(3)
    // El primer dato es el título de la tarjeta; los demás, con su encabezado.
    expect(within(tarjetas[0]).getByText('Carolina')).toBeInTheDocument()
    const terminos = within(tarjetas[0])
      .getAllByRole('term')
      .map((t) => t.textContent)
    expect(terminos).toEqual(['Sesiones', 'Notas'])
    const valores = within(tarjetas[0])
      .getAllByRole('definition')
      .map((d) => d.textContent)
    expect(valores).toEqual(['7', '—'])
  })

  it('con el contenedor ancho, sigue siendo una tabla', () => {
    simularAncho(1200)
    pintar({ anchoMinimoDeTabla: 720 })
    expect(screen.getByRole('table')).toBeInTheDocument()
  })

  it('sin poder medir, se pinta la tabla', () => {
    // jsdom devuelve 0: no se sabe el ancho, y la tabla es el caso de siempre.
    pintar({ anchoMinimoDeTabla: 720 })
    expect(screen.getByRole('table')).toBeInTheDocument()
  })

  it('en las tarjetas, desplegar y abrir la fila siguen funcionando', async () => {
    simularAncho(360)
    const u = userEvent.setup()
    const alPulsar = vi.fn()
    pintar({
      anchoMinimoDeTabla: 720,
      onRowClick: alPulsar,
      renderExpanded: (f) => <p>Detalle de {f.nombre}</p>,
    })
    const desplegar = screen.getAllByRole('button', { name: 'Expandir fila' })[0]
    await u.click(desplegar)
    expect(screen.getByText('Detalle de Carolina')).toBeInTheDocument()
    expect(alPulsar, 'desplegar también abrió la fila').not.toHaveBeenCalled()
    await u.click(screen.getByText('Andrés'))
    expect(alPulsar).toHaveBeenCalledWith(FILAS[1])
  })

  it('con error, las tarjetas callan como la tabla', () => {
    simularAncho(360)
    pintar({ anchoMinimoDeTabla: 720, rows: [], error: true, emptyMessage: 'No hay cuentas' })
    expect(screen.queryByText('No hay cuentas')).not.toBeInTheDocument()
  })
})

describe('DataTable y el ancho de la página', () => {
  afterEach(() => cleanup())

  it('el texto oculto de una celda no ensancha la página', () => {
    // DEF-13: el texto `sr-only` («— abrir la ficha») es `position: absolute`.
    // Sin un ancestro posicionado dentro del contenedor que desplaza, se medía
    // contra uno de fuera, y a 320 px la página entera se desplazaba 19 px.
    pintar()
    const desplazador = screen.getByRole('table').parentElement
    expect(desplazador?.className).toContain('overflow-x-auto')
    expect(desplazador?.style.position).toBe('relative')
  })
})
