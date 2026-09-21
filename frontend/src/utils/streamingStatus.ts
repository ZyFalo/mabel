/**
 * Lo que se le cuenta al estudiante mientras espera: el texto de la etapa
 * y la cuenta atrás.
 *
 * Las cifras y los cortes vienen de `constants/llmWait.ts`, que explica de
 * dónde salen (149 respuestas medidas en producción el 2026-09-21: mediana
 * 4,1 s, p90 7,4 s). Aquí no hay ningún número escrito a mano, y eso es
 * deliberado: hasta el 2026-09-21 este archivo prometía «hasta 90
 * segundos» en el texto y otra vez en su propio encabezado, heredados de
 * cuando el modelo vivía en una GPU que se apagaba sola.
 *
 * EL TEXTO, MODO «antes del primer token» (hasFirstToken=false):
 *   0-5 s   → «Mabel está pensando…»                    (el 56 % acaba aquí)
 *   5-10 s  → «…una respuesta cuidadosa…»               (p90 = 7,4 s)
 *   10-20 s → «…más tiempo del habitual…»               (pasado el p95)
 *   20-45 s → «La respuesta está tardando…»             (fuera del 97 %)
 *   45+ s   → admite que algo va mal y ofrece reintentar
 *
 * Ninguno de esos textos nombra una cifra. La cifra la lleva la cuenta
 * atrás, que se deriva del tiempo transcurrido de verdad en vez de
 * prometer un número fijo — y una prueba vigila que siga siendo así.
 *
 * EL TEXTO, MODO «tokens fluyendo» (hasFirstToken=true):
 *   Cualquier elapsed → «Mabel está escribiendo…»
 *   Sin esta distinción, el elapsed acumulado durante la espera persiste
 *   cuando llegan tokens, y el indicador diría «está tardando» mientras
 *   las palabras aparecen en pantalla — contradicción visual que ya se
 *   detectó una vez (audit 2026-05-24).
 *
 * LA CUENTA ATRÁS. `waitCountdownLabel` NO lleva reloj propio: es una
 * resta sobre los segundos que ya cuenta `useElapsedSeconds` (tick de
 * 500 ms, con periodo de gracia ante toggles rápidos). Tres tramos, y cada
 * límite tiene su motivo:
 *
 *   - Antes de `COUNTDOWN_APPEARS_AT_SECONDS` no hay cifra: con mediana de
 *     4,1 s, un contador desde el segundo 0 parpadea y se va antes de que
 *     nadie lo lea.
 *   - Hasta `TYPICAL_WAIT_SECONDS`, los segundos que faltan.
 *   - Pasado el objetivo, «ya casi» y NUNCA un «0 s» congelado.
 *   - Pasado `WAIT_STAGE_SECONDS.unusual` desaparece: la cuenta atrás es
 *     una promesa sobre el caso normal, y fuera del caso normal se calla y
 *     deja hablar al texto, que ya dice que está tardando. Sostener «ya
 *     casi» en el segundo 90 sería el mismo error que prometía el «90».
 *
 * ACCESIBILIDAD. Quien pinta la cifra —`StreamingIndicator`— tiene que
 * dejarla FUERA de la región `aria-live`, porque un número que baja cada
 * segundo dentro de una región viva son decenas de anuncios seguidos de
 * lector de pantalla. En la región viva va solo el texto de etapa, que
 * cambia cuatro veces como máximo.
 */
import {
  COUNTDOWN_ALMOST_LABEL,
  COUNTDOWN_APPEARS_AT_SECONDS,
  TYPICAL_WAIT_SECONDS,
  WAIT_STAGE_SECONDS,
} from '../constants/llmWait'

export function streamingStatusText(
  elapsedSeconds: number,
  hasFirstToken: boolean = false,
): string {
  if (hasFirstToken) return 'Mabel está escribiendo…'
  if (elapsedSeconds < WAIT_STAGE_SECONDS.careful) return 'Mabel está pensando…'
  if (elapsedSeconds < WAIT_STAGE_SECONDS.slow)
    return 'Mabel está pensando una respuesta cuidadosa…'
  if (elapsedSeconds < WAIT_STAGE_SECONDS.unusual)
    return 'Mabel se está tomando más tiempo del habitual…'
  if (elapsedSeconds < WAIT_STAGE_SECONDS.stalled)
    return 'La respuesta está tardando. Mabel sigue trabajando en ella.'
  return 'Está tardando mucho más de lo normal. Si no llega, vuelve a intentarlo en un momento.'
}

/**
 * La cuenta atrás, ya formateada, o `null` cuando no debe verse.
 *
 * Devuelve el texto y no el número a propósito: así el único sitio donde
 * se decide si toca una cifra, «ya casi» o nada es este, y quien lo pinta
 * no puede inventarse un «0 s» por su cuenta.
 *
 * @param elapsedSeconds segundos ya esperados (de `useElapsedSeconds`)
 * @param hasFirstToken  si ya llegó la primera palabra de la respuesta
 */
export function waitCountdownLabel(
  elapsedSeconds: number,
  hasFirstToken: boolean = false,
): string | null {
  // Ya está respondiendo: no queda nada que contar. Que la cuenta atrás
  // desaparezca al llegar la respuesta lo resuelve esto, no un reloj.
  if (hasFirstToken) return null

  const elapsed = Math.floor(elapsedSeconds)
  if (elapsed < COUNTDOWN_APPEARS_AT_SECONDS) return null

  // La espera ya es anómala: el texto de etapa lo dice mejor que una
  // cifra, y cualquier cifra aquí sería una promesa que no sostenemos.
  if (elapsed >= WAIT_STAGE_SECONDS.unusual) return null

  const left = Math.max(0, TYPICAL_WAIT_SECONDS - elapsed)
  // `left > 0` y no `left >= 0`: pasado el objetivo, «ya casi». Un cero
  // congelado es la forma más rápida de que la pantalla parezca colgada.
  return left > 0 ? `${left} s` : COUNTDOWN_ALMOST_LABEL
}
