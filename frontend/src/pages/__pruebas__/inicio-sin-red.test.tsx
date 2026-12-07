import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, fireEvent, screen } from '@testing-library/react'
import { renderEnRuta } from '../../test/render'
import { useAuthStore } from '../../stores/authStore'
import { useChatStore } from '../../stores/chatStore'
import { usePreferencesStore } from '../../stores/preferencesStore'
import { useToastStore } from '../../stores/toastStore'

/**
 * Escribir en Inicio sin red (2026-12-07).
 *
 * Al enviar, la caja se vaciaba antes de crear la conversación. Si no se podía
 * crear (sin red, por ejemplo), salía «No pudimos empezar la conversación» y lo
 * escrito se había perdido. Ahora vuelve a la caja; con red, nada cambia.
 */

vi.mock('../../api/client', () => ({
  default: { get: vi.fn(() => Promise.resolve({ data: {} })), post: vi.fn(), put: vi.fn() },
}))

const navegar = vi.fn()
vi.mock('react-router-dom', async () => {
  const real = await vi.importActual<typeof import('react-router-dom')>('react-router-dom')
  return {
    ...real,
    useNavigate: () => navegar,
    useOutletContext: () => ({
      openCrisis: vi.fn(),
      openCrisisAuto: vi.fn(),
      openSettings: vi.fn(),
    }),
  }
})

const TEXTO = 'Hola Mabel, hoy estoy bien'

beforeEach(() => {
  navegar.mockClear()
  useToastStore.setState({ toasts: [] })
  usePreferencesStore.setState({
    preferences: {
      user_id: 'u1',
      save_history: true,
      ui_language: 'es',
      tts_voice: null,
      accessibility: { voice_enabled: true },
      checkin_enabled: true,
      preferred_chat_mode: 'chat',
    },
    loading: false,
    hasPreferences: true,
  })
  useAuthStore.setState({
    user: { id: 'u1', email: 'a@academia.umb.edu.co', display_name: 'Camila Rojas' } as never,
  })
})

async function escribirYEnviar() {
  const { default: Home } = await import('../Home')
  renderEnRuta(<Home />, { ruta: '/home' })
  await act(async () => {
    await Promise.resolve()
  })
  const caja = screen.getByRole('textbox', { name: 'Mensaje para Mabel' })
  fireEvent.change(caja, { target: { value: TEXTO } })
  await act(async () => {
    fireEvent.keyDown(caja, { key: 'Enter', code: 'Enter' })
    await new Promise((r) => setTimeout(r, 0))
  })
  return caja
}

describe('Inicio, al enviar sin red', () => {
  it('si no se pudo empezar la conversación, lo escrito vuelve a la caja', async () => {
    useChatStore.setState({
      createSession: vi.fn().mockRejectedValue({ code: 'ERR_NETWORK', message: 'Network Error' }),
    } as never)

    const caja = await escribirYEnviar()

    expect(useToastStore.getState().toasts.map((t) => t.message)).toContain(
      'No pudimos empezar la conversación. Inténtalo de nuevo.',
    )
    expect(caja).toHaveValue(TEXTO)
    expect(navegar).not.toHaveBeenCalled()
  })

  it('con red, abre la conversación con el mensaje y la caja queda vacía (como siempre)', async () => {
    useChatStore.setState({
      createSession: vi.fn().mockResolvedValue({ id: 's-1', previous_session_closed: false }),
    } as never)

    const caja = await escribirYEnviar()

    expect(navegar).toHaveBeenCalledWith('/session/s-1/chat', {
      state: { pendingMessage: TEXTO, startedByVoice: false },
    })
    expect(caja).toHaveValue('')
  })
})
