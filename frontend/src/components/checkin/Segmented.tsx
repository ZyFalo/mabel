import { type CSSProperties } from 'react'

/**
 * Segmented selector de 4 puntos (también funciona para sleep quality).
 * Click sobre la opción seleccionada → la deselecciona.
 */
export default function Segmented<T extends { value: string | number; label: string }>({
  options,
  value,
  onToggle,
  ariaLabel,
}: {
  options: T[]
  value: T | null
  onToggle: (opt: T) => void
  ariaLabel: string
}) {
  return (
    // Las columnas, en `.checkin-segmentos`: una por opción, y dos filas de
    // dos en una pregunta estrecha, donde «Muy acompañada/o» se salía de la
    // pantalla (decisión 51). `--opciones` lleva cuántas son.
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className="checkin-segmentos"
      style={{ '--opciones': options.length } as CSSProperties}
    >
      {options.map((opt) => {
        const selected = value?.value === opt.value
        const style: CSSProperties = {
          padding: '10px 6px',
          borderRadius: 10,
          border: `1.5px solid ${selected ? 'var(--mabel-600)' : 'var(--ink-200)'}`,
          background: selected ? 'var(--mabel-50, #FDF2F2)' : '#fff',
          color: selected ? 'var(--mabel-700)' : 'var(--ink-600)',
          fontSize: 12.5,
          fontWeight: selected ? 600 : 500,
          cursor: 'pointer',
          transition: 'all 0.15s ease',
          fontFamily: 'var(--font-sans)',
          textAlign: 'center',
          lineHeight: 1.25,
        }
        return (
          <button
            key={String(opt.value)}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onToggle(opt)}
            style={style}
            onMouseEnter={(e) => {
              if (!selected) e.currentTarget.style.borderColor = 'var(--mabel-600)'
            }}
            onMouseLeave={(e) => {
              if (!selected) e.currentTarget.style.borderColor = 'var(--ink-200)'
            }}
          >
            {opt.label}
          </button>
        )
      })}
    </div>
  )
}
