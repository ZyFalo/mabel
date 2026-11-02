import { describe, it, expect } from 'vitest'
import { enmascararCorreo } from '../enmascaradoDeCorreo'
import tabla from './enmascarado-de-correo.casos.json'

/**
 * El enmascarado del panel aplica la regla del backend (C-1, cambio
 * `repaso-del-panel`).
 *
 * Qué protege: que los dos lados no vuelvan a separarse en silencio. La misma
 * tabla la recorre `backend/tests/test_email_masking.py::TestLaMismaTablaQueElPanel`:
 * un caso nuevo se escribe una vez y lo prueban los dos.
 */
describe('enmascararCorreo', () => {
  it.each(tabla.casos.map((c) => [c.por_que, c.correo, c.mascara] as const))(
    'cumple la tabla de casos compartida con el backend: %s',
    (_porQue, correo, mascara) => {
      expect(enmascararCorreo(correo)).toBe(mascara)
    },
  )

  it('la tabla tiene el caso que de verdad importa: una parte local de una letra', () => {
    // Si alguien recorta la tabla, la guarda de una letra se queda sin prueba.
    expect(tabla.casos.some((c) => c.correo === 'a@academia.umb.edu.co')).toBe(true)
  })
})
