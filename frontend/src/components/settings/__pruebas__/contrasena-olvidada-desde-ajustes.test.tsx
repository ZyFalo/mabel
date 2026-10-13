import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

import ChangePasswordModal from '../ChangePasswordModal'
import apiClient from '../../../api/client'
import { useAuthStore } from '../../../stores/authStore'

/**
 * «¿No la recuerdas?» desde Ajustes → Cambiar contraseña (2026-09-23).
 *
 * Qué protege. Quien no recordaba su contraseña actual solo podía cerrar
 * sesión e ir a «¿Olvidaste tu contraseña?» del inicio de sesión. El PO pidió
 * poder pedir el enlace desde el mismo diálogo, sin salir y sin teclear el
 * correo: se usa el de la sesión y el mismo envío que aquella pantalla.
 */

vi.mock('../../../api/client', () => ({
  default: { post: vi.fn(), put: vi.fn(), get: vi.fn() },
}))

const enviar = vi.mocked(apiClient.post)
const CORREO = 'ana.perez@academia.umb.edu.co'

function montar(onClose = vi.fn()) {
  render(<ChangePasswordModal open onClose={onClose} />)
  return onClose
}

describe('Cambiar contraseña sin recordar la actual', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useAuthStore.setState({
      user: { id: 'u1', email: CORREO, display_name: 'Ana', role: 'student' },
    })
  })
  afterEach(() => cleanup())

  it('ofrece la opción junto a «Contraseña actual»', () => {
    montar()
    expect(screen.getByRole('button', { name: '¿No la recuerdas?' })).toBeInTheDocument()
    // La etiqueta sigue siendo la del campo: el enlace no la rompe.
    expect(screen.getByLabelText('Contraseña actual')).toBeInTheDocument()
  })

  it('explica a qué correo irá el enlace, y lleva el foco al título', () => {
    montar()
    fireEvent.click(screen.getByRole('button', { name: '¿No la recuerdas?' }))

    const titulo = screen.getByRole('heading', { name: 'Crear una contraseña nueva' })
    expect(titulo).toHaveFocus()
    expect(screen.getByText(CORREO)).toBeInTheDocument()
    // Aún no se ha enviado nada: primero se confirma.
    expect(enviar).not.toHaveBeenCalled()
  })

  it('envía el enlace al correo de la sesión, sin pedirlo', async () => {
    enviar.mockResolvedValue({ data: { message: 'ok' } } as never)
    montar()
    fireEvent.click(screen.getByRole('button', { name: '¿No la recuerdas?' }))
    fireEvent.click(screen.getByRole('button', { name: 'Enviar enlace' }))

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: /Revisa tu correo/ })).toBeInTheDocument(),
    )
    expect(enviar).toHaveBeenCalledWith(
      '/auth/forgot-password',
      { email: CORREO },
      { timeout: 30_000 },
    )
    expect(screen.getByText(/revisa la carpeta de spam/)).toBeInTheDocument()
  })

  it('si ya pidió varios, dice cuánto esperar y no finge que lo envió', async () => {
    const detalle =
      'Ya pediste varios enlaces para este correo. Espera 40 minutos antes de pedir otro; revisa también la carpeta de spam.'
    enviar.mockRejectedValue({ response: { status: 429, data: { detail: detalle } } })
    montar()
    fireEvent.click(screen.getByRole('button', { name: '¿No la recuerdas?' }))
    fireEvent.click(screen.getByRole('button', { name: 'Enviar enlace' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(detalle)
    expect(screen.queryByRole('heading', { name: /Revisa tu correo/ })).not.toBeInTheDocument()
  })

  it('«Volver» devuelve al formulario con lo escrito y el foco en el enlace', () => {
    montar()
    fireEvent.change(screen.getByLabelText('Contraseña actual'), { target: { value: 'algo' } })
    fireEvent.click(screen.getByRole('button', { name: '¿No la recuerdas?' }))
    fireEvent.click(screen.getByRole('button', { name: 'Volver' }))

    expect(screen.getByLabelText('Contraseña actual')).toHaveValue('algo')
    expect(screen.getByRole('button', { name: '¿No la recuerdas?' })).toHaveFocus()
  })

  it('«Entendido» cierra el diálogo', async () => {
    enviar.mockResolvedValue({ data: { message: 'ok' } } as never)
    const onClose = montar()
    fireEvent.click(screen.getByRole('button', { name: '¿No la recuerdas?' }))
    fireEvent.click(screen.getByRole('button', { name: 'Enviar enlace' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Entendido' }))

    expect(onClose).toHaveBeenCalled()
  })

  it('si la actual es incorrecta, el aviso señala la salida', async () => {
    // 403 desde el 2026-10-13. Con el 401 de antes, en la aplicación real el
    // interceptor del cliente cerraba la sesión y este aviso quedaba debajo de
    // «Sesión expirada»: aquí no se veía, porque el cliente está sustituido.
    vi.mocked(apiClient.put).mockRejectedValue({ response: { status: 403 } })
    montar()
    fireEvent.change(screen.getByLabelText('Contraseña actual'), { target: { value: 'mala' } })
    fireEvent.change(screen.getByLabelText('Nueva contraseña'), {
      target: { value: 'Otra-Clave-Larga-123' },
    })
    fireEvent.change(screen.getByLabelText('Confirmar nueva contraseña'), {
      target: { value: 'Otra-Clave-Larga-123' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar contraseña' }))

    expect(await screen.findByText(/pulsa «¿No la recuerdas\?»/)).toBeInTheDocument()
  })
})
