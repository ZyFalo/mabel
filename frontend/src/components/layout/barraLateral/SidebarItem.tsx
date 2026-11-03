import { Search } from 'lucide-react'
import { COLLAPSE_DURATION } from './constantes'
import Label from './Label'

interface SidebarItemProps {
  icon: typeof Search
  label: string
  open: boolean
  active?: boolean
  onClick?: () => void
}

export default function SidebarItem({
  icon: Icon,
  label,
  open,
  active,
  onClick,
}: SidebarItemProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={open ? undefined : label}
      style={{
        width: '100%',
        display: 'flex',
        alignItems: 'center',
        gap: open ? 10 : 0,
        padding: open ? '9px 10px' : '9px 0',
        justifyContent: open ? 'flex-start' : 'center',
        background: active ? 'var(--mabel-50)' : 'transparent',
        color: active ? 'var(--mabel-700)' : 'var(--ink-700)',
        border: 'none',
        borderRadius: 10,
        cursor: 'pointer',
        fontSize: 13.5,
        fontWeight: active ? 600 : 500,
        fontFamily: 'var(--font-sans)',
        transition: `background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out), padding ${COLLAPSE_DURATION}ms var(--ease-out), gap ${COLLAPSE_DURATION}ms var(--ease-out)`,
        textAlign: 'left',
      }}
      onMouseEnter={(e) => {
        if (!active) e.currentTarget.style.background = 'var(--ink-100)'
      }}
      onMouseLeave={(e) => {
        if (!active) e.currentTarget.style.background = 'transparent'
      }}
    >
      <Icon size={17} style={{ flexShrink: 0 }} />
      <Label open={open}>{label}</Label>
    </button>
  )
}
