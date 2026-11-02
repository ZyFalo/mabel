/**
 * «1 cuenta actualizada» / «3 cuentas actualizadas».
 *
 * Estaba escrito dos veces con firmas DISTINTAS —Usuarios recibía dos
 * cadenas sueltas y la página de carga de los datos del estudio un objeto
 * `{one, many}`—, así que ni siquiera se podían intercambiar. Y en el Resumen no se usaba
 * ninguna de las dos: escribía «1 calificaciones en 30 días».
 *
 * Por qué importa en este panel y no es una pedantería: lo lee personal de
 * bienestar que no construyó el sistema. «1 cuenta(s) omitida(s)» es
 * taquigrafía de informe técnico, y «1 calificaciones» parece que algo se
 * rompió. Quien mira está comprobando qué acaba de pasarle a un grupo de
 * estudiantes reales y merece una frase bien escrita.
 *
 * Se acepta la firma de `Users` —dos cadenas— porque es la de sus nueve
 * llamadas, que son la mayoría.
 *
 * Lo usan hoy dos ficheros: Users y Dashboard. La página de carga de los
 * datos del estudio, que también lo usaba, se retiró el 2026-10-18
 * (decisión 63).
 */
export function plural(cantidad: number, singular: string, pluralForma: string): string {
  return `${cantidad} ${cantidad === 1 ? singular : pluralForma}`
}

/**
 * Solo la palabra, sin el número delante.
 *
 * Para cuando la cifra ya está en pantalla por su cuenta —una tarjeta de
 * indicador, por ejemplo— y solo hace falta concordar lo que la acompaña.
 */
export function concordar(cantidad: number, singular: string, pluralForma: string): string {
  return cantidad === 1 ? singular : pluralForma
}

export default plural
