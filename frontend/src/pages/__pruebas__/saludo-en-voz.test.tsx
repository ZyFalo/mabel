import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act } from '@testing-library/react'
import { renderEnRuta } from '../../test/render'
import apiClient from '../../api/client'
import { useChatStore } from '../../stores/chatStore'
import { usePreferencesStore, type PreferencesData } from '../../stores/preferencesStore'
import Voice from '../Voice'

/**
 * En el modo voz, Mabel dice el saludo en voz alta (2026-12-02).
 *
 * El modo voz marca como ya leídas las respuestas que encuentra al abrir, para
 * no releer lo que ya pasó. Lo hacía con el primer render que traía mensajes,
 * y en una conversación nueva ese era el del saludo: lo tomaba por viejo y
 * Mabel no lo decía (el saludo se pide con `voice_mode=true` justo para que
 * suene bien en voz). Visto en el Chrome real de un Mac durante la validación
 * de la voz. Ahora se marca lo que había al abrir, antes de pedir el saludo.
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

const SALUDO = 'Hola, soy Mabel. ¿Qué te gustaría conversar?'

const PREFERENCIAS: PreferencesData = {
  user_id: 'u1',
  save_history: false,
  ui_language: 'es',
  tts_voice: null,
  accessibility: { voice_enabled: true, voice_mode_enabled: true, tts_enabled: true },
  checkin_enabled: true,
  preferred_chat_mode: 'chat',
}

const SESION = {
  id: 's1',
  started_at: '2026-12-02T10:00:00Z',
  ended_at: null,
  topic_hint: null,
  checkin_opt_in: true,
  checkin_completed_at: '2026-12-02T10:01:00Z',
  checkin_payload: { mood: 6 },
  avatar_used: false,
  meta: null,
}

function servidor(hilo: unknown[]) {
  vi.mocked(apiClient.get).mockImplementation(((url: string) => {
    if (url === '/sessions/s1') return Promise.resolve({ data: SESION })
    if (url === '/sessions/s1/messages') return Promise.resolve({ data: hilo })
    if (url.startsWith('/llm/health')) return Promise.resolve({ data: { status: 'warm' } })
    return Promise.resolve({ data: null })
  }) as never)
  vi.mocked(apiClient.post).mockImplementation(((url: string) => {
    if (url.startsWith('/sessions/s1/greeting')) {
      const saludo = {
        id: null,
        role: 'assistant',
        content: SALUDO,
        created_at: '2026-12-02T10:01:30Z',
      }
      return Promise.resolve({ data: `data: ${JSON.stringify({ greeting: saludo })}\n\n` })
    }
    return Promise.resolve({ data: null })
  }) as never)
}

const dicho = () =>
  vi.mocked(window.speechSynthesis.speak).mock.calls.map((c) => (c[0] as { text: string }).text)

describe('el saludo del modo voz', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    // jsdom no trae `scrollTo` en los elementos, como en las demás pruebas del modo voz.
    window.HTMLElement.prototype.scrollTo = vi.fn() as never
    usePreferencesStore.setState({
      preferences: PREFERENCIAS,
      loading: false,
      hasPreferences: true,
    })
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
  })

  it('en una conversación nueva, Mabel dice el saludo en voz alta', async () => {
    servidor([])
    renderEnRuta(<Voice />, { ruta: '/session/s1/voice', patron: '/session/:id/voice' })
    await vi.waitFor(() =>
      expect(dicho().join(' '), 'Mabel no dijo el saludo').toContain('Hola, soy Mabel'),
    )
  })

  it('al abrir una conversación que ya empezó, no relee lo último que dijo', async () => {
    servidor([
      { id: 'u1', role: 'user', content: 'Hola', created_at: '2026-12-02T10:02:00Z' },
      {
        id: 'm1',
        role: 'assistant',
        content: 'Aquí estoy contigo.',
        created_at: '2026-12-02T10:02:05Z',
      },
    ])
    renderEnRuta(<Voice />, { ruta: '/session/s1/voice', patron: '/session/:id/voice' })
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50))
    })
    expect(
      vi.mocked(apiClient.post),
      'pidió un saludo para una conversación que ya empezó',
    ).not.toHaveBeenCalledWith(
      expect.stringContaining('/greeting'),
      expect.anything(),
      expect.anything(),
    )
    expect(dicho(), 'releyó al abrir lo que ya había dicho').toEqual([])
  })
})
