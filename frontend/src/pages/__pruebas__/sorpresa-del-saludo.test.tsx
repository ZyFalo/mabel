import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, renderHook, screen } from '@testing-library/react'
import { renderEnRuta } from '../../test/render'
import apiClient from '../../api/client'
import { useChatStore } from '../../stores/chatStore'
import { usePreferencesStore, type PreferencesData } from '../../stores/preferencesStore'
import useSorpresaDelSaludo, {
  DURACION_DE_LA_SORPRESA_MS,
  llegaConMalestar,
} from '../../hooks/useSorpresaDelSaludo'

/**
 * Mabel se sorprende, alegre, cuando saluda (decisión 60 del PO, 2026-10-18).
 *
 * El estado `surprised` de `LayeredMabelAvatar`, con su boca de sorpresa,
 * existía y no lo activaba nada. Ahora, cuando Mabel saluda al estudiante al
 * entrar a una conversación —en el chat, en su panel lateral, y en el modo
 * voz—, pone cara de sorpresa un momento y vuelve al estado que toque. No con
 * un check-in de ánimo bajo o mucho estrés (ahí manda la calma), ni con riesgo
 * (manda la preocupación), ni si el sistema pide menos movimiento.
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

const SALUDO = 'Hola, qué bueno verte por aquí.'

const PREFERENCIAS: PreferencesData = {
  user_id: 'u1',
  save_history: false,
  ui_language: 'es',
  tts_voice: null,
  accessibility: { voice_enabled: true, voice_mode_enabled: true, tts_enabled: false },
  checkin_enabled: true,
  preferred_chat_mode: 'chat',
}

/** Una conversación recién abierta, con su check-in, y un saludo que llega. */
function servidor(checkin: Record<string, unknown>) {
  const sesion = {
    id: 's1',
    started_at: '2026-10-18T10:00:00Z',
    ended_at: null,
    topic_hint: null,
    checkin_opt_in: true,
    checkin_completed_at: '2026-10-18T10:01:00Z',
    checkin_payload: checkin,
    avatar_used: false,
    meta: null,
  }
  vi.mocked(apiClient.get).mockImplementation(((url: string) => {
    if (url === '/sessions/s1') return Promise.resolve({ data: sesion })
    if (url === '/sessions/s1/messages') return Promise.resolve({ data: [] })
    if (url.startsWith('/llm/health')) return Promise.resolve({ data: { status: 'warm' } })
    return Promise.resolve({ data: null })
  }) as never)
  vi.mocked(apiClient.post).mockImplementation(((url: string) => {
    if (url.startsWith('/sessions/s1/greeting')) {
      const saludo = {
        id: null,
        role: 'assistant',
        content: SALUDO,
        created_at: '2026-10-18T10:01:30Z',
      }
      return Promise.resolve({
        data: `: keepalive\n\ndata: ${JSON.stringify({ greeting: saludo })}\n\n`,
      })
    }
    return Promise.resolve({ data: null })
  }) as never)
}

/** `matchMedia` que contesta que sí a las consultas dadas (por defecto, a ninguna). */
function medios(...queSi: string[]) {
  window.matchMedia = ((query: string) => ({
    matches: queSi.some((q) => query.includes(q)),
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })) as never
}

const matchMediaOriginal = window.matchMedia

function avatar() {
  return document.querySelector('.layered-mabel') as HTMLElement | null
}

beforeEach(() => {
  localStorage.clear()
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
  usePreferencesStore.setState({ preferences: PREFERENCIAS, loading: false, hasPreferences: true })
})

afterEach(() => {
  window.matchMedia = matchMediaOriginal
})

describe('Decisión 60 · la sorpresa, en sí', () => {
  it('dura un momento y se va sola', () => {
    vi.useFakeTimers()
    try {
      const { result } = renderHook(() => useSorpresaDelSaludo())
      expect(result.current.sorprendida).toBe(false)
      act(() => result.current.saludar())
      expect(result.current.sorprendida).toBe(true)
      act(() => vi.advanceTimersByTime(DURACION_DE_LA_SORPRESA_MS - 1))
      expect(result.current.sorprendida).toBe(true)
      act(() => vi.advanceTimersByTime(1))
      expect(result.current.sorprendida).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('con menos movimiento pedido por el sistema, no hay sorpresa', () => {
    medios('prefers-reduced-motion')
    const { result } = renderHook(() => useSorpresaDelSaludo())
    act(() => result.current.saludar())
    expect(result.current.sorprendida).toBe(false)
  })

  it('el ánimo bajo o el estrés alto del check-in son malestar; lo demás no', () => {
    expect(llegaConMalestar({ mood: 2 })).toBe(true)
    expect(llegaConMalestar({ stress: 3 })).toBe(true)
    expect(llegaConMalestar({ mood: 6, stress: 2 })).toBe(false)
    expect(llegaConMalestar(null)).toBe(false)
    expect(llegaConMalestar({ mood: 'bajo' })).toBe(false)
  })
})

describe('Decisión 60 · Mabel se sorprende al saludar', () => {
  it('en el modo voz: cara de sorpresa al llegar el saludo, y luego vuelve a la de siempre', async () => {
    servidor({ mood: 8 })
    const { default: Voice } = await import('../Voice')
    renderEnRuta(<Voice />, { ruta: '/session/s1/voice', patron: '/session/:id/voice' })

    await screen.findByText(SALUDO)
    expect(avatar()).toHaveClass('layered-mabel--surprised')
    await vi.waitFor(() => expect(avatar()).not.toHaveClass('layered-mabel--surprised'), {
      timeout: DURACION_DE_LA_SORPRESA_MS + 1500,
    })
  })

  it('en el panel lateral del chat también', async () => {
    medios('min-width')
    servidor({ mood: 8 })
    const { default: Chat } = await import('../Chat')
    renderEnRuta(<Chat />, { ruta: '/session/s1/chat', patron: '/session/:id/chat' })

    await screen.findByText(SALUDO)
    expect(avatar()).not.toBeNull()
    expect(avatar()).toHaveClass('layered-mabel--surprised')
    await vi.waitFor(() => expect(avatar()).not.toHaveClass('layered-mabel--surprised'), {
      timeout: DURACION_DE_LA_SORPRESA_MS + 1500,
    })
  })

  it('con un check-in de ánimo bajo manda la calma: no hay sorpresa', async () => {
    servidor({ mood: 2 })
    const { default: Voice } = await import('../Voice')
    renderEnRuta(<Voice />, { ruta: '/session/s1/voice', patron: '/session/:id/voice' })

    await screen.findByText(SALUDO)
    expect(avatar()).not.toHaveClass('layered-mabel--surprised')
  })

  it('en el chat, con un check-in de mucho estrés, Mabel saluda serena', async () => {
    medios('min-width')
    servidor({ mood: 6, stress: 4 })
    const { default: Chat } = await import('../Chat')
    renderEnRuta(<Chat />, { ruta: '/session/s1/chat', patron: '/session/:id/chat' })

    await screen.findByText(SALUDO)
    expect(avatar()).toHaveClass('layered-mabel--calm')
  })

  it('volver a una conversación que ya saludó no sorprende otra vez', async () => {
    servidor({ mood: 8 })
    // El hilo ya tiene el saludo: no hay saludo que dar.
    useChatStore.setState({
      messages: [
        { id: 'm1', role: 'assistant', content: SALUDO, created_at: '2026-10-18T10:01:30Z' },
      ],
      messagesSessionId: 's1',
    })
    vi.mocked(apiClient.get).mockImplementation(((url: string) => {
      if (url === '/sessions/s1/messages')
        return Promise.resolve({
          data: [
            { id: 'm1', role: 'assistant', content: SALUDO, created_at: '2026-10-18T10:01:30Z' },
          ],
        })
      if (url === '/sessions/s1')
        return Promise.resolve({
          data: {
            id: 's1',
            started_at: '2026-10-18T10:00:00Z',
            ended_at: null,
            topic_hint: null,
            checkin_opt_in: true,
            checkin_completed_at: '2026-10-18T10:01:00Z',
            checkin_payload: { mood: 8 },
            avatar_used: false,
            meta: null,
          },
        })
      if (url.startsWith('/llm/health')) return Promise.resolve({ data: { status: 'warm' } })
      return Promise.resolve({ data: null })
    }) as never)
    const { default: Voice } = await import('../Voice')
    renderEnRuta(<Voice />, { ruta: '/session/s1/voice', patron: '/session/:id/voice' })

    await screen.findByText(SALUDO)
    await act(async () => {
      await Promise.resolve()
    })
    expect(avatar()).not.toHaveClass('layered-mabel--surprised')
  })
})
