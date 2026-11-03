import { ArrowDown, Check, Copy, Flag } from 'lucide-react'
import EscudoDeLaInstitucion from '../ui/EscudoDeLaInstitucion'
import { useChatStore } from '../../stores/chatStore'
import AvisoDeTurno from './AvisoDeTurno'
import { SkeletonChat } from '../ui/Skeleton'
import Markdown from '../ui/Markdown'
import { palabrasConFormato } from '../../utils/palabrasConFormato'
import StreamingIndicator from './StreamingIndicator'
import { estaGuardado, formatTime } from '../../utils/mensajesDelHilo'
import AssistantAvatar from './AssistantAvatar'
import type { RefObject } from 'react'
import type { EsperaDelModelo } from '../../hooks/useEsperaDelModelo'

/** Un mensaje del hilo, como lo guarda el almacén del chat. */
type Mensaje = ReturnType<typeof useChatStore.getState>['messages'][number]

/**
 * El hilo de la conversación: el esqueleto mientras carga, la espera de la
 * primera respuesta, el saludo vacío, la lista de turnos con sus acciones, la
 * respuesta en curso, el aviso de un turno sin respuesta y el «Ir al final».
 * Lo pinta `Chat` dentro de su `Scrollable`; el estado y los manejadores son de
 * la pantalla.
 */
export default function HiloDelChat({
  isLoadingMessages,
  hasMessages,
  awaitingFirstResponse,
  espera,
  streamingText,
  isStreaming,
  messages,
  reportedIds,
  subtitleMessageId,
  currentWordIndex,
  copiedId,
  handleCopy,
  setReportMessageId,
  turnoFallido,
  reintentarTurno,
  escribirOtraCosa,
  messagesEndRef,
  isNearBottom,
}: {
  isLoadingMessages: boolean
  hasMessages: boolean
  awaitingFirstResponse: boolean
  espera: EsperaDelModelo
  streamingText: string
  isStreaming: boolean
  messages: Mensaje[]
  reportedIds: Set<string>
  subtitleMessageId: string | null
  currentWordIndex: number
  copiedId: string | null
  handleCopy: (messageId: string, content: string) => void | Promise<void>
  setReportMessageId: (messageId: string) => void
  turnoFallido: { contenido: string; aviso: string } | null
  reintentarTurno: () => Promise<void>
  escribirOtraCosa: () => void
  messagesEndRef: RefObject<HTMLDivElement | null>
  isNearBottom: boolean
}) {
  return (
    <div className="chat-thread">
      {isLoadingMessages ? (
        <SkeletonChat />
      ) : !hasMessages && awaitingFirstResponse ? (
        // Typing indicator durante el "primera respuesta" — cubre
        // el gap entre submit del check-in (o envio del primer
        // mensaje del Home) y la primera burbuja de Mabel.
        // Reusa la estetica de la burbuja vacia + dots animados
        // del flow streaming normal (ver `isStreaming && !streamingText`
        // mas abajo) para no introducir un patron visual nuevo.
        <div
          className="fade-in"
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 12,
            marginTop: 24,
          }}
        >
          <AssistantAvatar />
          <StreamingIndicator
            elapsedSeconds={espera.segundos}
            stage={espera.etapa}
            profile={espera.perfil}
            hasFirstToken={!!streamingText}
            variant="card"
          />
        </div>
      ) : !hasMessages ? (
        <div
          className="fade-in"
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: '40vh',
            textAlign: 'center',
          }}
        >
          <EscudoDeLaInstitucion size={48} style={{ marginBottom: 16 }} alt="" />
          <p
            className="font-display"
            style={{
              fontSize: 'var(--text-3xl)',
              color: 'var(--ink-900)',
              marginBottom: 6,
              fontWeight: 600,
              lineHeight: 1.2,
            }}
          >
            Estoy aquí, escuchándote
          </p>
          <p style={{ fontSize: 'var(--text-sm)', color: 'var(--ink-500)' }}>
            Cuéntame, ¿cómo te sientes hoy?
          </p>
        </div>
      ) : (
        /* Una conversación es una secuencia ordenada, así que `<ol>`
                   y no una pila de divs. Un lector de pantalla anuncia
                   entonces «lista de N elementos» y permite saltar de un
                   turno al siguiente, que es como se recorre lo dicho.
                   `listStyle:none` quita las viñetas sin quitar el
                   significado; los márgenes se anulan para no alterar el
                   espaciado que ya tenía el hilo. */
        <>
          <ol style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {messages.map((msg, idx) => {
              const isUser = msg.role === 'user'
              const isAssistant = msg.role === 'assistant'
              const isReported = reportedIds.has(msg.id)
              // Agrupación por emisor consecutivo: retrato solo en la primera
              // burbuja del grupo; hora y acciones solo en la última.
              const groupedWithPrev = idx > 0 && messages[idx - 1].role === msg.role
              const groupedWithNext =
                idx < messages.length - 1 && messages[idx + 1].role === msg.role
              const subtitlesActive =
                isAssistant && subtitleMessageId === msg.id && currentWordIndex >= 0

              if (isUser) {
                // USER bubble — red, asymmetric corners "18 18 4 18", no avatar
                return (
                  <li
                    key={msg.id}
                    className="chat-group fade-up"
                    style={{
                      display: 'flex',
                      gap: 12,
                      marginBottom: groupedWithNext ? 6 : 22,
                      flexDirection: 'row-reverse',
                      alignItems: 'flex-start',
                      animationDelay: `${Math.min(idx * 30, 600)}ms`,
                    }}
                  >
                    <div
                      style={{
                        maxWidth: 'min(560px, 75%)',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'flex-end',
                      }}
                    >
                      <div
                        className={`chat-bubble chat-bubble--user${groupedWithPrev ? ' chat-bubble--grouped' : ''}`}
                      >
                        {msg.content}
                      </div>
                      {!groupedWithNext && (
                        <div className="chat-meta" style={{ justifyContent: 'flex-end' }}>
                          <time dateTime={msg.created_at}>{formatTime(msg.created_at)}</time>
                        </div>
                      )}
                    </div>
                  </li>
                )
              }

              // ASSISTANT — white bubble, asymmetric corners "4 18 18 18", avatar LEFT
              return (
                <li
                  key={msg.id}
                  className="chat-group fade-up"
                  style={{
                    display: 'flex',
                    gap: 12,
                    marginBottom: groupedWithNext ? 6 : 22,
                    alignItems: 'flex-start',
                    animationDelay: `${Math.min(idx * 30, 600)}ms`,
                  }}
                >
                  {groupedWithPrev ? (
                    <span style={{ width: 32, flexShrink: 0 }} aria-hidden="true" />
                  ) : (
                    <AssistantAvatar />
                  )}
                  <div
                    style={{
                      maxWidth: 'min(560px, 75%)',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      minWidth: 0,
                    }}
                  >
                    <div
                      className={`chat-bubble chat-bubble--assistant${groupedWithPrev ? ' chat-bubble--grouped' : ''}`}
                    >
                      {subtitlesActive ? (
                        /* Subtítulos palabra a palabra mientras Mabel habla.
                                 Se parte por palabras para poder resaltar, pero
                                 CADA palabra se pinta con su formato en lugar de
                                 con los símbolos crudos: antes, mientras Mabel
                                 hablaba, el mismo mensaje enseñaba `**así**` y
                                 `_así_` donde el resto del tiempo se veía negrita
                                 y cursiva. `palabrasConFormato` conserva el
                                 recuento exacto de palabras, del que depende que
                                 el resaltado caiga donde debe. */
                        <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>
                          {palabrasConFormato(msg.content).map((palabra, i) => (
                            <span
                              key={i}
                              style={{
                                background:
                                  i === currentWordIndex ? 'var(--mabel-100)' : 'transparent',
                                borderRadius: 4,
                                padding: '0 2px',
                                fontWeight: palabra.negrita ? 700 : undefined,
                                fontStyle: palabra.cursiva ? 'italic' : undefined,
                                fontFamily: palabra.codigo ? 'monospace' : undefined,
                                transition: 'background var(--dur-fast) var(--ease-out)',
                              }}
                            >
                              {i > 0 ? ' ' : ''}
                              {palabra.texto}
                            </span>
                          ))}
                        </p>
                      ) : (
                        <Markdown text={msg.content} />
                      )}
                    </div>

                    {/* Hora + «Ya reportado» + acciones (siempre visibles en táctil) */}
                    {msg.content && !groupedWithNext && (
                      <div className="chat-meta">
                        <span>
                          <time dateTime={msg.created_at}>{formatTime(msg.created_at)}</time>
                        </span>
                        {isReported && <span style={{ fontStyle: 'italic' }}>Ya reportado</span>}
                        <div className="chat-actions">
                          <button
                            type="button"
                            className="chat-icon-btn"
                            onClick={() => handleCopy(msg.id, msg.content)}
                            title={copiedId === msg.id ? 'Copiado' : 'Copiar'}
                            aria-label={copiedId === msg.id ? 'Mensaje copiado' : 'Copiar mensaje'}
                          >
                            {copiedId === msg.id ? (
                              <Check size={13} style={{ color: 'var(--success-600)' }} />
                            ) : (
                              <Copy size={13} />
                            )}
                          </button>
                          {!isReported && estaGuardado(msg.id) && (
                            <button
                              type="button"
                              className="chat-icon-btn chat-icon-btn--danger"
                              onClick={() => setReportMessageId(msg.id)}
                              title="Reportar mensaje"
                              aria-label="Reportar mensaje"
                            >
                              <Flag size={13} />
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </li>
              )
            })}

            {/* La respuesta a medio escribir ES un turno más del hilo,
                      así que va dentro de la lista. Lleva `aria-hidden`
                      porque el texto todavía está creciendo: anunciarlo
                      palabra a palabra interrumpiría a quien escucha en
                      lugar de informarle. El turno definitivo, ya completo,
                      sí se anuncia. */}
            {isStreaming && streamingText && (
              <li
                className="chat-group fade-up"
                aria-hidden="true"
                style={{
                  display: 'flex',
                  gap: 12,
                  marginBottom: 22,
                  alignItems: 'flex-start',
                }}
              >
                <AssistantAvatar />
                <div
                  className="chat-bubble chat-bubble--assistant"
                  style={{ maxWidth: 'min(560px, 75%)' }}
                >
                  {/* Markdown progresivo: mismo renderer que el mensaje final, sin salto */}
                  <Markdown text={streamingText} />
                  <span
                    aria-hidden="true"
                    className="animate-pulse"
                    style={{
                      display: 'inline-block',
                      width: 7,
                      height: 15,
                      background: 'var(--mabel-600)',
                      marginLeft: 4,
                      marginBottom: -2,
                      verticalAlign: 'middle',
                    }}
                  />
                </div>
              </li>
            )}

            {/* Mabel está respondiendo pero aún no llegó ningún token:
                      también ocupa un turno en el hilo. */}
            {isStreaming && !streamingText && (
              <li
                className="fade-in"
                style={{
                  display: 'flex',
                  gap: 12,
                  marginBottom: 22,
                  alignItems: 'flex-start',
                }}
              >
                <AssistantAvatar />
                <StreamingIndicator
                  elapsedSeconds={espera.segundos}
                  stage={espera.etapa}
                  profile={espera.perfil}
                  hasFirstToken={!!streamingText}
                  variant="inline"
                />
              </li>
            )}
          </ol>

          {/* El turno que se quedó sin respuesta (P01): debajo del
                      mensaje del estudiante, que es el último del hilo. Fuera
                      de la lista, porque no es un turno de la conversación. */}
          {turnoFallido && !isStreaming && (
            <AvisoDeTurno
              aviso={turnoFallido.aviso}
              onReintentar={() => void reintentarTurno()}
              onOtraCosa={escribirOtraCosa}
            />
          )}

          {/* Fuera de la lista a propósito: un `<ol>` solo admite
                      `<li>` como hijos directos, y ninguno de estos dos es
                      un turno de la conversación. El primero es un punto de
                      referencia para desplazarse, y adonde va el foco tras
                      «Reintentar»; el segundo, un botón que flota sobre el hilo. */}
          <div ref={messagesEndRef} tabIndex={-1} style={{ outline: 'none' }} />
          {!isNearBottom && (
            <div className="chat-scroll-anchor">
              <button
                type="button"
                className="chat-scroll-bottom"
                onClick={() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })}
              >
                <ArrowDown size={14} />
                Ir al final
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
