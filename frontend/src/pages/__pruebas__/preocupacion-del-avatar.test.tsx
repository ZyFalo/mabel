import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act } from '@testing-library/react'
import { renderEnRuta } from '../../test/render'
import apiClient from '../../api/client'
import { useChatStore } from '../../stores/chatStore'
import { usePreferencesStore, type PreferencesData } from '../../stores/preferencesStore'
import Chat from '../Chat'
import { PREOCUPADA_TRAS_EL_PANEL_MS } from '../../hooks/usePreocupacionTrasElPanel'

/**
 * La cara de preocupación no se queda puesta (hallazgo del agente de la tesis
 * al cotejar el texto con el código, 2026-10-18).
 *
 * Cuando se detecta riesgo, Mabel pone cara de preocupación, y la sostiene un
 * rato después de que se cierra el panel SOS: la crisis no se despacha en el
 * instante en que se cierra. Pero el temporizador que la devolvía a la cara de
 * siempre se cancelaba al cerrarse el panel, y si se cerraba antes de 12 s la
 * preocupación se quedaba para el resto de la conversación.
 */

vi.mock('../../api/client', () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))

vi.mock('react-router-dom', async () => {
  const real = await vi.importActual<typeof import('react-router-dom')>('react-router-dom')
  return {
    ...real,
    useOutletContext: () => ({
      openCrisis: vi.fn(),
      openCrisisAuto: vi.fn(),
      openSettings: vi.fn(),
    }),
  }
})

const PREFERENCIAS: PreferencesData = {
  user_id: 'u1',
  save_history: true,
  ui_language: 'es',
  tts_voice: null,
  accessibility: { voice_enabled: true, voice_mode_enabled: true, tts_enabled: false },
  checkin_enabled: false,
  preferred_chat_mode: 'chat',
}

const SESION = {
  id: 's1',
  started_at: '2026-10-18T10:00:00Z',
  ended_at: null,
  topic_hint: null,
  checkin_opt_in: false,
  checkin_completed_at: null,
  checkin_payload: null,
  avatar_used: false,
  meta: null,
}

const HILO = [
  { id: 'm1', role: 'user', content: 'Hola', created_at: '2026-10-18T10:01:00Z' },
  { id: 'm2', role: 'assistant', content: 'Hola, aquí estoy.', created_at: '2026-10-18T10:01:05Z' },
]

const matchMediaOriginal = window.matchMedia

function avatar() {
  return document.querySelector('.layered-mabel') as HTMLElement
}

/** El panel SOS se abre (riesgo detectado) o se cierra (`clearRisk`). */
const panel = (abierto: boolean) =>
  act(async () => {
    useChatStore.setState({ riskDetected: abierto })
  })

const pasan = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

describe('la cara de preocupación de Mabel en el chat', () => {
  beforeEach(async () => {
    localStorage.clear()
    // Escritorio: el panel lateral con Mabel se ve.
    window.matchMedia = ((query: string) => ({
      matches: query.includes('min-width'),
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })) as never
    useChatStore.setState({
      messages: [],
      messagesSessionId: null,
      currentSession: null,
      sessions: [],
      isStreaming: false,
      streamingText: '',
      riskDetected: false,
      saludosPendientes: {},
    })
    usePreferencesStore.setState({
      preferences: PREFERENCIAS,
      loading: false,
      hasPreferences: true,
    })
    vi.mocked(apiClient.get).mockImplementation(((url: string) => {
      if (url === '/sessions/s1') return Promise.resolve({ data: SESION })
      if (url === '/sessions/s1/messages') return Promise.resolve({ data: HILO })
      if (url.startsWith('/llm/health')) return Promise.resolve({ data: { status: 'warm' } })
      return Promise.resolve({ data: null })
    }) as never)

    renderEnRuta(<Chat />, { ruta: '/session/s1/chat', patron: '/session/:id/chat' })
    await vi.waitFor(() => expect(avatar()).toHaveClass('layered-mabel--idle'))
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    window.matchMedia = matchMediaOriginal
  })

  it('si el panel se cierra enseguida, Mabel sigue preocupada un rato y después vuelve', async () => {
    await panel(true)
    expect(avatar()).toHaveClass('layered-mabel--worried')

    await pasan(2000)
    await panel(false)
    await pasan(2000)
    expect(avatar(), 'la crisis no se despacha al cerrar el panel').toHaveClass(
      'layered-mabel--worried',
    )

    await pasan(PREOCUPADA_TRAS_EL_PANEL_MS)
    expect(avatar(), 'la cara de preocupación se quedó puesta').not.toHaveClass(
      'layered-mabel--worried',
    )
    expect(avatar()).toHaveClass('layered-mabel--idle')
  })

  it('mientras el panel sigue abierto, sigue preocupada', async () => {
    await panel(true)
    await pasan(PREOCUPADA_TRAS_EL_PANEL_MS * 3)
    expect(avatar()).toHaveClass('layered-mabel--worried')

    await panel(false)
    await pasan(PREOCUPADA_TRAS_EL_PANEL_MS)
    expect(avatar()).toHaveClass('layered-mabel--idle')
  })

  it('un riesgo nuevo antes de que vuelva la vuelve a sostener entera', async () => {
    await panel(true)
    await panel(false)
    await pasan(PREOCUPADA_TRAS_EL_PANEL_MS - 1000)
    await panel(true)
    await panel(false)
    await pasan(PREOCUPADA_TRAS_EL_PANEL_MS - 1000)
    expect(avatar()).toHaveClass('layered-mabel--worried')
    await pasan(1000)
    expect(avatar()).toHaveClass('layered-mabel--idle')
  })
})
