/**
 * «1 cuenta actualizada» / «3 cuentas actualizadas».
 *
 * Estaba escrito dos veces con firmas DISTINTAS —`Users.tsx:132` recibía dos
 * cadenas sueltas y `StudyImports.tsx:1176` un objeto `{one, many}`—, así
 * que ni siquiera se podían intercambiar. Y en el Resumen no se usaba
 * ninguna de las dos: escribía «1 calificaciones en 30 días».
 *
 * Por qué importa en este panel y no es una pedantería: lo lee personal de
 * bienestar que no construyó el sistema. «1 cuenta(s) omitida(s)» es
 * taquigrafía de informe técnico, y «1 calificaciones» parece que algo se
 * rompió. Quien mira está comprobando qué acaba de pasarle a un grupo de
 * estudiantes reales y merece una frase bien escrita.
 *
 * Se acepta la firma de `Users` —dos cadenas— porque es la de sus nueve
 * llamadas, que son la mayoría; `StudyImports` conserva una envoltura porque
 * las suyas pasan `spec.unit`, un `{one, many}` que viene de la
 * especificación de cada formato.
 *
 * Lo usan hoy tres ficheros: Users, StudyImports y Dashboard.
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
