/**
 * Cuánto tarda Mabel en responder — una sola fuente.
 *
 * Por qué existe: el «90» de «puede tardar hasta 90 segundos» estaba
 * escrito a mano en CUATRO archivos (`utils/mabelStatus.ts`,
 * `utils/streamingStatus.ts`, `components/chat/LlmStatusChip.tsx` y el
 * encabezado de `hooks/useLlmPrewarm.ts`), y los cortes de etapa —3, 10,
 * 25, 60 s— estaban TRIPLICADOS entre los dos primeros y `pages/Chat.tsx`,
 * que los usa para la cara del avatar. Cambiar la promesa obligaba a
 * acertar en siete sitios a la vez; es la misma duplicación que en su día
 * obligó a extraer `constants/roles.ts` y `constants/eventTypes.ts`.
 *
 * ORIGEN DE LAS CIFRAS. No son estimaciones ni cifras de catálogo: salen de
 * medir la base de producción el 2026-09-21 sobre 149 respuestas en
 * condición de arranque en frío —la primera de la sesión, o tras más de
 * cinco minutos de silencio—, que es el peor caso real:
 *
 *     56 %  respondió en menos de 5 s
 *     41 %  entre 5 y 15 s
 *      3 %  por encima de 15 s (cinco mensajes de 149)
 *     mediana 4,1 s · p90 7,4 s · p95 8,9 s · máximo 141,9 s
 *
 * Dentro de una conversación ya arrancada bajan a 2,1 s de mediana y 5,9 s
 * de p90. O sea: el caso normal son cuatro segundos, no noventa.
 *
 * POR QUÉ SE CAYÓ EL «90». Esa cifra fue verdad: el modelo vivía en
 * Modal.com sobre una GPU con apagado por inactividad, y el primer mensaje
 * tras el apagón pagaba de 60 a 90 s de arranque. Producción corre Gemini
 * desde hace meses y no tiene arranque en frío. Anunciar noventa segundos
 * a quien va a esperar cuatro no es prudencia: es enseñar al estudiante a
 * no creerse los avisos de la aplicación, y el día que uno importe —el
 * panel de crisis— tampoco se lo va a creer.
 *
 * Si el modelo vuelve a un servidor con apagado por inactividad, lo que se
 * corrige es este archivo, no siete textos repartidos.
 */

/**
 * Los cuatro cortes de la espera, en segundos. Cada uno separa dos cosas
 * que hay que contarle distinto al estudiante, y cada uno tiene su
 * justificación en la medición de arriba:
 *
 * - `careful` (5 s) — la mediana es 4,1 s: por debajo de aquí está más de
 *   la mitad de las respuestas. Nada que explicar todavía.
 * - `slow` (10 s) — pasado el p95 (8,9 s). Quien llega aquí ya está en el
 *   10 % lento, pero sigue siendo una espera normal.
 * - `unusual` (20 s) — por encima del 97 % de lo medido. Aquí la espera
 *   deja de ser normal y el texto tiene que decirlo.
 * - `stalled` (45 s) — fuera de todo lo medido salvo un caso (141,9 s).
 *   Probablemente algo salió mal, y callarlo es peor que admitirlo.
 *
 * Los cortes de hasta el 2026-09-21 eran 3 / 10 / 25 / 60, calibrados para
 * una espera de noventa segundos que ya no ocurre.
 */
export const WAIT_STAGE_SECONDS = {
  careful: 5,
  slow: 10,
  unusual: 20,
  stalled: 45,
} as const

/**
 * El objetivo de la cuenta atrás: hacia dónde cuenta. Es el p90 redondeado
 * hacia arriba, no un promedio — con la mediana (4 s) la cuenta llegaría a
 * cero en la mitad de las esperas, y una cuenta atrás que se agota la
 * mitad de las veces no es una cuenta atrás, es una decepción programada.
 *
 * Es también la única cifra que se dice en voz alta en toda la interfaz
 * (el desplegable del chip del modelo). Se interpola desde aquí para que
 * no pueda divergir de lo que cuenta el contador.
 */
export const TYPICAL_WAIT_SECONDS: number = WAIT_STAGE_SECONDS.slow

/**
 * Antes de este segundo no se pinta ninguna cifra.
 *
 * No es una preferencia estética. Con mediana de 4,1 s, un contador que
 * arranque en el segundo 0 aparece y se va antes de que nadie alcance a
 * leerlo: un parpadeo de números junto a un texto que también cambia. Y
 * más de la mitad de las esperas no llegan nunca a este umbral, así que la
 * mayoría de las veces el estudiante no ve cuenta atrás en absoluto —que
 * es lo correcto: no hay nada que contar cuando la respuesta ya llegó.
 */
export const COUNTDOWN_APPEARS_AT_SECONDS: number = WAIT_STAGE_SECONDS.careful

/**
 * Lo que se pinta cuando la cuenta se agota, en lugar de un «0 s».
 *
 * Un cero que no avanza es la señal más rápida de que una pantalla está
 * colgada, y aquí sería mentira: el modelo sigue trabajando. «ya casi»
 * admite que se pasó del objetivo sin prometer un segundo nuevo que
 * tampoco podríamos sostener.
 */
export const COUNTDOWN_ALMOST_LABEL = 'ya casi'

/** Etapas de la cara de Mabel mientras piensa (`LayeredMabelAvatar`). */
export type ThinkingStage = 0 | 1 | 2 | 3

/**
 * La etapa de la espera, para que la cara y el texto cuenten lo mismo.
 *
 * Existe para que `pages/Chat.tsx` deje de calcular los cortes a mano
 * (`streamingElapsed < 3 ? 0 : streamingElapsed < 10 ? 1 : …`) y los tome
 * de aquí. Ese archivo no se toca en esta tanda —hay trabajo en paralelo
 * sobre él—, así que de momento la cara sigue con los cortes viejos (3 /
 * 10 / 25) y el texto ya usa los nuevos. Quien toque `Chat.tsx` después
 * solo tiene que sustituir el ternario por `thinkingStage(streamingElapsed)`
 * y revisar los mismos cortes en `LayeredMabelAvatar.css`, que también los
 * lleva escritos a mano.
 */
export function thinkingStage(elapsedSeconds: number): ThinkingStage {
  if (elapsedSeconds < WAIT_STAGE_SECONDS.careful) return 0
  if (elapsedSeconds < WAIT_STAGE_SECONDS.slow) return 1
  if (elapsedSeconds < WAIT_STAGE_SECONDS.unusual) return 2
  return 3
}
