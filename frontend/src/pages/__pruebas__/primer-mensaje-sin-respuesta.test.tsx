import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import apiClient from '../../api/client'
import { MensajeNoEnviado, TurnoSinRespuesta, useChatStore } from '../../stores/chatStore'
import { usePreferencesStore, type PreferencesData } from '../../stores/preferencesStore'
import { useToastStore } from '../../stores/toastStore'
import { RECORDATORIO_DEL_SOS } from '../../constants/recordatorioDelSos'
import Chat from '../Chat'

/**
 * El primer mensaje, el que se escribe en Inicio, también avisa bien de un turno sin respuesta.
 *
 * Inicio abre la conversación y le pasa el mensaje al chat (`pendingMessage`), que
 * lo envía al montar. Ese camino tenía su propio manejo de errores: un
 * `MensajeNoEnviado` volvía al cuadro con el aviso del servidor, y todo lo demás
 * caía en «No pudimos enviar tu mensaje. Intenta escribirlo de nuevo abajo». Pero
 * un turno sin respuesta sí se envió —con historial, quedó guardado—, así que
 * reescribirlo lo duplica, y se perdía el aviso del servidor con el recordatorio
 * del botón SOS (B4). Hallazgo de la revisión de lo integrado, 2026-10-17. El
 * envío desde el cuadro (`handleSend`) y el modo voz ya lo hacían bien.
 *
 * Desde P01 (2026-10-18), el aviso de un turno sin respuesta va en el hilo, bajo
 * el mensaje, con «Reintentar» (`AvisoDeTurno`), y no flotando: también el de
 * este primer mensaje.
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

const PRIMER_MENSAJE = 'Hoy me siento muy cansado y no sé por dónde empezar'
const AVISO = `Mabel no llegó a responderte esta vez. Vuelve a escribirle cuando quieras. ${RECORDATORIO_DEL_SOS}`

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
  accessibility: { voice_enabled: true, voice_mode_enabled: true, tts_enabled: false },
  checkin_enabled: false,
  preferred_chat_mode: 'chat',
}

const esperar = () =>
  act(async () => {
    await Promise.resolve()
  })

function montarConElPrimerMensaje() {
  return render(
    <MemoryRouter
      initialEntries={[{ pathname: '/session/s1/chat', state: { pendingMessage: PRIMER_MENSAJE } }]}
    >
      <Routes>
        <Route path="/session/:id/chat" element={<Chat />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('el primer mensaje, enviado desde Inicio', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    window.HTMLElement.prototype.scrollTo = vi.fn() as never
    window.HTMLElement.prototype.scrollIntoView = vi.fn() as never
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
      if (url === '/sessions/s1/messages') return Promise.resolve({ data: [] })
      return Promise.resolve({ data: null })
    }) as never)
  })

  it('si Mabel no responde, se lee el aviso del servidor y el mensaje no vuelve al cuadro', async () => {
    const aviso = vi.spyOn(useToastStore.getState(), 'addToast')
    useChatStore.setState({
      // Como el almacén de verdad: el mensaje entra en el hilo al enviarse y se
      // queda, porque llegó.
      sendMessage: vi.fn((_id: string, texto: string) => {
        useChatStore.setState((estado) => ({
          messages: [
            ...estado.messages,
            { id: 'temp-1', role: 'user', content: texto, created_at: '' },
          ],
        }))
        return Promise.reject(new TurnoSinRespuesta(AVISO))
      }) as never,
    })

    montarConElPrimerMensaje()
    await esperar()
    await esperar()
    await esperar()

    // El aviso del servidor, tal cual, en el hilo y con «Reintentar» (P01).
    expect(
      screen.getByRole('alert'),
      'el aviso del turno sin respuesta no se mostró tal cual',
    ).toHaveTextContent(AVISO)
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
    // Y nada flotando: ni el mismo aviso otra vez, ni «No pudimos enviar».
    expect(aviso).not.toHaveBeenCalled()
    // El mensaje sí se envió: volver a ponerlo en el cuadro invita a duplicarlo.
    expect(screen.getByRole('textbox')).toHaveValue('')
  })

  it('si no llegó al servidor, vuelve al cuadro con su aviso, como antes', async () => {
    const aviso = vi.spyOn(useToastStore.getState(), 'addToast')
    const RECHAZO = 'Escribiste muchos mensajes seguidos. Espera un minuto.'
    useChatStore.setState({
      sendMessage: vi.fn(() => Promise.reject(new MensajeNoEnviado(RECHAZO, 429))),
    })

    montarConElPrimerMensaje()
    await esperar()
    await esperar()
    await esperar()

    expect(aviso).toHaveBeenCalledWith({ type: 'error', message: RECHAZO })
    expect(screen.getByRole('textbox')).toHaveValue(PRIMER_MENSAJE)
  })
})
