import { describe, it, expect, vi, beforeEach } from 'vitest'
import { screen } from '@testing-library/react'
import { renderEnRuta } from '../../test/render'
import apiClient from '../../api/client'
import { useChatStore } from '../../stores/chatStore'
import { usePreferencesStore, type PreferencesData } from '../../stores/preferencesStore'
import Chat from '../Chat'

/**
 * «Reportar mensaje» solo donde hay algo que reportar (hallazgo del agente de la
 * tesis al cotejarla con el código, 2026-10-18).
 *
 * Un reporte apunta a una respuesta guardada en el servidor. Con «Guardar
 * historial» apagado no se guarda ninguna: la respuesta vive solo en el hilo de
 * esta pantalla, con un identificador del cliente (`done-<marca>`, o
 * `saludo-<conversación>` el saludo), y el botón aparecía igual y el reporte
 * fallaba. Ahora no se ofrece ahí. «Copiar» sigue.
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

function preferencias(historial: boolean): PreferencesData {
  return {
    user_id: 'u1',
    save_history: historial,
    ui_language: 'es',
    tts_voice: null,
    accessibility: { voice_enabled: true, voice_mode_enabled: true, tts_enabled: false },
    checkin_enabled: false,
    preferred_chat_mode: 'chat',
  }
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

type Mensaje = ReturnType<typeof useChatStore.getState>['messages'][number]

function montar(historial: boolean, hilo: Mensaje[]) {
  usePreferencesStore.setState({
    preferences: preferencias(historial),
    loading: false,
    hasPreferences: true,
  })
  useChatStore.setState({
    // Sin historial, el hilo vive en memoria: el almacén lo conserva al cargar.
    messages: historial ? [] : hilo,
    messagesSessionId: historial ? null : 's1',
    currentSession: null,
    sessions: [],
    isStreaming: false,
    streamingText: '',
    riskDetected: false,
    saludosPendientes: {},
  })
  vi.mocked(apiClient.get).mockImplementation(((url: string) => {
    if (url === '/sessions/s1') return Promise.resolve({ data: SESION })
    if (url === '/sessions/s1/messages') return Promise.resolve({ data: historial ? hilo : [] })
    if (url.endsWith('/reports/check'))
      return Promise.resolve({ data: { already_reported: false } })
    if (url.startsWith('/llm/health')) return Promise.resolve({ data: { status: 'warm' } })
    return Promise.resolve({ data: null })
  }) as never)
  renderEnRuta(<Chat />, { ruta: '/session/s1/chat', patron: '/session/:id/chat' })
}

describe('«Reportar mensaje» en el chat', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
  })

  it('sin historial no se ofrece: la respuesta no está guardada y el reporte no tendría a qué apuntar', async () => {
    montar(false, [
      {
        id: 'saludo-s1',
        role: 'assistant',
        content: 'Hola, soy Mabel.',
        created_at: '2026-10-18T10:00:30Z',
      },
      {
        id: 'temp-1760781600000',
        role: 'user',
        content: 'Hola',
        created_at: '2026-10-18T10:01:00Z',
      },
      {
        id: 'done-1760781605000',
        role: 'assistant',
        content: 'Aquí estoy.',
        created_at: '2026-10-18T10:01:05Z',
      },
    ])
    await screen.findByText('Aquí estoy.')
    expect(screen.getAllByRole('button', { name: 'Copiar mensaje' }).length).toBeGreaterThan(0)
    expect(
      screen.queryAllByRole('button', { name: 'Reportar mensaje' }),
      'se ofrece reportar una respuesta que el servidor no tiene',
    ).toHaveLength(0)
    // Y no se le pregunta al servidor por ellas.
    expect(apiClient.get).not.toHaveBeenCalledWith(expect.stringMatching(/done-|saludo-/))
  })

  it('con historial, sí: cada respuesta guardada se puede reportar', async () => {
    montar(true, [
      {
        id: '6f1c2b3a-1d2e-4f5a-8b9c-0d1e2f3a4b5c',
        role: 'user',
        content: 'Hola',
        created_at: '2026-10-18T10:01:00Z',
      },
      {
        id: '7a2d3c4b-2e3f-4a5b-9c0d-1e2f3a4b5c6d',
        role: 'assistant',
        content: 'Aquí estoy.',
        created_at: '2026-10-18T10:01:05Z',
      },
    ])
    await screen.findByText('Aquí estoy.')
    expect(screen.getAllByRole('button', { name: 'Reportar mensaje' })).toHaveLength(1)
  })
})
