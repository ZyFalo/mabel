import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, fireEvent, screen } from '@testing-library/react'
import { renderEnRuta } from '../../test/render'
import apiClient from '../../api/client'
import { TurnoSinRespuesta, useChatStore } from '../../stores/chatStore'
import { usePreferencesStore, type PreferencesData } from '../../stores/preferencesStore'
import { useToastStore } from '../../stores/toastStore'
import { RECORDATORIO_DEL_SOS } from '../../constants/recordatorioDelSos'
import Voice from '../Voice'

/**
 * En el modo voz, el aviso de un turno sin respuesta se lee tal cual (B4 del plan de cierre).
 *
 * El modo voz le anteponía «No pude enviar el mensaje:» a todo error que no fuera
 * un rechazo del servidor. Pero el turno sin respuesta sí se envió: el servidor
 * lo recibió y cerró con su aviso, que desde el 2026-10-17 termina recordando el
 * botón SOS. Con el prefijo, el estudiante leía que su mensaje no salió.
 *
 * Desde P01 (cambio `pulido-del-estudiante`) el aviso ya no flota: va en la
 * conversación, debajo de lo que se dijo, con «Reintentar» y «Decir otra cosa».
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

const AVISO = `Mabel tardó más de lo normal en despertar y no llegó a responderte. Vuelve a enviar tu mensaje en un momento. ${RECORDATORIO_DEL_SOS}`

const SESION = {
  id: 's1',
  started_at: '2026-10-17T20:00:00Z',
  ended_at: null,
  topic_hint: null,
  checkin_opt_in: false,
  checkin_completed_at: null,
  checkin_payload: null,
  avatar_used: false,
  meta: null,
}

const PREFERENCIAS: PreferencesData = {
  user_id: 'u1',
  save_history: true,
  ui_language: 'es',
  tts_voice: null,
  accessibility: { voice_enabled: true, voice_mode_enabled: true, tts_enabled: true },
  checkin_enabled: false,
  preferred_chat_mode: 'avatar',
}

type Resultado = {
  resultIndex: number
  results: Array<Array<{ transcript: string }> & { isFinal: boolean }>
}

/** Un reconocedor que entrega lo que se le dicte. */
class ReconocimientoFalso {
  static ultimo: ReconocimientoFalso | null = null
  lang = ''
  continuous = false
  interimResults = false
  maxAlternatives = 1
  onstart: (() => void) | null = null
  onend: (() => void) | null = null
  onresult: ((evento: Resultado) => void) | null = null
  onerror: (() => void) | null = null
  start() {
    ReconocimientoFalso.ultimo = this
    this.onstart?.()
  }
  stop() {
    this.onend?.()
  }
  abort() {
    this.onend?.()
  }
}

const esperar = () =>
  act(async () => {
    await Promise.resolve()
  })

describe('el aviso de un turno sin respuesta en el modo voz', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    ;(window as unknown as Record<string, unknown>).SpeechRecognition = ReconocimientoFalso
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
      isStreaming: false,
      streamingText: '',
      riskDetected: false,
      sendMessage: vi.fn(() => Promise.reject(new TurnoSinRespuesta(AVISO))),
    })
    vi.mocked(apiClient.get).mockImplementation(((url: string) => {
      if (url === '/sessions/s1') return Promise.resolve({ data: SESION })
      if (url === '/sessions/s1/messages') return Promise.resolve({ data: [] })
      return Promise.resolve({ data: null })
    }) as never)
  })

  afterEach(() => {
    delete (window as unknown as Record<string, unknown>).SpeechRecognition
  })

  it('se lee tal cual, con el recordatorio del SOS y sin «No pude enviar»', async () => {
    const aviso = vi.spyOn(useToastStore.getState(), 'addToast')
    renderEnRuta(<Voice />, { ruta: '/session/s1/voice', patron: '/session/:id/voice' })
    await esperar()
    await esperar()

    fireEvent.click(screen.getByRole('button', { name: 'Hablar' }))
    const reconocedor = ReconocimientoFalso.ultimo
    expect(reconocedor, 'el micrófono no se abrió').not.toBeNull()
    await act(async () => {
      reconocedor?.onresult?.({
        resultIndex: 0,
        results: [Object.assign([{ transcript: 'hola' }], { isFinal: true })],
      })
      reconocedor?.onend?.()
    })
    await esperar()

    // En la conversación, tal cual, y no como aviso flotante (P01).
    expect(screen.getByRole('alert')).toHaveTextContent(AVISO)
    expect(aviso).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Decir otra cosa' })).toBeInTheDocument()

    // «Reintentar» pide la respuesta de lo mismo que se dijo, como reintento.
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    await esperar()
    expect(useChatStore.getState().sendMessage).toHaveBeenLastCalledWith('s1', 'hola', {
      voiceMode: true,
      reintento: true,
    })
    aviso.mockRestore()
  })
})
