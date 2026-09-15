import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act } from '@testing-library/react'
import { renderEnRuta, violacionesDeAccesibilidad } from '../../test/render'

/**
 * Home, fin de sesión y onboarding: las tres vistas que quedaban sin red.
 *
 * Se escriben porque al reestructurarlas quedó a la vista que eran las
 * únicas sin comprobación automática — el resto del flujo público sí la
 * tenía. Justo las tres donde un cambio de maquetación puede mover el
 * diseño sin que nadie se entere hasta que un estudiante lo ve.
 *
 * Necesitan más dobles que las públicas porque leen del almacén y del
 * contexto del armazón; se montan al mínimo para que la vista pinte.
 */

vi.mock('../../api/client', () => ({
  default: {
    get: vi.fn(() => Promise.resolve({ data: {} })),
    post: vi.fn(() => Promise.resolve({ data: {} })),
    put: vi.fn(() => Promise.resolve({ data: {} })),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}))

// El contexto que normalmente aporta `StudentLayout` por Outlet.
vi.mock('react-router-dom', async () => {
  const real = await vi.importActual<typeof import('react-router-dom')>('react-router-dom')
  return {
    ...real,
    useOutletContext: () => ({
      openCrisis: vi.fn(),
      openCrisisAuto: vi.fn(),
      openSettings: vi.fn(),
    }),
  }
})

const esperar = () => act(async () => { await Promise.resolve() })

describe('Vistas de sesión', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('Home no tiene violaciones de accesibilidad', async () => {
    const { default: Home } = await import('../Home')
    const { container } = renderEnRuta(<Home />, { ruta: '/home' })
    await esperar()
    const v = await violacionesDeAccesibilidad(container)
    expect(v, `\n${v.join('\n')}\n`).toEqual([])
  })

  it('Home presenta las sugerencias como una lista con nombre', async () => {
    const { default: Home } = await import('../Home')
    const { container } = renderEnRuta(<Home />, { ruta: '/home' })
    await esperar()
    const ul = container.querySelector('ul')
    expect(ul, 'los chips de sugerencia son hermanos repetidos: son una lista').not.toBeNull()
    expect(ul?.getAttribute('aria-label'), 'una lista sin nombre no orienta').toBeTruthy()
    // Todo hijo directo de una lista debe ser un <li>, o el HTML es inválido.
    expect([...(ul?.children ?? [])].every((c) => c.tagName === 'LI')).toBe(true)
  })

  it('Onboarding no tiene violaciones de accesibilidad', async () => {
    const { default: Onboarding } = await import('../Onboarding')
    const { container } = renderEnRuta(<Onboarding />, { ruta: '/onboarding' })
    await esperar()
    const v = await violacionesDeAccesibilidad(container)
    expect(v, `\n${v.join('\n')}\n`).toEqual([])
  })

  it('Onboarding no mete nada que no sea <li> dentro de sus listas', async () => {
    const { default: Onboarding } = await import('../Onboarding')
    const { container } = renderEnRuta(<Onboarding />, { ruta: '/onboarding' })
    await esperar()
    for (const lista of container.querySelectorAll('ul,ol')) {
      const intrusos = [...lista.children].filter((c) => c.tagName !== 'LI')
      expect(
        intrusos.map((c) => c.tagName),
        'un <ul>/<ol> solo admite <li> como hijo directo',
      ).toEqual([])
    }
  })
})
