import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'

import ChangeEmailModal from '../ChangeEmailModal'
import apiClient from '../../../api/client'
import { INSTITUCION } from '../../../constants/institucion'
import { useInstitucionStore } from '../../../stores/institucionStore'

/**
 * El diálogo de cambio de correo conoce todos los dominios que acepta el servidor
 * (cambio `institucion-en-un-sitio`, D4).
 *
 * Qué protege. Antes el diálogo traía un dominio escrito en su código. Pero
 * `INSTITUTIONAL_EMAIL_DOMAINS` puede tener más de uno y cambia por despliegue:
 * con un segundo dominio, el servidor aceptaba `ana@otra.edu.co` y el diálogo lo
 * rechazaba antes de enviarlo, sin que ningún administrador pudiera hacer nada.
 * Ahora los dominios llegan de la API (`GET /system-config/institution`), el
 * error los nombra todos y, mientras la API no contesta o falla, valen los del
 * archivo de la institución. La prueba hermana
 * (`cambio-de-correo-institucional.test.tsx`) protege el caso de un solo dominio.
 */

vi.mock('../../../api/client', () => ({
  default: { get: vi.fn(), patch: vi.fn() },
}))

const ID = '11111111-1111-4111-8111-111111111111'
const MOTIVO = 'Corrección pedida por la propia estudiante.'
const PRIMERO = INSTITUCION.dominiosDeCorreo[0]
const SEGUNDO = 'otra.edu.co'

function montar(abierto = true) {
  return render(
    <MemoryRouter>
      <ChangeEmailModal
        open={abierto}
        userId={ID}
        userLabel="Andrea Estudiante"
        currentEmailMasked="a***@academia.umb.edu.co"
        onClose={vi.fn()}
        onChanged={vi.fn()}
      />
    </MemoryRouter>,
  )
}

describe('Cambio de correo · varios dominios', () => {
  beforeEach(() => {
    // `restoreMocks` (vitest.config.ts) borra las respuestas simuladas antes de cada prueba.
    vi.mocked(apiClient.patch).mockResolvedValue({ data: {} } as never)
    vi.mocked(apiClient.get).mockResolvedValue({
      data: { email_domains: [PRIMERO, SEGUNDO] },
    } as never)
    useInstitucionStore.setState({ dominiosDeCorreo: [PRIMERO], estado: 'sin_cargar' })
  })
  afterEach(() => cleanup())

  it('con dos dominios, el segundo vale: se habilita el botón y no hay error', async () => {
    const usuario = userEvent.setup()
    montar()
    await usuario.type(screen.getByLabelText('Motivo'), MOTIVO)
    await waitFor(() => expect(useInstitucionStore.getState().dominiosDeCorreo).toHaveLength(2))

    await usuario.type(screen.getByLabelText('Correo nuevo'), `ana@${SEGUNDO}`)

    expect(screen.getByRole('button', { name: 'Cambiar correo' })).toBeEnabled()
    expect(screen.getByLabelText('Correo nuevo')).not.toHaveAttribute('aria-invalid')
    expect(screen.queryByText(/Tiene que ser un correo/)).not.toBeInTheDocument()

    await usuario.click(screen.getByRole('button', { name: 'Cambiar correo' }))
    expect(apiClient.patch).toHaveBeenCalledWith(`/admin/users/${ID}/email`, {
      email: `ana@${SEGUNDO}`,
      reason: MOTIVO,
    })
  })

  it('el error nombra todos los dominios que acepta el servidor', async () => {
    const usuario = userEvent.setup()
    montar()
    await waitFor(() => expect(useInstitucionStore.getState().dominiosDeCorreo).toHaveLength(2))

    await usuario.type(screen.getByLabelText('Correo nuevo'), 'persona@gmail.com')

    expect(screen.getByText(`Tiene que ser un correo @${PRIMERO} o @${SEGUNDO}.`)).toBeVisible()
    expect(screen.getByLabelText('Correo nuevo')).toHaveAttribute('aria-invalid', 'true')
  })

  it('el ejemplo del campo usa el primer dominio', async () => {
    montar()
    await waitFor(() => expect(useInstitucionStore.getState().estado).toBe('lista'))

    expect(screen.getByLabelText('Correo nuevo')).toHaveAttribute(
      'placeholder',
      `nombre.apellido@${PRIMERO}`,
    )
  })

  it('si la API falla, valen los del archivo y el diálogo funciona igual', async () => {
    vi.mocked(apiClient.get).mockRejectedValue(new Error('sin red'))
    const usuario = userEvent.setup()
    montar()
    await usuario.type(screen.getByLabelText('Motivo'), MOTIVO)
    await waitFor(() => expect(apiClient.get).toHaveBeenCalled())
    await waitFor(() => expect(useInstitucionStore.getState().estado).toBe('sin_cargar'))

    await usuario.type(screen.getByLabelText('Correo nuevo'), `ana@${PRIMERO}`)

    expect(screen.getByRole('button', { name: 'Cambiar correo' })).toBeEnabled()
    await usuario.clear(screen.getByLabelText('Correo nuevo'))
    await usuario.type(screen.getByLabelText('Correo nuevo'), `ana@${SEGUNDO}`)
    expect(screen.getByRole('button', { name: 'Cambiar correo' })).toBeDisabled()
    expect(screen.getByText(`Tiene que ser un correo @${PRIMERO}.`)).toBeVisible()
  })

  it('cerrado no pide nada: los dominios se piden al abrir el diálogo', async () => {
    montar(false)
    await Promise.resolve()

    expect(apiClient.get).not.toHaveBeenCalled()
  })
})
