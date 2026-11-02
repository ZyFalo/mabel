/**
 * Las comprobaciones del correo institucional, puras y sin saber de qué
 * universidad es: reciben los dominios que el servidor acepta (cambio
 * `institucion-en-un-sitio`). Quién los trae —el archivo de la institución o la
 * API— es asunto de `stores/institucionStore.ts`; cómo se usan en una pantalla,
 * de `hooks/useCorreoInstitucional.ts`.
 */

function escaparParaRegex(texto: string): string {
  return texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * ¿Es un correo de alguno de los dominios? El dominio tiene que ser EXACTAMENTE
 * uno de la lista: `ana@evil.academia.edu.co` o `ana@academia.edu.co.evil.com`
 * no pasan por contener el dominio. Sin distinguir mayúsculas ni espacios
 * alrededor, como lo normaliza el servidor.
 */
export function esCorreoInstitucional(correo: string, dominios: readonly string[]): boolean {
  const limpio = correo.trim().toLowerCase()
  return dominios.some((dominio) =>
    new RegExp(`^[a-z0-9._%+-]+@${escaparParaRegex(dominio.toLowerCase())}$`).test(limpio),
  )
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
