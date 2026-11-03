import { COLLAPSE_DURATION } from './constantes'

/**
 * Inline-grid label wrapper that animates its width between 0 and auto via
 * `grid-template-columns`. Keeps surrounding icons stable while collapsing.
 */
interface LabelProps {
  open: boolean
  children: React.ReactNode
  /** Optional fixed delay for staggered fades. */
  delay?: number
}

export default function Label({ open, children, delay = 0 }: LabelProps) {
  return (
    <span
      aria-hidden={!open}
      style={{
        display: 'grid',
        gridTemplateColumns: open ? '1fr' : '0fr',
        opacity: open ? 1 : 0,
        // When closed: flex 0 0 0 so the label takes no horizontal space,
        // letting `justify-content: center` on the parent actually center
        // the icon. When open: flex 1 1 auto so the label fills the row.
        flex: open ? '1 1 auto' : '0 0 0',
        transition: `grid-template-columns ${COLLAPSE_DURATION}ms var(--ease-out) ${delay}ms, opacity ${COLLAPSE_DURATION * 0.7}ms var(--ease-out) ${delay}ms, flex-basis ${COLLAPSE_DURATION}ms var(--ease-out) ${delay}ms`,
        overflow: 'hidden',
        minWidth: 0,
      }}
    >
      <span
        style={{
          minWidth: 0,
          overflow: 'hidden',
          whiteSpace: 'nowrap',
          textOverflow: 'ellipsis',
        }}
      >
        {children}
      </span>
    </span>
  )
}
