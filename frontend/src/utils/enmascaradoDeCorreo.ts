/**
 * El correo enmascarado, con la misma regla que el backend (D-04).
 *
 * La barra lateral del panel enmascaraba el correo de quien la usa con su
 * propia función: pasaba la inicial a minúscula, no ocultaba una parte local
 * de una letra («a***@» reconstruye «a@») y devolvía el texto tal cual si no
 * había arroba (C-1 de la auditoría del 2026-09-20). No era una fuga —es el
 * correo propio—, pero eran dos reglas para lo mismo, y la de aquí podía
 * divergir en silencio de la que escribe la bitácora.
 *
 * La regla es la de `backend/app/core/enmascarado.py`, carácter por carácter:
 * la primera letra de la parte local, «***@» y el dominio, sin tocar las
 * mayúsculas; la parte local se oculta entera si tiene menos de dos
 * caracteres; y sin correo o sin arroba, «***@***».
 *
 * Los caracteres se cuentan por puntos de código, como Python (`[...local]`),
 * no por unidades de UTF-16 (`local.length`): para JavaScript un emoji mide
 * dos, y «😀@» se habría enmascarado como «\ud83d***@», medio emoji.
 *
 * Una tabla de casos común, `__pruebas__/enmascarado-de-correo.casos.json`, la
 * recorren las dos suites.
 */
export function enmascararCorreo(correo: string | null | undefined): string {
  if (!correo || !correo.includes('@')) return '***@***'
  const arroba = correo.indexOf('@')
  const local = correo.slice(0, arroba)
  const dominio = correo.slice(arroba + 1)
  const caracteres = [...local]
  if (caracteres.length < 2) return `***@${dominio}`
  return `${caracteres[0]}***@${dominio}`
}
