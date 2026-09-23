import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import ForgotPassword from '../ForgotPassword'
import apiClient from '../../api/client'

/**
 * «¿Olvidaste tu contraseña?» frente al límite de R-4 (2026-09-23).
 *
 * La pantalla muestra «enviado» ante CUALQUIER error, a propósito: así no se
 * distingue un correo registrado de uno que no lo está (D-03). Con el límite,
 * un 429 habría dicho «te lo enviamos» sin enviar nada. El 429 sí se enseña,
 * porque el límite cuenta igual exista el correo o no: no revela nada.
 */

vi.mock('../../api/client', () => ({
  default: { post: vi.fn() },
}))

const enviar = vi.mocked(apiClient.post)

function pedir() {
  render(
    <MemoryRouter>
      <ForgotPassword />
    </MemoryRouter>,
  )
  fireEvent.change(screen.getByLabelText('Correo institucional'), {
    target: { value: 'ana.perez@academia.umb.edu.co' },
  })
  fireEvent.submit(screen.getByLabelText('Correo institucional').closest('form') as HTMLFormElement)
}

describe('Recuperar la contraseña con el límite de envíos', () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(() => cleanup())

  it('con el límite alcanzado dice cuánto esperar, y no que lo envió', async () => {
    const detalle =
      'Ya pediste varios enlaces para este correo. Espera 40 minutos antes de pedir otro; revisa también la carpeta de spam.'
    enviar.mockRejectedValue({ response: { status: 429, data: { detail: detalle } } })

    pedir()

    expect(await screen.findByRole('alert')).toHaveTextContent(detalle)
    expect(screen.queryByText(/recibirás un enlace en breve/)).not.toBeInTheDocument()
  })

  it('cualquier otro fallo sigue por el camino de siempre (D-03)', async () => {
    enviar.mockRejectedValue({ response: { status: 500 } })

    pedir()

    expect(await screen.findByText(/recibirás un enlace en breve/)).toBeInTheDocument()
  })
})
