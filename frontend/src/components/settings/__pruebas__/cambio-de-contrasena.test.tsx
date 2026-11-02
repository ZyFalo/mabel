import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import ChangePasswordModal from '../ChangePasswordModal'
import apiClient, { setOnSessionExpired } from '../../../api/client'
import { useAuthStore } from '../../../stores/authStore'
import { responde } from '../../../test/adaptador'

/**
 * Cambiar la contraseña, con el cliente de verdad (2026-10-13).
 *
 * Qué protege. El servidor respondía 401 a una contraseña actual mal escrita,
 * y el interceptor de `api/client.ts` toma el 401 de una ruta con sesión por
 * sesión caducada: borraba el token y abría «Sesión expirada» encima del aviso
 * del diálogo. Estaba anotado en `openspec/changes/archive/2026-11-02-sesion-y-cabeceras`
 * (decisión D6) y se adelantó al llevar este diálogo al panel de
 * administración. Ahora la contraseña incorrecta es un 403.
 *
 * Las otras pruebas del diálogo sustituyen `apiClient` entero, y con él su
 * interceptor: por eso ninguna lo veía. Estas pasan por axios de verdad, con
 * un adaptador que responde sin red, como `api/__pruebas__/errores-de-sesion`.
 * La costura completa, con el servidor, está en
 * `e2e/contrasena-actual-incorrecta.spec.ts`.
 */

// Valores de prueba: nunca salen del navegador simulado.
const ACTUAL = 'Actual-de-prueba-1'
const NUEVA = 'Nueva-de-prueba-2!'

async function enviar() {
  await userEvent.type(screen.getByLabelText('Contraseña actual'), ACTUAL)
  await userEvent.type(screen.getByLabelText('Nueva contraseña'), NUEVA)
  await userEvent.type(screen.getByLabelText('Confirmar nueva contraseña'), NUEVA)
  await userEvent.click(screen.getByRole('button', { name: 'Cambiar contraseña' }))
}

describe('Cambiar contraseña, con el cliente de verdad', () => {
  const aviso = vi.fn()
  const adaptadorDeSerie = apiClient.defaults.adapter

  beforeEach(() => {
    localStorage.clear()
    localStorage.setItem('mabel_token', 'token')
    localStorage.setItem('mabel_user', '{"id":"u1"}')
    aviso.mockReset()
    setOnSessionExpired(aviso)
    useAuthStore.setState({
      user: {
        id: 'u1',
        email: 'ana.perez@academia.umb.edu.co',
        display_name: 'Ana',
        role: 'student',
      },
    })
  })
  afterEach(() => {
    apiClient.defaults.adapter = adaptadorDeSerie
    cleanup()
  })

  it('una contraseña actual errónea no cierra la sesión y lo dice', async () => {
    apiClient.defaults.adapter = responde(403, 'Contraseña actual incorrecta')
    const alCerrar = vi.fn()
    render(<ChangePasswordModal open onClose={alCerrar} />)

    await enviar()

    expect(await screen.findByText(/La contraseña actual no es correcta/)).toBeVisible()
    expect(localStorage.getItem('mabel_token'), 'el error de dedo borró el token').toBe('token')
    expect(aviso, 'se abrió el aviso de sesión caducada').not.toHaveBeenCalled()
    expect(alCerrar).not.toHaveBeenCalled()
  })

  it('un 401 al cambiar la contraseña sí cierra la sesión', async () => {
    // Lo que no se puede arreglar eximiendo la ruta en el interceptor: con la
    // sesión caducada de verdad, la persona leería «contraseña incorrecta»
    // con la sesión muerta.
    apiClient.defaults.adapter = responde(401, 'Token expirado')
    render(<ChangePasswordModal open onClose={vi.fn()} />)

    await enviar()

    await waitFor(() =>
      expect(aviso, 'no se abrió el aviso de sesión caducada').toHaveBeenCalledTimes(1),
    )
    expect(localStorage.getItem('mabel_token')).toBeNull()
  })

  it('tras cambiarla, el dispositivo guarda el token nuevo', async () => {
    // SEG-07 (2026-10-17): cambiar la contraseña cierra todas las sesiones de
    // la cuenta, también la del token con que se pidió. El servidor devuelve
    // uno nuevo para este dispositivo; sin guardarlo, la siguiente petición
    // sería un 401 y la persona saldría justo después de cambiarla.
    const usuario = useAuthStore.getState().user
    apiClient.defaults.adapter = async (config) => ({
      data: {
        message: 'Contraseña actualizada exitosamente',
        access_token: 'token-nuevo',
        token_type: 'bearer',
      },
      status: 200,
      statusText: '',
      headers: {},
      config,
    })
    const alCerrar = vi.fn()
    render(<ChangePasswordModal open onClose={alCerrar} />)

    await enviar()

    await waitFor(() => expect(alCerrar).toHaveBeenCalledTimes(1))
    expect(
      localStorage.getItem('mabel_token'),
      'el dispositivo sigue con el token que el cambio revocó',
    ).toBe('token-nuevo')
    expect(useAuthStore.getState().token).toBe('token-nuevo')
    expect(useAuthStore.getState().user, 'cambiar el token tocó el usuario').toEqual(usuario)
    expect(aviso).not.toHaveBeenCalled()
  })

  it('si la respuesta no trae token, conserva el que tenía', async () => {
    // Un servidor anterior al cambio respondía solo con `message`: guardar un
    // token vacío sacaría a la persona en la petición siguiente.
    apiClient.defaults.adapter = responde(200, undefined)
    const alCerrar = vi.fn()
    render(<ChangePasswordModal open onClose={alCerrar} />)

    await enviar()

    await waitFor(() => expect(alCerrar).toHaveBeenCalledTimes(1))
    expect(localStorage.getItem('mabel_token')).toBe('token')
  })

  it('mientras guarda no se cierra, y al terminar bien sí', async () => {
    // El diálogo deja de existir al cerrarse: una petición en curso se
    // quedaría sin sitio donde decir que falló.
    let terminar: () => void = () => {}
    let plazo: number | undefined
    apiClient.defaults.adapter = (config) => {
      plazo = config.timeout
      return new Promise((resolve) => {
        terminar = () =>
          resolve({ data: { message: 'ok' }, status: 200, statusText: '', headers: {}, config })
      })
    }
    const alCerrar = vi.fn()
    render(<ChangePasswordModal open onClose={alCerrar} />)

    await enviar()
    expect(await screen.findByRole('button', { name: 'Cambiando...' })).toBeDisabled()
    // Apagados, para que no parezca que «Cancelar» no responde.
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Cerrar' })).toBeDisabled()
    await userEvent.keyboard('{Escape}')
    expect(alCerrar, 'se cerró con el cambio a medio enviar').not.toHaveBeenCalled()
    // Y no se queda atrapado si la red no contesta: la petición lleva plazo.
    expect(plazo, 'la petición no lleva plazo').toBe(30_000)

    terminar()
    await waitFor(() => expect(alCerrar).toHaveBeenCalledTimes(1))
  })

  it('mientras envía el enlace tampoco se cierra, y si falla lo dice', async () => {
    // Un 429 —ya se pidieron cinco enlaces en una hora— que llegara con el
    // diálogo cerrado no tendría dónde pintarse, y nadie sabría que no salió.
    let fallar: () => void = () => {}
    let plazo: number | undefined
    apiClient.defaults.adapter = (config) => {
      plazo = config.timeout
      return new Promise((_, reject) => {
        fallar = () =>
          responde(429, 'Ya pediste varios enlaces. Espera 12 minutos.')(config).catch(reject)
      })
    }
    const alCerrar = vi.fn()
    render(<ChangePasswordModal open onClose={alCerrar} />)
    await userEvent.click(screen.getByRole('button', { name: '¿No la recuerdas?' }))
    await userEvent.click(screen.getByRole('button', { name: 'Enviar enlace' }))

    expect(await screen.findByRole('button', { name: 'Enviando...' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Volver' })).toBeDisabled()
    await userEvent.keyboard('{Escape}')
    expect(alCerrar, 'se cerró con el enlace a medio enviar').not.toHaveBeenCalled()
    expect(plazo, 'la petición no lleva plazo').toBe(30_000)

    fallar()
    expect(await screen.findByRole('alert')).toHaveTextContent('Espera 12 minutos')
  })
})
