/**
 * Las marcas de los ejes de las gráficas del panel.
 *
 * Tres defectos que se leían como datos (cambio `repaso-del-panel`):
 *
 * - **DEF-10**: el eje del tiempo de respuesta marcaba «1 s, 1 s, 0 s, 0 s».
 *   Recharts ponía marcas cada medio segundo y el formateador las redondeaba a
 *   segundos enteros. Aquí las marcas se eligen en pasos que el formato puede
 *   escribir sin repetirse: décimas cuando el máximo es pequeño, segundos
 *   enteros cuando no.
 * - **Personas con decimales**: el eje de usuarios activos marcaba «2,25» y
 *   «0,75» usuarios. Una serie que cuenta no admite decimales en su eje.
 * - **Miles sin separador**: «24000» fragmentos, pegados a la etiqueta del eje.
 */

const LOCALE = 'es-CO'

/** Los pasos posibles entre marcas de un eje de tiempo, en milisegundos. */
const PASOS_DE_TIEMPO_MS = [100, 200, 500, 1000, 2000, 5000, 10000, 20000, 30000, 60000, 120000]

/** Cuántos tramos caben en el eje como mucho, sin que las marcas se amontonen. */
const TRAMOS_MAXIMOS = 5

export interface EjeDeSegundos {
  /** Las marcas, en milisegundos, de 0 al primer múltiplo del paso ≥ el máximo. */
  marcas: number[]
  /** Cómo se escribe cada marca: «0,5 s» o «2 s». */
  formato: (ms: number) => string
}

/**
 * El eje de un tiempo medido en milisegundos y escrito en segundos.
 *
 * Se elige el paso más pequeño que deja como mucho cinco tramos. Con un paso
 * de menos de un segundo, las marcas llevan un decimal; con uno de un segundo
 * o más, ninguno. Así dos marcas nunca se escriben igual.
 */
export function ejeDeSegundos(maximoMs: number): EjeDeSegundos {
  const maximo = Number.isFinite(maximoMs) && maximoMs > 0 ? maximoMs : 1000
  const paso =
    PASOS_DE_TIEMPO_MS.find((p) => Math.ceil(maximo / p) <= TRAMOS_MAXIMOS) ??
    Math.ceil(maximo / TRAMOS_MAXIMOS / 60000) * 60000
  const tramos = Math.max(1, Math.ceil(maximo / paso))
  const marcas = Array.from({ length: tramos + 1 }, (_, i) => i * paso)
  const decimales = paso < 1000 ? 1 : 0
  const numero = new Intl.NumberFormat(LOCALE, {
    minimumFractionDigits: decimales,
    maximumFractionDigits: decimales,
  })
  return { marcas, formato: (ms: number) => `${numero.format(ms / 1000)} s` }
}

/** El objetivo del tiempo de respuesta (mediana de 20 s, criterio de la tesis). */
export const REFERENCIA_DE_LATENCIA_MS = 20000

/**
 * El eje del tiempo de respuesta, con la referencia de 20 s siempre dentro.
 *
 * Lo comparten el Resumen y Métricas → Rendimiento. Recharts descarta una línea
 * de referencia que cae fuera del eje, y el Resumen calculaba el suyo solo con
 * los datos: con una media de 12 s acababa en 15 s y la línea de 20 s no se
 * pintaba, justo cuando el objetivo se cumplía (revisión de código de la rama
 * `repaso-del-panel`, hallazgo 2).
 */
export function ejeDeLatencia(
  valoresMs: ReadonlyArray<number | null | undefined>,
  referenciaMs: number = REFERENCIA_DE_LATENCIA_MS,
): EjeDeSegundos {
  const maximo = valoresMs.reduce<number>(
    (m, v) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(m, v) : m),
    0,
  )
  return ejeDeSegundos(Math.max(maximo, referenciaMs))
}

const MILES = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 2 })

/** «24.000», «1.234,5»: el número con el separador de miles de Colombia. */
export function formatoDeMiles(valor: number): string {
  return Number.isFinite(valor) ? MILES.format(valor) : String(valor)
}

/**
 * ¿Toda la serie son números enteros? Entonces cuenta algo —personas,
 * eventos, conversaciones— y su eje no debe marcar decimales.
 */
export function sonEnteros(datos: Array<Record<string, unknown>>, claves: string[]): boolean {
  return datos.every((fila) =>
    claves.every((clave) => {
      const v = fila[clave]
      return v == null || (typeof v === 'number' && Number.isInteger(v))
    }),
  )
}

/**
 * El ancho, en píxeles, que necesita el eje vertical para su marca más larga y,
 * si la hay, su etiqueta girada. Sin esto la etiqueta pisaba los números en
 * cuanto pasaban de cuatro cifras («Fragmentos de texto» sobre «24000»).
 */
export function anchoDelEje(marcasEscritas: string[], conEtiqueta: boolean): number {
  const masLarga = marcasEscritas.reduce((m, t) => Math.max(m, t.length), 1)
  return Math.max(32, Math.round(masLarga * 6.5) + 10) + (conEtiqueta ? 16 : 0)
}
