import { describe, it, expect } from 'vitest'
import configuracion from '../../pages/admin/Config.tsx?raw'
import { VERSION_SIN_HASH, versionDeLaApp } from '../versionDeLaApp'

/**
 * La fila «Versión de la app» de Configuración → Estado del sistema dice con
 * qué commit se construyó lo que está sirviendo producción (decisión 7.4 del
 * PO, 2026-09-26). Hasta el 2026-09-27 `VITE_APP_VERSION` no se definía en
 * ningún build y el panel enseñaba siempre «0.1.0»: un número inventado que
 * parecía una versión. Sin hash, lo honesto es decirlo.
 */
describe('Versión de la app', () => {
  it('con el SHA completo del commit enseña el hash corto', () => {
    expect(versionDeLaApp('D0BEB8F5C55B36DF7D674D55965A23B8D54AD69B')).toBe('d0beb8f')
  })

  it('con el hash corto lo enseña tal cual', () => {
    expect(versionDeLaApp('c115b9a')).toBe('c115b9a')
  })

  it.each([undefined, '', '   '])(
    'sin hash (%j) dice que es un build local, no una versión',
    (valor) => {
      expect(versionDeLaApp(valor)).toBe(VERSION_SIN_HASH)
      expect(VERSION_SIN_HASH).not.toMatch(/\d+\.\d+/)
    },
  )

  it('Configuración usa el ayudante y ya no inventa «0.1.0»', () => {
    expect(configuracion).toContain('versionDeLaApp(')
    expect(
      configuracion,
      'Configuración vuelve a caer en un número de versión inventado',
    ).not.toContain("'0.1.0'")
  })
})
