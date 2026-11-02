import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'

import ChangeEmailModal from '../ChangeEmailModal'
import apiClient from '../../../api/client'
import { INSTITUCION } from '../../../constants/institucion'

/**
 * El cambio de correo del panel solo admite el dominio institucional.
 *
 * Qué protege (decisión 17b del PO, 2026-10-13, cambio `alcances-del-admin`).
 * Hasta el 2026-10-17 el diálogo dejaba mover una cuenta a cualquier dominio
 * con solo un aviso amarillo. Con eso el administrador podía llevar la cuenta
 * de un estudiante a un buzón suyo y entrar a su historial con «¿Olvidaste tu
 * contraseña?». Ahora un correo de otro dominio es un error que no deja
 * enviar: el servidor lo rechaza con un 422 (`test_admin_cambio_de_correo.py`)
 * y el diálogo ni siquiera llega a pedirlo.
 *
 * Lo que se vigila aquí es lo que el servidor no puede dar: que el error
 * aparezca en cuanto hay una arroba y el dominio no es el institucional, que
 * el campo lo diga a quien usa un lector de pantalla (`aria-invalid` y un
 * mensaje al que apunta `aria-describedby`), que el botón no se active y que
 * pulsar no mande nada. Y lo contrario, que importa igual: que quien aún está
 * escribiendo la parte de antes de la arroba no vea un error que todavía no
 * tiene.
 */

vi.mock('../../../api/client', () => ({
  default: { patch: vi.fn() },
}))

const ID = '11111111-1111-4111-8111-111111111111'
const MOTIVO = 'Corrección pedida por la propia estudiante.'
const DOMINIO = INSTITUCION.dominiosDeCorreo[0]
const MENSAJE = `Tiene que ser un correo @${DOMINIO}.`
const alCambiar = vi.fn()

function montar() {
  return render(
    <MemoryRouter>
      <ChangeEmailModal
        open
        userId={ID}
        userLabel="Andrea Estudiante"
        currentEmailMasked="a***@academia.umb.edu.co"
        onClose={vi.fn()}
        onChanged={alCambiar}
      />
    </MemoryRouter>,
  )
}

/** Escribe el motivo (ya válido) y el correo, y devuelve las piezas a mirar. */
async function escribir(correo: string) {
  const usuario = userEvent.setup()
  montar()
  await usuario.type(screen.getByLabelText('Motivo'), MOTIVO)
  if (correo) await usuario.type(screen.getByLabelText('Correo nuevo'), correo)
  return {
    usuario,
    campo: screen.getByLabelText('Correo nuevo'),
    boton: screen.getByRole('button', { name: 'Cambiar correo' }),
  }
}

describe('Cambio de correo · solo el dominio institucional', () => {
  beforeEach(() => {
    // `restoreMocks` (vitest.config.ts) borra la respuesta simulada antes de
    // cada prueba: hay que devolvérsela aquí.
    vi.mocked(apiClient.patch).mockResolvedValue({ data: {} } as never)
    alCambiar.mockClear()
  })
  afterEach(() => cleanup())

  it('con un correo de otro dominio: error visible, campo inválido, botón apagado y nada se envía', async () => {
    const { usuario, campo, boton } = await escribir('persona@gmail.com')

    expect(boton).toBeDisabled()
    expect(campo).toHaveAttribute('aria-invalid', 'true')

    // El mensaje es visible y es el que describe al campo.
    const mensaje = screen.getByText(MENSAJE)
    expect(mensaje).toBeVisible()
    const idDescripcion = campo.getAttribute('aria-describedby')
    expect(idDescripcion, 'el campo no apunta a ningún mensaje').toBeTruthy()
    expect(document.getElementById(idDescripcion!)?.textContent).toBe(MENSAJE)

    // Sin `role="alert"`: se dispararía en cada pulsación.
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    await usuario.click(boton)
    expect(apiClient.patch).not.toHaveBeenCalled()
  })

  it('con un correo institucional deja enviar y llama al servidor', async () => {
    const { usuario, campo, boton } = await escribir('ana.perez@academia.umb.edu.co')

    expect(boton).toBeEnabled()
    expect(campo).not.toHaveAttribute('aria-invalid')
    expect(screen.queryByText(MENSAJE)).not.toBeInTheDocument()

    await usuario.click(boton)
    expect(apiClient.patch).toHaveBeenCalledTimes(1)
    expect(apiClient.patch).toHaveBeenCalledWith(`/admin/users/${ID}/email`, {
      email: 'ana.perez@academia.umb.edu.co',
      reason: MOTIVO,
    })
    expect(alCambiar).toHaveBeenCalledTimes(1)
  })

  it('mientras no hay arroba no hay error, pero tampoco se puede enviar', async () => {
    const { campo, boton } = await escribir('ana.perez')

    expect(screen.queryByText(MENSAJE)).not.toBeInTheDocument()
    expect(campo).not.toHaveAttribute('aria-invalid')
    expect(campo).not.toHaveAttribute('aria-describedby')
    expect(boton).toBeDisabled()
  })

  it('el error aparece al escribir la arroba y se va al corregir el dominio', async () => {
    const { usuario, campo, boton } = await escribir('ana.perez@')
    expect(screen.getByText(MENSAJE)).toBeVisible()
    expect(campo).toHaveAttribute('aria-invalid', 'true')

    await usuario.type(campo, DOMINIO)
    expect(screen.queryByText(MENSAJE)).not.toBeInTheDocument()
    expect(campo).not.toHaveAttribute('aria-invalid')
    expect(boton).toBeEnabled()
  })

  it('los espacios alrededor no cuentan, ni tampoco las mayúsculas del dominio', async () => {
    const { boton } = await escribir('  Ana.Perez@ACADEMIA.UMB.EDU.CO  ')

    expect(screen.queryByText(MENSAJE)).not.toBeInTheDocument()
    expect(boton).toBeEnabled()
  })
})
