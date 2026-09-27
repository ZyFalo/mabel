import type { LlmStatus } from '../hooks/useLlmPrewarm'
import type { AvatarState } from '../components/voice/LayeredMabelAvatar'
import { waitProfileFor, waitStageFor, type WaitStage } from '../constants/llmWait'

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
 * nada.
 *
 * DENTRO DE LA ESPERA manda la etapa que calcula `useEsperaDelModelo`, con
 * los dos perfiles de `constants/llmWait.ts`. Con el modelo caliente, una
 * tardanza anómala se dice como tal. Con el modelo arrancando en frío, no:
 * hasta el 2026-09-26 la regla era que «una tardanza anómala manda sobre
 * el arranque en frío», y a los 45 s esta píldora decía «La respuesta está
 * tardando demasiado» en mitad de un arranque normal de dos a tres minutos
 * (cinco medidos el 2026-09-26, de 139 a 201 s). Ahora
 * dice que Mabel despierta, y solo pasado el tope, que tarda demasiado.
 *
 * Ninguno de los textos nombra una cifra: la única indicación de tiempo es
 * la de `StreamingIndicator`, fuera de toda región viva.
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
  /**
   * Segundos que lleva generando. Solo cuenta si no llega `waitStage`: se
   * leen entonces con el perfil que toque a `llmStatus`, sin memoria de lo
   * ya mostrado.
   */
  waitSeconds?: number
  /**
   * La etapa de la espera que se muestra (`useEsperaDelModelo`). Chat y Voz
   * la pasan siempre: es la que no retrocede si el modelo cambia de estado
   * a mitad de la espera.
   */
  waitStage?: WaitStage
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

/**
 * La píldora durante la espera, por etapa. Más corta que el texto del hilo,
 * y en caliente cambia un corte más tarde (`slow` sigue diciendo lo mismo
 * que `careful`): la píldora vive junto a la cara, que ya se tensa.
 */
const WAIT_PILL: Record<WaitStage, string> = {
  thinking: 'Mabel está pensando…',
  careful: 'Mabel está pensando una respuesta cuidadosa…',
  slow: 'Mabel está pensando una respuesta cuidadosa…',
  unusual: 'Mabel se está tomando más tiempo del habitual…',
  waking: 'Mabel está despertando…',
  stillWaking: 'Mabel sigue despertando…',
  stalled: 'La respuesta está tardando demasiado',
}

export function getMabelState({
  avatarState,
  llmStatus,
  sessionEnded = false,
  waitSeconds = 0,
  waitStage,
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
    // Mabel-Gemma4 en Modal se apaga tras cinco minutos sin tráfico, así
    // que un arranque en frío vuelve a ser la causa más probable de una
    // espera larga. La etapa ya sabe si lo es; aquí solo se cuenta.
    const stage = waitStage ?? waitStageFor(waitProfileFor(llmStatus), waitSeconds)
    return { text: WAIT_PILL[stage], tone: 'waiting' }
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
