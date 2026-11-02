import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'

import Config from '../Config'
import apiClient from '../../../api/client'
import { VERSION_SIN_HASH } from '../../../utils/versionDeLaApp'

/**
 * La fila «Versión de la app» de Configuración → Estado del sistema pinta lo
 * que recibió el build (tarea 7.4 de `limpieza-previa`, decisión del PO del
 * 2026-09-26).
 *
 * Hasta el 2026-09-27 la fila leía `VITE_APP_VERSION`, que nadie definía, y
 * caía a «0.1.0» en todos los despliegues: el panel no decía qué estaba
 * publicado. Ahora el `Dockerfile` le pasa al build el hash corto del commit.
 *
 * Se pinta la página de verdad, con `vi.stubEnv`, y no se busca texto en el
 * código: una búsqueda así daba por buena una fila que llamara al ayudante y
 * pintara otra cosa (revisión del grupo 7, hallazgo 4).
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

const RESPUESTAS: Record<string, unknown> = {
  '/admin/config': [],
  '/admin/consent-versions': [],
  '/admin/services-health': { checked_at: '2026-09-27T12:00:00Z', services: [] },
}

async function filaDeLaVersion(): Promise<HTMLElement> {
  const fila = (await screen.findByText('Versión de la app', undefined, { timeout: 5000 })).closest(
    'tr',
  )
  expect(fila, 'no se encontró la fila de la versión').not.toBeNull()
  return fila as HTMLElement
}

describe('Configuración · versión de la app', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // Lo que esta prueba no simula falla como una petición caída: la página
    // ya sabe mostrarlo, y la fila de la versión no depende del backend.
    pedir.mockImplementation((url: string) =>
      url in RESPUESTAS
        ? Promise.resolve({ data: RESPUESTAS[url] })
        : Promise.reject(new Error(`sin respuesta simulada para ${url}`)),
    )
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('pinta el hash corto del commit con el que se construyó', async () => {
    vi.stubEnv('VITE_APP_VERSION', 'd0beb8f')

    render(<Config />)

    const fila = await filaDeLaVersion()
    // La versión publicada y el hash (decisión 26, cambio `repaso-del-panel`).
    expect(within(fila).getByText('1.0.0 · d0beb8f')).toBeInTheDocument()
    expect(within(fila).queryByText('0.1.0')).toBeNull()
  })

  it('sin hash dice que es una compilación local, y no inventa una versión', async () => {
    vi.stubEnv('VITE_APP_VERSION', '')

    render(<Config />)

    const fila = await filaDeLaVersion()
    expect(within(fila).getByText(`1.0.0 · ${VERSION_SIN_HASH}`)).toBeInTheDocument()
    expect(within(fila).queryByText('0.1.0')).toBeNull()
  })
})
