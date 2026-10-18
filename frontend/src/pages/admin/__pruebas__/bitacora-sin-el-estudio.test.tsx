import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import AuditLogs from '../AuditLogs'
import apiClient from '../../../api/client'

/**
 * La Bitácora, sin la importación del estudio en su filtro (decisión 63 del
 * PO, 2026-10-18).
 *
 * Qué protege. Con la carga de los datos del estudio retirada, el servidor
 * sacó `study_import` de `ALLOWED_ACTIONS`: nadie la vuelve a escribir, y una
 * opción del filtro que no puede devolver nada se lee como «no pasó nunca».
 * Pero las filas viejas siguen en la tabla hasta la limpieza de los datos de
 * prueba, y se tienen que pintar con su nombre, sin romperse.
 */

vi.mock('../../../api/client', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(() => Promise.resolve({ data: {} })),
  },
}))

const pedir = vi.mocked(apiClient.get)

const FILA_DE_UNA_IMPORTACION = {
  id: '11111111-2222-3333-4444-666666666666',
  actor_id: '99999999-8888-7777-6666-555555555555',
  actor_role: 'admin',
  actor_email_masked: 'a***@umb.edu.co',
  action: 'study_import',
  target_type: 'study_import',
  target_id: null,
  target_hidden: false,
  details: { filename: 'encuestas.csv', inserted: 3 },
  ip: null,
  created_at: '2026-09-20T13:00:00Z',
}

describe('Bitácora · sin la importación del estudio', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    pedir.mockResolvedValue({
      data: { items: [FILA_DE_UNA_IMPORTACION], total: 1, page: 1, page_size: 20 },
    })
  })
  afterEach(() => cleanup())

  it('el filtro de acciones ya no la ofrece', async () => {
    render(
      <MemoryRouter>
        <AuditLogs />
      </MemoryRouter>,
    )
    await screen.findByText('a***@umb.edu.co')
    const opciones = [...document.querySelectorAll('option')].map((o) => o.value)
    expect(opciones.length, 'no se encontró el filtro de acciones').toBeGreaterThan(10)
    expect(opciones).not.toContain('study_import')
  })

  it('una fila vieja se sigue pintando con su nombre', async () => {
    render(
      <MemoryRouter>
        <AuditLogs />
      </MemoryRouter>,
    )
    const fila = (await screen.findByText('a***@umb.edu.co')).closest('tr')
    expect(fila, 'no apareció la fila de la importación').not.toBeNull()
    expect(within(fila as HTMLElement).getByText('Importó datos del estudio')).toBeInTheDocument()
  })
})
