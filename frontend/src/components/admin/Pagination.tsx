import { ChevronLeft, ChevronRight } from 'lucide-react'

interface PaginationProps {
  page: number
  pageSize: number
  total: number
  onPageChange: (page: number) => void
  /**
   * Sin él no se ofrece elegir el tamaño: la vista por conversaciones de la
   * cola pide siempre 100 eventos, porque agrupa los de cada conversación.
   */
  onPageSizeChange?: (size: number) => void
  pageSizeOptions?: number[]
  /** Qué se cuenta: «Mostrando 1 – 20 de 249 eventos». Sin él, solo el número. */
  unidad?: string
}

/**
 * La paginación de las listas del panel.
 *
 * En una pantalla estrecha (`panel.css`, `.barra-de-paginas`) los botones enseñan
 * solo la flecha: «‹ Anterior · Página 1 de 13 · Siguiente ›» medía 330 px y
 * a 320 no cabía. Su nombre accesible sigue diciendo adónde llevan.
 */
export default function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 20, 50],
  unidad,
}: PaginationProps) {
  const safeTotal = Math.max(0, total)
  const totalPages = safeTotal === 0 ? 1 : Math.ceil(safeTotal / pageSize)
  const currentPage = Math.min(Math.max(1, page), totalPages)

  const start = safeTotal === 0 ? 0 : (currentPage - 1) * pageSize + 1
  const end = Math.min(currentPage * pageSize, safeTotal)

  const canPrev = currentPage > 1
  const canNext = currentPage < totalPages

  const btnStyle = (enabled: boolean): React.CSSProperties => ({
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    minHeight: 32,
    minWidth: 32,
    padding: '6px 12px',
    borderRadius: 9999,
    fontSize: 'var(--text-sm)',
    fontWeight: 600,
    color: enabled ? 'var(--ink-700)' : 'var(--ink-400)',
    background: 'var(--white)',
    border: `1px solid var(--ink-200)`,
    cursor: enabled ? 'pointer' : 'not-allowed',
    transition:
      'background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out)',
  })

  return (
    <div
      className="barra-de-paginas flex flex-wrap items-center justify-between"
      style={{
        gap: 12,
        padding: '14px 4px 4px',
        fontSize: 'var(--text-sm)',
        fontFamily: 'var(--font-sans)',
        color: 'var(--ink-600)',
      }}
    >
      <div className="flex flex-wrap items-center" style={{ gap: '8px 16px' }}>
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>
          Mostrando <span style={{ fontWeight: 600, color: 'var(--ink-900)' }}>{start}</span>
          {' – '}
          <span style={{ fontWeight: 600, color: 'var(--ink-900)' }}>{end}</span>
          {' de '}
          <span style={{ fontWeight: 600, color: 'var(--ink-900)' }}>{safeTotal}</span>
          {unidad ? ` ${unidad}` : ''}
        </span>

        {onPageSizeChange && (
          <label className="hidden sm:flex items-center" style={{ gap: 8 }}>
            <span style={{ fontSize: 'var(--text-xs)', color: 'var(--ink-500)' }}>
              Filas por página
            </span>
            <select
              value={pageSize}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
              style={{
                padding: '5px 10px',
                borderRadius: 8,
                border: '1px solid var(--ink-200)',
                background: 'var(--white)',
                color: 'var(--ink-900)',
                fontSize: 'var(--text-sm)',
                fontFamily: 'var(--font-sans)',
                cursor: 'pointer',
              }}
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <div className="flex items-center" style={{ gap: 6 }}>
        <button
          type="button"
          onClick={() => canPrev && onPageChange(currentPage - 1)}
          disabled={!canPrev}
          aria-label="Página anterior"
          style={btnStyle(canPrev)}
          onMouseEnter={(e) => {
            if (!canPrev) return
            ;(e.currentTarget as HTMLElement).style.background = 'var(--ink-50)'
            ;(e.currentTarget as HTMLElement).style.color = 'var(--mabel-700)'
            ;(e.currentTarget as HTMLElement).style.borderColor = 'var(--mabel-200)'
          }}
          onMouseLeave={(e) => {
            ;(e.currentTarget as HTMLElement).style.background = 'var(--white)'
            ;(e.currentTarget as HTMLElement).style.color = canPrev
              ? 'var(--ink-700)'
              : 'var(--ink-400)'
            ;(e.currentTarget as HTMLElement).style.borderColor = 'var(--ink-200)'
          }}
        >
          <ChevronLeft size={14} aria-hidden="true" />
          <span className="barra-de-paginas__rotulo">Anterior</span>
        </button>

        <span style={{ padding: '0 6px', color: 'var(--ink-600)', whiteSpace: 'nowrap' }}>
          Página <span style={{ fontWeight: 600, color: 'var(--ink-900)' }}>{currentPage}</span> de{' '}
          <span style={{ fontWeight: 600, color: 'var(--ink-900)' }}>{totalPages}</span>
        </span>

        <button
          type="button"
          onClick={() => canNext && onPageChange(currentPage + 1)}
          disabled={!canNext}
          aria-label="Página siguiente"
          style={btnStyle(canNext)}
          onMouseEnter={(e) => {
            if (!canNext) return
            ;(e.currentTarget as HTMLElement).style.background = 'var(--ink-50)'
            ;(e.currentTarget as HTMLElement).style.color = 'var(--mabel-700)'
            ;(e.currentTarget as HTMLElement).style.borderColor = 'var(--mabel-200)'
          }}
          onMouseLeave={(e) => {
            ;(e.currentTarget as HTMLElement).style.background = 'var(--white)'
            ;(e.currentTarget as HTMLElement).style.color = canNext
              ? 'var(--ink-700)'
              : 'var(--ink-400)'
            ;(e.currentTarget as HTMLElement).style.borderColor = 'var(--ink-200)'
          }}
        >
          <span className="barra-de-paginas__rotulo">Siguiente</span>
          <ChevronRight size={14} aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}
