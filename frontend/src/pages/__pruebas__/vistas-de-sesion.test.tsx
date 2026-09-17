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

const esperar = () =>
  act(async () => {
    await Promise.resolve()
  })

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

  /**
   * Las cinco pantallas que quedaban sin comprobación automática.
   *
   * El flujo del estudiante son siete pantallas y axe solo miraba dos de
   * ellas. Estas cinco —consentimiento, check-in, chat, modo voz y el panel
   * de Ajustes— son justo donde vive lo que se acaba de tocar: etiquetas de
   * formulario, diálogos con foco y regiones vivas.
   *
   * `esperar()` corre dos veces porque estas vistas encadenan dos efectos:
   * el que pide datos y el que pinta con lo que llegó.
   */
  it('Consentimiento no tiene violaciones de accesibilidad', async () => {
    const { default: Consent } = await import('../Consent')
    const { container } = renderEnRuta(<Consent />, { ruta: '/consent' })
    await esperar()
    await esperar()
    const v = await violacionesDeAccesibilidad(container)
    expect(v, `\n${v.join('\n')}\n`).toEqual([])
  })

  it('Check-in no tiene violaciones de accesibilidad', async () => {
    const { default: CheckIn } = await import('../CheckIn')
    const { container } = renderEnRuta(<CheckIn />, { ruta: '/checkin/new' })
    await esperar()
    await esperar()
    const v = await violacionesDeAccesibilidad(container)
    expect(v, `\n${v.join('\n')}\n`).toEqual([])
  })

  it('Chat no tiene violaciones de accesibilidad', async () => {
    const { default: Chat } = await import('../Chat')
    const { container } = renderEnRuta(<Chat />, {
      ruta: '/session/s1/chat',
      patron: '/session/:id/chat',
    })
    await esperar()
    await esperar()
    const v = await violacionesDeAccesibilidad(container)
    expect(v, `\n${v.join('\n')}\n`).toEqual([])
  })

  it('Modo voz no tiene violaciones de accesibilidad', async () => {
    const { default: Voice } = await import('../Voice')
    const { container } = renderEnRuta(<Voice />, {
      ruta: '/session/s1/voice',
      patron: '/session/:id/voice',
    })
    await esperar()
    await esperar()
    const v = await violacionesDeAccesibilidad(container)
    expect(v, `\n${v.join('\n')}\n`).toEqual([])
  })

  it('Ajustes no tiene violaciones de accesibilidad', async () => {
    const { default: Settings } = await import('../Settings')
    const { container } = renderEnRuta(<Settings open onClose={vi.fn()} />, { ruta: '/home' })
    await esperar()
    await esperar()
    const v = await violacionesDeAccesibilidad(container)
    expect(v, `\n${v.join('\n')}\n`).toEqual([])
  })
})
