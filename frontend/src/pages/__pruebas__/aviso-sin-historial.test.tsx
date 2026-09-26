import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, screen } from '@testing-library/react'
import { renderEnRuta } from '../../test/render'
import apiClient from '../../api/client'
import { useChatStore } from '../../stores/chatStore'
import { usePreferencesStore, type PreferencesData } from '../../stores/preferencesStore'

/**
 * Una conversación sin historial avisa de que no se guarda (2.ter del diseño).
 *
 * Con `save_history` apagado, lo hablado solo vive en la pantalla: al recargar
 * o salir, la conversación empieza de cero. Sin aviso, el estudiante que
 * vuelve a una conversación vacía no sabe por qué lo está. El aviso es
 * permanente y discreto, en el chat y en el modo voz, y pone la expectativa
 * ANTES de perder nada. Con el historial encendido no aparece.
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

const AVISO =
  /Tu historial está apagado: esta conversación no se guarda y empezará de cero si recargas o sales/

const SESION = {
  id: 's1',
  started_at: '2026-09-26T17:58:00Z',
  ended_at: null,
  topic_hint: null,
  checkin_opt_in: false,
  checkin_completed_at: null,
  checkin_payload: null,
  avatar_used: false,
  meta: null,
}

function preferencias(saveHistory: boolean): PreferencesData {
  return {
    user_id: 'u1',
    save_history: saveHistory,
    ui_language: 'es',
    tts_voice: null,
    accessibility: { voice_enabled: true, voice_mode_enabled: true, tts_enabled: false },
    checkin_enabled: false,
    preferred_chat_mode: 'chat',
  }
}

const esperar = () =>
  act(async () => {
    await Promise.resolve()
  })

describe('aviso de conversación sin historial', () => {
  beforeEach(() => {
    useChatStore.setState({
      messages: [],
      messagesSessionId: null,
      currentSession: null,
      sessions: [],
      isStreaming: false,
      streamingText: '',
      riskDetected: false,
    })
    vi.mocked(apiClient.get).mockImplementation(((url: string) => {
      if (url === '/sessions/s1') return Promise.resolve({ data: SESION })
      if (url === '/sessions/s1/messages') return Promise.resolve({ data: [] })
      return Promise.resolve({ data: null })
    }) as never)
  })

  it.each([
    ['el chat', 'Chat', '/session/s1/chat', '/session/:id/chat'],
    ['el modo voz', 'Voice', '/session/s1/voice', '/session/:id/voice'],
  ] as const)(
    'en %s, con el historial apagado, se ve el aviso',
    async (_d, pagina, ruta, patron) => {
      usePreferencesStore.setState({
        preferences: preferencias(false),
        loading: false,
        hasPreferences: true,
      })
      const { default: Pagina } = await import(`../${pagina}.tsx`)

      renderEnRuta(<Pagina />, { ruta, patron })
      await esperar()

      const aviso = screen.queryByRole('note')
      expect(aviso, 'no se avisa de que la conversación no se guarda').not.toBeNull()
      expect(aviso, 'el aviso no dice lo que se decidió').toHaveTextContent(AVISO)
      // Permanente y discreto: una nota, no una región viva que se anuncie.
      expect(aviso, 'el aviso se anuncia como una región viva').not.toHaveAttribute('aria-live')
    },
  )

  it.each([
    ['el chat', 'Chat', '/session/s1/chat', '/session/:id/chat'],
    ['el modo voz', 'Voice', '/session/s1/voice', '/session/:id/voice'],
  ] as const)('en %s, con el historial encendido, no aparece', async (_d, pagina, ruta, patron) => {
    usePreferencesStore.setState({
      preferences: preferencias(true),
      loading: false,
      hasPreferences: true,
    })
    const { default: Pagina } = await import(`../${pagina}.tsx`)

    renderEnRuta(<Pagina />, { ruta, patron })
    await esperar()

    expect(
      screen.queryByText(AVISO),
      'con el historial encendido se avisa de que no se guarda',
    ).not.toBeInTheDocument()
  })
})
