interface ControlButtonProps {
  icon: React.ReactNode
  label: string
  onClick?: () => void
  active?: boolean
  danger?: boolean
  primary?: boolean
  size?: 'md' | 'lg'
  recording?: boolean
  disabled?: boolean
}

export default function ControlButton({
  icon,
  label,
  onClick,
  active,
  danger,
  primary,
  size = 'md',
  recording,
  disabled,
}: ControlButtonProps) {
  // Las medidas las pone `.voice-controls` en `index.css`, que las
  // encoge por debajo de 380 px. Aquí solo se elige cuál de las dos.
  const lado = size === 'lg' ? 'var(--vc-btn-lg, 60px)' : 'var(--vc-btn, 44px)'
  // Un interruptor encendido se marca con rojo SUAVE, no con un sólido
  // casi negro.
  //
  // `--ink-800` era el segundo tratamiento más fuerte de la barra después
  // del rojo de «Hablar», y lo llevaba un control secundario: dos bloques
  // oscuros competían por la atención con la única acción que importa.
  // El rojo claro dice «esto está activo» sin gritar, y usa el acento de
  // la marca donde el sistema lo reserva: lo que el estudiante decide.
  const bg = primary
    ? recording
      ? 'var(--danger-600)'
      : 'var(--mabel-600)'
    : danger
      ? 'var(--white)'
      : active
        ? 'var(--mabel-50)'
        : 'rgba(255,255,255,0.9)'
  const color = primary
    ? 'var(--white)'
    : danger
      ? 'var(--danger-600)'
      : active
        ? 'var(--mabel-700)'
        : 'var(--ink-800)'
  const border = danger
    ? '1px solid var(--danger-200)'
    : primary
      ? 'none'
      : active
        ? '1px solid var(--mabel-200)'
        : '1px solid var(--ink-200)'

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 6,
      }}
    >
      <button
        onClick={onClick}
        disabled={disabled}
        title={label}
        aria-label={label}
        style={{
          width: lado,
          height: lado,
          borderRadius: 999,
          background: bg,
          color,
          border,
          cursor: disabled ? 'not-allowed' : 'pointer',
          opacity: disabled ? 0.55 : 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxShadow: primary ? 'var(--shadow-brand)' : 'var(--shadow-sm)',
          transition: 'all var(--dur-fast) var(--ease-out)',
          animation: recording && primary ? 'halo-breathe 1.4s ease-in-out infinite' : 'none',
        }}
      >
        {icon}
      </button>
      <span
        style={{
          fontSize: 11,
          color: 'var(--ink-600)',
          fontWeight: 600,
          // Sin esto, al estrecharse la columna las etiquetas se partían en
          // dos líneas («Silenciar / voz») y descuadraban la fila entera.
          whiteSpace: 'nowrap',
        }}
      >
        {label}
      </span>
    </div>
  )
}
