import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import UserDetailDrawer from '../UserDetailDrawer'
import type { FichaDeUsuario } from '../../../api/tipos'

/**
 * Cada botón del cajón abre SU modal.
 *
 * Qué protege. El 2026-09-19 «Cambiar correo» no hacía nada: el botón
 * ponía `emailOpen` en verdadero, pero el modal estaba montado bajo
 * `{roleOpen && …}` —la bandera del modal de al lado—, así que solo
 * aparecía si antes se abría «Conceder revisión clínica», y entonces
 * salía encima de él. Una palabra equivocada en la condición.
 *
 * Por qué no lo vio nadie: el endpoint tiene doce pruebas y el modal se
 * había probado suelto, pasándole `open`. Ninguna de las dos capas podía
 * ver el cable que las une, porque el defecto no estaba en ninguna de
 * las dos. Esta prueba monta el cajón entero y pulsa, que es lo único
 * que reproduce lo que hace el administrador.
 *
 * Las dos direcciones importan. Comprobar solo que el de correo abre
 * dejaría pasar el arreglo perezoso —montar los dos modales siempre—,
 * que devuelve el mismo síntoma al revés: el de correo asomando encima
 * del de rol.
 */

const FICHA: FichaDeUsuario = {
  id: '11111111-1111-4111-8111-111111111111',
  email_masked: 'w***@academia.umb.edu.co',
  email: null,
  display_name: 'William Peña',
  role: 'student',
  cohort: null,
  created_at: '2026-05-23T10:00:00Z',
  disabled_at: null,
  disabled_reason: null,
  consent_status: 'ok',
  consent_version: '3.1',
  consent_scope: 'investigacion',
  consent_accepted_at: '2026-05-23T10:05:00Z',
  consent_revoked_at: null,
  total_sessions: 4,
  total_messages: 37,
  last_session_at: '2026-09-18T15:00:00Z',
  total_reports_filed: 0,
  total_safety_events: 0,
  save_history: null,
  tts_enabled: null,
  asr_enabled: null,
  notifications_email: null,
}

vi.mock('../../../api/client', () => ({
  default: {
    get: vi.fn(() => Promise.resolve({ data: FICHA })),
    post: vi.fn(() => Promise.resolve({ data: {} })),
    patch: vi.fn(() => Promise.resolve({ data: FICHA })),
    delete: vi.fn(() => Promise.resolve({ data: {} })),
  },
}))

const CORREO = /cambiar el correo de/i

async function abrirElCajon() {
  const usuario = userEvent.setup()
  render(<UserDetailDrawer userId={FICHA.id} onClose={vi.fn()} />)
  // El detalle llega por una promesa: sin esperarlo, el pie todavía no
  // tiene botones y el `click` fallaría por una razón que no es la que
  // se está probando. Desde el 2026-10-17 las acciones viven en el
  // desplegable «Acciones sobre la cuenta» (P10): se abre antes de elegir.
  // Con margen: con la máquina cargada, el segundo por omisión no siempre basta.
  await screen.findByRole('button', { name: 'Acciones sobre la cuenta' }, { timeout: 5000 })
  return usuario
}

async function elegir(usuario: ReturnType<typeof userEvent.setup>, accion: RegExp) {
  await usuario.click(screen.getByRole('button', { name: 'Acciones sobre la cuenta' }))
  await usuario.click(screen.getByRole('button', { name: accion }))
}

describe('Cajón de detalle de usuario', () => {
  beforeEach(() => vi.clearAllMocks())

  it('«Cambiar correo» abre el modal de correo', async () => {
    const usuario = await abrirElCajon()

    await elegir(usuario, /cambiar correo/i)

    const modal = await screen.findByRole('dialog', { name: CORREO })
    expect(modal).toHaveAttribute('aria-modal', 'true')
    expect(
      screen.getByLabelText(/correo nuevo/i),
      'el modal abrió sin el campo donde se escribe el correo',
    ).toBeInTheDocument()
  })

  it('«Conceder revisión clínica» NO arrastra el modal de correo', async () => {
    const usuario = await abrirElCajon()

    await elegir(usuario, /conceder revisión clínica/i)

    expect(
      screen.queryByRole('dialog', { name: CORREO }),
      'el modal de correo salió encima del de rol',
    ).not.toBeInTheDocument()
  })

  it('el campo de grupo tiene nombre accesible, y es «Grupo»', async () => {
    // Dos cosas de una. Que el campo TENGA nombre: es un `<input>` sin
    // `<label>`, así que sin el `aria-label` un lector de pantalla solo
    // diría «cuadro de texto». Y cuál es: la columna se llama `cohort` y
    // en pantalla se lee «Grupo» a propósito (2026-09-20), porque el
    // término metodológico es el de la tesis y no el de quien mira el
    // panel. Si alguien «unifica» las dos palabras, esto cae.
    await abrirElCajon()

    expect(screen.getByLabelText('Grupo')).toBeInTheDocument()
    expect(screen.queryByLabelText(/cohorte/i)).not.toBeInTheDocument()
  })

  it('el correo va enmascarado, y el completo no aparece en ningún sitio', async () => {
    // La ficha solo recibe `email_masked`. Lo que se protege es que nadie
    // la cambie para pintar otro campo: la cabecera lo dice arriba de todo
    // desde el 2026-10-17 (P10).
    await abrirElCajon()

    const ficha = screen.getByRole('dialog', { name: 'Detalle de usuario' })
    expect(ficha.querySelector('header')).toHaveTextContent('w***@academia.umb.edu.co')
    expect(document.body.textContent).not.toMatch(/william[^*]*@/i)
  })

  it('sin pulsar nada, el cajón es el único diálogo en pantalla', async () => {
    await abrirElCajon()

    const dialogos = screen.getAllByRole('dialog')
    expect(dialogos).toHaveLength(1)
    // Con el antetítulo, que no cambia: el foco entra antes de que lleguen los
    // datos, y un nombre que incluyera el título cargado se anunciaría como
    // «Detalle de usuario, Cargando…». Lo encontró la revisión del 2026-09-22.
    expect(dialogos[0]).toHaveAccessibleName('Detalle de usuario')
  })
})
