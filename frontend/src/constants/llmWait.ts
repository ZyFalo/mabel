import type { LlmStatus } from '../hooks/useLlmPrewarm'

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
 * DOS PERFILES DE ESPERA (desde el 2026-09-26, cambio `espera-en-frio`).
 * Producción sirve Mabel-Gemma4 en Modal desde el 2026-09-21 a las 20:37
 * UTC, y el PO confirmó el 2026-09-24 que el estudio corre con él. Modal
 * apaga el modelo tras cinco minutos sin tráfico, así que la primera
 * respuesta después de un silencio paga el arranque. De ahí dos perfiles:
 *
 *   - CALIENTE (`warm`), con el modelo listo: la escalera de textos de
 *     siempre, con sus cortes medidos, y una cuenta atrás por segundos
 *     hacia la espera típica.
 *   - ARRANQUE EN FRÍO (`cold`), cuando `/llm/health` dice que el modelo
 *     está cargando: explica que Mabel despierta, no da la espera por
 *     fallida antes del tope y no cuenta segundos. Dice cuánto suele durar
 *     un arranque: una vez en palabras, al despertar, y después como una
 *     indicación gruesa rotulada («suele tardar…») mientras sea cierta.
 *
 * El perfil lo decide el estado vivo del modelo y se reevalúa en cada
 * sondeo. La etapa que ya se mostró no retrocede dentro de una espera
 * (`advanceWait`), y el gancho que lo junta todo para Chat y Voz es
 * `hooks/useEsperaDelModelo.ts`.
 *
 * ORIGEN DE LAS CIFRAS (fijadas el 2026-09-26). El bloque de abajo es lo
 * único que hay que cambiar para recalibrarlas, junto con esta cabecera:
 * los textos, las etapas y las pruebas leen de ahí.
 *
 *   MEDICIÓN CONTROLADA contra Modal (Mabel-Gemma4-E4B Q4_K_M sobre una
 *   T4, a través de un backend local con `LLM_TIMEOUT_MS=180000`), el
 *   2026-09-26 entre las 11:00 y las 11:46, hora de Bogotá: fuera del
 *   horario de uso y autorizada por el PO; mensajes de chat por SSE, sin
 *   vocabulario de riesgo.
 *
 *     Caliente, N = 19 (dentro de una conversación), hasta la primera
 *     palabra: mín 0,47 · mediana 7,71 · p90 13,02 · máx 15,12 s. Es
 *     bimodal: 9 de 19 por debajo de 1 s y 10 entre 7,7 y 15,1 s. La
 *     respuesta completa: mediana 9,11 · p90 17,24 · máx 37,35 s.
 *
 *     Frío, N = 5 (cada uno tras más de 7 min sin tráfico), hasta la
 *     primera palabra desde el primer envío: 139,4 · 141,1 · 146,0 · 155,6
 *     · 201,2 s (mediana 146,0). En uno, el backend cortó a los 86 s con el
 *     error del adaptador («Mabel esta despertando… reintenta») y hubo que
 *     reenviar; los otros cuatro llegaron sin error.
 *
 *   PRODUCCIÓN (solo lectura, solo agregados; las 8 respuestas del
 *   fine-tune entre el 2026-09-21 20:37 UTC y el 2026-09-23 21:10 UTC,
 *   respuesta completa): la primera de la sesión, n = 1, 138,9 s; tras más
 *   de 5 min sin tráfico, n = 2, 33,6 y 66,4 s; dentro de la conversación,
 *   n = 5, mediana 0,8 s y máximo 1,3 s. Ningún mensaje quedó sin
 *   respuesta.
 *
 *   La muestra es pequeña: el cambio `espera-en-frio` deja pendiente volver
 *   a medir tras la primera semana del estudio.
 *
 * HISTORIA: LA MEDICIÓN DE GEMINI (2026-09-21). No eran estimaciones: 149
 * respuestas de la base de producción en condición de arranque en frío —la
 * primera de la sesión, o tras más de cinco minutos de silencio—:
 *
 *     56 %  respondió en menos de 5 s
 *     41 %  entre 5 y 15 s
 *      3 %  por encima de 15 s (cinco mensajes de 149)
 *     mediana 4,1 s · p90 7,4 s · p95 8,9 s · máximo 141,9 s
 *
 * Dentro de una conversación ya arrancada bajaban a 2,1 s de mediana y
 * 5,9 s de p90. Con esa medición se retiró el «90»: entonces producción
 * corría Gemini, que no tiene arranque en frío, y anunciar noventa
 * segundos a quien iba a esperar cuatro enseñaba al estudiante a no
 * creerse los avisos —y el día que uno importe, el panel de crisis,
 * tampoco se lo creería—. Esa afirmación dejó de ser cierta el 2026-09-21
 * con el cambio a Mabel-Gemma4, y por eso existe el perfil frío: el «90»
 * no vuelve a los textos, vuelve la explicación de por qué se tarda.
 */

// ═══════════════════════════════════════════════════════════════════════
//  LAS CIFRAS DE LOS DOS PERFILES — medidas el 2026-09-26 (ver cabecera)
//  Recalibrarlas es cambiar este bloque y la cabecera.
// ═══════════════════════════════════════════════════════════════════════

/**
 * Perfil caliente: los cuatro cortes de la espera, en segundos. Cada uno
 * separa dos cosas que hay que contarle distinto al estudiante (medición
 * del 2026-09-26, hasta la primera palabra):
 *
 * - `careful` (5 s) — la espera tiene dos modos: casi la mitad de las
 *   respuestas llega en menos de 1 s, y el resto a partir de los 7,7 s. A
 *   los 5 s ya pasó todo el modo rápido. Nada que explicar todavía.
 * - `slow` (14 s) — el p90 (13,0 s) redondeado hacia arriba. Quien llega
 *   aquí está en el 10 % lento, pero sigue siendo una espera normal.
 * - `unusual` (20 s) — por encima de todo lo medido (máximo 15,1 s); más
 *   abajo, respuestas normales lo cruzarían. Aquí la espera deja de ser
 *   normal y el texto tiene que decirlo. Es también el corte en que se
 *   vuelve a preguntar por el estado del modelo (`useEsperaDelModelo`): si
 *   era un arranque en frío, se descubre aquí.
 * - `stalled` (45 s) — tres veces la primera palabra más lenta, y por
 *   encima incluso de la respuesta COMPLETA más lenta (37,4 s), que es la
 *   que cuenta en el saludo. Con el modelo caliente, probablemente algo
 *   salió mal, y callarlo es peor que admitirlo.
 *
 * Con Gemini (HISTORIA) eran 5 / 10 / 20 / 45, y hasta el 2026-09-21,
 * 3 / 10 / 25 / 60.
 */
export const WAIT_STAGE_SECONDS = {
  careful: 5,
  slow: 14,
  unusual: 20,
  stalled: 45,
} as const

/**
 * Perfil caliente: el objetivo de la cuenta atrás, hacia dónde cuenta. Es
 * el p90 redondeado hacia arriba (el mismo `slow`), no un promedio — con la
 * mediana la cuenta llegaría a cero en la mitad de las esperas, y una
 * cuenta atrás que se agota la mitad de las veces no es una cuenta atrás,
 * es una decepción programada.
 *
 * Es también la única cifra que se dice en voz alta en toda la interfaz
 * (el desplegable del chip del modelo). Se interpola desde aquí para que
 * no pueda divergir de lo que cuenta el contador.
 */
export const TYPICAL_WAIT_SECONDS: number = WAIT_STAGE_SECONDS.slow

/**
 * Perfil caliente: antes de este segundo no se pinta ninguna cifra.
 *
 * No es una preferencia estética. Con casi la mitad de las respuestas por
 * debajo de 1 s, un contador que arranque en el segundo 0 aparece y se va
 * antes de que nadie alcance a leerlo: un parpadeo de números junto a un
 * texto que también cambia. Y esas esperas no llegan nunca a este umbral,
 * así que muchas veces el estudiante no ve cuenta atrás en absoluto —que
 * es lo correcto: no hay nada que contar cuando la respuesta ya llegó.
 */
export const COUNTDOWN_APPEARS_AT_SECONDS: number = WAIT_STAGE_SECONDS.careful

/**
 * Cuánto espera el cliente, como mucho, la petición del saludo: `apiClient` no
 * tiene tope global (hay subidas y CSV largos), y una petición colgada dejaba el
 * cuadro del chat deshabilitado sin salida. Por encima de lo que el servidor puede
 * tardar —los 225 s del arranque en frío más la respuesta, que medida entera no
 * pasó de 37,4 s— y del tope de la interfaz (`COLD_WAIT_SECONDS.cap`, 240 s): si la
 * espera se corta, que sea porque se colgó, no porque el modelo tarda. Lo exige
 * `test_la_interfaz_espera_mas_que_el_servidor`, en el backend.
 */
export const GREETING_REQUEST_TIMEOUT_SECONDS = 300

/**
 * Cuánto espera el cliente, como mucho, una lectura de la que depende una pantalla
 * o un diálogo: cargar la conversación y su hilo, o saber qué hará apagar el
 * historial. No esperan al modelo: pasado este tope, algo se colgó.
 */
export const READ_REQUEST_TIMEOUT_SECONDS = 20

/** Perfil de arranque en frío, en segundos desde que empezó la espera. */
export const COLD_WAIT_SECONDS = {
  /**
   * De «Mabel está despertando» a «Mabel sigue despertando». Un minuto: va
   * menos de la mitad del arranque más rápido medido (139 s), y es donde
   * quien mira una pantalla quieta empieza a dudar. Recordarle que el
   * arranque sigue en marcha, y que solo la primera vez es lenta, vale más
   * que repetir lo mismo durante dos minutos.
   */
  stillWaking: 60,
  /**
   * El tramo de los arranques en frío medidos, del más rápido al más lento
   * (139,4 y 201,2 s). De ahí salen la duración típica en palabras
   * (`COLD_WAIT_IN_WORDS`) y la indicación gruesa (`COLD_WAIT_HINT`), que
   * deja de verse pasado `usualMax`: más allá, ya no describe esta espera.
   */
  usualMin: 139,
  usualMax: 201,
  /**
   * El tope: 15 s por encima del plazo con que el servidor espera un arranque
   * en frío (`plazo_del_arranque_en_frio_s`, 225 s en la ficha de Mabel-Gemma4
   * v1, `backend/app/services/llm/motores.py`). A partir de aquí la espera
   * sí se da por fallida, con el aviso de siempre; antes, el servidor ya habrá
   * cortado con el suyo, que es el que el estudiante tiene que ver. Lo exige
   * `test_la_interfaz_espera_mas_que_el_servidor`, en el backend.
   *
   * Hasta el 2026-09-26 era 210 s, el arranque más lento medido (201,2 s) con
   * margen, y el adaptador se rendía mucho antes: 8 intentos de 10 s, que en la
   * medición cortaron uno de los cinco arranques a los 86 s. Desde las
   * decisiones del PO de ese día (cambio `seguridad-del-estudiante`, 9.4), el
   * adaptador espera hasta el plazo, que deja 24 s de holgura sobre el
   * arranque más lento, y este tope sube con él.
   *
   * NO es `LLM_TIMEOUT_MS` (180 000 en producción, confirmado por el PO el
   * 2026-09-26): ese es el de cada petición y el de las lecturas del stream, y
   * cada petición espera su respuesta como mucho lo que quede del plazo total. Lo que sí corta la espera antes, con su propio
   * aviso, es el saludo: viaja como JSON, sin latido, y Cloudflare corta a los
   * 125 s una respuesta que no ha empezado, así que en producción un saludo en
   * frío acaba en error antes de llegar aquí. Eso lo decide el PO.
   */
  cap: 240,
} as const

// ═══════════════════════════════════════════════════════════════════════

/**
 * Lo que se pinta cuando la cuenta atrás del caliente se agota, en lugar
 * de un «0 s».
 *
 * Un cero que no avanza es la señal más rápida de que una pantalla está
 * colgada, y aquí sería mentira: el modelo sigue trabajando. «ya casi»
 * admite que se pasó del objetivo sin prometer un segundo nuevo que
 * tampoco podríamos sostener. En el perfil frío no existe: allí «ya casi»
 * duraría minutos.
 */
export const COUNTDOWN_ALMOST_LABEL = 'ya casi'

// Va antes de las dos constantes de abajo, que la usan al cargarse el módulo.
const MINUTES_IN_WORDS = ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete']

/**
 * La indicación gruesa del perfil frío: cuánto SUELE DURAR un arranque, y
 * rotulada como tal («suele tardar 2–3 min»). No es el tiempo que queda.
 *
 * Es fija a propósito. No cuenta hacia atrás, así que no puede llegar a
 * cero ni quedarse en «ya casi»; y con cinco arranques medidos, cualquier
 * cifra más fina sería inventada. Va en el hueco donde el caliente cuenta
 * los segundos que faltan, y por eso lleva el «suele tardar» delante: una
 * cifra suelta se leería como lo que falta.
 *
 * Solo se ve mientras es cierta (`waitCountdownLabel`): no en «despertando»,
 * cuyo texto ya dice la duración en palabras (`COLD_WAIT_IN_WORDS`); no
 * pasado `COLD_WAIT_SECONDS.usualMax`, cuando la espera ya superó todo lo
 * medido; y no con el modelo ya listo. Se pinta fuera de la región viva: no
 * se anuncia.
 */
export const COLD_WAIT_HINT: string = coldWaitHint(
  COLD_WAIT_SECONDS.usualMin,
  COLD_WAIT_SECONDS.usualMax,
)

/**
 * La misma duración típica, en palabras, para decirla en voz alta una sola
 * vez: la dice el texto de «despertando», que es una región viva, y así
 * llega también a quien usa lector de pantalla sin anunciar ninguna cifra
 * («entre dos y tres minutos»).
 */
export const COLD_WAIT_IN_WORDS: string = coldWaitInWords(
  COLD_WAIT_SECONDS.usualMin,
  COLD_WAIT_SECONDS.usualMax,
)

/** El tramo en minutos redondeados, de menos a más. */
function coldWaitMinutes(minSeconds: number, maxSeconds: number): [number, number] {
  const from = Math.max(1, Math.round(minSeconds / 60))
  const to = Math.max(from, Math.round(maxSeconds / 60))
  return [from, to]
}

function coldWaitHint(minSeconds: number, maxSeconds: number): string {
  const [from, to] = coldWaitMinutes(minSeconds, maxSeconds)
  // Espacio de no separación: «2–3» y «min» no se parten en dos líneas.
  return from === to ? `suele tardar unos ${from}\u00a0min` : `suele tardar ${from}–${to}\u00a0min`
}

function coldWaitInWords(minSeconds: number, maxSeconds: number): string {
  const [from, to] = coldWaitMinutes(minSeconds, maxSeconds)
  // Más allá de siete minutos esto ya no es un arranque en frío que
  // explicar, y la cifra en palabras dejaría de existir en la tabla.
  const words = (minutes: number) =>
    MINUTES_IN_WORDS[Math.min(minutes, MINUTES_IN_WORDS.length - 1)]
  if (from === to) return from === 1 ? 'alrededor de un minuto' : `unos ${words(from)} minutos`
  return `entre ${words(from)} y ${words(to)} minutos`
}

/** Etapas de la cara de Mabel mientras piensa (`LayeredMabelAvatar`). */
export type ThinkingStage = 0 | 1 | 2 | 3

/** Los dos perfiles de espera. */
export type WaitProfile = 'warm' | 'cold'

/**
 * Las etapas de la espera, de la más temprana a la más tardía.
 *
 * Las comparten los dos perfiles —el diseño las agrupa en «pensando»,
 * «respuesta cuidadosa», «despertando o tardando» y «a punto de fallar»—,
 * y este orden es el que impide retroceder: al cambiar de perfil a mitad
 * de una espera se muestra la más tardía de las dos.
 *
 * Las dos del arranque en frío van detrás de las del caliente, salvo del
 * fallo. Así, si el `recheck()` descubre a los 22 s que el modelo estaba
 * despertando, «La respuesta está tardando» deja paso a la explicación; y
 * si el modelo termina de arrancar, sus textos no vuelven a «pensando».
 *
 * Hay UNA excepción, en `advanceWait`: el fallo (`stalled`) alcanzado con el
 * perfil caliente cede ante el frío. Ver allí.
 */
export const WAIT_STAGE_ORDER = [
  'thinking',
  'careful',
  'slow',
  'unusual',
  'waking',
  'stillWaking',
  'stalled',
] as const

export type WaitStage = (typeof WAIT_STAGE_ORDER)[number]

/** El perfil que toca con el estado vivo del modelo. */
export function waitProfileFor(status: LlmStatus): WaitProfile {
  // Solo `cold` es un arranque en frío. `down` y `unknown` se esperan con
  // el caliente: no hay motivo para prometer una espera larga, y `down`
  // ya tiene su propio aviso («Mabel no está disponible ahora»).
  return status === 'cold' ? 'cold' : 'warm'
}

/**
 * La etapa de un perfil a los `seconds` segundos.
 *
 * En frío, los segundos son los de toda la espera: el arranque empezó con
 * ella. En caliente, los que lleva el modelo listo (`advanceWait`).
 */
export function waitStageFor(profile: WaitProfile, seconds: number): WaitStage {
  if (profile === 'cold') {
    if (seconds < COLD_WAIT_SECONDS.stillWaking) return 'waking'
    if (seconds < COLD_WAIT_SECONDS.cap) return 'stillWaking'
    return 'stalled'
  }
  if (seconds < WAIT_STAGE_SECONDS.careful) return 'thinking'
  if (seconds < WAIT_STAGE_SECONDS.slow) return 'careful'
  if (seconds < WAIT_STAGE_SECONDS.unusual) return 'slow'
  if (seconds < WAIT_STAGE_SECONDS.stalled) return 'unusual'
  return 'stalled'
}

/** Si la etapa es propia del arranque en frío. */
export function isColdStage(stage: WaitStage): boolean {
  return stage === 'waking' || stage === 'stillWaking'
}

/** La más tardía de dos etapas. */
export function laterStage(a: WaitStage, b: WaitStage): WaitStage {
  return WAIT_STAGE_ORDER.indexOf(a) >= WAIT_STAGE_ORDER.indexOf(b) ? a : b
}

/**
 * La cara que corresponde a cada etapa (ver `LayeredMabelAvatar.css`).
 *
 * En caliente, la de siempre: 0 a 3 por los cortes. En frío, Mabel
 * despierta con la mirada alta y el parpadeo rápido (2) y, si tarda, con
 * la respiración larga (3), que es la cara que en su día se llamó
 * «despertando del descanso».
 */
const FACE_FOR_STAGE: Record<WaitStage, ThinkingStage> = {
  thinking: 0,
  careful: 1,
  slow: 2,
  unusual: 3,
  waking: 2,
  stillWaking: 3,
  stalled: 3,
}

export function thinkingStageFor(stage: WaitStage): ThinkingStage {
  return FACE_FOR_STAGE[stage]
}

/**
 * La etapa de la cara en el perfil caliente, para que cara y texto cuenten
 * lo mismo. Chat y Voz ya no la llaman con segundos: leen la cara de
 * `useEsperaDelModelo`, que conoce los dos perfiles. Queda para quien
 * necesite la del caliente a partir de los segundos, como sus pruebas.
 */
export function thinkingStage(elapsedSeconds: number): ThinkingStage {
  return thinkingStageFor(waitStageFor('warm', elapsedSeconds))
}

/** Lo que una espera ya mostró, para que no retroceda. */
export interface WaitProgress {
  /** El perfil del último paso. */
  profile: WaitProfile
  /** La etapa que se muestra: la más tardía alcanzada. */
  stage: WaitStage
  /** La cara que se muestra: la más tensa alcanzada. */
  face: ThinkingStage
  /**
   * Segundo de la espera en que el modelo pasó a estar listo. El reloj del
   * perfil caliente cuenta desde aquí: si un arranque en frío termina en el
   * segundo 90, sus cortes no pueden leerse contra esos 90 s —daría la
   * espera por fallida justo cuando la respuesta está a punto de llegar—.
   */
  warmSince: number
}

/**
 * Un paso de la espera: el perfil que toca ahora y los segundos que van.
 *
 * Pura y sin reloj propio, para que la regla de «no retroceder» se pueda
 * probar sin montar nada. `null` es una espera que empieza.
 *
 * «No retroceder» vale dentro de un mismo perfil, con UNA excepción: el
 * fallo del caliente cede ante el frío. `/llm/health` puede decir `cold`
 * tarde —con el modelo cargando, el sondeo puede expirar y dar `down`, o no
 * llegar y dar `unknown`—, y si llega pasado el corte de fallo del caliente,
 * «vuelve a intentarlo» ya se había dicho. Ese fallo era un diagnóstico
 * equivocado, y sostenerlo contradiría la regla más importante del perfil
 * frío: no dar por fallido un arranque normal antes del tope. Así que la
 * espera pasa a la etapa del frío que toca por el tiempo transcurrido, y la
 * cara con ella.
 */
export function advanceWait(
  prev: WaitProgress | null,
  profile: WaitProfile,
  seconds: number,
): WaitProgress {
  const warmSince =
    prev && prev.profile === 'cold' && profile === 'warm' ? seconds : (prev?.warmSince ?? 0)
  const current = waitStageFor(
    profile,
    profile === 'cold' ? seconds : Math.max(0, seconds - warmSince),
  )
  const warmFailureDisproved =
    prev !== null && prev.profile === 'warm' && profile === 'cold' && prev.stage === 'stalled'
  if (prev === null || warmFailureDisproved) {
    return { profile, stage: current, face: thinkingStageFor(current), warmSince }
  }
  return {
    profile,
    stage: laterStage(prev.stage, current),
    face: Math.max(prev.face, thinkingStageFor(current)) as ThinkingStage,
    warmSince,
  }
}
