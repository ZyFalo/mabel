import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { screen } from '@testing-library/react'
import { renderEnRuta } from '../../test/render'
import apiClient from '../../api/client'
import { useChatStore } from '../../stores/chatStore'
import { usePreferencesStore, type PreferencesData } from '../../stores/preferencesStore'
import { llegaConMalestar } from '../../utils/malestarDelCheckin'
import Chat from '../Chat'
import Voice from '../Voice'

/**
 * Al saludar, Mabel se queda en su estado normal (decisión del PO del
 * 2026-10-18, que retiró la cara de sorpresa con que saludaba desde la decisión
 * 60: «no me gustó la cara sorprendida, retírala por completo»).
 *
 * Se mira la cara en cuanto llega el saludo, en el panel del chat y en el modo
 * voz: la de siempre (reposo), sin ningún gesto encima. Y la regla del
 * malestar, que se queda (pone a Mabel serena en el chat).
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

const matchMediaOriginal = window.matchMedia

function avatar() {
  return document.querySelector('.layered-mabel') as HTMLElement
}

/** Las clases de estado que lleva el avatar ahora mismo. */
function estado() {
  return [...avatar().classList].filter((c) => c.startsWith('layered-mabel--'))
}

beforeEach(() => {
  localStorage.clear()
  // Escritorio: el panel lateral del chat, con Mabel, se ve.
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
  usePreferencesStore.setState({ preferences: PREFERENCIAS, loading: false, hasPreferences: true })
})

afterEach(() => {
  window.matchMedia = matchMediaOriginal
})

describe('al saludar, Mabel se queda en su estado normal', () => {
  it('en el panel del chat', async () => {
    servidor({ mood: 8 })
    renderEnRuta(<Chat />, { ruta: '/session/s1/chat', patron: '/session/:id/chat' })
    await screen.findByText(SALUDO)
    expect(estado()).toEqual(['layered-mabel--idle'])
  })

  it('en el modo voz', async () => {
    // Desde el 2026-12-02 Mabel dice el saludo en voz alta en el modo voz (antes
    // solo lo escribía): su cara normal es entonces la de hablar. Lo que se
    // fija es lo de la decisión, ningún gesto encima. jsdom no trae `scrollTo`.
    window.HTMLElement.prototype.scrollTo = vi.fn() as never
    servidor({ mood: 8 })
    renderEnRuta(<Voice />, { ruta: '/session/s1/voice', patron: '/session/:id/voice' })
    // Mientras Mabel lo dice, el saludo va palabra a palabra (el resaltado).
    await vi.waitFor(() => expect(document.body.textContent).toContain(SALUDO))
    expect(estado()).toHaveLength(1)
    expect(['layered-mabel--idle', 'layered-mabel--speaking']).toContain(estado()[0])
  })

  it('con malestar en el check-in, en el chat, serena', async () => {
    servidor({ mood: 6, stress: 4 })
    renderEnRuta(<Chat />, { ruta: '/session/s1/chat', patron: '/session/:id/chat' })
    await screen.findByText(SALUDO)
    expect(estado()).toEqual(['layered-mabel--calm'])
  })
})

describe('la regla del malestar', () => {
  it('el ánimo bajo o el estrés alto del check-in son malestar; lo demás no', () => {
    expect(llegaConMalestar({ mood: 2 })).toBe(true)
    expect(llegaConMalestar({ stress: 3 })).toBe(true)
    expect(llegaConMalestar({ mood: 6, stress: 2 })).toBe(false)
    expect(llegaConMalestar(null)).toBe(false)
    expect(llegaConMalestar({ mood: 'bajo' })).toBe(false)
  })
})
