import { useEffect, useRef, useState } from 'react'
import {
  Mic,
  Loader2,
  Volume2,
  VolumeX,
  ArrowRight,
  PanelRightClose,
  PanelRightOpen,
} from 'lucide-react'
import './Composer.css'

interface ComposerProps {
  value: string
  onChange: (v: string) => void
  onSend: () => void
  disabled?: boolean
  isRecording?: boolean
  onMicToggle?: () => Promise<void> | void
  isProcessingAudio?: boolean
  ttsEnabled?: boolean
  isMuted?: boolean
  onMuteToggle?: () => void
  placeholder?: string
  maxLength?: number
  showHint?: boolean
  autoFocus?: boolean
  /**
   * When true, render as a single-row layout (textarea + send button only).
   * Intended for the landing/Home where mic, mute and "↵ para enviar" hint
   * aren't shown anyway, so the empty bottom row looked wasted.
   * In compact mode the card auto-grows vertically when the textarea
   * wraps to multiple lines; the send button stays anchored bottom-right.
   */
  compact?: boolean
  avatarVisible?: boolean
  onAvatarToggle?: () => void
  /** Texto interino del dictado mientras el mic escucha (Web Speech API). */
  liveTranscript?: string
  /** El navegador no soporta SpeechRecognition: el mic se muestra deshabilitado con explicación. */
  micUnsupported?: boolean
}

const MAX_TEXTAREA_HEIGHT = 200

/**
 * Composer — Cap 6.3, prototype-styled composer card.
 *
 * Card: white bg, 20px radius, ink-200 border (focused mabel-300 + ring-mabel),
 * shadow-sm, padding 14px 16px 10px.
 *
 * Fila inferior (clases en Composer.css, con flex-wrap y solo-iconos < 640 px):
 *  - IZQUIERDA: píldoras «Hablar» (dictado), «Voz activa/silenciada» y
 *    «Ocultar/Mostrar Mabel» (solo si hay panel del avatar montado).
 *  - DERECHA: pista «↵ para enviar» + botón circular Enviar (mabel-600).
 *
 * Se conserva:
 *  - Convención de grabación: borde rojo #DC2626 pulsante mientras escucha
 *  - Mute solo cuando ttsEnabled === true
 *  - Enter envía, Shift+Enter salto de línea
 *  - Tope de 2000 caracteres
 */
export default function Composer({
  value,
  onChange,
  onSend,
  disabled = false,
  isRecording = false,
  onMicToggle,
  isProcessingAudio = false,
  ttsEnabled = false,
  isMuted = false,
  onMuteToggle,
  avatarVisible = true,
  onAvatarToggle,
  placeholder = 'Cuéntame qué necesitas hoy…',
  maxLength = 2000,
  showHint = true,
  autoFocus = false,
  compact = false,
  liveTranscript = '',
  micUnsupported = false,
}: ComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const [focused, setFocused] = useState(false)

  // Auto-grow textarea up to MAX_TEXTAREA_HEIGHT.
  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, MAX_TEXTAREA_HEIGHT)}px`
  }, [value])

  useEffect(() => {
    if (autoFocus) textareaRef.current?.focus()
  }, [autoFocus])

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      if (!disabled && value.trim()) onSend()
    }
  }

  const showMic = typeof onMicToggle === 'function'
  const showMute = ttsEnabled && typeof onMuteToggle === 'function'
  const canSend = !!value.trim() && !disabled
  const charsNearMax = value.length > maxLength - 100

  // Compact mode: single-row card (textarea + send), used by the landing
  // chat where mic/mute/hint aren't shown anyway. The textarea grows
  // vertically when the user wraps; the send button stays anchored
  // bottom-right via `alignItems: 'flex-end'`.
  if (compact) {
    return (
      <div style={{ width: '100%' }}>
        <div
          style={{
            background: 'var(--white)',
            border: `1px solid ${focused ? 'var(--mabel-300)' : 'var(--ink-200)'}`,
            borderRadius: 20,
            boxShadow: focused ? 'var(--ring-mabel), var(--shadow-sm)' : 'var(--shadow-sm)',
            padding: '12px 12px 12px 18px',
            transition: 'all var(--dur-base) var(--ease-out)',
            display: 'flex',
            alignItems: 'flex-end',
            gap: 10,
          }}
        >
          <textarea
            ref={textareaRef}
            value={value}
            onChange={(e) => onChange(e.target.value.slice(0, maxLength))}
            onKeyDown={handleKeyDown}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            disabled={disabled}
            maxLength={maxLength}
            rows={1}
            placeholder={placeholder}
            aria-label="Mensaje para Mabel"
            style={{
              flex: 1,
              border: 'none',
              outline: 'none',
              resize: 'none',
              fontFamily: 'var(--font-sans)',
              fontSize: 'var(--text-md)',
              lineHeight: 1.55,
              color: 'var(--ink-900)',
              background: 'transparent',
              minHeight: 26,
              maxHeight: MAX_TEXTAREA_HEIGHT,
              paddingTop: 4,
              paddingBottom: 4,
            }}
          />
          <button
            type="button"
            onClick={onSend}
            disabled={!canSend}
            aria-label="Enviar mensaje"
            title="Enviar"
            style={{
              width: 34,
              height: 34,
              borderRadius: 999,
              background: canSend ? 'var(--mabel-600)' : 'var(--ink-200)',
              color: '#fff',
              border: 'none',
              cursor: canSend ? 'pointer' : 'not-allowed',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'background var(--dur-fast) var(--ease-out)',
              flexShrink: 0,
            }}
            onMouseEnter={(e) => {
              if (canSend) e.currentTarget.style.background = 'var(--mabel-700)'
            }}
            onMouseLeave={(e) => {
              if (canSend) e.currentTarget.style.background = 'var(--mabel-600)'
            }}
          >
            <ArrowRight size={16} strokeWidth={2.25} />
          </button>
        </div>

        {charsNearMax && (
          <p
            style={{
              fontSize: 11,
              color: 'var(--ink-500)',
              textAlign: 'right',
              marginTop: 6,
            }}
          >
            {value.length}/{maxLength}
          </p>
        )}
      </div>
    )
  }

  return (
    <div style={{ width: '100%' }}>
      <div
        style={{
          background: 'var(--white)',
          border: `1px solid ${focused ? 'var(--mabel-300)' : 'var(--ink-200)'}`,
          borderRadius: 20,
          boxShadow: focused ? 'var(--ring-mabel), var(--shadow-sm)' : 'var(--shadow-sm)',
          padding: '14px 16px 10px',
          transition: 'all var(--dur-base) var(--ease-out)',
        }}
      >
        <textarea
          ref={textareaRef}
          value={value}
          onChange={(e) => onChange(e.target.value.slice(0, maxLength))}
          onKeyDown={handleKeyDown}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          disabled={disabled}
          maxLength={maxLength}
          rows={1}
          placeholder={placeholder}
          aria-label="Mensaje para Mabel"
          style={{
            width: '100%',
            border: 'none',
            outline: 'none',
            resize: 'none',
            fontFamily: 'var(--font-sans)',
            fontSize: 'var(--text-md)',
            lineHeight: 1.5,
            color: 'var(--ink-900)',
            background: 'transparent',
            minHeight: 28,
            maxHeight: MAX_TEXTAREA_HEIGHT,
          }}
        />

        {isRecording && liveTranscript && (
          <div className="composer-live" aria-live="polite">
            <span className="composer-live__label">Escuchando</span>
            <em>{liveTranscript}</em>
          </div>
        )}

        <div className="composer-row">
          {/* IZQUIERDA — dictado, voz de Mabel, panel del avatar. */}
          <div className="composer-group">
            {showMic && (
              <button
                type="button"
                onClick={() => onMicToggle?.()}
                disabled={disabled || isProcessingAudio || micUnsupported}
                title={
                  micUnsupported
                    ? 'Tu navegador no admite dictado; usa Chrome, Edge o Safari'
                    : isRecording
                      ? 'Terminar y enviar'
                      : 'Hablar con Mabel'
                }
                aria-label={isRecording ? 'Terminar y enviar' : 'Hablar con Mabel'}
                aria-pressed={isRecording}
                className={`composer-pill composer-pill--primary${
                  isRecording ? ' composer-pill--recording animate-pulse' : ''
                }`}
              >
                {isProcessingAudio ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    <span className="composer-label">Procesando</span>
                  </>
                ) : (
                  <>
                    <Mic size={16} />
                    <span className="composer-label">{isRecording ? 'Enviar voz' : 'Hablar'}</span>
                  </>
                )}
              </button>
            )}

            {showMute && (
              <button
                type="button"
                onClick={onMuteToggle}
                title={isMuted ? 'Activar voz de Mabel' : 'Silenciar voz de Mabel'}
                aria-label={isMuted ? 'Activar voz de Mabel' : 'Silenciar voz de Mabel'}
                aria-pressed={isMuted}
                className={`composer-pill${isMuted ? ' composer-pill--muted' : ''}`}
              >
                {isMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
                <span className="composer-label">{isMuted ? 'Voz silenciada' : 'Voz activa'}</span>
              </button>
            )}

            {onAvatarToggle && (
              <button
                type="button"
                onClick={onAvatarToggle}
                title={avatarVisible ? 'Ocultar el panel de Mabel' : 'Mostrar el panel de Mabel'}
                aria-label={
                  avatarVisible ? 'Ocultar el panel de Mabel' : 'Mostrar el panel de Mabel'
                }
                aria-pressed={avatarVisible}
                className="composer-pill"
              >
                {avatarVisible ? <PanelRightClose size={16} /> : <PanelRightOpen size={16} />}
                <span className="composer-label">
                  {avatarVisible ? 'Ocultar Mabel' : 'Mostrar Mabel'}
                </span>
              </button>
            )}
          </div>

          {/* DERECHA — pista de teclado + enviar */}
          <div className="composer-group composer-group--end">
            {showHint && (
              <span className="composer-hint">
                <span>⏎</span> para enviar
              </span>
            )}
            <button
              type="button"
              onClick={onSend}
              disabled={!canSend}
              aria-label="Enviar mensaje"
              title="Enviar"
              className="composer-send"
            >
              <ArrowRight size={16} strokeWidth={2.25} />
            </button>
          </div>
        </div>
      </div>

      {/* Optional inline char counter only when near limit. */}
      {charsNearMax && (
        <p
          style={{
            fontSize: 11,
            color: 'var(--ink-500)',
            textAlign: 'right',
            marginTop: 6,
          }}
        >
          {value.length}/{maxLength}
        </p>
      )}
    </div>
  )
}
