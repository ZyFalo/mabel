import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, fireEvent, screen } from '@testing-library/react'
import { renderEnRuta } from '../../test/render'
import { useAuthStore } from '../../stores/authStore'
import { useChatStore } from '../../stores/chatStore'
import { usePreferencesStore } from '../../stores/preferencesStore'

/**
 * Con el panel SOS abierto, Inicio no dicta (2026-12-07, MT-21 de las
 * correcciones al manual: «mientras el panel SOS está abierto, Mabel calla y el
 * micrófono no escucha»).
 *
 * El dictado de Inicio seguía escuchando detrás del panel abierto con el botón,
 * y al callar el estudiante empezaba una conversación con lo dicho: quizá lo que
 * hablaba por teléfono con una línea de ayuda. Ahora se corta, y lo dicho hasta
 * ahí se queda en la caja sin enviarse.
 */

vi.mock('../../api/client', () => ({
  default: { get: vi.fn(() => Promise.resolve({ data: {} })), post: vi.fn(), put: vi.fn() },
}))

vi.mock('react-router-dom', async () => {
  const real = await vi.importActual<typeof import('react-router-dom')>('react-router-dom')
  return {
    ...real,
    useNavigate: () => vi.fn(),
    useOutletContext: () => ({
      openCrisis: vi.fn(),
      openCrisisAuto: vi.fn(),
      openSettings: vi.fn(),
    }),
  }
})

const abortado = vi.fn()

class ReconocimientoFalso {
  lang = ''
  continuous = false
  interimResults = false
  maxAlternatives = 1
  onstart: (() => void) | null = null
  onend: (() => void) | null = null
  onresult: (() => void) | null = null
  onerror: (() => void) | null = null
  start() {
    this.onstart?.()
  }
  stop() {
    this.onend?.()
  }
  abort() {
    abortado()
    this.onend?.()
  }
}

beforeEach(() => {
  abortado.mockClear()
  ;(window as unknown as Record<string, unknown>).SpeechRecognition = ReconocimientoFalso
  useChatStore.setState({ sosOpen: false })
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

afterEach(() => {
  delete (window as unknown as Record<string, unknown>).SpeechRecognition
})

async function dictarEnInicio() {
  const { default: Home } = await import('../Home')
  renderEnRuta(<Home />, { ruta: '/home' })
  await act(async () => {
    await Promise.resolve()
  })
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Hablar con Mabel' }))
  })
  expect(screen.getByRole('button', { name: 'Terminar y enviar' })).toBeInTheDocument()
}

describe('Inicio con el panel SOS abierto', () => {
  it('abrir el panel corta el dictado, sin enviarlo', async () => {
    await dictarEnInicio()

    await act(async () => {
      useChatStore.setState({ sosOpen: true })
    })

    expect(abortado, 'el dictado siguió escuchando detrás del panel').toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Hablar con Mabel' })).toBeInTheDocument()
  })

  it('sin el panel, el dictado sigue escuchando', async () => {
    await dictarEnInicio()
    expect(abortado).not.toHaveBeenCalled()
  })
})
