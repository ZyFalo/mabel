export default function StatusBadge({ disabled }: { disabled: boolean }) {
  if (disabled) {
    return (
      <span
        className="inline-flex items-center"
        style={{
          gap: 6,
          fontSize: 'var(--text-xs)',
          color: 'var(--ink-500)',
          whiteSpace: 'nowrap',
        }}
      >
        <span
          aria-hidden
          style={{
            width: 7,
            height: 7,
            borderRadius: '50%',
            background: 'var(--ink-300)',
            display: 'inline-block',
          }}
        />
        Deshabilitada
      </span>
    )
  }
  return (
    <span
      className="inline-flex items-center"
      style={{
        gap: 6,
        fontSize: 'var(--text-xs)',
        color: 'var(--success-700)',
        fontWeight: 600,
        whiteSpace: 'nowrap',
      }}
    >
      <span
        aria-hidden
        style={{
          width: 7,
          height: 7,
          borderRadius: '50%',
          background: 'var(--success-600)',
          display: 'inline-block',
        }}
      />
      Activa
    </span>
  )
}
