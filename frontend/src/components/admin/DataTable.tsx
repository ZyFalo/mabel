/**
 * La tabla del panel.
 *
 * Tres cosas que le faltaban hasta el 2026-09-21, y ninguna se ve mirando:
 *
 * 1. **Ordenar era imposible sin ratón.** El encabezado ordenable es un
 *    `<button>` de verdad dentro de la celda: se alcanza, se activa con Enter
 *    y Espacio, y dice en voz alta qué hará al pulsarlo.
 *
 * 2. **Ninguna tabla tenía `<caption>` ni `scope`.** El `caption` se oculta a
 *    la vista (no al lector) porque el título ya está en el encabezado de la
 *    página.
 *
 * 3. **«Falló» y «no hay nada» eran el mismo estado.** Con `error`, la tabla
 *    calla en vez de afirmar algo falso.
 *
 * Y una que le faltaba hasta el 2026-10-17 (cambio `repaso-del-panel`): **en
 * una pantalla estrecha se pinta como tarjetas.** En el móvil, la tabla de
 * Usuarios enseñaba el código y el correo y escondía a la derecha el grupo, el
 * consentimiento, las sesiones y el estado; la de Reportes, la severidad y el
 * estado, que es lo que se mira. Cuando el contenedor mide menos que el
 * `anchoMinimoDeTabla` de la página, cada fila es una tarjeta con TODOS sus
 * datos, cada uno con su encabezado.
 *
 * Se decide por el ancho del CONTENEDOR y no del navegador: la barra lateral
 * cambia lo que queda (a 820 px, con la barra a la vista, quedan 552; a 768,
 * sin ella, 720). Lo mide un `ResizeObserver`; sin él, o mientras no se ha
 * medido —jsdom, que no hace maquetación—, se pinta la tabla.
 */
import {
  Fragment,
  ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { ChevronRight } from 'lucide-react'
import AvisoDeDesplazamiento from './AvisoDeDesplazamiento'

export interface DataTableColumn<T> {
  key: string
  header: string
  sortable?: boolean
  accessor: (row: T) => ReactNode
  className?: string
  /** Optional value extractor used for sorting; defaults to accessor result */
  sortValue?: (row: T) => string | number | null | undefined
  /**
   * Qué es esta columna en la vista de tarjetas:
   * - `titulo`: la cabecera de la tarjeta (el correo de una cuenta, la fecha de un reporte);
   * - `seleccion`: la casilla de selección, a la izquierda del título;
   * - `oculta`: no se pinta en la tarjeta (ya lo dice el título);
   * - sin valor: un dato más, con su encabezado.
   * Si ninguna es `titulo`, lo es la primera que no sea de selección.
   */
  enTarjeta?: 'titulo' | 'seleccion' | 'oculta'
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
   * Cómo se llama esta tabla. Va en un `<caption>` que se oye pero no se ve,
   * y en la vista de tarjetas, como nombre de la lista.
   */
  titulo?: string
  /**
   * Hubo un error al cargar. La tabla NO pinta el mensaje —de eso se encarga
   * `BannerDeError` arriba—, pero deja de afirmar que no hay datos.
   */
  error?: boolean
  /**
   * El ancho, en píxeles, en que esta tabla se lee sin desplazarse de lado.
   * Por debajo se pinta como tarjetas. Sin valor, siempre tabla.
   */
  anchoMinimoDeTabla?: number
  /**
   * En la vista de tarjetas, lo que va encima de la lista: la casilla de
   * «seleccionar todos», con su texto a la vista.
   */
  cabeceraDeTarjetas?: ReactNode
}

type SortDir = 'asc' | 'desc'

interface SortState {
  key: string
  dir: SortDir
}

const ESTILO_DE_MENSAJE = {
  padding: '40px 16px',
  textAlign: 'center' as const,
  color: 'var(--ink-500)',
  fontSize: 13,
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
  anchoMinimoDeTabla,
  cabeceraDeTarjetas,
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

  // ---- Tabla o tarjetas: el ancho del contenedor ----
  const contenedorRef = useRef<HTMLDivElement>(null)
  const [anchoDelContenedor, setAnchoDelContenedor] = useState(0)
  useLayoutEffect(() => {
    if (anchoMinimoDeTabla == null) return
    const el = contenedorRef.current
    if (!el) return
    const medir = () => setAnchoDelContenedor(el.getBoundingClientRect().width)
    // Antes de pintar: sin esto, una pantalla estrecha veía la tabla un
    // fotograma y después las tarjetas.
    medir()
    if (typeof ResizeObserver === 'undefined') return
    const observador = new ResizeObserver(() => medir())
    observador.observe(el)
    return () => observador.disconnect()
  }, [anchoMinimoDeTabla])
  // Cero es «no se ha podido medir» (jsdom): entonces, tabla.
  const enTarjetas =
    anchoMinimoDeTabla != null && anchoDelContenedor > 0 && anchoDelContenedor < anchoMinimoDeTabla

  // Cuánto de la tabla queda fuera por la derecha, para avisarlo.
  //
  // A 768 px Usuarios escondía 349 px y Bitácora 113. Se alcanzan
  // desplazando, pero nada lo decía. Se mide aquí porque el contenedor que
  // desplaza es de este componente.
  const desplazadorRef = useRef<HTMLDivElement>(null)
  const [oculto, setOculto] = useState({ ocultos: 0, alFinal: false })

  const medirDesborde = useCallback(() => {
    const el = desplazadorRef.current
    if (!el) return
    const ocultos = el.scrollWidth - el.clientWidth
    // Un píxel de margen: los navegadores redondean `scrollLeft`.
    const alFinal = ocultos - el.scrollLeft <= 1
    // Solo se escribe el estado si cambió: `onScroll` dispara una vez por
    // fotograma, y repintar cien filas por nada se nota.
    setOculto((anterior) =>
      anterior.ocultos === ocultos && anterior.alFinal === alFinal
        ? anterior
        : { ocultos, alFinal },
    )
  }, [])

  useEffect(() => {
    if (enTarjetas) return
    medirDesborde()
    // Se observa el CONTENEDOR, no la ventana: el ancho de la tabla cambia
    // sin que la ventana se entere —al desplegar una fila, al cargar tarde
    // las tipografías, con el cajón de navegación en móvil—.
    const el = desplazadorRef.current
    const observador =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => medirDesborde()) : null
    if (el && observador) observador.observe(el)
    window.addEventListener('resize', medirDesborde)

    return () => {
      observador?.disconnect()
      window.removeEventListener('resize', medirDesborde)
    }
    // `sortedRows` y `columns` entran a propósito: una página nueva o una
    // columna distinta cambian el ancho de la tabla.
  }, [medirDesborde, sortedRows, columns, loading, enTarjetas])

  const columnaDeSeleccion = columns.find((c) => c.enTarjeta === 'seleccion')
  const columnaDeTitulo =
    columns.find((c) => c.enTarjeta === 'titulo') ??
    columns.find((c) => c.enTarjeta !== 'seleccion' && c.enTarjeta !== 'oculta')
  const columnasDeDatos = columns.filter(
    (c) => c !== columnaDeSeleccion && c !== columnaDeTitulo && c.enTarjeta !== 'oculta',
  )

  function botonDeDesplegar(key: string, isExpanded: boolean, enTarjeta: boolean) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          toggleExpanded(key)
        }}
        aria-label={isExpanded ? 'Colapsar fila' : 'Expandir fila'}
        aria-expanded={isExpanded}
        style={{
          width: enTarjeta ? 32 : 24,
          height: enTarjeta ? 32 : 24,
          flexShrink: 0,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: 6,
          color: 'var(--ink-500)',
          background: enTarjeta ? 'var(--ink-50)' : 'transparent',
          border: enTarjeta ? '1px solid var(--ink-200)' : 'none',
          cursor: 'pointer',
          fontSize: 'var(--text-xs)',
          transition: 'background var(--dur-fast) var(--ease-out)',
        }}
        onMouseEnter={(e) => {
          ;(e.currentTarget as HTMLElement).style.background = 'var(--ink-100)'
        }}
        onMouseLeave={(e) => {
          ;(e.currentTarget as HTMLElement).style.background = enTarjeta
            ? 'var(--ink-50)'
            : 'transparent'
        }}
      >
        {/* Una flecha de verdad y no el glifo «▸» a 11 px, que en una tarjeta
            del móvil apenas se veía dentro de su botón de 32 px. */}
        <ChevronRight
          size={enTarjeta ? 18 : 14}
          aria-hidden="true"
          style={{
            transition: 'transform var(--dur-fast) var(--ease-out)',
            transform: isExpanded ? 'rotate(90deg)' : 'rotate(0deg)',
          }}
        />
      </button>
    )
  }

  const tarjetas = (
    <>
      {cabeceraDeTarjetas && !loading && !error && sortedRows.length > 0 && (
        <div
          style={{
            padding: '10px 14px',
            borderBottom: '1px solid var(--ink-100)',
            background: 'var(--ink-50)',
          }}
        >
          {cabeceraDeTarjetas}
        </div>
      )}
      {/* Los mismos tres estados que la tabla, con el error callado. */}
      {loading ? (
        <p style={{ ...ESTILO_DE_MENSAJE, margin: 0 }}>Cargando…</p>
      ) : error ? null : sortedRows.length === 0 ? (
        <p style={{ ...ESTILO_DE_MENSAJE, margin: 0 }}>{emptyMessage}</p>
      ) : (
        <ul className="tabla-en-tarjetas" aria-label={titulo}>
          {sortedRows.map((row, idx) => {
            const key = getKey(row, idx)
            const isExpanded = expandedKeys.has(key)
            return (
              <li
                key={key}
                className="tabla-en-tarjetas__fila"
                onClick={() => onRowClick?.(row)}
                style={{ cursor: onRowClick ? 'pointer' : 'default' }}
              >
                <div className="tabla-en-tarjetas__cabecera">
                  {columnaDeSeleccion && (
                    <span style={{ paddingTop: 2 }}>{columnaDeSeleccion.accessor(row)}</span>
                  )}
                  <div className="tabla-en-tarjetas__titulo">{columnaDeTitulo?.accessor(row)}</div>
                  {renderExpanded && botonDeDesplegar(key, isExpanded, true)}
                </div>
                {columnasDeDatos.length > 0 && (
                  <dl className="tabla-en-tarjetas__datos">
                    {columnasDeDatos.map((col) => (
                      <div key={col.key} className="tabla-en-tarjetas__dato">
                        <dt>{col.header}</dt>
                        <dd>{col.accessor(row)}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                {renderExpanded && isExpanded && (
                  <div
                    style={{
                      marginTop: 12,
                      padding: '14px 12px',
                      background: 'var(--ink-50)',
                      borderRadius: 'var(--r-md)',
                    }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    {renderExpanded(row)}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </>
  )

  const tabla = (
    <>
      {/* `position: relative` (DEF-13): el texto `sr-only` de una celda es
          `position: absolute`, y sin un ancestro posicionado se medía contra
          uno de fuera del contenedor que desplaza. A 320 px ensanchaba la
          página entera 19 px. */}
      <div
        className="overflow-x-auto"
        ref={desplazadorRef}
        onScroll={medirDesborde}
        style={{ position: 'relative' }}
      >
        <table className="w-full" style={{ fontSize: 13, borderCollapse: 'collapse' }}>
          {titulo && (
            // Se oye, no se ve: el título ya está en el encabezado de la
            // página. Pero sin él la tabla no tiene nombre para quien no ve.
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
                // cabecera tenga texto propio (`empty-table-header`). Lleva la
                // línea inferior de las demás: sin ella la cabecera quedaba
                // con una muesca sobre la columna de la flecha (2026-12-02).
                <th scope="col" style={{ width: 36, borderBottom: '1px solid var(--ink-200)' }}>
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
                      <button
                        type="button"
                        onClick={() => toggleSort(col)}
                        aria-label={`${col.header}: ordenar`}
                        className="inline-flex items-center"
                        style={{
                          gap: 4,
                          minHeight: 24,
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
            {/* Tres estados, no dos: cargando, falló y vacío. Con un error la
                tabla CALLA: el mensaje lo da `BannerDeError` arriba. La rama
                de error devuelve `null` y no una fila vacía: un `<tr>`
                invisible sigue siendo una fila en el árbol de accesibilidad.

                El comentario vive aquí y no dentro del ternario a propósito:
                en la posición de `? `, prettier reordena las líneas `//`. */}
            {loading ? (
              <tr>
                <td colSpan={colCount} style={ESTILO_DE_MENSAJE}>
                  Cargando…
                </td>
              </tr>
            ) : error ? null : sortedRows.length === 0 ? (
              <tr>
                <td colSpan={colCount} style={ESTILO_DE_MENSAJE}>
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
                          {botonDeDesplegar(key, isExpanded, false)}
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
                      <tr style={{ background: 'var(--ink-50)' }}>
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
      {/* Hermano del contenedor que desplaza, no hijo: dentro se iría con el
          contenido y el aviso desaparecería justo al desplazar. */}
      <AvisoDeDesplazamiento ocultos={oculto.ocultos} alFinal={oculto.alFinal} />
    </>
  )

  return (
    <div
      ref={contenedorRef}
      className="contenedor-de-tabla"
      style={{
        background: 'var(--white)',
        border: '1px solid var(--ink-200)',
        borderRadius: 'var(--r-lg)',
        overflow: 'hidden',
        fontFamily: 'var(--font-sans)',
        minWidth: 0,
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
      {enTarjetas ? tarjetas : tabla}
    </div>
  )
}
