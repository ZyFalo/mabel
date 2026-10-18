import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import AuditLogs from '../AuditLogs'
import apiClient from '../../../api/client'

/**
 * La Bitácora nombra en español la fila de la limpieza de los datos de prueba.
 *
 * Qué protege (decisión 5 del PO, 2026-10-18). Justo antes del estudio, el PO
 * borra en producción lo del periodo de pruebas con
 * `backend/scripts/limpieza_de_datos_de_prueba.sql`, y la única huella que
 * queda es una fila `limpieza_de_datos_de_prueba`, firmada por su cuenta de
 * administración. Sin etiqueta, la tabla la pintaba con el identificador crudo
 * (`ACTION_LABELS[action] ?? action`).
 */

vi.mock('../../../api/client', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(() => Promise.resolve({ data: {} })),
  },
}))

const pedir = vi.mocked(apiClient.get)

const FILA_DE_LA_LIMPIEZA = {
  id: '11111111-2222-3333-4444-555555555555',
  actor_id: '99999999-8888-7777-6666-555555555555',
  actor_role: 'admin',
  actor_email_masked: 'a***@umb.edu.co',
  action: 'limpieza_de_datos_de_prueba',
  target_type: null,
  target_id: null,
  target_hidden: false,
  details: { filas_borradas: { users: 31, sessions: 120, audit_logs: 2400 } },
  ip: null,
  created_at: '2026-10-20T13:00:00Z',
}

describe('Bitácora · la limpieza de los datos de prueba', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    pedir.mockResolvedValue({
      data: { items: [FILA_DE_LA_LIMPIEZA], total: 1, page: 1, page_size: 20 },
    })
  })
  afterEach(() => cleanup())

  it('pinta la acción con su nombre, no con el identificador', async () => {
    render(
      <MemoryRouter>
        <AuditLogs />
      </MemoryRouter>,
    )
    const fila = (await screen.findByText('a***@umb.edu.co')).closest('tr')
    expect(fila, 'no apareció la fila de la limpieza').not.toBeNull()
    expect(within(fila as HTMLElement).getByText('Limpió los datos de prueba')).toBeInTheDocument()
    expect(
      within(fila as HTMLElement).queryByText('limpieza_de_datos_de_prueba'),
    ).not.toBeInTheDocument()
  })
})
