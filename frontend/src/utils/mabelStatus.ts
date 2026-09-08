import type { LlmStatus } from '../hooks/useLlmPrewarm'
import type { AvatarState } from '../components/voice/LayeredMabelAvatar'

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
 * nada; y dentro de la espera, el arranque en frío manda sobre «pensando»,
 * porque noventa segundos sin explicación se leen como una aplicación rota.
 */

export type TonoEstado = 'listo' | 'espera' | 'alerta' | 'neutro'

export interface EstadoMabel {
  texto: string
  tono: TonoEstado
}

interface Entrada {
  avatarState: AvatarState
  llmStatus: LlmStatus
  /** La conversación ya se cerró: no hay nada que esperar. */
  sessionEnded?: boolean
  /** Segundos que lleva generando, para graduar el mensaje de espera. */
  esperaSegundos?: number
  /** El navegador no puede dictar (Firefox). Solo aplica al modo voz. */
  micNoSoportado?: boolean
  /** Modo voz: el turno se está enviando. */
  procesando?: boolean
  /** Modo voz: se espera que el estudiante pulse el micrófono. */
  esperaGesto?: boolean
}

const COLORES: Record<TonoEstado, { fondo: string; texto: string; punto: string }> = {
  listo: { fondo: 'var(--success-50)', texto: 'var(--success-700)', punto: 'var(--success-600)' },
  espera: { fondo: 'var(--warn-50)', texto: 'var(--warn-700)', punto: 'var(--warn-600)' },
  alerta: { fondo: 'var(--danger-50)', texto: 'var(--danger-700)', punto: 'var(--danger-600)' },
  neutro: { fondo: 'var(--ink-100)', texto: 'var(--ink-600)', punto: 'var(--ink-400)' },
}

export function coloresDeTono(tono: TonoEstado) {
  return COLORES[tono]
}

export function estadoDeMabel({
  avatarState,
  llmStatus,
  sessionEnded = false,
  esperaSegundos = 0,
  micNoSoportado = false,
  procesando = false,
  esperaGesto = false,
}: Entrada): EstadoMabel {
  // 1. Lo que cierra la conversación.
  if (sessionEnded) return { texto: 'Esta conversación ya terminó', tono: 'neutro' }
  if (avatarState === 'error') return { texto: 'Ocurrió un problema', tono: 'alerta' }
  if (llmStatus === 'down') return { texto: 'Mabel no está disponible ahora', tono: 'alerta' }

  // 2. Lo que está pasando ahora mismo.
  if (avatarState === 'listening') return { texto: 'Mabel te escucha…', tono: 'listo' }
  if (avatarState === 'speaking') return { texto: 'Mabel está hablando…', tono: 'listo' }

  if (avatarState === 'thinking' || procesando) {
    // El arranque en frío se anuncia con su duración: sin cifra, una espera
    // larga no se distingue de un fallo.
    if (llmStatus === 'cold' || esperaSegundos >= 25) {
      return { texto: 'Mabel está despertando, puede tardar hasta 90 segundos', tono: 'espera' }
    }
    if (esperaSegundos >= 10) {
      return { texto: 'Mabel se está tomando su tiempo para entenderte mejor…', tono: 'espera' }
    }
    return { texto: 'Mabel está pensando…', tono: 'espera' }
  }

  // 3. Cómo acompaña cuando no pasa nada (ver D-26).
  if (avatarState === 'worried') return { texto: 'Mabel está aquí contigo', tono: 'neutro' }
  if (avatarState === 'calm') return { texto: 'Mabel está aquí, sin prisa', tono: 'neutro' }
  if (avatarState === 'surprised') return { texto: 'Mabel se alegra de verte', tono: 'listo' }

  // 4. En reposo. El estado del modelo se cuela aquí porque saberlo ANTES de
  //    escribir evita la sorpresa de esperar minuto y medio a la primera.
  if (llmStatus === 'cold') return { texto: 'Mabel está despertando…', tono: 'espera' }
  if (micNoSoportado) {
    return { texto: 'Usa Chrome, Edge o Safari para hablar con Mabel', tono: 'neutro' }
  }
  if (esperaGesto) return { texto: 'Toca el micrófono para hablar', tono: 'neutro' }
  return { texto: 'Mabel está lista para escucharte', tono: 'listo' }
}
