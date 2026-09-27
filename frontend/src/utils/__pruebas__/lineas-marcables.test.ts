import { describe, it, expect } from 'vitest'
import { esLineaMarcable, lineasUsables } from '../lineasMarcables'
import casos from './lineas-marcables.casos.json'

/**
 * Una sola regla de «línea marcable», la misma que el backend.
 *
 * Qué protege. Hasta el 2026-09-26 había tres reglas distintas: el backend
 * admitía 3 dígitos o de 7 a 12, el editor de Configuración solo de 7 a 12 y
 * el panel SOS 7 o más. Con las líneas que decidió el PO (123, 106, 155 y
 * Bienestar UMB), Mabel las nombraba todas y el panel SOS enseñaba solo la
 * larga: el estudiante al que Mabel le decía «llama a la 123» no la encontraba
 * al abrirlo, que es el fallo que se quiso cerrar el 2026-09-17.
 *
 * La tabla vive en un JSON que lee también
 * `backend/tests/test_lineas_de_crisis_en_el_prompt.py::TestReglaMarcable`:
 * los dos lados prueban los mismos casos, sin copiarlos.
 */
describe('Regla de línea marcable', () => {
  it.each(casos.regla)('«$numero» → $marcable ($por_que)', ({ numero, marcable }) => {
    expect(
      esLineaMarcable(numero),
      `${JSON.stringify(numero)} tendría que dar ${marcable}, igual que en el backend`,
    ).toBe(marcable)
  })
})

describe('Lectura de las líneas configuradas', () => {
  // Lo que el panel SOS hace con lo que llega de `/system-config/sos`, igual
  // que `_lineas_usables` en el chat: si los dos leen distinto, Mabel puede
  // nombrar una línea que el panel no enseña.
  it.each(casos.lectura)('$caso', ({ entrada, salida }) => {
    expect(lineasUsables(entrada)).toEqual(salida)
  })
})
