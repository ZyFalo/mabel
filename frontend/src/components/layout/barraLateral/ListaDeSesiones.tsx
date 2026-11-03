import { SkeletonText } from '../../ui/Skeleton'
import Scrollable from '../../ui/Scrollable'
import { COLLAPSE_DURATION } from './constantes'
import { SessionItem, groupByDate } from './ayudas'
import SessionRow, { type SessionRowProps } from './SessionRow'

/**
 * La lista de conversaciones de la barra lateral, agrupadas por fecha: el aviso
 * de historial desactivado, el esqueleto, el vacío y las filas. Se pliega con la
 * barra. El estado y los manejadores son de `StudentSidebarV3`.
 */
export default function ListaDeSesiones({
  isOpen,
  historyEnabled,
  handleSettings,
  isLoadingSessions,
  sessions,
  groups,
  activeId,
  handleSessionClick,
  handleHideSession,
  handleRequestDelete,
  handleRequestRename,
  pendingRename,
  handleRename,
}: {
  isOpen: boolean
  historyEnabled: boolean
  handleSettings: () => void
  isLoadingSessions: boolean
  sessions: readonly unknown[]
  groups: ReturnType<typeof groupByDate>
  activeId: string | undefined
  handleSessionClick: (s: SessionItem) => void
  handleHideSession: SessionRowProps['onHide']
  handleRequestDelete: SessionRowProps['onRequestDelete']
  handleRequestRename: SessionRowProps['onRequestRename']
  pendingRename: string | null
  handleRename: SessionRowProps['onRename']
}) {
  return (
    <Scrollable
      hideIndicator={!isOpen}
      wrapperStyle={{
        flex: 1,
        opacity: isOpen ? 1 : 0,
        pointerEvents: isOpen ? 'auto' : 'none',
        transition: `opacity ${COLLAPSE_DURATION * 0.6}ms var(--ease-out)`,
      }}
      style={{
        overflowY: isOpen ? 'auto' : 'hidden',
        overflowX: 'hidden',
        padding: isOpen ? '0 12px 8px' : '0',
        // El padding vive aquí, así que su transición también: dejarla
        // en el envoltorio no animaba nada y el contenido saltaba.
        transition: `padding ${COLLAPSE_DURATION}ms var(--ease-out)`,
      }}
    >
      {!historyEnabled ? (
        <div
          style={{
            padding: '18px 10px',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            alignItems: 'flex-start',
          }}
        >
          <p
            style={{
              fontSize: 12.5,
              fontWeight: 600,
              color: 'var(--ink-900)',
              lineHeight: 1.3,
            }}
          >
            Historial desactivado
          </p>
          <p style={{ fontSize: 11.5, color: 'var(--ink-500)', lineHeight: 1.4 }}>
            Tus conversaciones no se guardan.
          </p>
          <button
            type="button"
            onClick={handleSettings}
            style={{
              fontSize: 11.5,
              fontWeight: 600,
              color: 'var(--mabel-700)',
              background: 'transparent',
              border: 'none',
              padding: 0,
              marginTop: 2,
              cursor: 'pointer',
            }}
          >
            Activar en preferencias
          </button>
        </div>
      ) : isLoadingSessions && sessions.length === 0 ? (
        <div style={{ padding: '8px 4px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <SkeletonText />
          <SkeletonText />
        </div>
      ) : groups.length === 0 ? (
        <p
          style={{
            fontSize: 12,
            color: 'var(--ink-500)',
            padding: '12px 10px',
          }}
        >
          Aún no tienes conversaciones.
        </p>
      ) : (
        groups.map((group) => (
          <div key={group.label} style={{ marginBottom: 10 }}>
            <div
              style={{
                fontSize: 10.5,
                fontWeight: 600,
                color: 'var(--ink-500)',
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
                padding: '10px 10px 6px',
              }}
            >
              {group.label}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              {group.items.map((s) => (
                <SessionRow
                  key={s.id}
                  session={s}
                  active={activeId === s.id}
                  onClick={() => handleSessionClick(s)}
                  onHide={handleHideSession}
                  onRequestDelete={handleRequestDelete}
                  onRequestRename={handleRequestRename}
                  renombrando={pendingRename === s.id}
                  onRename={handleRename}
                />
              ))}
            </div>
          </div>
        ))
      )}
    </Scrollable>
  )
}
