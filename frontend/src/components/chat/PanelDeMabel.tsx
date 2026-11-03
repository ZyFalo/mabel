import MabelStatus from '../voice/MabelStatus'
import LayeredMabelAvatar, { type AvatarState } from '../voice/LayeredMabelAvatar'
import ReactiveRings from '../voice/ReactiveRings'
import type { ComponentProps } from 'react'

/**
 * El panel de Mabel del chat: su figura, el nombre y su estado. Solo en
 * escritorio y desmontado en móvil (antes se ocultaba con CSS pero seguía
 * precargando 10 SVG y corriendo temporizadores): quien lo monta decide cuándo.
 */
export default function PanelDeMabel({
  avatarState,
  wordTick,
  thinkingStage,
  mabelState,
}: {
  avatarState: AvatarState
  wordTick: number
  thinkingStage: ComponentProps<typeof LayeredMabelAvatar>['thinkingStage']
  mabelState: ComponentProps<typeof MabelStatus>['state']
}) {
  return (
    <aside className="chat-avatar-aside" aria-label="Mabel">
      <div
        style={{
          position: 'relative',
          width: 210,
          maxWidth: '100%',
        }}
      >
        <ReactiveRings state={avatarState} />
        {/* Envuelve SOLO a la figura: si el filtro cubriera también a
                  ReactiveRings, los anillos arrastrarían su propia sombra. */}
        <div className="mabel-depth mabel-depth--sm">
          <LayeredMabelAvatar
            state={avatarState}
            wordTick={wordTick}
            followPointer
            thinkingStage={thinkingStage}
          />
        </div>
      </div>

      <div
        style={{
          marginTop: 16,
          textAlign: 'center',
        }}
      >
        <strong
          className="font-display"
          style={{
            display: 'block',
            fontSize: 'var(--text-xl)',
            fontWeight: 600,
            color: 'var(--ink-900)',
          }}
        >
          Mabel
        </strong>

        <div style={{ marginTop: 8 }}>
          <MabelStatus state={mabelState} />
        </div>
      </div>
    </aside>
  )
}
