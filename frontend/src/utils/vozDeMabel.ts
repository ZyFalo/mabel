/**
 * La voz de Mabel: una sola regla, femenina por defecto y sin selector
 * (decisión 24 del PO, 2026-10-13; cambio `pulido-del-estudiante`).
 *
 * La usan la reproducción (`hooks/useTts`) y «Probar voz» de Ajustes. Hasta el
 * 2026-10-17 cada una elegía con su regla (DEF-12) y ninguna distinguía el
 * género, que la Web Speech API no expone: con las voces de Chrome en un Mac la
 * reproducción tomaba la primera de México, «Eddy», y con las de Edge la primera
 * «Online», «Alvaro».
 *
 * La regla, en orden:
 *
 * 1. Una voz en español cuyo nombre es de una voz femenina conocida (y no de
 *    una masculina conocida). Entre ellas, primero las de Colombia, luego las
 *    del resto de Latinoamérica, luego las de España; dentro de cada grupo, las
 *    de calidad («natural», «neural», «online», «premium», «mejorada») antes que
 *    las demás, y las robóticas (Flo, Sandy, Shelley, Grandma) al final; y si
 *    empatan, la que el navegador lista antes.
 * 2. Si no hay ninguna conocida, la regla de antes sobre las que no son
 *    masculinas conocidas (Chrome en Android no da nombres de persona).
 * 3. Si solo hay masculinas, la regla de antes sobre todas: mejor una voz que
 *    ninguna.
 *
 * Es una heurística por nombre, y en un aparato real queda sin comprobar
 * (decisión 23). Los nombres son los que dan macOS e iOS, Windows y Edge, y las
 * voces de Google de Chrome; se comparan sin tildes y palabra a palabra.
 */

// Las voces «Online (Natural)» de Edge en español, una femenina y una
// masculina por país; las de Windows (Helena, Laura, Sabina; Pablo, Raul); las
// de macOS e iOS (Paulina, Mónica, Marisol, Angélica, Soledad, Isabela,
// Francisca; Jorge, Juan, Diego), y las de Eloquence (Flo, Sandy, Shelley,
// Grandma; Eddy, Reed, Rocko, Grandpa).
const FEMENINAS = new Set([
  'salome', // Colombia
  'dalia', // México
  'paloma', // Estados Unidos
  'elena', // Argentina
  'sofia', // Bolivia
  'catalina', // Chile
  'maria', // Costa Rica
  'belkys', // Cuba
  'ramona', // República Dominicana
  'andrea', // Ecuador
  'elvira', // España
  'ximena', // España
  'teresa', // Guinea Ecuatorial
  'marta', // Guatemala
  'karla', // Honduras
  'yolanda', // Nicaragua
  'margarita', // Panamá
  'camila', // Perú
  'karina', // Puerto Rico
  'tania', // Paraguay
  'lorena', // El Salvador
  'valentina', // Uruguay
  'paola', // Venezuela
  'helena',
  'laura',
  'sabina',
  'paulina',
  'monica',
  'marisol',
  'angelica',
  'soledad',
  'isabela',
  'francisca',
  'flo',
  'sandy',
  'shelley',
  'grandma',
])

const MASCULINAS = new Set([
  'gonzalo',
  'jorge',
  'alonso',
  'tomas',
  'lorenzo',
  'juan',
  'manuel',
  'emilio',
  'luis',
  'alvaro',
  'javier',
  'andres',
  'carlos',
  'federico',
  'roberto',
  'alex',
  'victor',
  'mario',
  'rodrigo',
  'mateo',
  'sebastian',
  'pablo',
  'raul',
  'diego',
  'eddy',
  'reed',
  'rocko',
  'grandpa',
])

/** Las de Eloquence en macOS: se entienden, pero suenan a máquina. */
const ROBOTICAS = new Set([
  'flo',
  'sandy',
  'shelley',
  'grandma',
  'grandpa',
  'eddy',
  'reed',
  'rocko',
])

const DE_CALIDAD = /natural|neural|online|premium|enhanced|mejorada/i

function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
}

function palabras(nombre: string): string[] {
  return normalizar(nombre)
    .split(/[^a-z]+/)
    .filter(Boolean)
}

/** Las voces de Google de Chrome en español («Google español…») son femeninas. */
function esDeGoogleEnEspanol(nombre: string): boolean {
  return normalizar(nombre).startsWith(normalizar('Google español'))
}

function esFemenina(v: SpeechSynthesisVoice): boolean {
  const p = palabras(v.name)
  if (p.some((x) => MASCULINAS.has(x))) return false
  return esDeGoogleEnEspanol(v.name) || p.some((x) => FEMENINAS.has(x))
}

function esMasculina(v: SpeechSynthesisVoice): boolean {
  return palabras(v.name).some((x) => MASCULINAS.has(x))
}

function idioma(v: SpeechSynthesisVoice): string {
  return v.lang.toLowerCase().replace('_', '-')
}

/** 0 Colombia · 1 resto de Latinoamérica · 2 España o sin país. */
function grupoDeIdioma(v: SpeechSynthesisVoice): number {
  const l = idioma(v)
  if (l === 'es-co') return 0
  if (l === 'es-es' || l === 'es') return 2
  return 1
}

/** 0 de calidad · 1 corriente · 2 robótica. */
function grupoDeCalidad(v: SpeechSynthesisVoice): number {
  if (DE_CALIDAD.test(v.name)) return 0
  if (palabras(v.name).some((x) => ROBOTICAS.has(x))) return 2
  return 1
}

/** La regla de antes del 2026-10-17, sin género. */
function reglaDeAntes(voces: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  return (
    voces.find((v) => /natural|neural|online/i.test(v.name)) ||
    voces.find((v) => idioma(v) === 'es-co') ||
    voces.find((v) => idioma(v) === 'es-mx') ||
    voces.find((v) => idioma(v) === 'es-us') ||
    voces[0] ||
    null
  )
}

/** La voz de Mabel entre las que ofrece el navegador, o `null` si no hay en español. */
export function elegirVoz(voces: readonly SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  const enEspanol = voces.filter((v) => idioma(v).startsWith('es'))
  if (enEspanol.length === 0) return null

  const femeninas = enEspanol
    .map((v, orden) => ({ v, orden }))
    .filter(({ v }) => esFemenina(v))
    .sort(
      (a, b) =>
        grupoDeIdioma(a.v) - grupoDeIdioma(b.v) ||
        grupoDeCalidad(a.v) - grupoDeCalidad(b.v) ||
        a.orden - b.orden,
    )
  if (femeninas.length > 0) return femeninas[0].v

  return reglaDeAntes(enEspanol.filter((v) => !esMasculina(v))) ?? reglaDeAntes(enEspanol)
}

/** La voz de Mabel en este navegador, ahora (la lista puede llegar tarde). */
export function vozDeMabel(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null
  return elegirVoz(window.speechSynthesis.getVoices())
}

/**
 * Espera a que el navegador tenga su lista de voces, como mucho `ms`.
 *
 * En Chrome la primera consulta devuelve una lista vacía y las voces llegan
 * después, con `voiceschanged`: medido en un Mac el 2026-12-02, 0 voces y,
 * 296 ms más tarde, 180. Sin esperarla, la primera frase de Mabel salía con la
 * voz por defecto del sistema y no con la suya. Consultar la lista es además
 * lo que pone a Chrome a cargarla. Donde no existe ese evento (o en los dobles
 * de las pruebas), no hay nada que esperar. Devuelve `null` cuando no hay nada
 * que esperar, para que quien la llama no difiera la voz sin necesidad.
 */
export function esperarVoces(ms = 1000): Promise<void> | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null
  const sintesis = window.speechSynthesis
  if (sintesis.getVoices().length > 0 || !('onvoiceschanged' in sintesis)) return null
  // Una sola espera por navegador, compartida por quien llegue mientras dura:
  // si las voces no llegaron a tiempo una vez, esperar otra no las trae.
  if (vocesYaEsperadas.has(sintesis)) return null
  const enCurso = esperasDeVoces.get(sintesis)
  if (enCurso) return enCurso
  const espera = new Promise<void>((resolve) => {
    const listo = () => {
      window.clearTimeout(tope)
      sintesis.removeEventListener('voiceschanged', listo)
      vocesYaEsperadas.add(sintesis)
      resolve()
    }
    const tope = window.setTimeout(listo, ms)
    sintesis.addEventListener('voiceschanged', listo)
  })
  esperasDeVoces.set(sintesis, espera)
  return espera
}
const esperasDeVoces = new WeakMap<SpeechSynthesis, Promise<void>>()
const vocesYaEsperadas = new WeakSet<SpeechSynthesis>()

/**
 * Qué decirle al estudiante cuando la voz de Mabel no pudo sonar (2026-12-02).
 *
 * Hasta entonces el fallo solo quedaba en la consola, y quien esperaba oírla no
 * sabía por qué callaba. El más común es `not-allowed`: Chrome no deja hablar a
 * una página hasta que se la toca, y al recargar el modo voz el saludo quedaba
 * escrito y mudo. Sin síntesis de voz, el texto es el del Manual de Usuario.
 */
export function avisoDeVozFallida(codigo: string): string {
  if (codigo === 'no-disponible') return 'La síntesis de voz no está disponible en este navegador.'
  if (codigo === 'not-allowed') {
    return 'El navegador no dejó que Mabel hablara todavía. Toca la pantalla y la escucharás en su próxima respuesta.'
  }
  return 'No pudimos reproducir la voz de Mabel. Su respuesta está escrita en pantalla.'
}

/**
 * Un enunciado con la voz de Mabel: la voz, el idioma, la velocidad y el tono
 * con que habla en el chat y en el modo voz. «Probar voz» usa este mismo, para
 * que el ejemplo suene como ella.
 */
export function crearEnunciado(
  texto: string,
  voz: SpeechSynthesisVoice | null = vozDeMabel(),
): SpeechSynthesisUtterance {
  const enunciado = new SpeechSynthesisUtterance(texto)
  enunciado.lang = 'es-CO'
  enunciado.rate = 0.95
  enunciado.pitch = 1
  enunciado.volume = 1
  if (voz) enunciado.voice = voz
  return enunciado
}
