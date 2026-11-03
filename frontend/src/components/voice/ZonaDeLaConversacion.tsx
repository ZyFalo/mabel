import Scrollable from '../ui/Scrollable'
import AvisoSinHistorial from '../chat/AvisoSinHistorial'
import AvisoDeTurno from '../chat/AvisoDeTurno'
import VoiceBubble from './VoiceBubble'
import type { RefObject } from 'react'

/**
 * La conversación del modo voz: los turnos recientes, el aviso de un turno sin
 * respuesta y el de «sin historial». Tiene scroll propio y lo conduce la lectura
 * de Mabel. El estado y los manejadores son de `Voice`.
 */
export default function ZonaDeLaConversacion({
  transcriptRef,
  turnosRef,
  liveBubbles,
  isTwoColumn,
  subtitleFor,
  currentWordIndex,
  turnoFallido,
  isStreaming,
  isProcessing,
  enviarTurno,
  decirOtraCosa,
  sinHistorial,
}: {
  transcriptRef: RefObject<HTMLDivElement | null>
  turnosRef: RefObject<HTMLOListElement | null>
  liveBubbles: { role: string; text: string; id: string }[]
  isTwoColumn: boolean
  subtitleFor: string | null
  currentWordIndex: number
  turnoFallido: { contenido: string; aviso: string } | null
  isStreaming: boolean
  isProcessing: boolean
  enviarTurno: (contenido: string, avisoQueReintenta?: string) => void | Promise<void>
  decirOtraCosa: () => void
  sinHistorial: boolean
}) {
  return (
    <div className="voice-area-transcript">
      <Scrollable
        scrollerRef={transcriptRef}
        wrapperClassName="voice-scroll-wrap"
        className="voice-transcript"
        // La altura la define el envoltorio, que es quien ocupa el
        // hueco del layout; aquí solo se desplaza.
        style={{
          padding: '18px 24px 12px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          overscrollBehavior: 'contain',
        }}
      >
        {/* Los turnos son una secuencia ordenada, igual que el hilo del
              chat: `<ol>` de `<li>`, y no una pila de divs. Un lector de
              pantalla anuncia entonces «lista de N elementos» y deja saltar
              de un turno al siguiente, que es como se relee una
              conversación.

              La lista NO tiene más hijos directos que los turnos: ni ancla
              de desplazamiento ni indicador de escritura —el desplazamiento
              lo conduce `transcriptRef` sobre el contenedor, y el estado de
              Mabel vive arriba, junto al retrato—. Es la comprobación que
              TypeScript no hace: un `<ol>` con hijos que no son `<li>` da
              HTML inválido y compila igual.

              `margin: 0` va DELANTE de `marginTop: 'auto'`: al revés, el
              atajo borraría el `auto` y las burbujas dejarían de pegarse
              abajo. */}
        <ol
          ref={turnosRef}
          tabIndex={-1}
          aria-label="Turnos de la conversación"
          style={{
            outline: 'none',
            width: '100%',
            maxWidth: 560,
            listStyle: 'none',
            margin: 0,
            padding: 0,
            marginTop: 'auto',
            display: 'flex',
            flexDirection: 'column',
            // Ritmo entre turnos: con 6 px las burbujas se amontonaban y
            // no se veía dónde acababa una intervención y empezaba otra.
            gap: 22,
          }}
        >
          {liveBubbles.map((m, i, arr) => (
            <VoiceBubble
              key={m.id}
              role={m.role}
              text={m.text}
              // Atenuar el turno anterior solo tiene sentido cuando se ven
              // dos: con la conversación entera delante, dejar el primero
              // apagado no significa nada.
              fading={!isTwoColumn && i === 0 && arr.length > 1}
              highlightIndex={
                m.role === 'assistant' && (m.id === subtitleFor || m.id === 'streaming')
                  ? currentWordIndex
                  : -1
              }
            />
          ))}
        </ol>
        {/* El turno que se quedó sin respuesta (P01), debajo de lo que se
                dijo. Fuera de la lista: no es un turno de la conversación. */}
        {turnoFallido && !isStreaming && (
          <div style={{ width: '100%', maxWidth: 560, marginTop: 16 }}>
            <AvisoDeTurno
              aviso={turnoFallido.aviso}
              onReintentar={() => {
                turnosRef.current?.focus({ preventScroll: true })
                void enviarTurno(turnoFallido.contenido, turnoFallido.aviso)
              }}
              onOtraCosa={decirOtraCosa}
              textoOtraCosa="Decir otra cosa"
              ocupado={isProcessing}
            />
          </div>
        )}
      </Scrollable>
      {sinHistorial && (
        <div className="voice-aviso">
          <AvisoSinHistorial />
        </div>
      )}
    </div>
  )
}
