import { Lock } from 'lucide-react'
import Composer from './Composer'
import AvisoSinHistorial from './AvisoSinHistorial'
import type { Dispatch, SetStateAction } from 'react'

/**
 * El pie del chat: el aviso de «sin historial», el cuadro de escribir (o la
 * tarjeta de «esta conversación terminó») y el aviso legal. El estado y los
 * manejadores son de `Chat`.
 */
export default function PieDelChat({
  sinHistorial,
  sessionEnded,
  endedLabel,
  onNuevaConversacion,
  input,
  setInput,
  handleSend,
  isStreaming,
  awaitingFirstResponse,
  comprobandoSaludo,
  isRecording,
  voiceEnabled,
  handleMicToggle,
  isProcessingAudio,
  isMuted,
  cambiarVozDelChat,
  avatarVisible,
  isDesktop,
  setAvatarVisible,
  liveTranscript,
  speechRecognitionSupported,
}: {
  sinHistorial: boolean
  sessionEnded: boolean
  endedLabel: string
  onNuevaConversacion: () => void
  input: string
  setInput: (valor: string) => void
  handleSend: () => void | Promise<void>
  isStreaming: boolean
  awaitingFirstResponse: boolean
  comprobandoSaludo: boolean
  isRecording: boolean
  voiceEnabled: boolean
  handleMicToggle: () => void
  isProcessingAudio: boolean
  isMuted: boolean
  cambiarVozDelChat: () => void | Promise<void>
  avatarVisible: boolean
  isDesktop: boolean
  setAvatarVisible: Dispatch<SetStateAction<boolean>>
  liveTranscript: string
  speechRecognitionSupported: boolean
}) {
  return (
    <div
      style={{
        paddingLeft: 24,
        paddingRight: 24,
        paddingTop: 0,
        paddingBottom: 'calc(20px + var(--safe-bottom))',
        background: 'var(--ink-50)',
        flexShrink: 0,
      }}
    >
      <div style={{ maxWidth: 760, margin: '0 auto' }}>
        {/* Sin historial, al lado de donde se escribe: lo que se diga
                  aquí no se guarda (2.ter del diseño). */}
        {sinHistorial && !sessionEnded && (
          <AvisoSinHistorial style={{ marginBottom: 'var(--space-2)' }} />
        )}
        {sessionEnded ? (
          <div className="chat-ended-card" role="status">
            <span>
              <strong>Esta conversación terminó{endedLabel}.</strong> Puedes releerla o empezar una
              nueva.
            </span>
            <button type="button" className="chat-ended-cta" onClick={onNuevaConversacion}>
              Nueva conversación
            </button>
          </div>
        ) : (
          <Composer
            value={input}
            onChange={setInput}
            onSend={handleSend}
            // Bloqueamos el input tambien durante `awaitingFirstResponse`
            // (greeting post check-in o primera respuesta al
            // pendingMessage) para que el estudiante no encole un
            // mensaje encima del saludo de Mabel — feedback UX
            // 2026-05-23.
            disabled={isStreaming || sessionEnded || awaitingFirstResponse || comprobandoSaludo}
            isRecording={isRecording}
            onMicToggle={voiceEnabled ? handleMicToggle : undefined}
            isProcessingAudio={isProcessingAudio}
            // Mismo interruptor que gobierna la voz en
            // `playLastAssistantTtsIfEnabled`. Cuando estas dos
            // condiciones difieren aparece un botón que promete algo
            // que luego no ocurre: era el caso hasta 2026-09-14, con
            // el botón dibujado por `ttsEnabled || voiceEnabled` y la
            // voz exigiendo `ttsEnabled`.
            ttsEnabled={voiceEnabled}
            isMuted={isMuted}
            onMuteToggle={cambiarVozDelChat}
            avatarVisible={avatarVisible}
            onAvatarToggle={isDesktop ? () => setAvatarVisible((visible) => !visible) : undefined}
            liveTranscript={liveTranscript}
            micUnsupported={!speechRecognitionSupported}
            maxLength={2000}
            showHint
            // Corto a propósito: «Mabel está escribiendo el primer
            // mensaje…» no cabía en el móvil y se leía «…el primer»
            // (DEF-07, 2026-10-17).
            placeholder={
              comprobandoSaludo
                ? 'Un momento…'
                : awaitingFirstResponse
                  ? 'Mabel está escribiendo…'
                  : 'Cuéntame qué necesitas hoy…'
            }
          />
        )}
        <div
          style={{
            textAlign: 'center',
            marginTop: 12,
            fontSize: 'var(--text-sm)',
            color: 'var(--ink-600)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
          }}
        >
          <Lock size={12} />
          <span>
            Mabel es psicoeducativa. No reemplaza atención profesional. Líneas de ayuda disponibles
            vía SOS.
          </span>
        </div>
      </div>
    </div>
  )
}
