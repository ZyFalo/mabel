import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act } from '@testing-library/react'
import { renderEnRuta } from '../../test/render'
import apiClient from '../../api/client'
import { useChatStore } from '../../stores/chatStore'
import { usePreferencesStore, type PreferencesData } from '../../stores/preferencesStore'
import Voice from '../Voice'

/**
 * El modo voz abre el panel SOS cuando el chat detecta riesgo (cambio `deteccion-en-dos-capas`).
 *
 * Qué protege. Hasta el 2026-10-17, `Voice.tsx` no miraba `riskDetected`: quien
 * le decía a Mabel algo con una clave de riesgo dejaba el evento en la bandeja
 * clínica, pero el panel con las líneas solo se abría en el chat de texto. Desde
 * B1 la señal la pone también la segunda capa, cuando la respuesta de Mabel es
 * su protocolo de crisis, y tiene que abrir el panel en las dos pantallas.
 *
 * Y mientras el panel está abierto, Mabel calla y el micrófono no escucha: la
 * escucha continua reabría el micrófono al terminar cada respuesta, y lo que el
 * estudiante dijera detrás del panel —quizá hablando por teléfono con la línea—
 * se le mandaba a Mabel.
 */

const { abrirElPanel } = vi.hoisted(() => ({ abrirElPanel: vi.fn() }))

vi.mock('../../api/client', () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))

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

// Un mensaje anterior del estudiante: así la respuesta que llega después es
// nueva, y no historial que el modo voz marca como ya leído al entrar.
const ANTERIOR = { id: 'u0', role: 'user', content: 'Hola', created_at: '2026-10-17T20:00:01Z' }

/** Cuántas veces se abre el micrófono. */
const micro = { aperturas: 0 }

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
    micro.aperturas += 1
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

async function montarVoz() {
  renderEnRuta(<Voice />, { ruta: '/session/s1/voice', patron: '/session/:id/voice' })
  await esperar()
  await esperar()
}

/** Llega una respuesta de Mabel; con `panel`, el cierre trae `risk_detected`. */
async function llegaUnaRespuesta(panel: boolean) {
  await act(async () => {
    useChatStore.setState({ isStreaming: true, streamingText: '' })
  })
  await act(async () => {
    useChatStore.setState({
      isStreaming: false,
      streamingText: '',
      riskDetected: panel,
      messagesSessionId: 's1',
      messages: [
        ANTERIOR,
        { id: 'u1', role: 'user', content: 'ya no puedo más', created_at: '2026-10-17T20:01:00Z' },
        {
          id: 'a1',
          role: 'assistant',
          content: 'Estoy aquí. ¿Dónde estás ahora mismo?',
          created_at: '2026-10-17T20:01:02Z',
        },
      ],
    })
  })
  await esperar()
}

describe('el panel SOS en el modo voz', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    // La escucha continua, encendida; la voz de Mabel, silenciada: así cada
    // respuesta termina enseguida y el modo voz intenta reabrir el micrófono.
    localStorage.setItem('mabel_barge_in', 'true')
    localStorage.setItem('mabel_voice_muted', 'true')
    micro.aperturas = 0
    ;(window as unknown as Record<string, unknown>).SpeechRecognition = ReconocimientoFalso
    // La conversación del modo voz se desplaza sola al llegar un turno, y jsdom
    // no trae `scrollTo` en los elementos.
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
    })
    vi.mocked(apiClient.get).mockImplementation(((url: string) => {
      if (url === '/sessions/s1') return Promise.resolve({ data: SESION })
      if (url === '/sessions/s1/messages') return Promise.resolve({ data: [ANTERIOR] })
      return Promise.resolve({ data: null })
    }) as never)
  })

  afterEach(() => {
    delete (window as unknown as Record<string, unknown>).SpeechRecognition
  })

  it('abre el panel SOS cuando el chat detecta riesgo, como el chat de texto', async () => {
    await montarVoz()
    expect(abrirElPanel).not.toHaveBeenCalled()

    await act(async () => {
      useChatStore.setState({ riskDetected: true })
    })

    expect(abrirElPanel, 'el modo voz no abrió el panel SOS').toHaveBeenCalledTimes(1)
  })

  it('al abrirse el panel, Mabel deja de hablar', async () => {
    await montarVoz()
    vi.mocked(window.speechSynthesis.cancel).mockClear()

    await act(async () => {
      useChatStore.setState({ riskDetected: true })
    })

    expect(
      window.speechSynthesis.cancel,
      'Mabel siguió hablando encima del panel',
    ).toHaveBeenCalled()
  })

  it('con el panel abierto, el micrófono no se reabre al terminar la respuesta', async () => {
    await montarVoz()

    await llegaUnaRespuesta(true)

    expect(abrirElPanel).toHaveBeenCalled()
    expect(micro.aperturas, 'el micrófono se abrió detrás del panel SOS').toBe(0)
  })

  it('sin el panel, la escucha continua sí lo reabre', async () => {
    // La contraprueba: un modo voz que no reabriera nunca también pasaría la
    // de arriba.
    await montarVoz()

    await llegaUnaRespuesta(false)

    expect(abrirElPanel).not.toHaveBeenCalled()
    expect(micro.aperturas, 'la escucha continua dejó de reabrir el micrófono').toBe(1)
  })
})
