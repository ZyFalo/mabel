interface AvatarProps {
  initials: string
  size?: number
  bg?: string
  color?: string
}

export default function Avatar({
  initials,
  size = 28,
  bg = 'var(--mabel-600)',
  color = '#fff',
}: AvatarProps) {
  return (
    <div
      aria-hidden
      style={{
        width: size,
        height: size,
        borderRadius: '50%',
        background: bg,
        color,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontWeight: 700,
        fontSize: size * 0.42,
        flexShrink: 0,
        fontFamily: 'var(--font-sans)',
        letterSpacing: '-0.01em',
      }}
    >
      {initials}
    </div>
  )
}
