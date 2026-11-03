export type ActionTone = 'ghost' | 'brand' | 'danger' | 'danger-outline' | 'success'

interface ToneStyle {
  background: string
  color: string
  border: string
  hoverBackground: string
  hoverShadow?: string
}

const TONES: Record<ActionTone, ToneStyle> = {
  ghost: {
    background: 'transparent',
    color: 'var(--ink-600)',
    border: '1px solid transparent',
    hoverBackground: 'var(--ink-100)',
  },
  brand: {
    background: 'var(--mabel-600)',
    color: '#fff',
    border: '1px solid var(--mabel-600)',
    hoverBackground: 'var(--mabel-700)',
    hoverShadow: 'var(--shadow-brand)',
  },
  danger: {
    background: 'var(--danger-600)',
    color: '#fff',
    border: '1px solid var(--danger-600)',
    hoverBackground: 'var(--danger-700)',
    hoverShadow: 'var(--ring-danger)',
  },
  'danger-outline': {
    background: 'transparent',
    color: 'var(--danger-700)',
    border: '1px solid var(--danger-200)',
    hoverBackground: 'var(--danger-50)',
  },
  success: {
    // 700 y no 600: el blanco sobre el 600 se quedaba en 3,76:1.
    background: 'var(--success-700)',
    color: '#fff',
    border: '1px solid var(--success-700)',
    // El reposo ya es el 700; al pasar el ratón se oscurece un poco más.
    hoverBackground: 'color-mix(in srgb, var(--success-700) 85%, black)',
    hoverShadow: '0 0 0 4px rgba(5, 150, 105, 0.18)',
  },
}

export default function ActionButton({
  tone,
  onClick,
  disabled = false,
  children,
}: {
  tone: ActionTone
  onClick: () => void
  disabled?: boolean
  children: React.ReactNode
}) {
  const palette = TONES[tone]
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      style={{
        padding: '8px 14px',
        borderRadius: 8,
        border: palette.border,
        background: palette.background,
        color: palette.color,
        fontSize: 'var(--text-sm)',
        fontWeight: 600,
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.5 : 1,
        transition:
          'background var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out)',
      }}
      onMouseEnter={(e) => {
        if (disabled) return
        ;(e.currentTarget as HTMLElement).style.background = palette.hoverBackground
        if (palette.hoverShadow) {
          ;(e.currentTarget as HTMLElement).style.boxShadow = palette.hoverShadow
        }
      }}
      onMouseLeave={(e) => {
        ;(e.currentTarget as HTMLElement).style.background = palette.background
        ;(e.currentTarget as HTMLElement).style.boxShadow = 'none'
      }}
    >
      {children}
    </button>
  )
}
