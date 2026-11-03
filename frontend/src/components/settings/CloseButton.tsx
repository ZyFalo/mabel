import { useState } from 'react'
import { X } from 'lucide-react'

export default function CloseButton({ onClose }: { onClose: () => void }) {
  const [hover, setHover] = useState(false)
  return (
    <button
      type="button"
      onClick={onClose}
      title="Cerrar"
      aria-label="Cerrar ajustes"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        width: 32,
        height: 32,
        borderRadius: 8,
        background: hover ? 'var(--ink-100)' : 'transparent',
        border: 'none',
        cursor: 'pointer',
        color: 'var(--ink-500)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        transition: 'background var(--dur-fast) var(--ease-out)',
      }}
    >
      <X size={18} />
    </button>
  )
}
