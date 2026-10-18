import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import Dashboard from '../Dashboard'
import apiClient from '../../../api/client'

/**
 * Un error de carga se avisa con un solo aviso (⑬, cambio `repaso-del-panel`).
 *
 * Qué protege. El aviso de «no se pudo cargar» estaba copiado en seis sitios,
 * cada uno con su «Reintentar» a secas: con un lector de pantalla, seis
 * pantallas anunciaban lo mismo sin decir qué reintentaban. Ahora todas montan
 * `BannerDeError`, con `role="alert"` y un botón cuyo nombre accesible dice
 * qué se vuelve a pedir. Una página que vuelva a su aviso en línea pierde ese
 * nombre, y esta prueba cae.
 */

vi.mock('../../../api/client', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(() => Promise.resolve({ data: {} })),
  },
}))

const pedir = vi.mocked(apiClient.get)

function fallar(rutaQueFalla: string) {
  pedir.mockImplementation((ruta: string) =>
    ruta === rutaQueFalla
      ? Promise.reject({ response: { status: 500, data: { detail: 'Error interno' } } })
      : Promise.resolve({ data: { status: 'warm', provider: 'mabel_gemma4' } }),
  )
}

describe('Un error de carga se avisa con el aviso común', () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(() => cleanup())

  it('el Resumen, caído, dice qué reintenta', async () => {
    fallar('/admin/dashboard')
    render(
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>,
    )

    const aviso = await screen.findByRole('alert')
    expect(
      within(aviso).getByRole('button', { name: 'Reintentar cargar el resumen' }),
      'el aviso del Resumen no es el común',
    ).toBeInTheDocument()
  })
})
