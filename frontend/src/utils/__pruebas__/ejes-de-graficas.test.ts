import { describe, it, expect } from 'vitest'
import {
  REFERENCIA_DE_LATENCIA_MS,
  anchoDelEje,
  ejeDeLatencia,
  ejeDeSegundos,
  formatoDeMiles,
  sonEnteros,
} from '../ejesDeGraficas'

/**
 * Las marcas de los ejes (cambio `repaso-del-panel`, DEF-10).
 *
 * Qué protege. El eje del tiempo de respuesta del Resumen marcaba «1 s, 1 s,
 * 0 s, 0 s»: medio segundo redondeado a entero. Quien lo lee ve dos marcas
 * iguales y no sabe si la línea sube o baja. Y el eje de usuarios activos
 * marcaba personas con decimales.
 */
describe('ejeDeSegundos', () => {
  it.each([400, 1800, 2000, 5300, 18000, 47000, 140000])(
    'con un máximo de %i ms, ninguna marca se escribe igual que otra',
    (maximo) => {
      const { marcas, formato } = ejeDeSegundos(maximo)
      const escritas = marcas.map(formato)
      expect(new Set(escritas).size, `marcas repetidas: ${escritas.join(', ')}`).toBe(
        escritas.length,
      )
      expect(marcas[marcas.length - 1]).toBeGreaterThanOrEqual(maximo)
      expect(marcas.length).toBeLessThanOrEqual(6)
    },
  )

  it('con tiempos de menos de dos segundos, lleva un decimal', () => {
    // El caso de DEF-10: entre 0,1 y 1,8 s.
    const { marcas, formato } = ejeDeSegundos(1800)
    expect(marcas.map(formato)).toEqual(['0,0 s', '0,5 s', '1,0 s', '1,5 s', '2,0 s'])
  })

  it('con tiempos largos, segundos enteros', () => {
    const { marcas, formato } = ejeDeSegundos(47000)
    expect(marcas.map(formato)).toEqual(['0 s', '10 s', '20 s', '30 s', '40 s', '50 s'])
  })

  it('sin datos útiles no revienta', () => {
    expect(ejeDeSegundos(0).marcas.length).toBeGreaterThan(1)
    expect(ejeDeSegundos(Number.NaN).marcas.length).toBeGreaterThan(1)
  })
})

describe('ejeDeLatencia', () => {
  // Revisión de código, hallazgo 2: el Resumen calculaba su eje solo con los
  // datos. Con una media de 12 s acababa en 15 s, y Recharts descarta una
  // línea de referencia que queda fuera del eje: la de 20 s no se veía.
  it('llega siempre a la referencia de 20 s, aunque los datos queden por debajo', () => {
    const { marcas } = ejeDeLatencia([12000, 9000, 11500])
    expect(REFERENCIA_DE_LATENCIA_MS).toBe(20000)
    expect(marcas[marcas.length - 1]).toBeGreaterThanOrEqual(REFERENCIA_DE_LATENCIA_MS)
  })

  it('sin tiempos medidos, también', () => {
    const { marcas } = ejeDeLatencia([null, undefined])
    expect(marcas[marcas.length - 1]).toBeGreaterThanOrEqual(REFERENCIA_DE_LATENCIA_MS)
  })

  it('con datos por encima, sigue a los datos', () => {
    const { marcas } = ejeDeLatencia([45000])
    expect(marcas[marcas.length - 1]).toBeGreaterThanOrEqual(45000)
  })
})

describe('formatoDeMiles', () => {
  it('pone el separador de miles de Colombia', () => {
    expect(formatoDeMiles(24000)).toBe('24.000')
    expect(formatoDeMiles(1234.5)).toBe('1.234,5')
    expect(formatoDeMiles(7)).toBe('7')
  })
})

describe('sonEnteros', () => {
  it('una serie que cuenta personas es entera', () => {
    expect(sonEnteros([{ activos: 1 }, { activos: 3 }, { activos: null }], ['activos'])).toBe(true)
  })

  it('una media con decimales no lo es', () => {
    expect(sonEnteros([{ latencia: 1234.5 }], ['latencia'])).toBe(false)
  })
})

describe('anchoDelEje', () => {
  it('deja sitio a la etiqueta girada además de a las cifras', () => {
    const sin = anchoDelEje(['24.000'], false)
    const con = anchoDelEje(['24.000'], true)
    expect(con).toBeGreaterThan(sin)
    expect(sin).toBeGreaterThanOrEqual(6 * 6)
  })
})
