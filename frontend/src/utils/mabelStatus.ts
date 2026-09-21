import type { LlmStatus } from '../hooks/useLlmPrewarm'
import type { AvatarState } from '../components/voice/LayeredMabelAvatar'
import { WAIT_STAGE_SECONDS } from '../constants/llmWait'

/**
 * Un solo estado de Mabel, contado en su propio lenguaje.
 *
 * Antes había dos indicadores diciendo cosas parecidas a la vez: el chip
 * del modelo en la cabecera («Activa · Mabel despertando») y la etiqueta
 * conversacional bajo el avatar («Mabel está pensando…»). Aquí se fusionan:
 * el estado técnico se expresa como lo que le pasa a Mabel, que es lo único
 * que le dice algo al estudiante.
 *
 * El orden de las reglas es deliberado: lo que bloquea la conversación pesa
 * más que lo que la describe. Una sesión terminada o un modelo caído mandan
 * sobre cualquier estado del avatar, porque explican por qué no va a pasar
 * nada; y dentro de la espera, una tardanza anómala manda sobre el arranque
 * en frío, porque una espera larga sin explicación se lee como una
 * aplicación rota.
 *
 * LOS CORTES Y LAS CIFRAS vienen de `constants/llmWait.ts`, medidos sobre
 * producción (149 respuestas, 2026-09-21: mediana 4,1 s, p90 7,4 s). Hasta
 * ese día esta píldora prometía «puede tardar hasta 90 segundos», cifra
 * heredada de cuando el modelo vivía en una GPU que se apagaba por
 * inactividad. Ninguno de los textos de espera nombra ya una cifra: la
 * cuenta atrás de `StreamingIndicator` la deriva del tiempo real.
 */

export type StatusTone = 'ready' | 'waiting' | 'alert' | 'neutral'

export interface MabelState {
  text: string
  tone: StatusTone
}

interface StatusInput {
  avatarState: AvatarState
  llmStatus: LlmStatus
  /** La conversación ya se cerró: no hay nada que esperar. */
  sessionEnded?: boolean
  /** Segundos que lleva generando, para graduar el mensaje de espera. */
  waitSeconds?: number
  /** El navegador no puede dictar (Firefox). Solo aplica al modo voz. */
  micUnsupported?: boolean
  /** Modo voz: el turno se está enviando. */
  processing?: boolean
  /** Modo voz: se espera que el estudiante pulse el micrófono. */
  awaitingGesture?: boolean
}

const TONE_COLORS: Record<StatusTone, { background: string; text: string; dot: string }> = {
  ready: { background: 'var(--success-50)', text: 'var(--success-700)', dot: 'var(--success-600)' },
  waiting: { background: 'var(--warn-50)', text: 'var(--warn-700)', dot: 'var(--warn-600)' },
  alert: { background: 'var(--danger-50)', text: 'var(--danger-700)', dot: 'var(--danger-600)' },
  neutral: { background: 'var(--ink-100)', text: 'var(--ink-600)', dot: 'var(--ink-400)' },
}

export function colorsForTone(tone: StatusTone) {
  return TONE_COLORS[tone]
}

export function getMabelState({
  avatarState,
  llmStatus,
  sessionEnded = false,
  waitSeconds = 0,
  micUnsupported = false,
  processing = false,
  awaitingGesture = false,
}: StatusInput): MabelState {
  // 1. Lo que cierra la conversación.
  if (sessionEnded) return { text: 'Esta conversación ya terminó', tone: 'neutral' }
  if (avatarState === 'error') return { text: 'Ocurrió un problema', tone: 'alert' }
  if (llmStatus === 'down') return { text: 'Mabel no está disponible ahora', tone: 'alert' }

  // 2. Lo que está pasando ahora mismo.
  if (avatarState === 'listening') return { text: 'Mabel te escucha…', tone: 'ready' }
  if (avatarState === 'speaking') return { text: 'Mabel está hablando…', tone: 'ready' }

  if (avatarState === 'thinking' || processing) {
    // De más raro a más normal. Lo anómalo manda sobre el arranque en frío:
    // si se pasó de `stalled`, lo que le importa al estudiante es que algo
    // va mal, no por qué el modelo estaba dormido.
    if (waitSeconds >= WAIT_STAGE_SECONDS.stalled) {
      return { text: 'La respuesta está tardando demasiado', tone: 'waiting' }
    }
    if (waitSeconds >= WAIT_STAGE_SECONDS.unusual) {
      return { text: 'Mabel se está tomando más tiempo del habitual…', tone: 'waiting' }
    }
    // Un modelo que despertaba de un apagado por inactividad era la causa
    // dominante de las esperas largas; ya no lo es (producción corre un
    // modelo sin arranque en frío), pero el estado sigue existiendo y se
    // explica sin prometer una duración.
    if (llmStatus === 'cold') return { text: 'Mabel está despertando…', tone: 'waiting' }
    if (waitSeconds >= WAIT_STAGE_SECONDS.careful) {
      return { text: 'Mabel está pensando una respuesta cuidadosa…', tone: 'waiting' }
    }
    return { text: 'Mabel está pensando…', tone: 'waiting' }
  }

  // 3. Cómo acompaña cuando no pasa nada (ver D-26).
  if (avatarState === 'worried') return { text: 'Mabel está aquí contigo', tone: 'neutral' }
  if (avatarState === 'calm') return { text: 'Mabel está aquí, sin prisa', tone: 'neutral' }
  if (avatarState === 'surprised') return { text: 'Mabel se alegra de verte', tone: 'ready' }

  // 4. En reposo. El estado del modelo se cuela aquí porque saberlo ANTES de
  //    escribir evita la sorpresa de esperar minuto y medio a la primera.
  if (llmStatus === 'cold') return { text: 'Mabel está despertando…', tone: 'waiting' }
  if (micUnsupported) {
    return { text: 'Usa Chrome, Edge o Safari para hablar con Mabel', tone: 'neutral' }
  }
  if (awaitingGesture) return { text: 'Toca el micrófono para hablar', tone: 'neutral' }
  return { text: 'Mabel está lista para escucharte', tone: 'ready' }
}
