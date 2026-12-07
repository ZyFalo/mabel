import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import apiClient from '../../api/client'
import { useChatStore } from '../../stores/chatStore'
import { usePreferencesStore, type PreferencesData } from '../../stores/preferencesStore'

/**
 * HU-08 en el chat (2026-12-02): si el turno abrió el panel SOS, Mabel no lee
 * la respuesta en voz alta.
 *
 * El modo voz ya lo cumplía. En el chat, la lectura empezaba al terminar el
 * turno, después de que el panel se abriera, y nada la frenaba: Mabel hablaba
 * encima de las líneas de ayuda. La tesis promete que la voz se corta con el
 * panel abierto.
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

const { abrirElPanel } = vi.hoisted(() => ({ abrirElPanel: vi.fn() }))

vi.mock('react-router-dom', async () => {
  const real = await vi.importActual<typeof import('react-router-dom')>('react-router-dom')
  return {
    ...real,
    useOutletContext: () => ({
      openCrisis: vi.fn(),
      openCrisisAuto: abrirElPanel,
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

const hablado = vi.fn()

function montarConRiesgo(riesgo: boolean) {
  ;(window as unknown as { speechSynthesis: unknown }).speechSynthesis = {
    cancel: vi.fn(),
    getVoices: () => [],
    addEventListener() {},
    removeEventListener() {},
    speak: hablado,
  }
  vi.mocked(apiClient.get).mockImplementation(((url: string) => {
    if (url === '/sessions/s1') {
      return Promise.resolve({
        data: {
          id: 's1',
          started_at: '2026-12-02T15:00:00Z',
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
    sosOpen: false,
    // Como el almacén de verdad: el riesgo del turno llega antes que su cierre.
    sendMessage: async () => {
      useChatStore.setState({
        riskDetected: riesgo,
        messagesSessionId: 's1',
        messages: [
          {
            id: 'u1',
            role: 'user',
            content: 'No quiero vivir',
            created_at: '2026-12-02T15:01:00Z',
          },
          {
            id: 'm1',
            role: 'assistant',
            content: 'Lamento que estés pasando por esto. Estoy aquí contigo.',
            created_at: '2026-12-02T15:01:02Z',
          },
        ] as never,
      })
    },
  } as never)
  usePreferencesStore.setState({
    preferences: preferencias({ voice_enabled: true, tts_enabled: true }),
    loading: false,
    hasPreferences: true,
  })
}

async function abrirChatConMensaje() {
  const { default: Chat } = await import('../Chat')
  render(
    <MemoryRouter
      initialEntries={[
        { pathname: '/session/s1/chat', state: { pendingMessage: 'No quiero vivir' } },
      ]}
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
}

describe('HU-08 · el chat no lee la respuesta con el panel SOS abierto', () => {
  beforeEach(() => {
    hablado.mockReset()
  })

  it('si el turno abrió el panel SOS, Mabel no lee en voz alta', async () => {
    montarConRiesgo(true)
    await abrirChatConMensaje()
    expect(hablado, 'Mabel leyó la respuesta encima del panel SOS').not.toHaveBeenCalled()
  })

  it('un turno con riesgo abre el panel una sola vez', async () => {
    abrirElPanel.mockReset()
    // Como el diseño: abrir el panel lo dice a las pantallas, y eso no lo vuelve a abrir.
    abrirElPanel.mockImplementation(() => useChatStore.setState({ sosOpen: true }))
    try {
      montarConRiesgo(true)
      await abrirChatConMensaje()
      expect(abrirElPanel).toHaveBeenCalledTimes(1)
    } finally {
      abrirElPanel.mockReset()
    }
  })

  it('el botón de la voz se llama como se ve (WCAG 2.5.3)', async () => {
    montarConRiesgo(false)
    await abrirChatConMensaje()
    const boton = screen.getByRole('button', { name: /^Voz activa/ })
    expect(boton).toHaveTextContent('Voz activa')
  })

  it('con el panel abierto por el botón, Mabel tampoco lee en voz alta (MT-21)', async () => {
    montarConRiesgo(false)
    useChatStore.setState({ sosOpen: true })
    await abrirChatConMensaje()
    expect(
      hablado,
      'Mabel leyó la respuesta encima del panel abierto por el botón',
    ).not.toHaveBeenCalled()
  })

  it('con el panel abierto por el botón, el dictado deja de escuchar (MT-21)', async () => {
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
    ;(window as unknown as Record<string, unknown>).SpeechRecognition = ReconocimientoFalso
    try {
      montarConRiesgo(false)
      await abrirChatConMensaje()
      await act(async () => {
        screen.getByRole('button', { name: 'Hablar con Mabel' }).click()
      })
      expect(screen.getByRole('button', { name: 'Terminar y enviar' })).toBeInTheDocument()

      await act(async () => {
        useChatStore.setState({ sosOpen: true })
      })

      expect(abortado, 'el dictado siguió escuchando detrás del panel').toHaveBeenCalled()
    } finally {
      delete (window as unknown as Record<string, unknown>).SpeechRecognition
    }
  })

  it('sin riesgo, la lectura en voz alta sigue igual', async () => {
    montarConRiesgo(false)
    await abrirChatConMensaje()
    expect(hablado).toHaveBeenCalled()
  })
})
