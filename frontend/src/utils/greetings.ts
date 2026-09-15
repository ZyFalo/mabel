// Time-of-day personalised greetings for the Home landing.
//
// Strategy: hardcoded phrase pool (no DB query) selected randomly per page
// load and stabilised with `useMemo` at the call site. Browser time is the
// source of truth — reflects the user's real local hour even if they're
// travelling or on a different timezone than the backend.
//
// Tone guidelines applied to every phrase:
//   - Spanish (es-CO), tildes correctas
//   - Género-neutral (sin "lista/listo")
//   - Cálido y empático, sin clichés ni signos de exclamación múltiples
//   - 1 frase corta (cabe en un H1 32px sin saltar línea)
//   - Mabel acompaña, no anima a la fuerza — especialmente en la noche
//
// Regla añadida 2026-09-15 al ampliar el repertorio: **nunca presuponer el
// estado de ánimo**. Quien abre Mabel puede estar llegando mal, y es el caso
// que gobierna la redacción. Por eso no hay «¡Qué alegría verte!» (a quien
// llega mal le suena sordo) ni «Sé que ha sido un día duro» (no lo sabemos).
// Lo que sí puede afirmar Mabel es su propio estado —que está aquí, que
// escucha, que no tiene prisa— porque eso es verdad a cualquier hora.
// Tampoco hay consejos: «respira», «descansa» o «tómalo con calma» son
// instrucciones, y una instrucción en el saludo llega antes de que el
// estudiante haya dicho una sola palabra.

export type GreetingPeriod = 'morning' | 'afternoon' | 'evening' | 'late_night'

/**
 * Tope de caracteres de una frase, contando `{name}` como los ~6 de un
 * nombre de pila típico. La referencia del PO es «Hola, {name}. ¿Cómo estuvo
 * tu día?» (34) como largo máximo cómodo en el H1 de 32 px; el tope deja
 * cuatro caracteres de holgura para el puñado de frases heredadas que ya
 * estaban un pelo por encima.
 */
export const MAX_GREETING_LENGTH = 38

const MORNING: ReadonlyArray<string> = [
  'Buenos días, {name}.',
  'Hola, {name}. ¿Cómo amaneciste?',
  'Buen día, {name}.',
  'Hola, {name}. Empezamos el día.',
  'Buenos días, {name}. ¿Cómo te sientes?',
  'Hola, {name}. ¿Qué tal va tu mañana?',
  'Me alegra verte, {name}.',
  'Buenos días, {name}. Aquí estoy.',
  'Hola, {name}. Un nuevo día contigo.',
  '{name}, qué bueno verte temprano.',
  '¡Buenos días, {name}!',
  'Buenos días, {name}. Sin prisa.',
  'Hola, {name}. ¿Con qué llegas hoy?',
  '{name}, aquí estoy desde temprano.',
  'Buen día, {name}. Te escucho.',
  'Hola, {name}. ¿Cómo vas?',
  '{name}, buenos días. ¿Hablamos?',
  'Hola, {name}. Tómate tu tiempo.',
  'Buenos días, {name}. Te acompaño.',
  'Hola, {name}. ¿Qué tienes en mente?',
  '{name}, empezamos por donde quieras.',
  '{name}, gracias por pasar.',
  'Buenos días, {name}. ¿Qué tal?',
  'Hola, {name}. Empecemos con calma.',
  '{name}, buenos días. Aquí me tienes.',
  'Buenos días. ¿Cómo va todo?',
]

const AFTERNOON: ReadonlyArray<string> = [
  'Buenas tardes, {name}.',
  'Hola, {name}. ¿Cómo va el día?',
  'Hola, {name}. ¿Cómo te sientes?',
  'Buenas tardes, {name}. ¿Qué tal todo?',
  '{name}, me alegra verte por aquí.',
  'Hola, {name}. Tómate un respiro.',
  '{name}, ¿quieres hablar?',
  'Hola, {name}. Aquí estoy para ti.',
  '{name}, qué bueno tenerte de vuelta.',
  'Hola, {name}. ¿Cómo va la tarde?',
  'Buenas tardes, {name}. Te escucho.',
  'Hola, {name}. ¿Cómo vas hasta ahora?',
  '{name}, aquí estoy. Sin prisa.',
  'Buenas tardes, {name}. ¿Hablamos?',
  '{name}, ¿cómo va todo por ahí?',
  '{name}, buenas tardes. Te acompaño.',
  'Hola, {name}. Cuéntame lo que quieras.',
  'Buenas tardes, {name}. Aquí estoy.',
  '{name}, ¿cómo te ha ido hoy?',
  'Hola, {name}. Tomémonos un momento.',
  '{name}, ¿qué me cuentas?',
  'Hola, {name}. Este rato es tuyo.',
  '{name}, aquí me tienes.',
  'Hola, {name}. ¿Por dónde empezamos?',
  'Buenas tardes. Aquí estoy.',
  '¿Cómo va la tarde?',
]

const EVENING: ReadonlyArray<string> = [
  'Buenas noches, {name}.',
  'Hola, {name}. ¿Cómo estuvo tu día?',
  '{name}, ¿cómo te sientes esta noche?',
  'Buenas noches, {name}. Aquí estoy.',
  '{name}, qué bueno verte esta noche.',
  '{name}, ¿quieres conversar un rato?',
  'Buenas noches, {name}. Sin prisa.',
  'Hola, {name}. ¿Qué llevas en mente?',
  '{name}, gracias por venir.',
  'Buenas noches, {name}. Te escucho.',
  'Hola, {name}. ¿Cómo cerramos el día?',
  '{name}, buenas noches. Te acompaño.',
  'Hola, {name}. Aquí estoy, sin apuros.',
  'Buenas noches, {name}. ¿Cómo vas?',
  '{name}, este rato es tuyo.',
  'Hola, {name}. ¿Qué tal estuvo hoy?',
  'Buenas noches, {name}. ¿Hablamos?',
  '{name}, aquí me tienes esta noche.',
  'Hola, {name}. Cuéntame si quieres.',
  '{name}, ¿qué te dejó el día?',
  'Hola, {name}. Aquí sigo.',
  'Buenas noches, {name}. Con calma.',
  '{name}, ¿hay algo que quieras contar?',
  'Hola, {name}. Te leo cuando quieras.',
  'Buenas noches. ¿Cómo estuvo el día?',
]

/**
 * Madrugada (00–04). Antes caía en el repertorio de la noche, y a las tres de
 * la mañana no es la misma persona que a las ocho de la tarde: lo más probable
 * es que no pueda dormir.
 *
 * Tres reglas propias de esta franja, más estrictas que las generales:
 *   1. Reconocer la hora, no dramatizarla. «Madrugada» y «a esta hora» sí;
 *      «qué noche tan larga» no, porque afirma un sufrimiento que no consta.
 *   2. No preguntar por qué sigue despierto. Ni «¿estás bien?», ni «¿te pasa
 *      algo?», ni «¿qué te tiene despierto?»: a esa hora una pregunta así
 *      pide cuentas. Tampoco «deberías descansar» ni consejos de sueño —
 *      culpabilizan a quien lleva horas intentándolo.
 *   3. Presencia serena y sin prisa. Lo único que Mabel afirma es que está,
 *      que hay tiempo y que no hay nada que explicar.
 */
const LATE_NIGHT: ReadonlyArray<string> = [
  '{name}, aquí estoy a esta hora.',
  '{name}, la noche va lenta. Aquí estoy.',
  'Hola, {name}. Sin prisa, a esta hora.',
  '{name}, te acompaño esta madrugada.',
  '{name}, buenas noches. O madrugada.',
  'Hola, {name}. Yo también estoy aquí.',
  '{name}, sé que es tarde. Aquí estoy.',
  'Hola, {name}. Tenemos tiempo.',
  '{name}, no hay apuro. Te escucho.',
  '{name}, a esta hora también estoy.',
  '{name}, aquí estoy hasta que quieras.',
  '{name}, qué bueno que estés por aquí.',
  'Hola, {name}. Cuéntame lo que sea.',
  '{name}, esta hora es tuya también.',
  'Hola, {name}. Te acompaño un rato.',
  '{name}, gracias por entrar.',
  'Hola, {name}. Aquí no hay reloj.',
  '{name}, en la madrugada también estoy.',
  'Hola, {name}. Ve a tu ritmo.',
  '{name}, aquí estoy. Nada que explicar.',
  'Hola, {name}. Me quedo por aquí.',
  'Buenas noches, {name}. Aquí sigo.',
  'Hola, {name}. La madrugada no apura.',
  '{name}, qué bueno leerte a esta hora.',
  'Aquí estoy, a esta hora también.',
  'Sin prisa. Te acompaño.',
]

export const GREETING_POOLS: Record<GreetingPeriod, ReadonlyArray<string>> = {
  morning: MORNING,
  afternoon: AFTERNOON,
  evening: EVENING,
  late_night: LATE_NIGHT,
}

/**
 * Map a 0–23 hour to one of four time buckets. Late night (00–04) has its own
 * pool since 2026-09-15: folding it into `evening` made Mabel greet a student
 * who can't sleep at 3am the same way she greets one winding down at 8pm.
 */
export function getGreetingPeriod(hour: number): GreetingPeriod {
  if (hour >= 5 && hour < 12) return 'morning'
  if (hour >= 12 && hour < 19) return 'afternoon'
  if (hour >= 19 && hour < 24) return 'evening'
  return 'late_night'
}

/**
 * Pick a random greeting for the current time and substitute `{name}` with
 * the provided first name. Pass a `Date` for testing — otherwise `new Date()`.
 *
 * Random selection uses `Math.random()`; we don't seed by date because we
 * WANT variety across page loads (matches the Claude.ai pattern).
 *
 * Some phrases carry no `{name}` on purpose: `Home` falls back to the literal
 * "estudiante" when the account has no display name, and "Hola, estudiante."
 * reads worse than a greeting that simply doesn't name anyone. In those the
 * `replace` is a no-op.
 */
export function getTimedGreeting(name: string, date: Date = new Date()): string {
  const pool = GREETING_POOLS[getGreetingPeriod(date.getHours())]
  const phrase = pool[Math.floor(Math.random() * pool.length)]
  return phrase.replace('{name}', name)
}
