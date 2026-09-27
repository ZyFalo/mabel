import { describe, it, expect } from 'vitest'
import { FALLBACK_NUMBERS } from '../sos/lineasDeRespaldo'

/**
 * El respaldo del panel SOS es lo ÚNICO que ve un estudiante en crisis
 * cuando la configuración está vacía o el endpoint falla. Hasta el
 * 2026-09-19 eran dos números largos que nadie verificó: ninguno aparecía
 * en el directorio del Minsalud, ni en el de la Secretaría de Salud de
 * Bogotá, ni en el del ICBF, y uno iba rotulado con el nombre de una
 * entidad que no era la suya.
 *
 * Que un número sea REAL no se puede comprobar desde una prueba. Lo que sí
 * se puede fijar es la regla que lo hace improbable, la misma que vigila
 * `backend/tests/test_lineas_de_crisis_en_el_prompt.py`: líneas cortas
 * nacionales, tres dígitos, gratuitas, 24/7, que no dependen de que nadie
 * mantenga vivo un 018000.
 */
describe('Respaldo de líneas de crisis', () => {
  it('nunca está vacío', () => {
    expect(FALLBACK_NUMBERS.length).toBeGreaterThan(0)
  })

  it.each(FALLBACK_NUMBERS)('«$name» es una línea corta nacional', ({ name, number }) => {
    expect(
      number,
      `«${name}» usa ${number}: el respaldo tiene que ser una línea corta nacional de ` +
        `tres dígitos, no un número largo que alguien tenga que mantener. Si de verdad ` +
        `hace falta uno largo, verifícalo contra el Minsalud y cambia también esta prueba.`,
    ).toMatch(/^\d{3}$/)
  })

  it('coincide con el respaldo del backend', () => {
    // Las dos pantallas tienen que decir lo mismo cuando algo va mal: el
    // panel que el estudiante abre y lo que Mabel nombra en el chat.
    // Duplicado a propósito (dos lenguajes), así que aquí queda la lista
    // literal y en `chat_service.py` la suya; el backend lee este archivo y
    // compara las dos (`TestCoherenciaConElPanel`).
    //
    // La 155 entra el 2026-09-26: la nombra el prompt fijo del fine-tune, que
    // no se puede tocar, y con la configuración vacía Mabel derivaba a una
    // línea que el panel no tenía.
    expect(FALLBACK_NUMBERS.map((l) => l.number)).toEqual(['106', '123', '155'])
  })
})
