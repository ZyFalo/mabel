/**
 * Cómo se llama un tamaño del efecto (la d de Cohen), según la convención de
 * Cohen (1988): 0,2 pequeño, 0,5 mediano y 0,8 grande.
 *
 * Hasta el 2026-09-22 el panel lo etiquetaba UN ESCALÓN POR ENCIMA: llamaba
 * «mediano» a una d entre 0,2 y 0,5, y «grande» a cualquiera desde 0,5, y su
 * ayuda lo explicaba así. Una d de 0,55 se leía como efecto grande justo en la
 * pestaña que mira el jurado de la tesis. Ningún documento del proyecto
 * justificaba esos umbrales; el PO decidió volver a la convención.
 *
 * El signo no cuenta: el tamaño es |d|. Si el bienestar mejoró o empeoró lo
 * dice la diferencia de medias, que el panel pinta aparte.
 */
export type TamanoDelEfecto = 'insignificante' | 'pequeño' | 'mediano' | 'grande'

export function tamanoDelEfecto(d: number): TamanoDelEfecto {
  const tamano = Math.abs(d)
  if (tamano < 0.2) return 'insignificante'
  if (tamano < 0.5) return 'pequeño'
  if (tamano < 0.8) return 'mediano'
  return 'grande'
}
