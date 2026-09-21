import { describe, it, expect } from 'vitest'
import { plural, concordar } from '../plural'

/**
 * La concordancia de número en el panel.
 *
 * Qué protege. Esto estaba escrito dos veces con firmas distintas —una
 * recibía dos cadenas y la otra un objeto— y en el Resumen no se usaba
 * ninguna: escribía «1 calificaciones en 30 días».
 *
 * No es pedantería. El panel lo lee personal de bienestar que no construyó
 * el sistema, y «1 calificaciones» parece que algo se rompió.
 */
describe('plural', () => {
  it('con uno, singular', () => {
    expect(plural(1, 'calificación', 'calificaciones')).toBe('1 calificación')
  })

  it('con varios, plural', () => {
    expect(plural(3, 'calificación', 'calificaciones')).toBe('3 calificaciones')
  })

  it('con cero, plural — que es como se dice en español', () => {
    // «0 calificaciones», no «0 calificación».
    expect(plural(0, 'calificación', 'calificaciones')).toBe('0 calificaciones')
  })

  it('el defecto exacto que se arregla', () => {
    // El Resumen escribía esto a pelo con interpolación.
    expect(plural(1, 'calificación en 30 días', 'calificaciones en 30 días')).toBe(
      '1 calificación en 30 días',
    )
  })
})

describe('concordar', () => {
  it('devuelve solo la palabra, sin el número', () => {
    // Para cuando la cifra ya está en pantalla por su cuenta, como en las
    // tarjetas de indicador.
    expect(concordar(1, 'cuenta', 'cuentas')).toBe('cuenta')
    expect(concordar(5, 'cuenta', 'cuentas')).toBe('cuentas')
  })

  it('cero concuerda en plural', () => {
    expect(concordar(0, 'evento', 'eventos')).toBe('eventos')
  })
})
