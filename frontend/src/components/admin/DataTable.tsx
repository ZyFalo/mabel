/**
 * La tabla del panel.
 *
 * Tres cosas que le faltaban hasta el 2026-09-21, y ninguna se ve mirando:
 *
 * 1. **Ordenar era imposible sin ratón.** El `<th>` llevaba `onClick` y
 *    `aria-sort` pero ni `tabIndex`, ni `role`, ni teclado. Quien navega con
 *    tabulador veía la flechita y no podía pulsarla. Ahora el encabezado
 *    ordenable es un `<button>` de verdad dentro de la celda: se alcanza, se
 *    activa con Enter y Espacio, y dice en voz alta qué hará al pulsarlo.
 *
 * 2. **Ninguna tabla tenía `<caption>` ni `scope`.** Sin `scope`, un lector
 *    de pantalla no sabe qué encabezado gobierna cada celda y lee la fila
 *    como una ristra de valores sueltos. Sin `caption`, la tabla no tiene
 *    nombre: en una página con varias, «tabla» es todo lo que se anuncia.
 *    El `caption` se oculta a la vista (no al lector) porque el título ya
 *    está en el encabezado de la página y repetirlo sería ruido visual.
 *
 * 3. **«Falló» y «no hay nada» eran el mismo estado.** Las cuatro páginas
 *    pasan `rows={data?.items ?? []}`, así que tras un error la tabla pintaba
 *    su mensaje de vacío debajo del banner rojo: se leía «Todavía no hay
 *    ninguna cuenta registrada» cuando lo cierto era que no se pudo
 *    preguntar. Con `error`, la tabla calla en vez de afirmar algo falso.
 */
import { Fragment, ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import AvisoDeDesplazamiento from './AvisoDeDesplazamiento'

export interface DataTableColumn<T> {
  key: string
  header: string
  sortable?: boolean
  accessor: (row: T) => ReactNode
  className?: string
  /** Optional value extractor used for sorting; defaults to accessor result */
  sortValue?: (row: T) => string | number | null | undefined
}

interface DataTableProps<T> {
  columns: DataTableColumn<T>[]
  rows: T[]
  rowKey?: (row: T, index: number) => string
  onRowClick?: (row: T) => void
  renderExpanded?: (row: T) => ReactNode
  loading?: boolean
  emptyMessage?: string
  /** Optional toolbar rendered above the table inside the same wrapper. */
  toolbar?: ReactNode
  /**
   * Cómo se llama esta tabla. Va en un `<caption>` que se oye pero no se ve.
   * Ejemplo: «Cuentas registradas en Mabel IA».
   */
  titulo?: string
  /**
   * Hubo un error al cargar. La tabla NO pinta el mensaje —de eso se encarga
   * `BannerDeError` arriba—, pero deja de afirmar que no hay datos.
   */
  error?: boolean
}

type SortDir = 'asc' | 'desc'

interface SortState {
  key: string
  dir: SortDir
}

export default function DataTable<T>({
  columns,
  rows,
  rowKey,
  onRowClick,
  renderExpanded,
  loading,
  emptyMessage = 'Sin resultados',
  toolbar,
  titulo,
  error = false,
}: DataTableProps<T>) {
  const [sort, setSort] = useState<SortState | null>(null)
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(new Set())

  function getKey(row: T, index: number): string {
    return rowKey ? rowKey(row, index) : String(index)
  }

  function toggleSort(col: DataTableColumn<T>) {
    if (!col.sortable) return
    setSort((prev) => {
      if (!prev || prev.key !== col.key) return { key: col.key, dir: 'asc' }
      if (prev.dir === 'asc') return { key: col.key, dir: 'desc' }
      return null
    })
  }

  function toggleExpanded(key: string) {
    setExpandedKeys((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const sortedRows = useMemo(() => {
    if (!sort) return rows
    const col = columns.find((c) => c.key === sort.key)
    if (!col) return rows
    const extractor =
      col.sortValue ??
      ((row: T) => {
        const v = col.accessor(row)
        if (typeof v === 'string' || typeof v === 'number') return v
        return null
      })
    const copy = [...rows]
    copy.sort((a, b) => {
      const va = extractor(a)
      const vb = extractor(b)
      if (va == null && vb == null) return 0
      if (va == null) return 1
      if (vb == null) return -1
      if (va < vb) return sort.dir === 'asc' ? -1 : 1
      if (va > vb) return sort.dir === 'asc' ? 1 : -1
      return 0
    })
    return copy
  }, [rows, sort, columns])

  const colCount = columns.length + (renderExpanded ? 1 : 0)

  // Cuánto de la tabla queda fuera por la derecha, para avisarlo.
  //
  // A 768 px Usuarios esconde 349 px y Bitácora 113. Se alcanzan
  // desplazando, pero nada lo dice: quien mira ve una tabla que parece
  // completa y se pierde las últimas columnas. Se mide aquí y no en cada
  // página porque el contenedor que desplaza es de este componente.
  const desplazadorRef = useRef<HTMLDivElement>(null)
  const [oculto, setOculto] = useState({ ocultos: 0, alFinal: false })

  const medirDesborde = useCallback(() => {
    const el = desplazadorRef.current
    if (!el) return
    const ocultos = el.scrollWidth - el.clientWidth
    // Un píxel de margen: los navegadores redondean `scrollLeft` y sin
    // holgura el aviso se quedaría puesto al llegar al final.
    const alFinal = ocultos - el.scrollLeft <= 1
    // Solo se escribe el estado si cambió de verdad. `onScroll` dispara una
    // vez por fotograma al arrastrar, y asignar un objeto nuevo cada vez
    // obliga a React a repintar las cien filas que pide la cola de crisis,
    // recalculando cada celda y cada distintivo, aunque los dos valores sean
    // los mismos.
    setOculto((anterior) =>
      anterior.ocultos === ocultos && anterior.alFinal === alFinal
        ? anterior
        : { ocultos, alFinal },
    )
  }, [])

  useEffect(() => {
    medirDesborde()

    // Se observa el CONTENEDOR, no la ventana.
    //
    // El ancho de la tabla cambia sin que la ventana se entere, y entonces el
    // aviso se queda puesto aunque ya quepa todo —o al revés, escondido
    // mientras unas columnas acaban de salirse—, que es exactamente el fallo
    // que este aviso existe para evitar. Pasa al desplegar una fila, al
    // cargar tarde las tipografías, y con el cajón de navegación en móvil.
    //
    // (Escribí aquí que lo provocaba plegar la barra lateral, y es falso: la
    // del panel es de 220 px fijos y no se pliega. La que tiene 268/60 es la
    // del estudiante, que es otra. Lo dejo dicho porque el motivo equivocado
    // invita a quitar esto pensando que ya no aplica.)
    const el = desplazadorRef.current
    const observador =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => medirDesborde()) : null
    if (el && observador) observador.observe(el)
    // La ventana se conserva para los navegadores sin `ResizeObserver`.
    window.addEventListener('resize', medirDesborde)

    return () => {
      observador?.disconnect()
      window.removeEventListener('resize', medirDesborde)
    }
    // `sortedRows` y `columns` entran a propósito: una página nueva o una
    // columna distinta cambian el ancho de la tabla.
  }, [medirDesborde, sortedRows, columns, loading])

  return (
    <div
      style={{
        background: 'var(--white)',
        border: '1px solid var(--ink-200)',
        borderRadius: 'var(--r-lg)',
        overflow: 'hidden',
        fontFamily: 'var(--font-sans)',
      }}
    >
      {toolbar && (
        <div
          style={{
            background: 'var(--ink-50)',
            borderBottom: '1px solid var(--ink-100)',
            padding: '10px 16px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          {toolbar}
        </div>
      )}
      <div className="overflow-x-auto" ref={desplazadorRef} onScroll={medirDesborde}>
        <table className="w-full" style={{ fontSize: 13, borderCollapse: 'collapse' }}>
          {titulo && (
            // Se oye, no se ve: el título ya está en el encabezado de la
            // página, así que repetirlo a la vista sería ruido. Pero sin él
            // la tabla no tiene nombre para quien no ve la página.
            <caption
              style={{
                position: 'absolute',
                width: 1,
                height: 1,
                padding: 0,
                margin: -1,
                overflow: 'hidden',
                clip: 'rect(0 0 0 0)',
                whiteSpace: 'nowrap',
                border: 0,
              }}
            >
              {titulo}
            </caption>
          )}
          <thead style={{ background: 'var(--ink-50)' }}>
            <tr>
              {renderExpanded && (
                // Texto para el lector y no `aria-label`: axe exige que una
                // cabecera tenga texto propio (`empty-table-header`), y
                // `sr-only` lo da sin cambiar nada a la vista.
                <th scope="col" style={{ width: 36 }}>
                  <span className="sr-only">Detalle</span>
                </th>
              )}
              {columns.map((col) => {
                const isSorted = sort?.key === col.key
                const estiloCelda = {
                  textAlign: 'left' as const,
                  fontSize: 10,
                  fontWeight: 700,
                  color: 'var(--ink-500)',
                  textTransform: 'uppercase' as const,
                  letterSpacing: '0.14em',
                  padding: '10px 16px',
                  userSelect: 'none' as const,
                  borderBottom: '1px solid var(--ink-200)',
                  whiteSpace: 'nowrap' as const,
                }
                return (
                  <th
                    key={col.key}
                    scope="col"
                    aria-sort={
                      isSorted ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined
                    }
                    className={col.className ?? ''}
                    style={estiloCelda}
                  >
                    {col.sortable ? (
                      // Un `<button>` de verdad, no un `<th>` con `onClick`.
                      // Hereda la tipografía de la celda para que no se note
                      // que cambió el elemento: lo que cambia es que ahora se
                      // puede alcanzar con el tabulador y pulsar con el
                      // teclado, que es lo que no se podía hacer.
                      <button
                        type="button"
                        onClick={() => toggleSort(col)}
                        aria-label={`${col.header}: ordenar`}
                        className="inline-flex items-center"
                        style={{
                          gap: 4,
                          background: 'transparent',
                          border: 'none',
                          padding: 0,
                          margin: 0,
                          font: 'inherit',
                          color: 'inherit',
                          letterSpacing: 'inherit',
                          textTransform: 'inherit',
                          cursor: 'pointer',
                        }}
                      >
                        {col.header}
                        <span
                          aria-hidden
                          style={{ color: 'var(--ink-400)', fontSize: 9, lineHeight: 1 }}
                        >
                          {isSorted ? (sort.dir === 'asc' ? '▲' : '▼') : '↕'}
                        </span>
                      </button>
                    ) : (
                      <span className="inline-flex items-center" style={{ gap: 4 }}>
                        {col.header}
                      </span>
                    )}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {/* Tres estados, no dos: cargando, falló y vacío.

                Con un error la tabla CALLA. El mensaje lo da `BannerDeError`
                arriba, que además ofrece reintentar. Lo que esta tabla no
                puede hacer es decir «todavía no hay ninguna cuenta
                registrada» cuando lo único cierto es que no se pudo
                preguntar.

                La rama de error devuelve `null` y no una fila vacía: un
                `<tr>` invisible sigue siendo una fila real en el árbol de
                accesibilidad —un lector anuncia «fila 2, en blanco»— y
                cuenta en `getAllByRole('row')`. Un `<tbody>` sin hijos es
                HTML válido y se ve igual.

                El comentario vive aquí y no dentro del ternario a propósito:
                en la posición de `? `, prettier reordena las líneas `//` de
                forma inestable y llegó a dejar este texto ininteligible. */}
            {loading ? (
              <tr>
                <td
                  colSpan={colCount}
                  style={{
                    padding: '40px 16px',
                    textAlign: 'center',
                    color: 'var(--ink-500)',
                    fontSize: 13,
                  }}
                >
                  Cargando…
                </td>
              </tr>
            ) : error ? null : sortedRows.length === 0 ? (
              <tr>
                <td
                  colSpan={colCount}
                  style={{
                    padding: '40px 16px',
                    textAlign: 'center',
                    color: 'var(--ink-500)',
                    fontSize: 13,
                  }}
                >
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              sortedRows.map((row, idx) => {
                const key = getKey(row, idx)
                const isExpanded = expandedKeys.has(key)
                return (
                  <Fragment key={key}>
                    <tr
                      onClick={() => onRowClick?.(row)}
                      style={{
                        cursor: onRowClick ? 'pointer' : 'default',
                        transition: 'background var(--dur-fast) var(--ease-out)',
                      }}
                      onMouseEnter={(e) => {
                        ;(e.currentTarget as HTMLElement).style.background =
                          'rgba(244, 237, 236, 0.55)'
                      }}
                      onMouseLeave={(e) => {
                        ;(e.currentTarget as HTMLElement).style.background = 'transparent'
                      }}
                    >
                      {renderExpanded && (
                        <td
                          style={{
                            padding: '10px 8px',
                            verticalAlign: 'middle',
                            borderBottom: '1px solid var(--ink-100)',
                          }}
                        >
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              toggleExpanded(key)
                            }}
                            aria-label={isExpanded ? 'Colapsar fila' : 'Expandir fila'}
                            aria-expanded={isExpanded}
                            style={{
                              width: 24,
                              height: 24,
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              borderRadius: 6,
                              color: 'var(--ink-500)',
                              background: 'transparent',
                              border: 'none',
                              cursor: 'pointer',
                              fontSize: 11,
                              transition: 'background var(--dur-fast) var(--ease-out)',
                            }}
                            onMouseEnter={(e) => {
                              ;(e.currentTarget as HTMLElement).style.background = 'var(--ink-100)'
                            }}
                            onMouseLeave={(e) => {
                              ;(e.currentTarget as HTMLElement).style.background = 'transparent'
                            }}
                          >
                            {isExpanded ? '▾' : '▸'}
                          </button>
                        </td>
                      )}
                      {columns.map((col) => (
                        <td
                          key={col.key}
                          className={col.className ?? ''}
                          style={{
                            padding: '10px 16px',
                            verticalAlign: 'middle',
                            color: 'var(--ink-900)',
                            borderBottom: '1px solid var(--ink-100)',
                            fontSize: 13,
                          }}
                        >
                          {col.accessor(row)}
                        </td>
                      ))}
                    </tr>
                    {renderExpanded && isExpanded && (
                      <tr
                        style={{
                          background: 'var(--ink-50)',
                        }}
                      >
                        <td
                          colSpan={colCount}
                          style={{
                            padding: '16px 24px',
                            borderBottom: '1px solid var(--ink-100)',
                          }}
                        >
                          {renderExpanded(row)}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })
            )}
          </tbody>
        </table>
      </div>
      {/* Hermano del contenedor que desplaza, no hijo: dentro se iría con
          el contenido y el aviso desaparecería justo al desplazar. */}
      <AvisoDeDesplazamiento ocultos={oculto.ocultos} alFinal={oculto.alFinal} />
    </div>
  )
}
