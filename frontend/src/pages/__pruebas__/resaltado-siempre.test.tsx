import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import apiClient from '../../api/client'
import { useChatStore } from '../../stores/chatStore'
import { usePreferencesStore, type PreferencesData } from '../../stores/preferencesStore'
import Onboarding from '../Onboarding'
import Settings from '../../components/settings/Settings'

/**
 * Las preferencias a medias, fuera (decisiones 25 y 49 del PO, cambio
 * `pulido-del-estudiante`).
 *
 * Alto contraste y tamaño de letra no tenían efecto; el resaltado de palabras
 * sí, pero su interruptor solo servía para quitar una ayuda que casi nadie
 * quitaba. El PO decidió (49) que el resaltado de la palabra que dice Mabel
 * quede siempre encendido en el chat, como ya estaba en el modo voz, y que
 * desaparezca el interruptor. El onboarding guarda solo los tres de la voz.
 */

vi.mock('../../api/client', () => ({
  default: {
    get: vi.fn(() => Promise.resolve({ data: {} })),
    post: vi.fn(() => Promise.resolve({ data: {} })),
    put: vi.fn(() => Promise.resolve({ data: {} })),
    patch: vi.fn(),
    delete: vi.fn(),
  },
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

function preferencias(accessibility: Record<string, unknown>): PreferencesData {
  return {
    user_id: 'u1',
    save_history: true,
    ui_language: 'es',
    tts_voice: null,
    accessibility,
    checkin_enabled: false,
    preferred_chat_mode: 'chat',
  }
}

const esperar = () =>
  act(async () => {
    for (let i = 0; i < 6; i++) await Promise.resolve()
  })

describe('decisión 49 · el chat resalta siempre la palabra que dice Mabel', () => {
  beforeEach(() => {
    // La voz suena (en falso) y avisa de la primera palabra; no termina, así
    // que el resaltado sigue a la vista cuando se mira.
    ;(window as unknown as { speechSynthesis: unknown }).speechSynthesis = {
      cancel: vi.fn(),
      getVoices: () => [],
      addEventListener() {},
      removeEventListener() {},
      speak: (u: { onboundary?: (e: { name: string; charIndex: number }) => void }) => {
        setTimeout(() => u.onboundary?.({ name: 'word', charIndex: 0 }), 0)
      },
    }
    vi.mocked(apiClient.get).mockImplementation(((url: string) => {
      if (url === '/sessions/s1') {
        return Promise.resolve({
          data: {
            id: 's1',
            started_at: '2026-10-17T19:44:00Z',
            ended_at: null,
            topic_hint: null,
            checkin_opt_in: false,
            checkin_completed_at: null,
            checkin_payload: null,
          },
        })
      }
      return Promise.resolve({ data: [] })
    }) as never)
    useChatStore.setState({
      messages: [],
      messagesSessionId: null,
      currentSession: null,
      isStreaming: false,
      streamingText: '',
      riskDetected: false,
      sendMessage: async () => {
        useChatStore.setState({
          messagesSessionId: 's1',
          messages: [
            { id: 'u1', role: 'user', content: 'Hola', created_at: '2026-10-17T19:45:00Z' },
            {
              id: 'm1',
              role: 'assistant',
              content: 'Hola, aquí estoy contigo.',
              created_at: '2026-10-17T19:45:02Z',
            },
          ] as never,
        })
      },
    } as never)
  })

  it('aunque la cuenta guardara `subtitles: false` antes de la retirada', async () => {
    usePreferencesStore.setState({
      preferences: preferencias({ voice_enabled: true, tts_enabled: true, subtitles: false }),
      loading: false,
      hasPreferences: true,
    })
    const { default: Chat } = await import('../Chat')
    render(
      <MemoryRouter
        initialEntries={[{ pathname: '/session/s1/chat', state: { pendingMessage: 'Hola' } }]}
      >
        <Routes>
          <Route path="/session/:id/chat" element={<Chat />} />
        </Routes>
      </MemoryRouter>,
    )
    await esperar()
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10))
    })
    const burbuja = screen
      .getByText('Hola,', { exact: false })
      .closest('.chat-bubble') as HTMLElement
    const resaltadas = [...burbuja.querySelectorAll('span')].filter(
      (s) => s.style.background === 'var(--mabel-100)',
    )
    expect(resaltadas.length, 'la palabra que dice Mabel no se resalta').toBe(1)
  })
})

describe('decisión 25 · lo retirado no se ofrece ni se guarda', () => {
  it('el onboarding guarda solo los tres interruptores de la voz', async () => {
    const guardar = vi.fn(async (datos: Partial<PreferencesData>) => ({
      ...preferencias({}),
      ...datos,
    }))
    usePreferencesStore.setState({
      preferences: null,
      loading: false,
      hasPreferences: false,
      loadPreferences: vi.fn(async () => {}),
      updatePreferences: guardar,
    } as never)
    render(
      <MemoryRouter>
        <Onboarding />
      </MemoryRouter>,
    )
    await userEvent.click(screen.getByRole('button', { name: /Continuar/ }))
    expect(screen.queryByRole('switch', { name: /Resaltar palabras/ })).toBeNull()
    expect(screen.queryByText(/Resaltar palabras/)).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: /Comenzar/ }))
    expect(guardar).toHaveBeenCalledTimes(1)
    const enviado = guardar.mock.calls[0][0]
    expect(enviado.accessibility).toEqual({
      voice_enabled: true,
      voice_mode_enabled: true,
      tts_enabled: false,
    })
  })

  it('Ajustes → Voz no tiene el interruptor de resaltar palabras', () => {
    usePreferencesStore.setState({
      preferences: preferencias({
        voice_enabled: true,
        voice_mode_enabled: true,
        tts_enabled: false,
      }),
      loading: false,
      hasPreferences: true,
    })
    render(
      <MemoryRouter>
        <Settings open onClose={vi.fn()} initialTab="voice" />
      </MemoryRouter>,
    )
    expect(screen.getByRole('switch', { name: 'Voz de Mabel' })).toBeInTheDocument()
    expect(screen.queryByRole('switch', { name: /Resaltar palabras/ })).toBeNull()
  })
})
