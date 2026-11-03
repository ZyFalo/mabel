import { ChevronUp } from 'lucide-react'
import UserMenu from '../UserMenu'
import { COLLAPSE_DURATION } from './constantes'
import Avatar from './Avatar'
import Label from './Label'
import type { ComponentProps, Dispatch, RefObject, SetStateAction } from 'react'

/**
 * El pie de la barra lateral: la píldora del perfil, que abre el menú de la
 * cuenta. En la barra plegada se queda en el avatar.
 */
export default function PieDeLaBarra({
  isOpen,
  userMenuOpen,
  setUserMenuOpen,
  profileButtonRef,
  displayName,
  email,
  initials,
  onOpenSettings,
}: {
  isOpen: boolean
  userMenuOpen: boolean
  setUserMenuOpen: Dispatch<SetStateAction<boolean>>
  profileButtonRef: RefObject<HTMLButtonElement | null>
  displayName: string
  email: string
  initials: string
  onOpenSettings: ComponentProps<typeof UserMenu>['onOpenSettings']
}) {
  return (
    <div
      style={{
        padding: isOpen ? '10px 12px 12px' : '10px 10px 12px',
        borderTop: '1px solid var(--ink-200)',
        position: 'relative',
        transition: `padding ${COLLAPSE_DURATION}ms var(--ease-out)`,
      }}
    >
      <button
        ref={profileButtonRef}
        type="button"
        onClick={() => setUserMenuOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={userMenuOpen}
        aria-label="Abrir menú de cuenta"
        title={isOpen ? undefined : displayName}
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: isOpen ? 'flex-start' : 'center',
          gap: isOpen ? 10 : 0,
          padding: isOpen ? '8px 10px' : '8px 0',
          background: userMenuOpen ? 'var(--ink-100)' : 'transparent',
          border: 'none',
          borderRadius: 10,
          cursor: 'pointer',
          fontFamily: 'var(--font-sans)',
          textAlign: 'left',
          transition: `background var(--dur-fast) var(--ease-out), padding ${COLLAPSE_DURATION}ms var(--ease-out), gap ${COLLAPSE_DURATION}ms var(--ease-out)`,
        }}
        onMouseEnter={(e) => {
          if (!userMenuOpen) e.currentTarget.style.background = 'var(--ink-100)'
        }}
        onMouseLeave={(e) => {
          if (!userMenuOpen) e.currentTarget.style.background = 'transparent'
        }}
      >
        <Avatar initials={initials} size={32} />
        <Label open={isOpen}>
          <span style={{ flex: 1, minWidth: 0, lineHeight: 1.2, display: 'block' }}>
            <span
              style={{
                display: 'block',
                fontSize: 12.5,
                fontWeight: 600,
                color: 'var(--ink-900)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {displayName}
            </span>
            <span
              style={{
                display: 'block',
                fontSize: 11,
                color: 'var(--ink-500)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {email}
            </span>
          </span>
        </Label>
        {isOpen && <ChevronUp size={14} style={{ color: 'var(--ink-400)', flexShrink: 0 }} />}
      </button>
      <UserMenu
        open={userMenuOpen}
        onClose={() => setUserMenuOpen(false)}
        anchorRef={profileButtonRef}
        onOpenSettings={onOpenSettings}
      />
    </div>
  )
}
