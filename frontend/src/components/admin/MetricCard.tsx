import { useId } from 'react'
import InfoHint from './InfoHint'

interface MetricCardProps {
  label: string
  value: string | number
  threshold?: 'green' | 'yellow' | 'red'
  badge?: string
  hint?: string
  /**
   * Una explicación de una o dos frases tras la «i» junto a la etiqueta: qué
   * mide la cifra, cómo se calcula o por qué importa.
   */
  info?: string
  onClick?: () => void
  /**
   * En una pantalla estrecha, una fila (etiqueta a la izquierda, cifra a la
   * derecha) en vez de una tarjeta alta. La usa `FranjaDeCifras`.
   */
  compacta?: boolean
}

const THRESHOLD_DOT: Record<NonNullable<MetricCardProps['threshold']>, string> = {
  green: 'var(--success-600)',
  yellow: 'var(--warn-600)',
  red: 'var(--danger-600)',
}

const THRESHOLD_VALUE_COLOR: Record<NonNullable<MetricCardProps['threshold']>, string> = {
  green: 'var(--ink-900)',
  yellow: 'var(--ink-900)',
  red: 'var(--danger-700)',
}

export default function MetricCard({
  label,
  value,
  threshold,
  badge,
  hint,
  info,
  onClick,
  compacta = false,
}: MetricCardProps) {
  const dotColor = threshold ? THRESHOLD_DOT[threshold] : null
  const valueColor = threshold ? THRESHOLD_VALUE_COLOR[threshold] : 'var(--ink-900)'
  const idValor = useId()
  const idPista = useId()

  const clases = ['text-left', 'w-full', 'fade-in']
  if (onClick) clases.push('tarjeta-metrica')
  if (compacta) clases.push('tarjeta-metrica-compacta')

  // Con `onClick` la tarjeta NO es un `<button>`: lo es solo su título, y su
  // capa `::after` cubre la tarjeta entera. Así la ayuda (`InfoHint`, que
  // también es un control) deja de vivir dentro de otro control. El porqué
  // completo está en `.tarjeta-metrica`, en index.css.
  return (
    <div
      className={clases.join(' ')}
      style={{
        background: 'var(--white)',
        border: '1px solid var(--ink-200)',
        borderRadius: 'var(--r-lg)',
        padding: 16,
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        minWidth: 0,
        cursor: onClick ? 'pointer' : 'default',
        transition:
          'border-color var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out), transform var(--dur-fast) var(--ease-out)',
        fontFamily: 'var(--font-sans)',
      }}
      onMouseEnter={
        onClick
          ? (e) => {
              ;(e.currentTarget as HTMLElement).style.borderColor = 'var(--mabel-300)'
              ;(e.currentTarget as HTMLElement).style.boxShadow = 'var(--shadow-brand)'
            }
          : undefined
      }
      onMouseLeave={
        onClick
          ? (e) => {
              ;(e.currentTarget as HTMLElement).style.borderColor = 'var(--ink-200)'
              ;(e.currentTarget as HTMLElement).style.boxShadow = 'none'
            }
          : undefined
      }
    >
      {/* `flex-wrap` (DEF-09): con la tarjeta estrecha, la insignia baja a su
          propia línea. Antes se quedaba en la misma y tapaba la etiqueta
          —1 314 px² de «USUARIOS REGISTRADOS» a 390 px— y a 768 pisaba la «i». */}
      <div className="tarjeta-metrica__cabecera flex flex-wrap items-start" style={{ gap: 6 }}>
        <div className="flex items-center" style={{ gap: 6, minWidth: 0, flex: '1 1 auto' }}>
          <p
            style={{
              fontSize: 10,
              fontWeight: 700,
              color: 'var(--ink-500)',
              textTransform: 'uppercase',
              letterSpacing: '0.14em',
              margin: 0,
              lineHeight: 1.4,
              overflowWrap: 'anywhere',
            }}
          >
            {/* Sin `truncate`: un título recortado no informa de nada; que
                ocupe dos líneas sí. */}
            {onClick ? (
              <button
                type="button"
                onClick={onClick}
                className="tarjeta-metrica__accion"
                // El nombre del botón es el título; la cifra y la explicación
                // llegan como descripción, que es lo que se oye a continuación.
                aria-describedby={hint ? `${idValor} ${idPista}` : idValor}
              >
                {label}
              </button>
            ) : (
              label
            )}
          </p>
          {info && <InfoHint text={info} />}
        </div>
        {badge && (
          <span
            style={{
              padding: '2px 8px',
              background: 'var(--success-50)',
              color: 'var(--success-700)',
              border: '1px solid var(--success-200)',
              borderRadius: 9999,
              fontSize: 10,
              fontWeight: 600,
              letterSpacing: '0.02em',
              whiteSpace: 'nowrap',
            }}
          >
            {badge}
          </span>
        )}
      </div>

      <div className="tarjeta-metrica__cifra flex items-baseline" style={{ gap: 8 }}>
        {dotColor && (
          <span
            aria-hidden
            style={{
              width: 8,
              height: 8,
              borderRadius: '50%',
              background: dotColor,
              display: 'inline-block',
              alignSelf: 'center',
              flexShrink: 0,
            }}
          />
        )}
        <span
          id={idValor}
          className="tarjeta-metrica__valor"
          style={{
            fontSize: 28,
            lineHeight: 1.05,
            fontWeight: 700,
            color: valueColor,
            fontFeatureSettings: '"tnum"',
            fontVariantNumeric: 'tabular-nums',
            letterSpacing: '-0.02em',
          }}
        >
          {value}
        </span>
      </div>

      {hint && (
        <p
          id={idPista}
          className="tarjeta-metrica__pista"
          style={{
            fontSize: 'var(--text-xs)',
            color: 'var(--ink-500)',
            margin: 0,
            lineHeight: 1.45,
          }}
        >
          {hint}
        </p>
      )}
    </div>
  )
}
