import MabelStatus from './MabelStatus'
import LayeredMabelAvatar, { type AvatarState } from './LayeredMabelAvatar'
import ReactiveRings from './ReactiveRings'
import type { ComponentProps } from 'react'

/**
 * La zona de Mabel del modo voz: su figura con los anillos reactivos, el nombre
 * y el estado. Es una región con nombre propio (el encabezado «Mabel»).
 */
export default function ZonaDeMabel({
  state,
  wordTick,
  thinkingStage,
  mabelState,
}: {
  state: AvatarState
  wordTick: number
  thinkingStage: ComponentProps<typeof LayeredMabelAvatar>['thinkingStage']
  mabelState: ComponentProps<typeof MabelStatus>['state']
}) {
  return (
    <section
      aria-labelledby="nombre-mabel"
      className="voice-area-avatar"
      style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
        zIndex: 1,
        minHeight: 0,
        // `gap` y `padding` van en `.voice-area-avatar` (index.css): en un
        // móvil bajo se aprietan para dejarle a Mabel ese alto.
      }}
    >
      {/* Avatar + marco oscuro + rings reactivos */}
      <div
        style={{
          position: 'relative',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          // Si falta alto, Mabel se encoge en vez de salirse: la cara no
          // pasa bajo la cabecera ni la conversación tapa su nombre y su
          // píldora (validación de `flujo-del-estudiante`, I1). El marco
          // se ajusta con `max-height: 100%` (`.voice-avatar-frame`).
          flex: '0 1 auto',
          minHeight: 0,
        }}
      >
        <ReactiveRings state={state} />
        {/* Mabel va sobre el papel, sin caja. Antes vivía dentro de un
              marco con un gradiente casi negro (#1f1c1b→#1a1716) que la
              dejaba pegada ENCIMA de la página en lugar de dentro de ella,
              y era la única superficie oscura de toda la app. Ahora la
              separa del fondo un halo cálido, como en Home. */}
        <div className="voice-avatar-frame">
          <div className="voice-avatar-halo" aria-hidden />
          <div className="voice-avatar-figure mabel-depth">
            <LayeredMabelAvatar
              state={state}
              wordTick={wordTick}
              followPointer
              thinkingStage={thinkingStage}
            />
          </div>
        </div>
      </div>

      {/* Nombre + chip de estado */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 8,
          flexShrink: 0,
        }}
      >
        {/* «Mabel» era un div que hacía de encabezado; ahora lo es.
                `<h2>` porque cuelga del `<h1>` con el nombre de la
                conversación, sin saltar nivel. `margin: 0` delante anula
                el margen propio del navegador: el espaciado lo sigue
                poniendo el `gap` del contenedor, igual que antes. */}
        <h2
          id="nombre-mabel"
          className="font-display"
          style={{
            margin: 0,
            fontSize: 'var(--text-lg)',
            fontWeight: 600,
            color: 'var(--ink-900)',
          }}
        >
          Mabel
        </h2>
        <MabelStatus state={mabelState} />
      </div>
    </section>
  )
}
