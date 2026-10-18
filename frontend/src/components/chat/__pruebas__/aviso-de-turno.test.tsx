import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderEnRuta } from '../../../test/render'
import apiClient from '../../../api/client'
import {
  TurnoSinRespuesta,
  useChatStore,
  AVISO_DE_CONEXION_CORTADA,
} from '../../../stores/chatStore'
import { usePreferencesStore, type PreferencesData } from '../../../stores/preferencesStore'
import { useToastStore } from '../../../stores/toastStore'
import { RECORDATORIO_DEL_SOS } from '../../../constants/recordatorioDelSos'
import AvisoDeTurno from '../AvisoDeTurno'

/**
 * Cuando un turno se queda sin respuesta, el aviso vive dentro de la
 * conversación, con «Reintentar» (P01 del lote de D1, aprobada por el PO).
 *
 * Antes era un aviso rojo que se iba solo en cuatro segundos, arriba, donde
 * está el SOS: quien acababa de escribir algo difícil se quedaba sin saber si
 * su mensaje llegó ni qué hacer. Ahora va en el hilo, debajo de su mensaje,
 * con el texto común de B4 (que recuerda el SOS) y dos salidas. «Reintentar»
 * pide la respuesta de ese mismo mensaje sin duplicarlo (`reintento`, ver
 * `stores/__pruebas__/reintento-del-turno.test.ts` y
 * `backend/tests/test_reintento_del_turno.py`).
 */

vi.mock('../../../api/client', () => ({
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
const MENSAJE = 'Hoy no me concentro en nada y me siento muy cansada.'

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

describe('P01 · el aviso, en sí', () => {
  it('lee el aviso tal cual y ofrece reintentar o escribir otra cosa', async () => {
    const usuario = userEvent.setup()
    const onReintentar = vi.fn()
    const onOtraCosa = vi.fn()
    render(<AvisoDeTurno aviso={AVISO} onReintentar={onReintentar} onOtraCosa={onOtraCosa} />)

    expect(screen.getByRole('alert')).toHaveTextContent(AVISO)
    await usuario.click(screen.getByRole('button', { name: 'Reintentar' }))
    await usuario.click(screen.getByRole('button', { name: 'Escribir otra cosa' }))
    expect(onReintentar).toHaveBeenCalledTimes(1)
    expect(onOtraCosa).toHaveBeenCalledTimes(1)
  })

  it('mientras otro envío está en vuelo, no deja reintentar', () => {
    render(<AvisoDeTurno aviso={AVISO} onReintentar={vi.fn()} onOtraCosa={vi.fn()} ocupado />)
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeDisabled()
  })
})

describe('P01 · en el chat', () => {
  let envios: Array<[string, string, unknown]>

  beforeEach(() => {
    envios = []
    vi.mocked(apiClient.get).mockImplementation(((url: string) => {
      if (url === '/sessions/s1') return Promise.resolve({ data: SESION })
      if (url === '/sessions/s1/messages') return Promise.resolve({ data: [] })
      if (url.startsWith('/llm/health')) return Promise.resolve({ data: { status: 'warm' } })
      return Promise.resolve({ data: null })
    }) as never)
    usePreferencesStore.setState({
      preferences: PREFERENCIAS,
      loading: false,
      hasPreferences: true,
    })
    useToastStore.setState({ toasts: [] })
    useChatStore.setState({
      messages: [],
      messagesSessionId: null,
      currentSession: null,
      sessions: [],
      isStreaming: false,
      streamingText: '',
      riskDetected: false,
      saludosPendientes: {},
      // Falla la primera vez; el reintento responde.
      sendMessage: vi.fn((id: string, texto: string, opts?: unknown) => {
        envios.push([id, texto, opts])
        if (envios.length === 1) {
          useChatStore.setState((estado) => ({
            messages: [
              ...estado.messages,
              { id: 'temp-1', role: 'user', content: texto, created_at: '' },
            ],
          }))
          return Promise.reject(new TurnoSinRespuesta(AVISO))
        }
        return Promise.resolve()
      }) as never,
    })
  })

  async function escribirYEnviar(usuario: ReturnType<typeof userEvent.setup>) {
    const { default: Chat } = await import('../../../pages/Chat')
    renderEnRuta(<Chat />, { ruta: '/session/s1/chat', patron: '/session/:id/chat' })
    await esperar()
    await esperar()
    await usuario.type(screen.getByRole('textbox', { name: 'Mensaje para Mabel' }), MENSAJE)
    await usuario.click(screen.getByRole('button', { name: 'Enviar mensaje' }))
    await esperar()
  }

  it('el aviso va en el hilo, debajo del mensaje, y no flota arriba', async () => {
    const usuario = userEvent.setup()
    await escribirYEnviar(usuario)

    const aviso = screen.getByRole('alert')
    expect(aviso).toHaveTextContent(AVISO)
    expect(aviso.closest('.chat-thread'), 'el aviso no está en el hilo').not.toBeNull()
    expect(
      useToastStore.getState().toasts,
      'el turno sin respuesta sigue saliendo como aviso flotante',
    ).toEqual([])
    // Debajo del mensaje del estudiante, que se quedó en el hilo.
    const mensaje = screen.getByText(MENSAJE)
    expect(mensaje.compareDocumentPosition(aviso) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('«Reintentar» pide la respuesta del mismo mensaje, como reintento, y el aviso se va', async () => {
    const usuario = userEvent.setup()
    await escribirYEnviar(usuario)

    await usuario.click(screen.getByRole('button', { name: 'Reintentar' }))
    await esperar()

    expect(envios).toHaveLength(2)
    expect(envios[1]).toEqual(['s1', MENSAJE, { reintento: true }])
    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull()
  })

  it('«Escribir otra cosa» quita el aviso y deja el cuadro listo', async () => {
    const usuario = userEvent.setup()
    await escribirYEnviar(usuario)

    await usuario.click(screen.getByRole('button', { name: 'Escribir otra cosa' }))

    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('textbox', { name: 'Mensaje para Mabel' })).toHaveFocus()
    expect(envios, 'escribir otra cosa no reenvía nada').toHaveLength(1)
  })

  it('con la conexión cortada, el aviso es el del cliente, también en el hilo', async () => {
    const usuario = userEvent.setup()
    // Como el almacén: el mensaje queda en el hilo y la respuesta no llega.
    useChatStore.setState({
      sendMessage: vi.fn((_id: string, texto: string) => {
        useChatStore.setState((estado) => ({
          messages: [
            ...estado.messages,
            { id: 'temp-1', role: 'user', content: texto, created_at: '' },
          ],
        }))
        return Promise.reject(new TurnoSinRespuesta(AVISO_DE_CONEXION_CORTADA))
      }) as never,
    })
    await escribirYEnviar(usuario)

    const aviso = screen.getByRole('alert')
    expect(within(aviso).getByText(AVISO_DE_CONEXION_CORTADA)).toBeInTheDocument()
  })
})
