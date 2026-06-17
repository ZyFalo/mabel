/**
 * detectAvatarEmotion — heurística de tono emocional para la reacción
 * facial post-habla del avatar de Mabel (modo voz).
 *
 * Al terminar de reproducir el TTS de una respuesta, el avatar refleja
 * unos segundos la emoción detectada en el texto (sonríe / cara de
 * contención) antes de volver a 'idle'. Es un detalle empático sutil,
 * NO una clasificación precisa de sentimiento: ante la duda devuelve
 * 'neutral' (sin reacción).
 *
 * Portado del prototipo (`Animaciones.js`, `detectarEmocion` +
 * `PALABRAS_CLAVE`). Acotado a happy/sad/neutral a propósito:
 * 'thinking' y 'listening' son estados conversacionales en curso que
 * `Voice.tsx` ya maneja, no expresiones de reposo tras hablar.
 */
export type AvatarEmotion = 'happy' | 'sad' | 'neutral'

// 'sad' incluye el registro empático de contención ("lo siento",
// "comprendo tu dolor", "te acompaño"), típico de las respuestas de
// psicoeducación. 'happy' cubre validación positiva y celebración.
const SAD_RE =
  /(triste|lo siento|siento mucho|comprendo tu dolor|es difícil|sé que (es|debe)|pena|duele|lamento|acompañ|cuenta conmigo|no estás? sola?)/i
const HAPPY_RE =
  /(qué bueno|me alegra|me da (mucho )?gusto|excelente|genial|maravillos|eso es (muy )?positivo|felicidades|me alegro|qué bien|orgullos)/i

export function detectAvatarEmotion(text: string): AvatarEmotion {
  if (!text) return 'neutral'
  // 'sad' tiene prioridad: en un contexto de salud mental la mayoría de
  // respuestas son de contención, y una respuesta empática-triste no
  // debe leerse como 'happy' por una palabra positiva suelta.
  if (SAD_RE.test(text)) return 'sad'
  if (HAPPY_RE.test(text)) return 'happy'
  return 'neutral'
}
