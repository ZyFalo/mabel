import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom'
import userEvent from '@testing-library/user-event'
import { renderEnRuta } from '../../test/render'
import apiClient from '../../api/client'
import { useChatStore } from '../../stores/chatStore'
import { usePreferencesStore, type PreferencesData } from '../../stores/preferencesStore'
import { useToastStore } from '../../stores/toastStore'
import {
  COLD_WAIT_SECONDS,
  GREETING_REQUEST_TIMEOUT_SECONDS,
  READ_REQUEST_TIMEOUT_SECONDS,
} from '../../constants/llmWait'
import { AVISO_CONVERSACION_SIN_CONEXION } from '../../utils/guardianDeConversacion'
import Chat from '../Chat'

/**
 * Un envío nunca se pierde en la ventana antes de saber si Mabel saludará
 * (hallazgo del orquestador contra el build, 2026-10-18).
 *
 * Al abrir el chat, la pantalla tiene que cargar la conversación y su hilo
 * para saber si hay saludo, y mientras tanto el cuadro estaba habilitado: lo
 * que se escribía y enviaba en ese hueco podía cruzarse con el saludo, que
 * llegaba encima, o no salir. El modo voz ya esperaba (el micrófono, decisión
 * del PO del 2026-09-26); el chat ahora también: el cuadro espera hasta saber
 * si habrá saludo.
 *
 * Y una vez que el saludo está en el hilo, el cuadro se libera aunque la voz de
 * Mabel siga leyéndolo: antes esperaba a que terminara de hablar, y una voz que
 * no avisa de que terminó (el navegador no siempre lo hace) lo dejaba
 * deshabilitado para siempre. Aquí la voz es la de `test/setup.ts`, que habla
 * y no termina nunca.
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

const SALUDO = 'Hola, soy Mabel. ¿Qué te gustaría conversar?'

function preferencias(voz: boolean): PreferencesData {
  return {
    user_id: 'u1',
    save_history: false,
    ui_language: 'es',
    tts_voice: null,
    accessibility: { voice_enabled: true, voice_mode_enabled: true, tts_enabled: voz },
    checkin_enabled: true,
    preferred_chat_mode: 'chat',
  }
}

/** Una promesa que la prueba resuelve cuando quiere. */
function diferida<T>() {
  let resolver!: (v: T) => void
  const promesa = new Promise<T>((r) => (resolver = r))
  return { promesa, resolver }
}

const SESION = {
  id: 's1',
  started_at: '2026-10-18T10:00:00Z',
  ended_at: null,
  topic_hint: null,
  checkin_opt_in: true,
  checkin_completed_at: '2026-10-18T10:01:00Z',
  checkin_payload: { mood: 6 },
  avatar_used: false,
  meta: null,
}

/** La conversación tarda en llegar (lo que dura la ventana); el saludo, enseguida. */
function servidor({ hilo = [] as unknown[] } = {}) {
  const sesion = diferida<{ data: unknown }>()
  vi.mocked(apiClient.get).mockImplementation(((url: string) => {
    if (url === '/sessions/s1') return sesion.promesa
    if (url === '/sessions/s1/messages') return Promise.resolve({ data: hilo })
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
  return { soltarLaConversacion: () => act(async () => sesion.resolver({ data: SESION })) }
}

const cuadro = () => screen.getByRole('textbox', { name: 'Mensaje para Mabel' })

describe('el cuadro del chat, hasta saber si Mabel saludará', () => {
  let enviar: ReturnType<typeof vi.fn>

  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    enviar = vi.fn(() => Promise.resolve())
    useChatStore.setState({
      messages: [],
      messagesSessionId: null,
      currentSession: null,
      sessions: [],
      isStreaming: false,
      streamingText: '',
      riskDetected: false,
      saludosPendientes: {},
      sendMessage: enviar as never,
    })
  })

  it('mientras se carga la conversación, el cuadro espera: lo que se escribiera ahí se cruzaría con el saludo', async () => {
    usePreferencesStore.setState({
      preferences: preferencias(false),
      loading: false,
      hasPreferences: true,
    })
    const { soltarLaConversacion } = servidor()
    renderEnRuta(<Chat />, { ruta: '/session/s1/chat', patron: '/session/:id/chat' })

    expect(cuadro(), 'el cuadro se puede usar antes de saber si habrá saludo').toBeDisabled()
    expect(screen.getByRole('button', { name: 'Enviar mensaje' })).toBeDisabled()

    await soltarLaConversacion()
    await screen.findByText(SALUDO)
    await vi.waitFor(() => expect(cuadro()).toBeEnabled())

    // Y lo que se envía ya con el cuadro libre sale de verdad.
    await userEvent.type(cuadro(), 'Hoy me fue bien en el parcial')
    await userEvent.click(screen.getByRole('button', { name: 'Enviar mensaje' }))
    expect(enviar).toHaveBeenCalledWith('s1', 'Hoy me fue bien en el parcial')
  })

  it('con la voz de Mabel encendida, el cuadro se libera en cuanto llega el saludo, sin esperar a que termine de leerlo', async () => {
    usePreferencesStore.setState({
      preferences: preferencias(true),
      loading: false,
      hasPreferences: true,
    })
    const { soltarLaConversacion } = servidor()
    renderEnRuta(<Chat />, { ruta: '/session/s1/chat', patron: '/session/:id/chat' })

    await soltarLaConversacion()
    // Mientras la voz lo lee, el saludo va palabra a palabra (el resaltado):
    // se busca el párrafo entero.
    await screen.findByText((_, el) => el?.tagName === 'P' && el.textContent === SALUDO)
    // La voz de `test/setup.ts` empezó a leerlo y no termina nunca.
    await vi.waitFor(() => expect(window.speechSynthesis.speak).toHaveBeenCalled())
    await vi.waitFor(() =>
      expect(cuadro(), 'el cuadro sigue esperando a que la voz termine').toBeEnabled(),
    )
  })

  it('en una conversación que ya empezó, el cuadro se libera al cargarla, sin saludo', async () => {
    usePreferencesStore.setState({
      preferences: preferencias(false),
      loading: false,
      hasPreferences: true,
    })
    const { soltarLaConversacion } = servidor({
      hilo: [{ id: 'm1', role: 'user', content: 'Hola', created_at: '2026-10-18T10:02:00Z' }],
    })
    renderEnRuta(<Chat />, { ruta: '/session/s1/chat', patron: '/session/:id/chat' })

    expect(cuadro()).toBeDisabled()
    await soltarLaConversacion()
    await vi.waitFor(() => expect(cuadro()).toBeEnabled())
    expect(apiClient.post).not.toHaveBeenCalledWith(
      expect.stringContaining('/greeting'),
      expect.anything(),
      expect.anything(),
    )
  })

  it('al pasar a otra conversación sin salir del chat, el cuadro vuelve a esperar', async () => {
    usePreferencesStore.setState({
      preferences: preferencias(false),
      loading: false,
      hasPreferences: true,
    })
    const segunda = diferida<{ data: unknown }>()
    const HILO = [{ id: 'm1', role: 'user', content: 'Hola', created_at: '2026-10-18T10:02:00Z' }]
    vi.mocked(apiClient.get).mockImplementation(((url: string) => {
      if (url === '/sessions/s1') return Promise.resolve({ data: SESION })
      if (url === '/sessions/s2') return segunda.promesa
      if (url.endsWith('/messages')) return Promise.resolve({ data: HILO })
      if (url.startsWith('/llm/health')) return Promise.resolve({ data: { status: 'warm' } })
      return Promise.resolve({ data: null })
    }) as never)
    // La barra lateral lleva a otra conversación: misma ruta, otro `:id`.
    function IrALaSegunda() {
      const navegar = useNavigate()
      return (
        <button type="button" onClick={() => navegar('/session/s2/chat')}>
          ir a la segunda
        </button>
      )
    }
    render(
      <MemoryRouter initialEntries={['/session/s1/chat']}>
        <Routes>
          <Route
            path="/session/:id/chat"
            element={
              <>
                <IrALaSegunda />
                <Chat />
              </>
            }
          />
        </Routes>
      </MemoryRouter>,
    )
    await vi.waitFor(() => expect(cuadro()).toBeEnabled())

    await userEvent.click(screen.getByRole('button', { name: 'ir a la segunda' }))
    await vi.waitFor(() =>
      expect(cuadro(), 'la segunda conversación no espera a saber si habrá saludo').toBeDisabled(),
    )
    await act(async () => segunda.resolver({ data: { ...SESION, id: 's2' } }))
    await vi.waitFor(() => expect(cuadro()).toBeEnabled())
  })

  describe('una petición colgada no deja el cuadro deshabilitado sin salida', () => {
    // Lo que da axios al vencer el tope de una petición.
    const TIEMPO_AGOTADO = Object.assign(new Error('timeout of 20000ms exceeded'), {
      code: 'ECONNABORTED',
    })

    beforeEach(() => {
      useToastStore.setState({ toasts: [] })
      usePreferencesStore.setState({
        preferences: preferencias(false),
        loading: false,
        hasPreferences: true,
      })
    })

    function avisos() {
      return useToastStore.getState().toasts.map((t) => t.message)
    }

    function respuestas(hilo: () => Promise<unknown>) {
      vi.mocked(apiClient.get).mockImplementation(((url: string) => {
        if (url === '/sessions/s1') return Promise.resolve({ data: SESION })
        if (url === '/sessions/s1/messages') return hilo()
        if (url.startsWith('/llm/health')) return Promise.resolve({ data: { status: 'warm' } })
        return Promise.resolve({ data: null })
      }) as never)
    }

    it('la conversación y su hilo se piden con tope', async () => {
      respuestas(() => Promise.resolve({ data: [{ id: 'm1', role: 'user', content: 'Hola' }] }))
      renderEnRuta(<Chat />, { ruta: '/session/s1/chat', patron: '/session/:id/chat' })
      await vi.waitFor(() => expect(cuadro()).toBeEnabled())

      const conTope = { timeout: READ_REQUEST_TIMEOUT_SECONDS * 1000 }
      expect(apiClient.get).toHaveBeenCalledWith('/sessions/s1', conTope)
      expect(apiClient.get).toHaveBeenCalledWith('/sessions/s1/messages', conTope)
    })

    it('el saludo se pide con un tope mayor que el del servidor y el de la interfaz', async () => {
      respuestas(() => Promise.resolve({ data: [] }))
      vi.mocked(apiClient.post).mockResolvedValue({ data: 'data: {"greeting": null}\n\n' })
      renderEnRuta(<Chat />, { ruta: '/session/s1/chat', patron: '/session/:id/chat' })
      await vi.waitFor(() => expect(cuadro()).toBeEnabled())

      expect(apiClient.post).toHaveBeenCalledWith(
        '/sessions/s1/greeting',
        undefined,
        expect.objectContaining({ timeout: GREETING_REQUEST_TIMEOUT_SECONDS * 1000 }),
      )
      expect(GREETING_REQUEST_TIMEOUT_SECONDS).toBeGreaterThan(COLD_WAIT_SECONDS.cap)
    })

    it('si el saludo vence su tope, el cuadro se libera y se avisa como en cualquier fallo del saludo', async () => {
      respuestas(() => Promise.resolve({ data: [] }))
      vi.mocked(apiClient.post).mockRejectedValue(TIEMPO_AGOTADO)
      renderEnRuta(<Chat />, { ruta: '/session/s1/chat', patron: '/session/:id/chat' })

      await vi.waitFor(() => expect(cuadro()).toBeEnabled())

      expect(avisos()).toEqual([
        'Mabel no pudo iniciar el saludo. Escríbele un mensaje para comenzar.',
      ])
    })

    it('si el hilo vence su tope, avisa como cualquier conversación que no se puede abrir', async () => {
      respuestas(() => Promise.reject(TIEMPO_AGOTADO))
      renderEnRuta(<Chat />, { ruta: '/session/s1/chat', patron: '/session/:id/chat' })

      await vi.waitFor(() => expect(avisos()).toEqual([AVISO_CONVERSACION_SIN_CONEXION]))
      expect(screen.queryByRole('textbox', { name: 'Mensaje para Mabel' })).toBeNull()
    })

    it('si no llega el hilo de una conversación recién creada, lo escrito en Inicio vuelve al cuadro', async () => {
      respuestas(() => Promise.reject(TIEMPO_AGOTADO))
      const ESCRITO = 'Hoy tuve un día muy pesado'
      render(
        <MemoryRouter
          initialEntries={[{ pathname: '/session/s1/chat', state: { pendingMessage: ESCRITO } }]}
        >
          <Routes>
            <Route path="/session/:id/chat" element={<Chat />} />
          </Routes>
        </MemoryRouter>,
      )

      await vi.waitFor(() => expect(cuadro()).toBeEnabled())

      expect(cuadro()).toHaveValue(ESCRITO)
      expect(enviar, 'envió un mensaje sin saber qué había en el hilo').not.toHaveBeenCalled()
      expect(avisos()).toEqual(['No pudimos enviar tu mensaje. Intenta escribirlo de nuevo abajo.'])
    })
  })
})
