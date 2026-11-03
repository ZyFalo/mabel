import { describe, it, expect } from 'vitest'
import { VERSION_SIN_HASH, hashDeLaCompilacion, versionDeLaApp } from '../versionDeLaApp'

// La versión de `package.json`, leída como texto: la que Vite tiene que haber
// puesto en `__APP_VERSION__`.
const PAQUETE = Object.values(
  import.meta.glob('../../../package.json', { query: '?raw', import: 'default', eager: true }),
)[0] as string

/**
 * La versión de la app: la publicada y el commit con el que se construyó
 * (decisión 26 del PO, cambio `repaso-del-panel`; antes, decisión 7.4).
 *
 * Hasta el 2026-09-27 `VITE_APP_VERSION` no se definía en ningún build y el
 * panel enseñaba siempre «0.1.0»: un número inventado que parecía una versión.
 * Desde el 2026-10-17 la versión es de verdad, la de `package.json` (1.1.0), y
 * va junto al hash corto del commit, o junto a «compilación local».
 */
describe('Versión de la app', () => {
  it('es la de package.json, la que Vite pone al compilar', () => {
    expect(PAQUETE, 'no se leyó package.json').toContain('"version"')
    expect(JSON.parse(PAQUETE).version).toBe(__APP_VERSION__)
    expect(__APP_VERSION__).toBe('1.1.0')
  })

  it('con el SHA completo del commit dice la versión y el hash corto', () => {
    expect(versionDeLaApp('D0BEB8F5C55B36DF7D674D55965A23B8D54AD69B')).toBe('1.1.0 · d0beb8f')
  })

  it('con el hash corto lo enseña tal cual', () => {
    expect(versionDeLaApp('c115b9a')).toBe('1.1.0 · c115b9a')
    expect(hashDeLaCompilacion('c115b9a')).toBe('c115b9a')
  })

  it.each([undefined, '', '   '])(
    'sin hash (%j) dice la versión y que es una compilación local',
    (valor) => {
      expect(versionDeLaApp(valor)).toBe(`1.1.0 · ${VERSION_SIN_HASH}`)
      // Lo que va en lugar del hash no se puede confundir con un número.
      expect(VERSION_SIN_HASH).not.toMatch(/\d+\.\d+/)
    },
  )

  // Que Configuración y el menú la pinten de verdad lo prueban
  // `pages/admin/__pruebas__/version-en-configuracion.test.tsx` y
  // `components/admin/__pruebas__/barra-lateral.test.tsx`.
})
