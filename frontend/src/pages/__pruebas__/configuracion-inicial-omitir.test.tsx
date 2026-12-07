import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import Onboarding from '../Onboarding'
import { guardarPreferencias, leerPreferencias } from '../../api/preferencias'
import { usePreferencesStore } from '../../stores/preferencesStore'

/**
 * «Omitir» en la configuración inicial salta el paso actual sin elegir
 * (2026-12-07, MU-11 de las correcciones al manual).
 *
 * En el último paso guardaba unas preferencias vacías (`updatePreferences({})`):
 * el servidor ponía las suyas y se perdía también lo elegido en el primer paso.
 * Ahora guarda lo elegido en el primero y deja el último con los valores por
 * defecto que enseña la pantalla. En el primer paso pasa al segundo, y ese paso
 * también queda sin elegir. «Comenzar» guarda todo lo elegido, como siempre.
 */

vi.mock('../../api/preferencias', () => ({
  leerPreferencias: vi.fn(),
  guardarPreferencias: vi.fn(),
}))

const leer = vi.mocked(leerPreferencias)
const guardar = vi.mocked(guardarPreferencias)

beforeEach(() => {
  vi.clearAllMocks()
  usePreferencesStore.getState().clear()
  leer.mockRejectedValue({
    response: { status: 404, data: { detail: 'Preferencias no encontradas' } },
  })
  guardar.mockImplementation(async (cambio) => ({ user_id: 'u1', ...cambio }) as never)
})
afterEach(() => cleanup())

async function montar() {
  render(
    <MemoryRouter initialEntries={['/onboarding']}>
      <Routes>
        <Route path="/onboarding" element={<Onboarding />} />
        <Route path="/home" element={<p>Pantalla de inicio</p>} />
      </Routes>
    </MemoryRouter>,
  )
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0))
  })
}

async function pulsar(nombre: string | RegExp) {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: nombre }))
    await new Promise((r) => setTimeout(r, 0))
  })
}

function interruptor(nombre: string) {
  fireEvent.click(screen.getByRole('switch', { name: nombre }))
}

describe('Omitir en la configuración inicial', () => {
  it('en el último paso guarda lo elegido en el primero, y este sin elegir', async () => {
    await montar()
    interruptor('Guardar historial') // por defecto, apagado
    interruptor('Check-in') // por defecto, encendido
    await pulsar('Continuar')
    interruptor('Voz de Mabel') // lo toca, pero lo omite: queda el valor por defecto
    await pulsar('Omitir')

    expect(guardar).toHaveBeenCalledTimes(1)
    expect(guardar).toHaveBeenCalledWith({
      save_history: true,
      checkin_enabled: false,
      accessibility: { voice_enabled: true, voice_mode_enabled: true, tts_enabled: false },
      preferred_chat_mode: 'chat',
    })
    expect(screen.getByText('Pantalla de inicio')).toBeInTheDocument()
  })

  it('en el primer paso pasa al segundo sin guardar, y ese paso queda sin elegir', async () => {
    await montar()
    interruptor('Guardar historial') // lo toca, pero lo omite: queda el valor por defecto
    await pulsar('Omitir')
    expect(guardar).not.toHaveBeenCalled()
    expect(screen.getByRole('switch', { name: 'Voz de Mabel' })).toBeInTheDocument()

    await pulsar('Comenzar')
    expect(guardar).toHaveBeenCalledWith(
      expect.objectContaining({ save_history: false, checkin_enabled: true }),
    )
  })

  it('«Comenzar» guarda todo lo elegido, como siempre', async () => {
    await montar()
    interruptor('Guardar historial')
    await pulsar('Continuar')
    interruptor('Voz de Mabel')
    await pulsar('Comenzar')

    expect(guardar).toHaveBeenCalledWith(
      expect.objectContaining({
        save_history: true,
        checkin_enabled: true,
        accessibility: expect.objectContaining({ voice_enabled: false }),
      }),
    )
  })
})
