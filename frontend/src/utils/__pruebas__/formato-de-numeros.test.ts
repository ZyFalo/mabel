import { describe, it, expect } from 'vitest'

import { conDecimales, porcentaje } from '../formatoDeNumeros'

/**
 * Los decimales del panel llevan coma (cambio `repaso-del-panel`): con
 * `toFixed` salía «4.50» en Métricas y «4,50» en el Resumen para la misma
 * media, y «0.034» junto a una ayuda que dice «0,05».
 */
describe('Los números del panel', () => {
  it('escriben la coma decimal y el número exacto de decimales', () => {
    expect(conDecimales(4.5, 2)).toBe('4,50')
    expect(conDecimales(0.034, 3)).toBe('0,034')
    expect(conDecimales(18, 1)).toBe('18,0')
  })

  it('separan los miles con punto', () => {
    expect(conDecimales(1234.5, 1)).toBe('1.234,5')
  })

  it('un porcentaje va con su espacio y su signo', () => {
    expect(porcentaje(12.345)).toBe('12,3 %')
    expect(porcentaje(0.5, 2)).toBe('0,50 %')
  })
})
