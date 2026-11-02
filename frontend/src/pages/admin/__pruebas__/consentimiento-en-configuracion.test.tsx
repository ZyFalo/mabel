import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import Config from '../Config'
import apiClient from '../../../api/client'

/**
 * Configuración se recorre: el índice de sus secciones y el texto completo del
 * consentimiento (CAL2-03 y ⑬, cambio `repaso-del-panel`).
 *
 * Qué protege. La página mide 3 400 px: para llegar a las líneas de crisis
 * había que bajar por el consentimiento y la detección de riesgo, y ahora un
 * índice lleva a cada sección. Y el visor del texto completo de una versión
 * del consentimiento no entraba en el orden del tabulador: un texto más largo
 * que la caja no se podía leer entero sin ratón.
 */

vi.mock('../../../api/client', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(() => Promise.resolve({ data: {} })),
    patch: vi.fn(() => Promise.resolve({ data: {} })),
    delete: vi.fn(() => Promise.resolve({ data: {} })),
  },
}))

const pedir = vi.mocked(apiClient.get)

const VERSION_ACTIVA = {
  id: 'v-3',
  version: '3.1',
  title: 'Consentimiento informado',
  body: 'Texto largo del consentimiento. '.repeat(200),
  status: 'active',
  published_at: '2026-09-01T15:00:00Z',
  created_at: '2026-09-01T15:00:00Z',
}

describe('Configuración se recorre', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const respuestas: Record<string, unknown> = {
      '/admin/config': [],
      '/admin/consent-versions': [VERSION_ACTIVA],
    }
    pedir.mockImplementation((url: string) =>
      url in respuestas
        ? Promise.resolve({ data: respuestas[url] })
        : Promise.reject(new Error(`sin respuesta simulada para ${url}`)),
    )
  })
  afterEach(() => cleanup())

  it('empieza por un índice con las cinco secciones, y cada enlace lleva a la suya', async () => {
    render(<Config />)
    const indice = screen.getByRole('navigation', { name: 'Secciones de la configuración' })
    const enlaces = within(indice).getAllByRole('link')
    expect(enlaces.map((e) => e.textContent)).toEqual([
      'Consentimiento informado',
      'Detección de riesgo',
      'Líneas de crisis',
      'Modelo de lenguaje',
      'Estado del sistema',
    ])

    // Cada enlace apunta a una sección que se llama como él.
    await screen.findByRole('heading', { name: 'Consentimiento informado' }, { timeout: 5000 })
    for (const enlace of enlaces) {
      const destino = document.getElementById(enlace.getAttribute('href')!.slice(1))
      expect(destino, `el enlace «${enlace.textContent}» no lleva a nada`).not.toBeNull()
      expect(destino).toHaveAccessibleName(enlace.textContent!)
    }
    // Y el índice va antes que la primera sección.
    const primera = document.getElementById('seccion-consentimiento')!
    expect(indice.compareDocumentPosition(primera) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('el texto completo del consentimiento entra en el orden del tabulador, con su nombre', async () => {
    const usuario = userEvent.setup()
    render(<Config />)

    const ver = await screen.findByRole('button', { name: /Ver texto completo/ }, { timeout: 5000 })
    await usuario.click(ver)

    const visor = screen.getByRole('region', {
      name: 'Texto completo del consentimiento, versión 3.1',
    })
    expect(visor, 'el visor no entra en el orden del tabulador').toHaveAttribute('tabindex', '0')
  })
})
