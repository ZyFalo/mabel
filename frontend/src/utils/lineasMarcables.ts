/**
 * Qué número de una línea de crisis se puede marcar. Una sola regla para el
 * panel SOS y el editor de Configuración, la misma que el backend.
 *
 * Por qué existe (2026-09-26, cambio `seguridad-del-estudiante`). Había tres
 * reglas distintas:
 * - el backend, al guardar y al leer, admitía 3 dígitos o de 7 a 12;
 * - el editor de Configuración, de 7 a 12;
 * - y el panel SOS, 7 o más.
 * Con las líneas que decidió el PO (123, 106, 155 y Bienestar UMB), Mabel
 * nombraba las cuatro y el panel SOS enseñaba solo la de Bienestar. Es el fallo
 * que se quiso cerrar el 2026-09-17: Mabel decía «llama a la 123» y el
 * estudiante no la encontraba al abrir el panel. El editor, además, no dejaba
 * guardar una línea de tres dígitos.
 *
 * El backend tiene su copia en `_PHONE_RE` (`app/services/admin/config_service.py`,
 * al guardar) y en `_LINEA_MARCABLE_RE` y `_lineas_usables`
 * (`app/services/chat/lineas_de_crisis.py`, al leer). Las dos suites recorren la misma
 * tabla de casos, `utils/__pruebas__/lineas-marcables.casos.json`: si un lado
 * cambia su regla, falla con el caso concreto.
 */

export interface LineaDeCrisis {
  name: string
  number: string
}

// Tres dígitos (las líneas cortas nacionales: 123, 106, 155) o de siete a
// doce (un fijo o un celular). De 4 a 6 no hay números en Colombia: ahí solo
// caen erratas. En JavaScript `\d` es solo 0-9, que es lo que marca un enlace
// `tel:`; el backend lo fuerza con `re.ASCII`.
const LINEA_MARCABLE = /^(\d{3}|\d{7,12})$/

/**
 * ¿Se puede marcar este número tal cual? Solo dígitos, sin espacios ni signos.
 * Es una regla de formato: que la línea exista lo comprueba una persona contra
 * su fuente oficial.
 */
export function esLineaMarcable(numero: string): boolean {
  return LINEA_MARCABLE.test(numero)
}

/**
 * ¿Es un espacio para alguno de los dos lados? `trim()` de JavaScript quita
 * U+FEFF y deja U+0085 y U+001C-U+001F; `strip()` de Python, al revés. Con una
 * sola de las dos definiciones, una línea podía servirle al chat y no al panel
 * SOS (validación de ⑦, C6): los dos lados recortan la unión.
 */
function esEspacio(caracter: string): boolean {
  const codigo = caracter.charCodeAt(0)
  return /\s/.test(caracter) || (codigo >= 0x1c && codigo <= 0x1f) || codigo === 0x85
}

/** Quita los espacios de los extremos, con la misma definición que el backend (`_recortar`). */
export function recortar(texto: string): string {
  let inicio = 0
  let fin = texto.length
  while (inicio < fin && esEspacio(texto[inicio])) inicio++
  while (fin > inicio && esEspacio(texto[fin - 1])) fin--
  return texto.slice(inicio, fin)
}

/**
 * Las líneas de la configuración que un estudiante podría marcar de verdad.
 *
 * Lee igual que `_lineas_usables` del chat, y tiene que seguir así: de eso
 * depende que Mabel no nombre una línea que el panel SOS no enseña. Descarta
 * lo que no es una entrada, lo que no tiene nombre y lo que no se puede marcar
 * —como el `POR_DEFINIR` que la línea de la universidad arrastra desde la
 * migración semilla—, y recorta los espacios de los extremos del nombre y del
 * número. Si no queda ninguna, devuelve la lista vacía: el respaldo lo pone
 * quien lee.
 */
export function lineasUsables(crudas: unknown): LineaDeCrisis[] {
  if (!Array.isArray(crudas)) return []
  const usables: LineaDeCrisis[] = []
  for (const entrada of crudas) {
    if (typeof entrada !== 'object' || entrada === null || Array.isArray(entrada)) continue
    const { name, number } = entrada as Record<string, unknown>
    if (typeof name !== 'string' || !recortar(name)) continue
    if (typeof number !== 'string') continue
    const numero = recortar(number)
    if (!esLineaMarcable(numero)) continue
    usables.push({ name: recortar(name), number: numero })
  }
  return usables
}
