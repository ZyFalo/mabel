import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, fireEvent, screen } from '@testing-library/react'
import { renderEnRuta } from '../../test/render'
import apiClient from '../../api/client'
import { MensajeNoEnviado, TurnoSinRespuesta, useChatStore } from '../../stores/chatStore'
import { usePreferencesStore, type PreferencesData } from '../../stores/preferencesStore'
import { useToastStore } from '../../stores/toastStore'
import { RECORDATORIO_DEL_SOS } from '../../constants/recordatorioDelSos'
import { AVISO_CONVERSACION_SIN_CONEXION } from '../../utils/guardianDeConversacion'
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

  async function montar() {
    const montaje = renderEnRuta(<Voice />, {
      ruta: '/session/s1/voice',
      patron: '/session/:id/voice',
    })
    await esperar()
    await esperar()
    return montaje
  }

  async function decir(texto: string) {
    fireEvent.click(screen.getByRole('button', { name: 'Hablar' }))
    await act(async () => {
      ReconocimientoFalso.ultimo?.onresult?.({
        resultIndex: 0,
        results: [Object.assign([{ transcript: texto }], { isFinal: true })],
      })
      ReconocimientoFalso.ultimo?.onend?.()
    })
    await esperar()
  }

  /** El primer envío falla con un turno sin respuesta; el reintento, con lo que diga `fallo`. */
  function queElReintentoFalle(fallo: unknown) {
    useChatStore.setState({
      sendMessage: vi.fn((_id: string, _texto: string, opts?: { reintento?: boolean }) =>
        Promise.reject(opts?.reintento ? fallo : new TurnoSinRespuesta(AVISO)),
      ) as never,
    })
  }

  it('si el reintento lo frena el servidor (429), el aviso vuelve y un toast dice cuánto esperar', async () => {
    useToastStore.setState({ toasts: [] })
    const ESPERA = `Espera un minuto antes de escribirle otra vez. ${RECORDATORIO_DEL_SOS}`
    queElReintentoFalle(new MensajeNoEnviado(ESPERA, 429))
    await montar()
    await decir('hola')

    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    await esperar()

    expect(screen.getByRole('alert'), 'el aviso no volvió').toHaveTextContent(AVISO)
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeEnabled()
    expect(useToastStore.getState().toasts.map((t) => t.message)).toEqual([ESPERA])
  })

  it('con cualquier otro fallo del reintento, el aviso vuelve y el toast no se lee en inglés', async () => {
    useToastStore.setState({ toasts: [] })
    queElReintentoFalle(new TypeError('Failed to fetch'))
    await montar()
    await decir('hola')

    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    await esperar()

    expect(screen.getByRole('alert')).toHaveTextContent(AVISO)
    expect(useToastStore.getState().toasts.map((t) => t.message)).toEqual([
      'No pude enviar el mensaje.',
    ])
  })

  it('tras «Reintentar», el foco no cae en la nada: queda en los turnos de la conversación', async () => {
    useChatStore.setState({
      sendMessage: vi.fn((_id: string, _texto: string, opts?: { reintento?: boolean }) =>
        opts?.reintento ? new Promise(() => {}) : Promise.reject(new TurnoSinRespuesta(AVISO)),
      ) as never,
    })
    await montar()
    await decir('hola')

    const reintentar = screen.getByRole('button', { name: 'Reintentar' })
    reintentar.focus()
    fireEvent.click(reintentar)
    await esperar()

    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull()
    expect(document.activeElement, 'el foco cayó en <body>').toBe(
      screen.getByRole('list', { name: 'Turnos de la conversación' }),
    )
  })

  it('al salir de la pantalla, el fallo se avisa con un toast que recuerda el SOS', async () => {
    useToastStore.setState({ toasts: [] })
    let rechazar!: (error: unknown) => void
    useChatStore.setState({
      sendMessage: vi.fn(
        () =>
          new Promise((_, r) => {
            rechazar = r
          }),
      ) as never,
    })
    const { unmount } = await montar()
    await decir('hola')

    unmount()
    await act(async () => rechazar(new TurnoSinRespuesta(AVISO)))

    const avisos = useToastStore.getState().toasts
    expect(
      avisos.map((t) => t.message),
      'el fallo no se avisó en ningún sitio',
    ).toEqual([AVISO])
    expect(avisos[0].type).toBe('error')
  })

  it('si un turno lanzado desde el chat termina sin respuesta, «Hablar» vuelve', async () => {
    // Se llega aquí con el turno en vuelo: esta pantalla no lo envió, y su `catch` no lo ve.
    useChatStore.setState({
      isStreaming: true,
      messages: [{ id: 'temp-1', role: 'user', content: 'hola', created_at: '' }],
      messagesSessionId: 's1',
    })
    await montar()
    expect(screen.getByRole('button', { name: 'Hablar' })).toBeDisabled()

    await act(async () => useChatStore.setState({ isStreaming: false }))

    expect(
      screen.getByRole('button', { name: 'Hablar' }),
      '«Hablar» se quedó deshabilitado',
    ).toBeEnabled()
  })

  it('si el turno termina con respuesta, la lee: no se queda en reposo antes de hablar', async () => {
    useChatStore.setState({
      isStreaming: true,
      messages: [{ id: 'temp-1', role: 'user', content: 'hola', created_at: '' }],
      messagesSessionId: 's1',
    })
    await montar()

    await act(async () =>
      useChatStore.setState({
        isStreaming: false,
        messages: [
          { id: 'temp-1', role: 'user', content: 'hola', created_at: '' },
          { id: 'r1', role: 'assistant', content: 'Te escucho.', created_at: '' },
        ],
      }),
    )

    // Hablando, «Hablar» sigue deshabilitado hasta que Mabel termine.
    expect(window.speechSynthesis.speak).toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Hablar' })).toBeDisabled()
  })

  describe('una petición colgada no deja el micrófono esperando', () => {
    const TIEMPO_AGOTADO = Object.assign(new Error('timeout of 20000ms exceeded'), {
      code: 'ECONNABORTED',
    })

    it('si el hilo no llega, avisa como cualquier conversación que no se puede abrir', async () => {
      useToastStore.setState({ toasts: [] })
      vi.mocked(apiClient.get).mockImplementation(((url: string) => {
        if (url === '/sessions/s1') return Promise.resolve({ data: SESION })
        if (url === '/sessions/s1/messages') return Promise.reject(TIEMPO_AGOTADO)
        return Promise.resolve({ data: null })
      }) as never)

      await montar()

      expect(useToastStore.getState().toasts.map((t) => t.message)).toEqual([
        AVISO_CONVERSACION_SIN_CONEXION,
      ])
    })

    it('si el saludo vence su tope, «Hablar» vuelve y se avisa', async () => {
      useToastStore.setState({ toasts: [] })
      vi.mocked(apiClient.get).mockImplementation(((url: string) => {
        if (url === '/sessions/s1') {
          return Promise.resolve({
            data: { ...SESION, checkin_completed_at: '2026-10-17T20:01:00Z' },
          })
        }
        if (url === '/sessions/s1/messages') return Promise.resolve({ data: [] })
        return Promise.resolve({ data: null })
      }) as never)
      vi.mocked(apiClient.post).mockRejectedValue(TIEMPO_AGOTADO)

      await montar()
      await esperar()

      expect(screen.getByRole('button', { name: 'Hablar' })).toBeEnabled()
      expect(useToastStore.getState().toasts.map((t) => t.message)).toEqual([
        'Mabel no pudo iniciar el saludo. Toca «Hablar» para comenzar.',
      ])
    })
  })
})
