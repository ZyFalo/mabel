import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act } from '@testing-library/react'
import { renderEnRuta, violacionesDeAccesibilidad } from '../../test/render'
import apiClient from '../../api/client'
import { usePreferencesStore } from '../../stores/preferencesStore'
import AuthShell from '../../components/auth/AuthShell'
import Consent from '../Consent'
import ConsentRejected from '../ConsentRejected'
import ConsentRequired from '../ConsentRequired'
import Onboarding from '../Onboarding'

/**
 * La entrada en el móvil tiene su cabecera y su título (DEF-22 y DEF-23,
 * cambio `pulido-del-estudiante`).
 *
 * - DEF-22: la franja roja de arriba, la única marca que se ve en el móvil, era
 *   un `div` fuera de cualquier región: axe `region` en 18 pantallas.
 * - DEF-23: en Consentimiento, Rechazado, Requerido y Onboarding el único `<h1>`
 *   vivía en la columna lateral, que bajo 768 px no se pinta: la pantalla del
 *   móvil empezaba en `<h2>` (axe `page-has-heading-one` ×5). Login ya lo
 *   había arreglado así: el lema lateral es un `<p>` y el título del formulario
 *   es el `<h1>`. `vistas-publicas.test.tsx` lo comprueba en las seis pantallas
 *   de antes de entrar; aquí, en las cuatro que faltaban.
 */

vi.mock('../../api/client', () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))

const VERSION = {
  id: 'v1',
  version: '3.0',
  title: 'Consentimiento Informado 3.0',
  body: 'Texto del consentimiento.',
}

const esperar = () =>
  act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })

const PANTALLAS = [
  { nombre: 'Consentimiento', Componente: Consent, ruta: '/consent' },
  { nombre: 'Consentimiento rechazado', Componente: ConsentRejected, ruta: '/consent-rejected' },
  { nombre: 'Consentimiento requerido', Componente: ConsentRequired, ruta: '/consent-required' },
  { nombre: 'Onboarding', Componente: Onboarding, ruta: '/onboarding' },
]

beforeEach(() => {
  localStorage.clear()
  vi.mocked(apiClient.get).mockImplementation(((url: string) => {
    if (url === '/consent-versions/active') return Promise.resolve({ data: VERSION })
    if (url === '/users/me/consent-status')
      return Promise.resolve({ data: { status: 'no_consent' } })
    // Sin preferencias: el onboarding se queda en su pantalla.
    if (url === '/preferences/me')
      return Promise.reject({
        response: { status: 404, data: { detail: 'Preferencias no encontradas' } },
      })
    return Promise.resolve({ data: null })
  }) as never)
  usePreferencesStore.setState({ preferences: null, loading: false, hasPreferences: false })
})

describe('DEF-22 · la franja del móvil es la cabecera de la página', () => {
  it('es un <header> con la marca', () => {
    const { container } = renderEnRuta(
      <AuthShell side={<p>Lema</p>}>
        <h1>Título</h1>
      </AuthShell>,
    )
    const cabecera = container.querySelector('header')
    expect(cabecera, 'la franja roja del móvil no es un <header>').not.toBeNull()
    expect(cabecera).toHaveTextContent('Mabel IA')
  })
})

describe.each(PANTALLAS)('DEF-23 · $nombre', ({ Componente, ruta }) => {
  it('tiene exactamente un <h1>, en la columna que se ve en el móvil', async () => {
    const { container } = renderEnRuta(<Componente />, { ruta })
    await esperar()
    const h1 = container.querySelectorAll('h1')
    expect(
      h1.length,
      `hay ${h1.length} <h1>: ${[...h1].map((h) => h.textContent).join(' / ')}`,
    ).toBe(1)
    expect(h1[0].closest('main'), 'el <h1> vive fuera de <main>').not.toBeNull()
    expect(
      h1[0].closest('aside'),
      'el <h1> vive en la columna que se oculta en el móvil',
    ).toBeNull()
  })

  it('no salta niveles de encabezado', async () => {
    const { container } = renderEnRuta(<Componente />, { ruta })
    await esperar()
    const niveles = [...container.querySelectorAll('h1,h2,h3,h4,h5,h6')].map((h) =>
      Number(h.tagName[1]),
    )
    expect(niveles[0]).toBe(1)
    niveles.forEach((nivel, i) => {
      if (i > 0) expect(nivel - niveles[i - 1]).toBeLessThanOrEqual(1)
    })
  })

  it('no tiene violaciones de accesibilidad', async () => {
    const { container } = renderEnRuta(<Componente />, { ruta })
    await esperar()
    const v = await violacionesDeAccesibilidad(container)
    expect(v, `\n${v.join('\n')}\n`).toEqual([])
  })
})
