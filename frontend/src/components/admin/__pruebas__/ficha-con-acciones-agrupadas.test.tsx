import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import UserDetailDrawer from '../UserDetailDrawer'
import type { FichaDeUsuario } from '../../../api/tipos'
import apiClient from '../../../api/client'

/**
 * La ficha de usuario, con las acciones agrupadas (P10, decisión 48 del PO;
 * cambio `repaso-del-panel`).
 *
 * Qué protege. El pie de la ficha tenía hasta cuatro botones del mismo peso,
 * con «Deshabilitar cuenta» entre «Cambiar correo» y «Cerrar»: lo más
 * delicado del panel a un clic de distancia, junto a lo más inocuo. Ahora el
 * pie dice «Cerrar» y «Acciones sobre la cuenta», y dentro, lo destructivo va
 * al final, en rojo y separado. Además, arriba se lee quién es, y la voz se
 * dice como la tiene guardada el estudiante (DEF-03).
 */

vi.mock('../../../api/client', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(() => Promise.resolve({ data: {} })),
    patch: vi.fn(() => Promise.resolve({ data: {} })),
    delete: vi.fn(() => Promise.resolve({ data: {} })),
  },
}))

const pedir = vi.mocked(apiClient.get)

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
  total_safety_events: null,
  save_history: true,
  tts_enabled: true,
  asr_enabled: false,
  notifications_email: null,
}

async function abrir(cambios: Partial<FichaDeUsuario> = {}) {
  pedir.mockResolvedValue({ data: { ...FICHA, ...cambios } } as never)
  const usuario = userEvent.setup()
  render(<UserDetailDrawer userId={FICHA.id} onClose={vi.fn()} />)
  const ficha = await screen.findByRole('dialog', { name: 'Detalle de usuario' })
  // Con margen: con la máquina cargada, el segundo por omisión no siempre basta.
  await within(ficha).findByText('William Peña', undefined, { timeout: 5000 })
  return { usuario, ficha }
}

/** Los botones del pie de la ficha, por su nombre. */
function botonesDelPie(ficha: HTMLElement): string[] {
  const pie = ficha.querySelector('footer') as HTMLElement
  return within(pie)
    .getAllByRole('button')
    .map((b) => b.textContent?.trim() ?? '')
}

describe('La ficha de usuario, con las acciones agrupadas', () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(() => cleanup())

  it('el pie dice «Cerrar» y «Acciones sobre la cuenta», nada más', async () => {
    const { ficha } = await abrir()
    expect(botonesDelPie(ficha), 'el pie vuelve a tener los botones sueltos').toEqual([
      'Cerrar',
      'Acciones sobre la cuenta',
    ])
  })

  it('dentro, lo destructivo va al final, en rojo y separado; y no se ofrece eliminar una cuenta activa', async () => {
    const { usuario, ficha } = await abrir()
    await usuario.click(within(ficha).getByRole('button', { name: 'Acciones sobre la cuenta' }))

    const pie = ficha.querySelector('footer') as HTMLElement
    const opciones = within(pie)
      .getAllByRole('button')
      .map((b) => b.textContent?.trim())
      .filter((t) => t !== 'Cerrar' && t !== 'Acciones sobre la cuenta')
    expect(opciones).toEqual([
      'Cambiar correo',
      'Conceder revisión clínica',
      'Deshabilitar cuenta…',
    ])

    const deshabilitar = within(pie).getByRole('button', { name: 'Deshabilitar cuenta…' })
    expect(deshabilitar.style.color).toBe('var(--danger-700)')
    // La línea que lo separa: el elemento justo antes del botón.
    const linea = deshabilitar.previousElementSibling as HTMLElement | null
    expect(linea, 'nada separa lo destructivo del resto').not.toBeNull()
    expect(linea).toHaveAttribute('aria-hidden', 'true')
    expect(linea?.getAttribute('style')).toContain('border-top')
    expect(within(pie).queryByRole('button', { name: /Eliminar/ })).not.toBeInTheDocument()
    expect(within(pie).getByText('Para eliminar una cuenta hay que deshabilitarla primero.'))
  })

  it('una cuenta deshabilitada ofrece reactivarla y eliminarla, no deshabilitarla, y dice desde cuándo y por qué', async () => {
    const { usuario, ficha } = await abrir({
      disabled_at: '2026-10-01T15:00:00Z',
      disabled_reason: 'Dejó el piloto',
    })
    expect(within(ficha).getByRole('note', { name: 'Cuenta deshabilitada' })).toHaveTextContent(
      'Motivo: Dejó el piloto',
    )

    await usuario.click(within(ficha).getByRole('button', { name: 'Acciones sobre la cuenta' }))
    const pie = ficha.querySelector('footer') as HTMLElement
    expect(within(pie).getByRole('button', { name: 'Reactivar cuenta' })).toBeInTheDocument()
    expect(
      within(pie).getByRole('button', { name: 'Eliminar permanentemente…' }),
    ).toBeInTheDocument()
    expect(within(pie).queryByRole('button', { name: /Deshabilitar/ })).not.toBeInTheDocument()
    expect(within(pie).getByText('Para cambiar el rol, la cuenta tiene que estar activa.'))
  })

  it('una cuenta de administración no ofrece ninguna acción, y dice por qué', async () => {
    const { ficha } = await abrir({ role: 'admin' })
    expect(botonesDelPie(ficha)).toEqual(['Cerrar'])
    expect(
      within(ficha).getByText(/Las cuentas administrativas no se pueden deshabilitar/),
    ).toBeInTheDocument()
  })

  it('al elegir, el foco queda en «Acciones sobre la cuenta» y el diálogo se abre encima', async () => {
    const { usuario, ficha } = await abrir()
    const acciones = within(ficha).getByRole('button', { name: 'Acciones sobre la cuenta' })
    await usuario.click(acciones)
    await usuario.click(within(ficha).getByRole('button', { name: 'Cambiar correo' }))

    expect(await screen.findByRole('dialog', { name: /cambiar el correo de/i })).toBeVisible()
    expect(acciones).toHaveAttribute('aria-expanded', 'false')
    await usuario.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: /cambiar el correo de/i })).not.toBeInTheDocument()
    expect(acciones, 'el foco no volvió al desplegable').toHaveFocus()
  })

  it('arriba dice quién es: el correo enmascarado, el rol y si la cuenta está activa', async () => {
    const { ficha } = await abrir()
    const cabecera = ficha.querySelector('header') as HTMLElement
    expect(cabecera).toHaveTextContent('w***@academia.umb.edu.co')
    expect(cabecera).toHaveTextContent('Estudiante')
    expect(cabecera).toHaveTextContent('Activa')
  })

  it('la voz se dice como la tiene guardada, y sin preferencias, «Sin datos» (DEF-03)', async () => {
    const { ficha } = await abrir()
    const fila = (texto: string) => within(ficha).getByText(texto).parentElement as HTMLElement
    expect(fila('Escucha a Mabel en voz alta')).toHaveTextContent('Sí')
    expect(fila('Le habla a Mabel por voz')).toHaveTextContent('No')
    expect(within(ficha).queryByText('Voz elegida')).not.toBeInTheDocument()
    cleanup()

    const otra = await abrir({ tts_enabled: null, asr_enabled: null, save_history: null })
    const filaOtra = (texto: string) =>
      within(otra.ficha).getByText(texto).parentElement as HTMLElement
    expect(filaOtra('Escucha a Mabel en voz alta')).toHaveTextContent('Sin datos')
    expect(filaOtra('Le habla a Mabel por voz')).toHaveTextContent('Sin datos')
    expect(filaOtra('Guarda su historial')).toHaveTextContent('Sin datos')
  })
})
