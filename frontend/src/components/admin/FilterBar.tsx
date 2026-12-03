/**
 * La barra de filtros de las listas del panel.
 *
 * Bajo 768 px empieza PLEGADA (P09, decisión 48 del PO; cambio
 * `repaso-del-panel`). Quien abre la cola de eventos en el teléfono veía cinco
 * filtros y la escala de severidad —casi una pantalla entera— antes del primer
 * evento, y su tarea es leer eventos, no filtrarlos. Plegada es un botón que
 * dice cuántos filtros hay puestos («Filtros · 2 aplicados»), y «Limpiar
 * filtros» sigue a la vista cuando hay alguno: un filtro que no se ve y no se
 * puede quitar sería una lista que miente sin decirlo.
 *
 * Desde 768 px los campos están siempre a la vista, como antes.
 *
 * Métricas la usa con otro título y otro resumen («Fechas y grupo ·
 * 17/09/2026 – 17/10/2026 · Todos los grupos»): allí lo que importa al
 * plegarla no es cuántos filtros hay, sino qué rango se está mirando.
 */
import { useId, useState, type ReactNode } from 'react'
import { SlidersHorizontal, X } from 'lucide-react'
import useMediaQuery from '../../hooks/useMediaQuery'

interface FilterBarProps {
  children: ReactNode
  onReset?: () => void
  /** Cuántos filtros hay puestos. Lo dicen el título y el botón de plegar. */
  aplicados?: number
  /** Lo que acompaña a los campos dentro del plegable, como la escala de severidad. */
  extra?: ReactNode
  /** El nombre de la barra para el lector de pantalla. «Filtros» por omisión. */
  nombre?: string
  /** Lo que dicen el botón de plegar y el rótulo. «Filtros» por omisión. */
  titulo?: string
  /** En lugar de «2 aplicados»: lo que hay elegido, en una línea. */
  resumen?: ReactNode
}

/** «ninguno aplicado», «1 aplicado», «3 aplicados». */
function resumenDeAplicados(n: number): string {
  if (n <= 0) return 'ninguno aplicado'
  return n === 1 ? '1 aplicado' : `${n} aplicados`
}

function BotonLimpiar({ onReset }: { onReset: () => void }) {
  return (
    <button
      type="button"
      onClick={onReset}
      className="inline-flex items-center"
      style={{
        gap: 4,
        minHeight: 32,
        padding: '6px 12px',
        borderRadius: 9999,
        fontSize: 12,
        fontWeight: 600,
        color: 'var(--mabel-700)',
        background: 'var(--mabel-50)',
        border: '1px solid var(--mabel-200)',
        cursor: 'pointer',
        flexShrink: 0,
        transition:
          'background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out)',
      }}
      onMouseEnter={(e) => {
        ;(e.currentTarget as HTMLElement).style.background = 'var(--mabel-100)'
      }}
      onMouseLeave={(e) => {
        ;(e.currentTarget as HTMLElement).style.background = 'var(--mabel-50)'
      }}
    >
      <X size={12} aria-hidden="true" />
      <span>Quitar los filtros y ver todo</span>
    </button>
  )
}

export default function FilterBar({
  children,
  onReset,
  aplicados = 0,
  extra,
  nombre = 'Filtros',
  titulo = 'Filtros',
  resumen: resumenPropio,
}: FilterBarProps) {
  const estrecho = useMediaQuery('(max-width: 767px)')
  const [abierta, setAbierta] = useState(false)
  const idCampos = useId()
  const resumen = resumenPropio ?? resumenDeAplicados(aplicados)
  const limpiar = onReset && aplicados > 0 ? <BotonLimpiar onReset={onReset} /> : null

  const campos = (
    <div className="flex flex-wrap items-end" style={{ gap: 12 }}>
      <div className="flex flex-wrap items-end flex-1 min-w-0" style={{ gap: 12 }}>
        {children}
      </div>
      {!estrecho && limpiar}
    </div>
  )

  return (
    <section
      aria-label={nombre}
      style={{
        background: 'var(--white)',
        border: '1px solid var(--ink-200)',
        borderRadius: 'var(--r-lg)',
        padding: estrecho ? '10px 12px' : '14px 16px',
        marginBottom: 16,
        fontFamily: 'var(--font-sans)',
        minWidth: 0,
      }}
    >
      {estrecho ? (
        <>
          <div className="flex flex-wrap items-center" style={{ gap: 8 }}>
            <button
              type="button"
              className="filtros-plegables__boton"
              aria-expanded={abierta}
              aria-controls={idCampos}
              onClick={() => setAbierta((v) => !v)}
            >
              <SlidersHorizontal size={16} aria-hidden="true" />
              <span>
                {titulo}{' '}
                <span style={{ color: 'var(--ink-500)', fontWeight: 500 }}>· {resumen}</span>
              </span>
            </button>
            {limpiar}
          </div>
          <div id={idCampos} hidden={!abierta} style={{ marginTop: abierta ? 12 : 0 }}>
            {abierta && (
              <>
                {campos}
                {extra && <div style={{ marginTop: 12 }}>{extra}</div>}
              </>
            )}
          </div>
        </>
      ) : (
        <>
          <p
            style={{
              fontSize: 'var(--text-xs)',
              fontWeight: 700,
              color: 'var(--ink-500)',
              textTransform: 'uppercase',
              letterSpacing: '0.14em',
              margin: 0,
              marginBottom: 10,
            }}
          >
            {titulo}
            {(resumenPropio != null || aplicados > 0) && (
              <span style={{ textTransform: 'none', letterSpacing: 'normal', fontWeight: 600 }}>
                {' '}
                · {resumen}
              </span>
            )}
          </p>
          {campos}
          {extra && <div style={{ marginTop: 12 }}>{extra}</div>}
        </>
      )}
    </section>
  )
}
