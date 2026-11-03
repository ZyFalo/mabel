export default function Row({
  label,
  value,
  mono = false,
}: {
  label: string
  value: React.ReactNode
  mono?: boolean
}) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'baseline',
        justifyContent: 'space-between',
        gap: 12,
        padding: '8px 12px',
        borderBottom: '1px solid var(--ink-100)',
        fontSize: 'var(--text-sm)',
      }}
      className="last:border-b-0"
    >
      <span style={{ color: 'var(--ink-500)', flexShrink: 0 }}>{label}</span>
      <span
        style={{
          color: 'var(--ink-900)',
          fontWeight: 500,
          textAlign: 'right',
          fontFamily: mono ? 'var(--font-mono, monospace)' : 'inherit',
          fontSize: mono ? 'var(--text-xs)' : 'var(--text-sm)',
          wordBreak: 'break-word',
        }}
      >
        {value}
      </span>
    </div>
  )
}
