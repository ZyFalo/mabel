import { describe, expect, it } from 'vitest'
import { tamanoDelEfecto } from '../tamanoDelEfecto'

describe('el tamaño del efecto sigue la convención de Cohen', () => {
  it.each([
    [0, 'insignificante'],
    [0.19, 'insignificante'],
    [0.2, 'pequeño'],
    [0.49, 'pequeño'],
    [0.5, 'mediano'],
    [0.79, 'mediano'],
    [0.8, 'grande'],
    [2.1, 'grande'],
  ] as const)('d = %s es «%s»', (d, esperado) => {
    expect(tamanoDelEfecto(d)).toBe(esperado)
  })

  it('el signo no cuenta: un efecto negativo tiene el mismo tamaño', () => {
    expect(tamanoDelEfecto(-0.55)).toBe('mediano')
    expect(tamanoDelEfecto(-0.82)).toBe('grande')
  })

  it('una d de 0,55 es mediana, no grande, que es lo que decía el panel hasta el 2026-09-22', () => {
    expect(tamanoDelEfecto(0.55)).toBe('mediano')
  })

  it('el objetivo del estudio, 0,3, es un efecto pequeño', () => {
    // No es un fallo del estudio: es lo que la convención llama a 0,3, y la
    // ayuda de la pestaña lo dice así para no inflarlo.
    expect(tamanoDelEfecto(0.3)).toBe('pequeño')
  })
})
