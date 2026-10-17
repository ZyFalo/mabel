import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'

import CreateReviewerModal from '../CreateReviewerModal'
import Users from '../../../pages/admin/Users'
import apiClient from '../../../api/client'
import { useToastStore } from '../../../stores/toastStore'

/**
 * El alta de revisión clínica desde el panel (decisión 36 del PO, cambio
 * `alcances-del-admin`, D5).
 *
 * Qué protege. El rol de revisión clínica solo se daba a una cuenta que ya
 * existía, y el registro solo admite el dominio institucional (D-24): la
 * persona de Bienestar con otro correo se quedaba fuera, y la salida era un
 * SQL a mano. Ahora el administrador la da de alta desde Usuarios. El servidor
 * crea la cuenta, escribe la bitácora y manda el enlace de 72 horas
 * (`backend/tests/test_alta_de_revision_clinica.py`). Lo que el servidor no
 * puede dar, y se vigila aquí:
 *
 * - que el diálogo pida las tres cosas que el servidor exige y no deje enviar
 *   un motivo que la bitácora rechazaría, ni un nombre o un correo vacíos;
 * - que mande exactamente lo escrito, sin espacios de más;
 * - que diga la verdad sobre el correo: con `invitation_sent: false` la cuenta
 *   existe pero la persona no tiene su enlace, y un «éxito» a secas dejaría al
 *   administrador creyendo que ya le llegó. Es un aviso, y dice qué hacer;
 * - que un correo repetido (409) enseñe lo que dice el servidor y NO cierre el
 *   diálogo, para no perder lo escrito;
 * - que no se cierre con la petición en vuelo: la cuenta se crearía sin que
 *   quien la pidió llegue a ver el resultado;
 * - que en Usuarios el botón abra el diálogo y que, al crearse la cuenta, se
 *   recargue el listado y se abra su ficha (`?user=<id>`).
 *
 * Que sea un diálogo de verdad (foco, tabulador, Escape) lo vigila
 * `components/__pruebas__/modales-son-dialogos.test.tsx`.
 */

vi.mock('../../../api/client', () => ({
  default: { get: vi.fn(), post: vi.fn(), patch: vi.fn() },
}))

const ID_NUEVA = '22222222-2222-4222-8222-222222222222'
const CORREO = 'ana.gomez@bienestar.umb.edu.co'
const NOMBRE = 'Ana Gómez'
const MOTIVO = 'Psicóloga de Bienestar asignada al piloto.'
const RUTA_DEL_ALTA = '/admin/users/clinical-reviewers'

const TOAST_EXITO = 'Cuenta creada. Le enviamos un correo para elegir su contraseña.'
const TOAST_SIN_CORREO =
  'Cuenta creada, pero el correo no salió. Pídele que use «¿Olvidaste tu contraseña?» al iniciar sesión.'

/** Un error tal como lo entrega axios cuando el servidor responde. */
function errorDelServidor(status: number, detail?: unknown) {
  return { response: { status, data: detail === undefined ? {} : { detail } } }
}

/** Una petición que no se resuelve hasta que la prueba lo decide. */
function enVuelo<T>() {
  let resolver!: (valor: T) => void
  const promesa = new Promise<T>((r) => {
    resolver = r
  })
  return { promesa, resolver }
}

function textosDeLosAvisos() {
  return useToastStore.getState().toasts.map((t) => ({ tipo: t.type, texto: t.message }))
}

beforeEach(() => {
  vi.clearAllMocks()
  useToastStore.setState({ toasts: [] })
})
afterEach(() => cleanup())

// ── El diálogo ────────────────────────────────────────────────────────────

describe('Dar de alta a revisión clínica · el diálogo', () => {
  const alCerrar = vi.fn()
  const alCrear = vi.fn()

  function montar() {
    return render(<CreateReviewerModal open onClose={alCerrar} onCreated={alCrear} />)
  }

  /** Rellena los tres campos; cada valor se puede sustituir. */
  async function rellenar(
    usuario: ReturnType<typeof userEvent.setup>,
    { correo = CORREO, nombre = NOMBRE, motivo = MOTIVO } = {},
  ) {
    if (correo) await usuario.type(screen.getByLabelText('Correo'), correo)
    if (nombre) await usuario.type(screen.getByLabelText('Nombre'), nombre)
    if (motivo) await usuario.type(screen.getByLabelText('Motivo'), motivo)
  }

  const botonDeEnviar = () => screen.getByRole('button', { name: 'Dar de alta' })

  it('pide correo, nombre y motivo, y explica lo que la persona podrá hacer', () => {
    montar()

    const dialogo = screen.getByRole('dialog', { name: 'Dar de alta a revisión clínica' })
    expect(within(dialogo).getByLabelText('Correo')).toHaveAttribute('type', 'email')
    expect(within(dialogo).getByLabelText('Correo')).toHaveAttribute(
      'placeholder',
      'correo@universidad.edu.co',
    )
    expect(within(dialogo).getByLabelText('Nombre')).toHaveAttribute(
      'placeholder',
      'Nombre y apellido',
    )
    expect(within(dialogo).getByLabelText('Motivo').tagName).toBe('TEXTAREA')
    expect(within(dialogo).getByLabelText('Motivo')).toHaveAttribute(
      'placeholder',
      'Por qué se le da acceso. Queda en la bitácora.',
    )

    // El permiso que se reparte, dicho entero y con las palabras de
    // `ChangeRoleModal`: el nombre del rol no explica nada por sí solo.
    expect(within(dialogo).getAllByRole('listitem')).toHaveLength(3)
    expect(within(dialogo).getByText(/nombre y el correo completos/)).toBeInTheDocument()
    expect(
      within(dialogo).getByText('Entrará al módulo de eventos de seguridad y podrá atenderlos.'),
    ).toBeInTheDocument()

    // Y lo que va a pasar con el correo, antes de pulsar.
    expect(within(dialogo).getByText(/El enlace dura 72 horas/)).toBeInTheDocument()
    expect(within(dialogo).getByText(/Es\s+para quien todavía no tiene cuenta/)).toBeInTheDocument()

    expect(botonDeEnviar()).toBeDisabled()
  })

  it('no deja enviar mientras falte algo: el motivo corto, el nombre o el correo', async () => {
    const usuario = userEvent.setup()
    montar()

    // El motivo corto: nueve caracteres, y los espacios de delante no cuentan.
    await rellenar(usuario, { motivo: '   nueve 123' })
    expect(screen.getByText('Mínimo 10 caracteres.')).toBeInTheDocument()
    expect(botonDeEnviar()).toBeDisabled()
    await usuario.click(botonDeEnviar())
    expect(apiClient.post).not.toHaveBeenCalled()

    // Con diez caracteres ya se puede, y el contador pasa a contar.
    await usuario.type(screen.getByLabelText('Motivo'), 'x')
    expect(botonDeEnviar()).toBeEnabled()
    expect(screen.getByText('10 / 500')).toBeInTheDocument()

    // Un nombre de un solo carácter.
    const nombre = screen.getByLabelText('Nombre')
    await usuario.clear(nombre)
    await usuario.type(nombre, 'A')
    expect(botonDeEnviar()).toBeDisabled()
    await usuario.type(nombre, 'na')
    expect(botonDeEnviar()).toBeEnabled()

    // Un correo sin arroba.
    const correo = screen.getByLabelText('Correo')
    await usuario.clear(correo)
    await usuario.type(correo, 'ana.gomez')
    expect(botonDeEnviar()).toBeDisabled()
    await usuario.type(correo, '@bienestar.umb.edu.co')
    expect(botonDeEnviar()).toBeEnabled()
  })

  it('el motivo no pasa de 500 caracteres', async () => {
    const usuario = userEvent.setup()
    montar()

    const motivo = screen.getByLabelText('Motivo')
    await usuario.click(motivo)
    await usuario.paste('m'.repeat(600))
    expect((motivo as HTMLTextAreaElement).value).toHaveLength(500)
  })

  it('manda lo escrito, sin espacios de más, y con el correo enviado avisa y entrega el id', async () => {
    vi.mocked(apiClient.post).mockResolvedValue({
      data: { id: ID_NUEVA, invitation_sent: true },
    } as never)
    const usuario = userEvent.setup()
    montar()

    await rellenar(usuario, { nombre: '  Ana Gómez  ', motivo: '   Psicóloga de Bienestar.   ' })
    await usuario.click(botonDeEnviar())

    expect(apiClient.post).toHaveBeenCalledTimes(1)
    expect(apiClient.post).toHaveBeenCalledWith(RUTA_DEL_ALTA, {
      email: CORREO,
      display_name: 'Ana Gómez',
      reason: 'Psicóloga de Bienestar.',
    })
    await waitFor(() => expect(alCrear).toHaveBeenCalledWith(ID_NUEVA))
    expect(alCrear).toHaveBeenCalledTimes(1)
    expect(alCerrar).toHaveBeenCalledTimes(1)
    expect(textosDeLosAvisos()).toEqual([{ tipo: 'success', texto: TOAST_EXITO }])
  })

  it('si el correo no salió, la cuenta existe y lo dice con un aviso, no con un éxito', async () => {
    vi.mocked(apiClient.post).mockResolvedValue({
      data: { id: ID_NUEVA, invitation_sent: false },
    } as never)
    const usuario = userEvent.setup()
    montar()

    await rellenar(usuario)
    await usuario.click(botonDeEnviar())

    await waitFor(() => expect(alCrear).toHaveBeenCalledWith(ID_NUEVA))
    expect(alCerrar).toHaveBeenCalledTimes(1)
    expect(textosDeLosAvisos()).toEqual([{ tipo: 'warning', texto: TOAST_SIN_CORREO }])
  })

  it('un correo que ya tiene cuenta (409) enseña lo que dice el servidor y no cierra', async () => {
    const detalle =
      'Ese correo ya tiene una cuenta. Para darle el rol de revisión clínica, hazlo desde su ficha en Usuarios.'
    vi.mocked(apiClient.post).mockRejectedValue(errorDelServidor(409, detalle))
    const usuario = userEvent.setup()
    montar()

    await rellenar(usuario)
    await usuario.click(botonDeEnviar())

    expect(await screen.findByRole('alert')).toHaveTextContent(detalle)
    expect(alCerrar).not.toHaveBeenCalled()
    expect(alCrear).not.toHaveBeenCalled()
    expect(textosDeLosAvisos()).toEqual([])
    // Lo escrito sigue ahí y se puede corregir y reintentar.
    expect(screen.getByLabelText('Correo')).toHaveValue(CORREO)
    expect(screen.getByLabelText('Motivo')).toHaveValue(MOTIVO)
    expect(botonDeEnviar()).toBeEnabled()

    // Al tocar un campo, el error de antes deja de estar.
    await usuario.type(screen.getByLabelText('Correo'), 'x')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it.each([
    {
      caso: '409 sin texto del servidor',
      error: errorDelServidor(409),
      mensaje: 'Ese correo ya tiene cuenta.',
    },
    {
      caso: '403',
      error: errorDelServidor(403, 'Not enough permissions'),
      mensaje: 'No tienes permiso para dar de alta cuentas.',
    },
    {
      // El `detail` de un 422 es una lista de objetos: pintarla tal cual haría
      // que React lanzara y se cayera la aplicación entera.
      caso: '422 con la lista de errores de FastAPI',
      error: errorDelServidor(422, [
        {
          type: 'value_error',
          loc: ['body', 'reason'],
          msg: 'Value error, El motivo debe tener al menos 10 caracteres',
        },
      ]),
      mensaje: 'El motivo debe tener al menos 10 caracteres',
    },
    {
      caso: '422 sin texto del servidor',
      error: errorDelServidor(422),
      mensaje: 'Revisa el correo, el nombre y el motivo.',
    },
    {
      caso: '500',
      error: errorDelServidor(500, 'Internal Server Error'),
      mensaje: 'No se pudo crear la cuenta. Inténtalo de nuevo.',
    },
    {
      caso: 'sin respuesta del servidor',
      error: new Error('Network Error'),
      mensaje: 'No se pudo crear la cuenta. Inténtalo de nuevo.',
    },
  ])('$caso: muestra el mensaje y no cierra', async ({ error, mensaje }) => {
    vi.mocked(apiClient.post).mockRejectedValue(error)
    const usuario = userEvent.setup()
    montar()

    await rellenar(usuario)
    await usuario.click(botonDeEnviar())

    expect(await screen.findByRole('alert')).toHaveTextContent(mensaje)
    expect(alCerrar).not.toHaveBeenCalled()
    expect(alCrear).not.toHaveBeenCalled()
  })

  it('con la petición en vuelo no se cierra ni con Escape ni con el fondo ni con Cancelar', async () => {
    const peticion = enVuelo<{ data: { id: string; invitation_sent: boolean } }>()
    vi.mocked(apiClient.post).mockReturnValue(peticion.promesa as never)
    const usuario = userEvent.setup()
    montar()

    await rellenar(usuario)
    await usuario.click(botonDeEnviar())

    const enviando = await screen.findByRole('button', { name: 'Dando de alta…' })
    expect(enviando).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled()

    await usuario.keyboard('{Escape}')
    await usuario.click(screen.getByRole('presentation'))
    await usuario.click(screen.getByRole('button', { name: 'Cerrar' }))
    expect(alCerrar).not.toHaveBeenCalled()
    // Y un segundo clic no manda una segunda petición.
    await usuario.click(enviando)
    expect(apiClient.post).toHaveBeenCalledTimes(1)

    peticion.resolver({ data: { id: ID_NUEVA, invitation_sent: true } })
    await waitFor(() => expect(alCerrar).toHaveBeenCalledTimes(1))
    expect(alCrear).toHaveBeenCalledWith(ID_NUEVA)
  })

  it('sin petición en vuelo, Cancelar, la X y Escape cierran', async () => {
    const usuario = userEvent.setup()
    montar()

    await usuario.click(screen.getByRole('button', { name: 'Cancelar' }))
    await usuario.click(screen.getByRole('button', { name: 'Cerrar' }))
    await usuario.keyboard('{Escape}')
    expect(alCerrar).toHaveBeenCalledTimes(3)
    expect(apiClient.post).not.toHaveBeenCalled()
  })

  it('al volver a abrirlo empieza vacío', async () => {
    const usuario = userEvent.setup()
    const { rerender } = render(<CreateReviewerModal open onClose={alCerrar} onCreated={alCrear} />)

    await rellenar(usuario)
    rerender(<CreateReviewerModal open={false} onClose={alCerrar} onCreated={alCrear} />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    rerender(<CreateReviewerModal open onClose={alCerrar} onCreated={alCrear} />)

    expect(screen.getByLabelText('Correo')).toHaveValue('')
    expect(screen.getByLabelText('Nombre')).toHaveValue('')
    expect(screen.getByLabelText('Motivo')).toHaveValue('')
  })
})

// ── La página de Usuarios ─────────────────────────────────────────────────

describe('Dar de alta a revisión clínica · en Usuarios', () => {
  /** Muestra la URL actual: es donde `?user=<id>` abre la ficha. */
  function SondaDeLaUrl() {
    const { pathname, search } = useLocation()
    return <output data-testid="url">{`${pathname}${search}`}</output>
  }

  const FICHA_NUEVA = {
    id: ID_NUEVA,
    email_masked: 'a***@bienestar.umb.edu.co',
    display_name: NOMBRE,
    role: 'clinical_reviewer',
    cohort: null,
    created_at: '2026-10-17T15:00:00Z',
    disabled_at: null,
    disabled_reason: null,
    consent_status: null,
    total_sessions: 0,
    total_messages: 0,
    last_session_at: null,
    total_reports_filed: 0,
    total_safety_events: 0,
  }

  const llamadasAlListado = () =>
    vi.mocked(apiClient.get).mock.calls.filter(([ruta]) => ruta === '/admin/users')

  function montar() {
    vi.mocked(apiClient.get).mockImplementation(((ruta: string) => {
      if (ruta === '/admin/users') {
        return Promise.resolve({ data: { items: [], total: 0, page: 1, page_size: 20 } })
      }
      if (ruta === '/admin/users/cohorts') return Promise.resolve({ data: [] })
      if (ruta === `/admin/users/${ID_NUEVA}`) return Promise.resolve({ data: FICHA_NUEVA })
      return Promise.reject(new Error(`ruta sin simular: ${ruta}`))
    }) as never)
    return render(
      <MemoryRouter initialEntries={['/admin/users']}>
        <Routes>
          <Route path="/admin/users" element={<Users />} />
        </Routes>
        <SondaDeLaUrl />
      </MemoryRouter>,
    )
  }

  const botonDelAlta = () => screen.getByRole('button', { name: 'Dar de alta a revisión clínica' })

  it('la cabecera tiene el botón, con un icono que el lector de pantalla no lee', async () => {
    montar()
    await waitFor(() => expect(llamadasAlListado()).toHaveLength(1))

    const boton = botonDelAlta()
    expect(boton.closest('header')).not.toBeNull()
    const icono = boton.querySelector('svg')
    expect(icono).not.toBeNull()
    expect(icono).toHaveAttribute('aria-hidden', 'true')
    // Sin el diálogo abierto, el botón no ha pedido nada.
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('el botón abre el diálogo', async () => {
    const usuario = userEvent.setup()
    montar()
    await waitFor(() => expect(llamadasAlListado()).toHaveLength(1))

    await usuario.click(botonDelAlta())

    const dialogo = await screen.findByRole('dialog', { name: 'Dar de alta a revisión clínica' })
    expect(within(dialogo).getByLabelText('Correo')).toBeInTheDocument()
    expect(screen.getByTestId('url')).toHaveTextContent(/^\/admin\/users$/)
  })

  it('al crearse la cuenta se recarga el listado y se abre su ficha', async () => {
    vi.mocked(apiClient.post).mockResolvedValue({
      data: { id: ID_NUEVA, invitation_sent: true },
    } as never)
    const usuario = userEvent.setup()
    montar()
    await waitFor(() => expect(llamadasAlListado()).toHaveLength(1))

    await usuario.click(botonDelAlta())
    const dialogo = await screen.findByRole('dialog', { name: 'Dar de alta a revisión clínica' })
    await usuario.type(within(dialogo).getByLabelText('Correo'), CORREO)
    await usuario.type(within(dialogo).getByLabelText('Nombre'), NOMBRE)
    await usuario.type(within(dialogo).getByLabelText('Motivo'), MOTIVO)
    await usuario.click(within(dialogo).getByRole('button', { name: 'Dar de alta' }))

    expect(apiClient.post).toHaveBeenCalledWith(RUTA_DEL_ALTA, {
      email: CORREO,
      display_name: NOMBRE,
      reason: MOTIVO,
    })
    // La URL lleva la ficha de la cuenta nueva…
    await waitFor(() =>
      expect(screen.getByTestId('url')).toHaveTextContent(`/admin/users?user=${ID_NUEVA}`),
    )
    // …el listado se volvió a pedir, para que la cuenta aparezca en la tabla…
    await waitFor(() => expect(llamadasAlListado().length).toBeGreaterThanOrEqual(2))
    // …la ficha pidió a la persona…
    await waitFor(() => expect(apiClient.get).toHaveBeenCalledWith(`/admin/users/${ID_NUEVA}`))
    // …y el diálogo del alta ya no está: queda la ficha, que es el otro diálogo.
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'Dar de alta a revisión clínica' }),
      ).not.toBeInTheDocument(),
    )
    expect(textosDeLosAvisos()).toEqual([{ tipo: 'success', texto: TOAST_EXITO }])
  })

  it('si el alta falla, la URL no cambia y el listado no se recarga', async () => {
    vi.mocked(apiClient.post).mockRejectedValue(
      errorDelServidor(409, 'Ese correo ya tiene cuenta.'),
    )
    const usuario = userEvent.setup()
    montar()
    await waitFor(() => expect(llamadasAlListado()).toHaveLength(1))

    await usuario.click(botonDelAlta())
    const dialogo = await screen.findByRole('dialog', { name: 'Dar de alta a revisión clínica' })
    await usuario.type(within(dialogo).getByLabelText('Correo'), CORREO)
    await usuario.type(within(dialogo).getByLabelText('Nombre'), NOMBRE)
    await usuario.type(within(dialogo).getByLabelText('Motivo'), MOTIVO)
    await usuario.click(within(dialogo).getByRole('button', { name: 'Dar de alta' }))

    expect(await within(dialogo).findByRole('alert')).toHaveTextContent(
      'Ese correo ya tiene cuenta.',
    )
    expect(screen.getByTestId('url')).toHaveTextContent(/^\/admin\/users$/)
    expect(llamadasAlListado()).toHaveLength(1)
  })
})
