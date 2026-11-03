import { Ear, EarOff, Mic, MicOff, Volume2, VolumeX, X } from 'lucide-react'
import { type AvatarState } from './LayeredMabelAvatar'
import ControlButton from './ControlButton'

/**
 * La barra de controles del modo voz: los dos interruptores de la conversación,
 * el micrófono (la acción principal) y la salida. El estado y los manejadores
 * son de `Voice`.
 */
export default function ZonaDeControles({
  isMuted,
  toggleMute,
  bargeInEnabled,
  toggleBargeIn,
  isListening,
  isProcessing,
  comprobandoSaludo,
  state,
  handleMicToggle,
  handleExit,
}: {
  isMuted: boolean
  toggleMute: () => void
  bargeInEnabled: boolean
  toggleBargeIn: () => void
  isListening: boolean
  isProcessing: boolean
  comprobandoSaludo: boolean
  state: AvatarState
  handleMicToggle: () => void
  handleExit: () => void
}) {
  return (
    <div
      className="voice-area-controls"
      style={{
        position: 'relative',
        zIndex: 3,
        padding: '0 24px 20px',
        display: 'flex',
        justifyContent: 'center',
        flexShrink: 0,
      }}
    >
      <div
        className="voice-controls"
        style={{
          display: 'flex',
          alignItems: 'center',
          borderRadius: 999,
          background: 'var(--white)',
          border: '1px solid var(--ink-200)',
          boxShadow: 'var(--shadow-lg)',
          backdropFilter: 'blur(12px)',
        }}
      >
        {/* GRUPO 1 — los dos interruptores de la conversación.
                Van juntos y algo más apretados entre sí que con el resto:
                son la misma clase de cosa, y agruparlos deja claro que
                ninguno de los dos es la acción principal.

                Sus etiquetas describen CÓMO ESTÁ, nunca qué pasará al
                pulsar. Antes convivían las dos convenciones en la misma
                barra —«Silenciar voz» decía la acción y «Habla cuando
                quieras» decía el estado—, y por eso «Habla al tocar»
                resultaba ambiguo: no se sabía si era lo que hace o lo que
                es. El botón del chat ya usaba el criterio de estado
                («Voz activa»), así que ahora coinciden. */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--vc-gap-in, 6px)' }}>
          <ControlButton
            icon={isMuted ? <VolumeX size={18} /> : <Volume2 size={18} />}
            label={isMuted ? 'Voz silenciada' : 'Voz activa'}
            onClick={toggleMute}
            active={isMuted}
          />

          {/* El estudiante debe poder ver y decidir si se le escucha
                mientras Mabel habla. La etiqueta habla de lo que él puede
                hacer, no de lo que le hace a Mabel: «cortarla» describía
                una acción brusca contra ella, el tono contrario al de un
                espacio de acompañamiento. Y «no te escucha» sonaba a
                desatención cuando solo significa tocar el micrófono. */}
          <ControlButton
            icon={bargeInEnabled ? <Ear size={18} /> : <EarOff size={18} />}
            label={bargeInEnabled ? 'Escucha continua' : 'Escucha al tocar'}
            onClick={toggleBargeIn}
            active={!bargeInEnabled}
          />
        </div>

        {/* GRUPO 2 — la acción. Es a lo que se viene a esta pantalla. */}
        <ControlButton
          icon={isListening ? <MicOff size={22} /> : <Mic size={22} />}
          label={isListening ? 'Enviar' : isProcessing ? 'Procesando…' : 'Hablar'}
          primary
          size="lg"
          recording={isListening}
          disabled={
            isProcessing || comprobandoSaludo || state === 'thinking' || state === 'speaking'
          }
          onClick={handleMicToggle}
        />

        {/* GRUPO 3 — la salida, apartada tras una línea. Terminar no
                es un control de la conversación: es dejarla. */}
        <div
          style={{
            width: 1,
            alignSelf: 'stretch',
            background: 'var(--ink-200)',
            margin: '4px 0',
          }}
        />

        <ControlButton icon={<X size={18} />} label="Terminar" danger onClick={handleExit} />
      </div>
    </div>
  )
}
