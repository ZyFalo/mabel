/**
 * Lo que se le cuenta al estudiante mientras espera: el texto de la etapa
 * y la indicación de tiempo.
 *
 * Las cifras, los cortes y los dos perfiles —caliente y arranque en frío—
 * vienen de `constants/llmWait.ts`, que explica de dónde salen. Aquí no hay
 * ningún número escrito a mano, y eso es deliberado: hasta el 2026-09-21
 * este archivo prometía «hasta 90 segundos» en el texto y otra vez en su
 * propio encabezado. Y hasta el 2026-09-26 afirmaba que producción no tenía
 * arranque en frío, cierto con Gemini y falso desde que sirve Mabel-Gemma4
 * en Modal, que se apaga tras cinco minutos sin tráfico.
 *
 * EL TEXTO, antes de la primera palabra (hasFirstToken=false), por etapa:
 *
 *   perfil caliente (cortes de `WAIT_STAGE_SECONDS`)
 *     thinking     → «Mabel está pensando…»
 *     careful      → «…una respuesta cuidadosa…»
 *     slow         → «…más tiempo del habitual…»
 *     unusual      → «La respuesta está tardando…»
 *     stalled      → admite que algo va mal y ofrece reintentar
 *
 *   perfil de arranque en frío (cortes de `COLD_WAIT_SECONDS`)
 *     waking       → Mabel despierta; esta primera respuesta suele tardar
 *                    lo que dura un arranque, dicho en palabras
 *     stillWaking  → sigue despertando; solo la primera vez es lenta
 *     stalled      → el mismo aviso de fallo, y solo pasado el tope
 *
 * En frío, ningún texto da la espera por fallida antes del tope: un
 * arranque de dos a tres minutos es normal (medido el 2026-09-26), y decir
 * a los 45 s que algo va mal empujaba a abandonar una espera que iba a
 * terminar bien. Si el servidor responde con un error antes, ese error
 * corta la espera con su aviso.
 *
 * Ninguno de esos textos nombra una cifra. La duración típica del arranque
 * la dice una sola vez el texto de «despertando», en palabras y sacada de
 * las constantes (`COLD_WAIT_IN_WORDS`), para que también la oiga quien usa
 * lector de pantalla. Las cifras las lleva la indicación de tiempo, que en
 * caliente se deriva del tiempo transcurrido de verdad y en frío es la
 * duración típica rotulada — y unas pruebas vigilan que siga siendo así.
 *
 * EL TEXTO, tokens fluyendo (hasFirstToken=true):
 *   Cualquier etapa → «Mabel está escribiendo…»
 *   Sin esta distinción, el tiempo acumulado durante la espera persiste
 *   cuando llegan tokens, y el indicador diría «está tardando» mientras
 *   las palabras aparecen en pantalla — contradicción visual que ya se
 *   detectó una vez (audit 2026-05-24).
 *
 * LA INDICACIÓN DE TIEMPO. `waitCountdownLabel` NO lleva reloj propio: es
 * una resta sobre los segundos que ya cuenta `useElapsedSeconds` (tick de
 * 500 ms, con periodo de gracia ante toggles rápidos). En el perfil
 * caliente, cuatro tramos, y cada límite tiene su motivo:
 *
 *   - Antes de `COUNTDOWN_APPEARS_AT_SECONDS` no hay cifra: casi la mitad
 *     de las respuestas llega en menos de un segundo, y un contador desde
 *     el segundo 0 parpadearía y se iría antes de que nadie lo leyera.
 *   - Hasta `TYPICAL_WAIT_SECONDS`, los segundos que faltan.
 *   - Pasado el objetivo, «ya casi» y NUNCA un «0 s» congelado.
 *   - Pasado `WAIT_STAGE_SECONDS.unusual` desaparece: la cuenta atrás es
 *     una promesa sobre el caso normal, y fuera del caso normal se calla y
 *     deja hablar al texto, que ya dice que está tardando.
 *
 * En el perfil frío no hay cuenta atrás por segundos: sería la misma
 * promesa, sostenida durante minutos. Solo `COLD_WAIT_HINT`, cuánto suele
 * durar un arranque, rotulado «suele tardar…»: no cambia, no llega a cero,
 * no dice «ya casi», y se calla en cuanto deja de ser cierto.
 *
 * ACCESIBILIDAD. Quien pinta la indicación —`StreamingIndicator`— tiene que
 * dejarla FUERA de la región `aria-live`, porque un número que baja cada
 * segundo dentro de una región viva son decenas de anuncios seguidos de
 * lector de pantalla. En la región viva va solo el texto de etapa, que
 * cambia pocas veces antes del tope: cuatro en el perfil caliente, uno en
 * el frío, y como mucho seis si el perfil cambia a mitad de la espera.
 */
import {
  COLD_WAIT_HINT,
  COLD_WAIT_IN_WORDS,
  COLD_WAIT_SECONDS,
  COUNTDOWN_ALMOST_LABEL,
  COUNTDOWN_APPEARS_AT_SECONDS,
  TYPICAL_WAIT_SECONDS,
  WAIT_STAGE_SECONDS,
  isColdStage,
  waitStageFor,
  type WaitProfile,
  type WaitStage,
} from '../constants/llmWait'

const WAIT_TEXT: Record<WaitStage, string> = {
  thinking: 'Mabel está pensando…',
  careful: 'Mabel está pensando una respuesta cuidadosa…',
  slow: 'Mabel se está tomando más tiempo del habitual…',
  unusual: 'La respuesta está tardando. Mabel sigue trabajando en ella.',
  waking: `Mabel está despertando. Esta primera respuesta suele tardar ${COLD_WAIT_IN_WORDS}.`,
  stillWaking: 'Mabel sigue despertando. La primera vez es la más lenta; después responde rápido.',
  stalled: 'Está tardando mucho más de lo normal. Si no llega, vuelve a intentarlo en un momento.',
}

/**
 * El texto de la espera.
 *
 * @param elapsedSeconds segundos ya esperados (de `useElapsedSeconds`)
 * @param hasFirstToken  si ya llegó la primera palabra de la respuesta
 * @param stage          la etapa que se muestra (`useEsperaDelModelo`); sin
 *                       ella, la del perfil caliente a esos segundos
 */
export function streamingStatusText(
  elapsedSeconds: number,
  hasFirstToken: boolean = false,
  stage?: WaitStage,
): string {
  if (hasFirstToken) return 'Mabel está escribiendo…'
  return WAIT_TEXT[stage ?? waitStageFor('warm', elapsedSeconds)]
}

/**
 * La indicación de tiempo, ya formateada, o `null` cuando no debe verse.
 *
 * Devuelve el texto y no el número a propósito: así el único sitio donde
 * se decide si toca una cifra, «ya casi», la estimación gruesa o nada es
 * este, y quien lo pinta no puede inventarse un «0 s» por su cuenta.
 *
 * @param elapsedSeconds segundos ya esperados (de `useElapsedSeconds`)
 * @param hasFirstToken  si ya llegó la primera palabra de la respuesta
 * @param stage          la etapa que se muestra; sin ella, la del perfil
 *                       caliente a esos segundos
 * @param profile        el perfil de ahora (`useEsperaDelModelo`); sin él,
 *                       el que corresponde a la etapa
 */
export function waitCountdownLabel(
  elapsedSeconds: number,
  hasFirstToken: boolean = false,
  stage?: WaitStage,
  profile?: WaitProfile,
): string | null {
  // Ya está respondiendo: no queda nada que contar. Que la indicación
  // desaparezca al llegar la respuesta lo resuelve esto, no un reloj.
  if (hasFirstToken) return null

  const shownStage = stage ?? waitStageFor('warm', elapsedSeconds)
  const elapsed = Math.floor(elapsedSeconds)

  // Arranque en frío: nada de segundos. Cuánto suele durar, y solo mientras
  // es cierto. En «despertando» el texto ya lo dice en palabras, y repetirlo
  // al lado sobra; pasado lo medido ya no describe esta espera; y con el
  // modelo ya listo no queda arranque que medir, aunque la etapa, que no
  // retrocede, siga diciendo que despertaba.
  if (isColdStage(shownStage)) {
    if (shownStage === 'waking' || profile === 'warm') return null
    return elapsed > COLD_WAIT_SECONDS.usualMax ? null : COLD_WAIT_HINT
  }

  if (elapsed < COUNTDOWN_APPEARS_AT_SECONDS) return null

  // La espera ya es anómala: el texto de etapa lo dice mejor que una
  // cifra, y cualquier cifra aquí sería una promesa que no sostenemos.
  if (elapsed >= WAIT_STAGE_SECONDS.unusual) return null

  const left = Math.max(0, TYPICAL_WAIT_SECONDS - elapsed)
  // `left > 0` y no `left >= 0`: pasado el objetivo, «ya casi». Un cero
  // congelado es la forma más rápida de que la pantalla parezca colgada.
  return left > 0 ? `${left} s` : COUNTDOWN_ALMOST_LABEL
}
