/**
 * Las comprobaciones del correo institucional, puras y sin saber de qué
 * universidad es: reciben los dominios que el servidor acepta (cambio
 * `institucion-en-un-sitio`). Quién los trae —el archivo de la institución o la
 * API— es asunto de `stores/institucionStore.ts`; cómo se usan en una pantalla,
 * de `hooks/useCorreoInstitucional.ts`.
 */

const PARTE_LOCAL = /^[a-zA-Z0-9._%+-]+$/

/**
 * ¿Es un correo de alguno de los dominios? El dominio tiene que ser EXACTAMENTE
 * uno de la lista: `ana@evil.academia.edu.co` o `ana@academia.edu.co.evil.com`
 * no pasan por contener el dominio. Sin distinguir mayúsculas ni espacios
 * alrededor en el dominio, y con la misma regla para la parte local que el
 * servidor (`schemas/auth.validar_correo_institucional`).
 */
export function esCorreoInstitucional(correo: string, dominios: readonly string[]): boolean {
  const limpio = correo.trim()
  const arroba = limpio.indexOf('@')
  if (arroba < 0 || !PARTE_LOCAL.test(limpio.slice(0, arroba))) return false
  const suyo = limpio.slice(arroba + 1).toLowerCase()
  return dominios.some((dominio) => dominio.toLowerCase() === suyo)
}

/** «@a», «@a o @b», «@a, @b o @c»: cómo nombra el error los dominios que valen. */
export function etiquetaDeDominios(dominios: readonly string[]): string {
  const arrobas = dominios.map((dominio) => `@${dominio}`)
  if (arrobas.length <= 1) return arrobas.join('')
  return `${arrobas.slice(0, -1).join(', ')} o ${arrobas[arrobas.length - 1]}`
}

/** Un correo de ejemplo para un `placeholder`: `usuario@` + el primer dominio. */
export function ejemploDeCorreo(usuario: string, dominios: readonly string[]): string {
  return dominios.length > 0 ? `${usuario}@${dominios[0]}` : usuario
}
