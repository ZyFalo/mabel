/**
 * StreamingIndicator — Indicador de "Mabel está pensando" con texto
 * progresivo según la etapa de la espera.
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
 * El texto cambia cuando cambia la etapa de la espera, que sale de
 * `useEsperaDelModelo` con los dos perfiles de `constants/llmWait.ts` —el
 * caliente y el de arranque en frío de Mabel-Gemma4, que Modal apaga tras
 * cinco minutos sin tráfico—; las cifras de cada uno viven allí. Hasta el
 * 2026-09-26 este comentario decía que ese arranque «ya no ocurre», cierto
 * solo mientras producción corrió Gemini. Cada cambio de etapa se
 * anuncia vía aria-live="polite" en el <span> de texto. El
 * contenedor NO lleva aria-label dinámico (eso causaba double-speak en
 * algunos AT y silencio total en otros — la conducta de label-changes en
 * regiones live no es estándar).
 *
 * LA INDICACIÓN DE TIEMPO VA FUERA DE LA REGIÓN VIVA, y esto es lo único
 * delicado del componente: en caliente es una cifra que cambia cada
 * segundo, así que dentro del aria-live serían decenas de anuncios
 * seguidos; en frío es cuánto suele durar un arranque («suele tardar…»,
 * `COLD_WAIT_HINT`), que tampoco se anuncia: la duración ya la dijo una vez,
 * en palabras, el texto de «despertando». Se pinta como HERMANA del <span> que se anuncia,
 * y además con aria-hidden. Lo vigilan
 * `utils/__pruebas__/cuenta-atras-de-espera.test.tsx` y
 * `utils/__pruebas__/espera-en-frio.test.tsx`.
 *
 * La clase `.streaming-countdown` no tiene estilo en ninguna hoja —el
 * componente se pinta en línea— y existe solo como asidero para esas
 * pruebas. No la busques en el CSS.
 */
import { isColdStage, type WaitProfile, type WaitStage } from '../../constants/llmWait'
import { streamingStatusText, waitCountdownLabel } from '../../utils/streamingStatus'

interface StreamingIndicatorProps {
  /** Segundos de la espera (de `useEsperaDelModelo`). */
  elapsedSeconds: number
  hasFirstToken?: boolean
  variant?: 'card' | 'inline'
  /**
   * La etapa que se muestra (de `useEsperaDelModelo`). Sin ella, la del
   * perfil caliente a esos segundos.
   */
  stage?: WaitStage
  /**
   * El perfil de ahora (de `useEsperaDelModelo`). Con el modelo ya listo,
   * la indicación del frío se calla aunque la etapa siga diciendo que
   * despertaba.
   */
  profile?: WaitProfile
}

export default function StreamingIndicator({
  elapsedSeconds,
  hasFirstToken = false,
  variant = 'card',
  stage,
  profile,
}: StreamingIndicatorProps) {
  const text = streamingStatusText(elapsedSeconds, hasFirstToken, stage)
  const cuentaAtras = waitCountdownLabel(elapsedSeconds, hasFirstToken, stage, profile)
  // Mientras Mabel despierta, los puntos respiran a la mitad de ritmo. Es
  // la señal sin números de que sigue ahí, y la misma que da su cara: en
  // la espera larga, la respiración del avatar también se alarga.
  const despertando = !hasFirstToken && stage !== undefined && isColdStage(stage)
  const ritmo = despertando ? 2 : 1

  // Misma indicación en las dos variantes. `tabular-nums` para que el texto
  // de al lado no se mueva cuando el número cambia de ancho. `--ink-500` y
  // no `--ink-400`, que el sistema reserva a los marcadores de posición:
  // oculta al lector de pantalla, pero no a quien la lee con poca vista.
  //
  // `nowrap` y sin encoger: en el móvil la fila no daba para todo y la cifra
  // se partía («6» arriba, «s» abajo), y «suele tardar 2–3 min» en cuatro
  // líneas. Ahora la fila puede bajarla entera a la línea siguiente
  // (`flexWrap` en las dos variantes). DEF-06, 2026-10-17.
  const cifra = cuentaAtras && (
    <span
      className="streaming-countdown"
      aria-hidden="true"
      style={{
        marginLeft: 8,
        fontSize: 12,
        color: 'var(--ink-500)',
        fontVariantNumeric: 'tabular-nums',
        whiteSpace: 'nowrap',
        flexShrink: 0,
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
          flexWrap: 'wrap',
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
              animation: `streamingPulse ${1.2 * ritmo}s ease-in-out ${i * 0.18 * ritmo}s infinite`,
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
        flexWrap: 'wrap',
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
            animationDelay: `${delay * ritmo}ms`,
            animationDuration: despertando ? '2s' : undefined,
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
