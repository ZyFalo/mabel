import Interruptor from './Interruptor'
interface ToggleProps {
  checked: boolean
  onChange: (next: boolean) => void
  label: string
  hint?: string
  disabled?: boolean
}

/**
 * Toggle (Settings overlay variant) — labeled row with switch on the right.
 *
 * Differs from the base ui/Toggle by:
 *  - Including label + hint inline (left), switch (right)
 *  - 40x22 pill with 18x18 animated thumb (ink-200 off / mabel-600 on)
 *  - Bottom border ink-100 between rows
 *  - Supports `disabled` para a11y: el boton sale del tab order y no
 *    responde a Space/Enter cuando esta gated por un master toggle.
 *
 * Used only inside Settings sections.
 */
export default function Toggle({
  checked,
  onChange,
  label,
  hint,
  disabled = false,
}: ToggleProps) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        padding: '16px 0',
        borderBottom: '1px solid var(--ink-100)',
        opacity: disabled ? 0.55 : 1,
      }}
    >
      <div style={{ flex: 1, paddingRight: 16 }}>
        <div
          style={{
            fontSize: 14,
            fontWeight: 600,
            color: 'var(--ink-900)',
          }}
        >
          {label}
        </div>
        {hint ? (
          <div
            style={{
              fontSize: 12.5,
              color: 'var(--ink-500)',
              marginTop: 3,
              lineHeight: 1.45,
            }}
          >
            {hint}
          </div>
        ) : null}
      </div>
      <Interruptor checked={checked} onChange={onChange} etiqueta={label} disabled={disabled} />
    </div>
  )
}
