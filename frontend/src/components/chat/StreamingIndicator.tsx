/**
 * StreamingIndicator — Indicador de "Mabel está pensando" con texto
 * progresivo según los segundos transcurridos.
 *
 * Antes había dos copias casi-iguales en Chat.tsx (welcome y mid-
 * conversation). Una sola fuente reduce drift cuando ajustamos
 * thresholds o copy.
 *
 * Variant:
 *   'card'    — burbuja de chat estilo welcome (con AssistantAvatar fuera)
 *   'inline'  — solo los dots + texto, para usar dentro de otra burbuja
 *
 * ACCESIBILIDAD (audit 2026-05-24):
 * El texto cambia en los cortes de `WAIT_STAGE_SECONDS` (5, 10, 20, 45 s
 * desde el 2026-09-21; antes 3/10/25/60, calibrados para una espera de
 * noventa segundos que ya no ocurre). Cada cambio se anuncia vía
 * aria-live="polite" en el <span> de texto. El contenedor NO lleva
 * aria-label dinámico (eso causaba double-speak en algunos AT y silencio
 * total en otros — la conducta de label-changes en regiones live no es
 * estándar).
 *
 * LA CUENTA ATRÁS VA FUERA DE LA REGIÓN VIVA, y esto es lo único
 * delicado del componente: es una cifra que cambia cada segundo, así que
 * dentro del aria-live serían decenas de anuncios seguidos. Se pinta como
 * HERMANA del <span> que se anuncia, y además con aria-hidden. Lo vigila
 * `utils/__pruebas__/cuenta-atras-de-espera.test.tsx`.
 *
 * La clase `.streaming-countdown` no tiene estilo en ninguna hoja —el
 * componente se pinta en línea— y existe solo como asidero para esas
 * pruebas. No la busques en el CSS.
 */
import { streamingStatusText, waitCountdownLabel } from '../../utils/streamingStatus'

interface StreamingIndicatorProps {
  elapsedSeconds: number
  hasFirstToken?: boolean
  variant?: 'card' | 'inline'
}

export default function StreamingIndicator({
  elapsedSeconds,
  hasFirstToken = false,
  variant = 'card',
}: StreamingIndicatorProps) {
  const text = streamingStatusText(elapsedSeconds, hasFirstToken)
  const cuentaAtras = waitCountdownLabel(elapsedSeconds, hasFirstToken)

  // Misma cifra en las dos variantes. `tabular-nums` para que el texto de
  // al lado no se mueva cuando el número cambia de ancho.
  const cifra = cuentaAtras && (
    <span
      className="streaming-countdown"
      aria-hidden="true"
      style={{
        marginLeft: 8,
        fontSize: 12,
        color: 'var(--ink-400)',
        fontVariantNumeric: 'tabular-nums',
      }}
    >
      {cuentaAtras}
    </span>
  )

  if (variant === 'card') {
    return (
      <div
        style={{
          background: 'var(--ink-50)',
          border: '1px solid var(--ink-100)',
          borderRadius: 14,
          padding: '14px 18px',
          display: 'flex',
          alignItems: 'center',
          gap: 5,
          minHeight: 44,
        }}
      >
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            aria-hidden
            style={{
              width: 7,
              height: 7,
              borderRadius: 999,
              background: 'var(--mabel-600)',
              opacity: 0.7,
              animation: `streamingPulse 1.2s ease-in-out ${i * 0.18}s infinite`,
            }}
          />
        ))}
        <span
          aria-live="polite"
          aria-atomic="true"
          style={{
            marginLeft: 8,
            fontSize: 12,
            color: 'var(--ink-500)',
            fontStyle: 'italic',
            transition: 'opacity var(--dur-base) var(--ease-out)',
          }}
        >
          {text}
        </span>
        {cifra}
      </div>
    )
  }

  // inline — dots tipo bounce de Tailwind + texto a la derecha
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 4,
        paddingTop: 10,
      }}
    >
      {[0, 150, 300].map((delay) => (
        <span
          key={delay}
          aria-hidden
          className="animate-bounce"
          style={{
            width: 6,
            height: 6,
            background: 'var(--ink-400)',
            borderRadius: '50%',
            animationDelay: `${delay}ms`,
          }}
        />
      ))}
      <span
        aria-live="polite"
        aria-atomic="true"
        style={{
          marginLeft: 10,
          fontSize: 12,
          color: 'var(--ink-500)',
          fontStyle: 'italic',
        }}
      >
        {text}
      </span>
      {cifra}
    </div>
  )
}
