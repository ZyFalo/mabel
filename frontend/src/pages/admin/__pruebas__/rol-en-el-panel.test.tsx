import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import Users from '../Users'
import AuditLogs from '../AuditLogs'
import apiClient from '../../../api/client'

/**
 * El rol se pinta igual en todo el panel (⑬ CON2-01b, cambio
 * `repaso-del-panel`).
 *
 * Qué protege. Usuarios y la Bitácora tenían cada una su mapa de colores, y el
 * rol de administración era gris en una y rojo de marca en la otra: la misma
 * persona, dos colores, en dos pantallas contiguas. Ahora las dos usan
 * `ChipDeRol`. Y la Bitácora pinta sus acciones con `Chip`, con la consulta de
 * la identidad de un estudiante rellena: es el acceso que D-29 vigila.
 */

vi.mock('../../../api/client', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(() => Promise.resolve({ data: {} })),
    patch: vi.fn(() => Promise.resolve({ data: {} })),
  },
}))

const pedir = vi.mocked(apiClient.get)

function responder() {
  pedir.mockImplementation((ruta: string) =>
    Promise.resolve({
      data:
        ruta === '/admin/users'
          ? {
              items: [
                {
                  id: 'a-1',
                  email_masked: 'a***@academia.umb.edu.co',
                  display_name: 'Administración',
                  role: 'admin',
                  cohort: null,
                  created_at: '2026-09-01T15:00:00Z',
                  last_session_at: null,
                  consent_status: 'no_consent',
                  total_sessions: 0,
                  disabled_at: null,
                },
              ],
              total: 1,
              page: 1,
              page_size: 20,
            }
          : ruta === '/admin/logs'
            ? {
                items: [
                  {
                    id: 'l-1',
                    action: 'change_config',
                    actor_id: 'a-1',
                    actor_role: 'admin',
                    actor_email_masked: 'a***@academia.umb.edu.co',
                    target_type: null,
                    target_id: null,
                    ip: null,
                    created_at: '2026-10-17T15:00:00Z',
                    details: {},
                  },
                  {
                    id: 'l-2',
                    action: 'view_student_identity',
                    actor_id: 'r-1',
                    actor_role: 'clinical_reviewer',
                    actor_email_masked: 'r***@academia.umb.edu.co',
                    target_type: null,
                    target_id: null,
                    ip: null,
                    created_at: '2026-10-17T15:01:00Z',
                    details: {},
                  },
                ],
                total: 2,
                page: 1,
                page_size: 20,
              }
            : ruta === '/admin/users/cohorts'
              ? []
              : {},
    }),
  )
}

function montar(pantalla: React.ReactNode) {
  render(<MemoryRouter>{pantalla}</MemoryRouter>)
}

/** La píldora del rol de administración, en la tabla de la pantalla montada. */
async function pildoraDeAdministracion(): Promise<HTMLElement> {
  const tabla = await screen.findByRole('table')
  const pildoras = await within(tabla).findAllByText('Administración', { selector: 'span' })
  // En Usuarios, el nombre visible de la cuenta también dice «Administración»:
  // la píldora es la que lleva borde.
  const pildora = pildoras.find((p) => p.style.borderColor !== '')
  if (!pildora) throw new Error('no encontré la píldora del rol')
  return pildora
}

describe('El rol, igual en todo el panel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    responder()
  })
  afterEach(() => cleanup())

  it('administración se pinta igual en Usuarios y en la Bitácora', async () => {
    montar(<Users />)
    const enUsuarios = await pildoraDeAdministracion()
    const estilo = {
      color: enUsuarios.style.color,
      background: enUsuarios.style.background,
      borderColor: enUsuarios.style.borderColor,
    }
    cleanup()

    montar(<AuditLogs />)
    const enLaBitacora = await pildoraDeAdministracion()
    expect(
      {
        color: enLaBitacora.style.color,
        background: enLaBitacora.style.background,
        borderColor: enLaBitacora.style.borderColor,
      },
      'el rol de administración no se pinta igual en las dos pantallas',
    ).toEqual(estilo)
    expect(estilo.color).toBe('var(--mabel-700)')
  })

  it('la consulta de la identidad de un estudiante es la única acción rellena', async () => {
    montar(<AuditLogs />)
    const tabla = await screen.findByRole('table')
    const consulta = await within(tabla).findByText(/identidad/i, { selector: 'span' })
    expect(consulta.style.background).toBe('var(--danger-600)')
    const otra = within(tabla).getByText('Cambio de config', { selector: 'span' })
    expect(otra.style.background).toBe('var(--warn-50)')
  })
})
