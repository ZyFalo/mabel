import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import Settings from '../../../pages/Settings'
import apiClient from '../../../api/client'
import { useAuthStore } from '../../../stores/authStore'
import { usePreferencesStore, type PreferencesData } from '../../../stores/preferencesStore'

/**
 * Ajustes → Mis datos, para quien lo lee (cambio `pulido-del-estudiante`).
 *
 * - DEF-20: dos botones se llamaban igual, «Ir a Cuenta», uno para corregir el
 *   nombre y otro para eliminar la cuenta. Un lector de pantalla los lista por
 *   su nombre, y dos iguales no se distinguen.
 */

vi.mock('../../../api/client', () => ({
  default: {
    get: vi.fn(() => Promise.resolve({ data: {} })),
    post: vi.fn(() => Promise.resolve({ data: {} })),
    put: vi.fn(() => Promise.resolve({ data: {} })),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}))

const PREFERENCIAS: PreferencesData = {
  user_id: 'u1',
  save_history: true,
  ui_language: 'es',
  tts_voice: null,
  accessibility: { voice_enabled: true, voice_mode_enabled: true, tts_enabled: false },
  checkin_enabled: true,
  preferred_chat_mode: 'chat',
}

beforeEach(() => {
  usePreferencesStore.setState({ preferences: PREFERENCIAS, loading: false, hasPreferences: true })
  useAuthStore.setState({
    user: { id: 'u1', email: 'camila@academia.umb.edu.co', display_name: 'Camila Rojas' } as never,
  })
  vi.mocked(apiClient.get).mockImplementation(((url: string) =>
    Promise.resolve({
      data: url === '/users/me/consent-status' ? { status: 'ok', scope: 'uso_mejora_anon' } : {},
    })) as never)
})

function montarMisDatos() {
  render(
    <MemoryRouter>
      <Settings open onClose={vi.fn()} initialTab="arco" />
    </MemoryRouter>,
  )
}

describe('DEF-20 · dos botones distintos se llaman distinto', () => {
  it('«Ir a Cuenta» dice a qué va en cada fila', () => {
    montarMisDatos()
    const nombres = screen
      .getAllByRole('button', { name: /^Ir a Cuenta/ })
      .map((b) => b.getAttribute('aria-label') ?? b.textContent)
    expect(nombres).toEqual([
      'Ir a Cuenta para corregir tu nombre',
      'Ir a Cuenta para eliminar tu cuenta',
    ])
  })
})
