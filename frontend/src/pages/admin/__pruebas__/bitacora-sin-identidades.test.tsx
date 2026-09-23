import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import AuditLogs from '../AuditLogs'
import apiClient from '../../../api/client'

/**
 * La bitácora no le enseña al administrador a quién miró la revisión clínica.
 *
 * Qué protege (R-1, 2026-09-22). El servidor ya no manda el destino de las
 * fichas que abre el rol clínico: llega `target_id: null` y
 * `target_hidden: true`. Esta pantalla tiene que decir que el destino
 * existe y está oculto —«user:oculto»—, no pintar «user» a secas, que parece
 * una fila rota, ni enseñar la marca técnica `target_hidden=true`.
 */

vi.mock('../../../api/client', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(() => Promise.resolve({ data: {} })),
  },
}))

const pedir = vi.mocked(apiClient.get)

const FILA_DEL_REVISOR = {
  id: '11111111-2222-3333-4444-555555555555',
  actor_id: '99999999-8888-7777-6666-555555555555',
  actor_role: 'clinical_reviewer',
  actor_email_masked: 'r***@umb.edu.co',
  action: 'view_user',
  target_type: 'user',
  target_id: null,
  target_hidden: true,
  details: null,
  ip: null,
  created_at: '2026-09-22T15:00:00Z',
}

describe('Bitácora · la ficha que abre la revisión clínica', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    pedir.mockResolvedValue({
      data: { items: [FILA_DEL_REVISOR], total: 1, page: 1, page_size: 20 },
    })
  })
  afterEach(() => cleanup())

  it('dice que el destino está oculto, no que no lo hay', async () => {
    render(
      <MemoryRouter>
        <AuditLogs />
      </MemoryRouter>,
    )
    const fila = (await screen.findByText(/user:oculto/)).closest('tr')
    expect(fila, 'el resumen de la fila no dice que el destino está oculto').not.toBeNull()
    expect(within(fila as HTMLElement).queryByText(/target_hidden/)).not.toBeInTheDocument()
  })
})
