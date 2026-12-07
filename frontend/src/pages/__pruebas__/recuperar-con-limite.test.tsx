import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import ForgotPassword from '../ForgotPassword'
import apiClient from '../../api/client'

/**
 * «¿Olvidaste tu contraseña?» frente al límite de R-4 (2026-09-23).
 *
 * La pantalla muestra «enviado» ante cualquier respuesta, a propósito: así no se
 * distingue un correo registrado de uno que no lo está (D-03). Con el límite,
 * un 429 habría dicho «te lo enviamos» sin enviar nada. El 429 sí se enseña,
 * porque el límite cuenta igual exista el correo o no: no revela nada.
 *
 * Sin conexión (2026-12-07) la petición no sale, y decía igual «te lo
 * enviamos». Tampoco revela nada de la cuenta, así que se avisa, pero solo si el
 * aparato sabe que no tiene red: un corte después de que el servidor envió el
 * correo también da un fallo de red. Un plazo agotado sigue por el camino de
 * siempre: pudo tardar por lo que el servidor hacía con la cuenta.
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
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('con el límite alcanzado dice cuánto esperar, y no que lo envió', async () => {
    const detalle =
      'Espera un poco antes de pedir otro enlace. Podrás pedir uno nuevo en 40 minutos; revisa también la carpeta de spam.'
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

  it('sin red dice que no pudo enviarla, y no que la envió', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    enviar.mockRejectedValue({ code: 'ERR_NETWORK', message: 'Network Error' })

    pedir()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No pudimos enviar la solicitud. Revisa tu conexión e inténtalo de nuevo.',
    )
    expect(screen.queryByText(/recibirás un enlace en breve/)).not.toBeInTheDocument()
    // El formulario sigue ahí para volver a intentarlo.
    expect(screen.getByLabelText('Correo institucional')).toHaveValue(
      'ana.perez@academia.umb.edu.co',
    )
  })

  it('con red, un corte de la conexión sigue por el camino de siempre (D-03)', async () => {
    // El servidor pudo enviar el correo antes de que se cortara la respuesta:
    // decir que no se envió invitaría a pedir otro y gastar el límite.
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
    enviar.mockRejectedValue({ code: 'ERR_NETWORK', message: 'Network Error' })

    pedir()

    expect(await screen.findByText(/recibirás un enlace en breve/)).toBeInTheDocument()
  })

  it('un plazo agotado sigue por el camino de siempre (D-03)', async () => {
    enviar.mockRejectedValue({ code: 'ECONNABORTED', message: 'timeout of 1000ms exceeded' })

    pedir()

    expect(await screen.findByText(/recibirás un enlace en breve/)).toBeInTheDocument()
  })
})
