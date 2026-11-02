import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, fireEvent, screen } from '@testing-library/react'
import { renderEnRuta } from '../../test/render'
import apiClient from '../../api/client'
import { useChatStore } from '../../stores/chatStore'
import { usePreferencesStore, type PreferencesData } from '../../stores/preferencesStore'

/**
 * Las pantallas que leen el almacén del chat siguen cada campo que pintan
 * (E-5, cambio `rendimiento`).
 *
 * Qué protege. `Chat`, `SessionDetail` y `SessionEnd` dejaron de suscribirse al
 * almacén entero y toman solo sus campos con `useShallow`. Un campo que se les
 * cae del selector no da ningún error: la pantalla deja de actualizarse cuando
 * ese campo cambia. Cada caso cambia UN campo del almacén con la pantalla
 * montada y comprueba que se ve. Los campos de la burbuja en curso (`isStreaming`,
 * `streamingText`, `messages`) los vigila `hilo-durante-el-streaming.test.tsx`.
 */

vi.mock('../../api/client', () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))

// El contexto que normalmente aporta `StudentLayout` por Outlet.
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

const PREFERENCIAS: PreferencesData = {
  user_id: 'u1',
  save_history: true,
  ui_language: 'es',
  tts_voice: null,
  accessibility: { voice_enabled: true, voice_mode_enabled: true, tts_enabled: false },
  checkin_enabled: true,
  preferred_chat_mode: 'chat',
}

const MENSAJES = [
  {
    id: '00000000-0000-4000-8000-000000000001',
    role: 'user',
    content: 'Hola, tuve un día largo',
    created_at: '2026-11-02T18:00:00Z',
  },
  {
    id: '00000000-0000-4000-8000-000000000002',
    role: 'assistant',
    content: 'Cuéntame cómo estuvo tu día',
    created_at: '2026-11-02T18:00:10Z',
  },
]

const esperar = () =>
  act(async () => {
    await Promise.resolve()
  })

function reiniciar() {
  localStorage.clear()
  sessionStorage.clear()
  useChatStore.setState({
    messages: [],
    messagesSessionId: null,
    currentSession: null,
    sessions: [],
    isStreaming: false,
    streamingText: '',
    isLoadingMessages: false,
    riskDetected: false,
    saludosPendientes: {},
  })
  usePreferencesStore.setState({ preferences: PREFERENCIAS, loading: false, hasPreferences: true })
}

function servidor(sesion: Record<string, unknown>) {
  vi.mocked(apiClient.get).mockImplementation(((url: string) => {
    if (url === '/sessions/s1') return Promise.resolve({ data: { id: 's1', ...sesion } })
    if (url === '/sessions/s1/messages') return Promise.resolve({ data: MENSAJES })
    if (url === '/sessions/s1/rating') return Promise.resolve({ data: null })
    if (url.startsWith('/llm/health')) return Promise.resolve({ data: { status: 'warm' } })
    if (url.includes('/reports/check'))
      return Promise.resolve({ data: { already_reported: false } })
    return Promise.resolve({ data: null })
  }) as never)
}

describe('Chat sigue al almacén', () => {
  const SESION = {
    started_at: '2026-11-02T17:58:00Z',
    ended_at: null,
    topic_hint: 'Lo de la semana',
    checkin_opt_in: true,
    checkin_completed_at: '2026-11-02T17:59:00Z',
    checkin_payload: { mood: 5 },
    avatar_used: false,
    meta: null,
  }

  beforeEach(reiniciar)

  async function abrir() {
    servidor(SESION)
    const { default: Chat } = await import('../Chat')
    renderEnRuta(<Chat />, { ruta: '/session/s1/chat', patron: '/session/:id/chat' })
    await screen.findByText('Cuéntame cómo estuvo tu día')
    await esperar()
  }

  it('el hilo cargado se ve, y `isLoadingMessages` lo cambia por el esqueleto', async () => {
    await abrir()

    act(() => useChatStore.setState({ isLoadingMessages: true }))
    expect(
      screen.queryByText('Cuéntame cómo estuvo tu día'),
      '`isLoadingMessages` dejó de repintar el chat',
    ).not.toBeInTheDocument()

    act(() => useChatStore.setState({ isLoadingMessages: false }))
    expect(screen.getByText('Cuéntame cómo estuvo tu día')).toBeInTheDocument()
  })

  it('un título nuevo de `currentSession` llega a la cabecera', async () => {
    await abrir()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Lo de la semana')

    act(() =>
      useChatStore.setState({
        currentSession: {
          ...useChatStore.getState().currentSession!,
          topic_hint: 'Un título nuevo',
        },
      }),
    )

    expect(
      screen.getByRole('heading', { level: 1 }),
      '`currentSession` dejó de repintar la cabecera',
    ).toHaveTextContent('Un título nuevo')
  })

  it('una conversación que termina cambia el cuadro de escribir por la valoración', async () => {
    await abrir()
    expect(screen.getByRole('textbox', { name: 'Mensaje para Mabel' })).toBeInTheDocument()
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()

    // La valoración pide su calificación al montarse: se deja resolver.
    await act(async () => {
      useChatStore.setState({
        currentSession: {
          ...useChatStore.getState().currentSession!,
          ended_at: '2026-11-02T19:00:00Z',
        },
      })
    })
    await esperar()

    expect(
      screen.queryByRole('textbox', { name: 'Mensaje para Mabel' }),
      '`currentSession.ended_at` no llegó a la pantalla: sigue el cuadro de escribir',
    ).not.toBeInTheDocument()
    expect(screen.getByRole('radiogroup')).toBeInTheDocument()
  })

  it('«Finalizar» llama a la acción `endSession` del almacén', async () => {
    await abrir()
    const endSession = vi.fn(async () => {})
    act(() => useChatStore.setState({ endSession }))

    fireEvent.click(screen.getByRole('button', { name: 'Más opciones' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Finalizar conversación' }))
    fireEvent.click(screen.getByRole('button', { name: 'Finalizar' }))
    await esperar()

    expect(endSession).toHaveBeenCalledWith('s1')
  })

  it('cambiar el nombre desde la cabecera llama a `renameSession` del almacén', async () => {
    await abrir()
    const renameSession = vi.fn(async () => {})
    act(() => useChatStore.setState({ renameSession }))

    fireEvent.click(screen.getByRole('button', { name: 'Más opciones' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Cambiar el nombre' }))
    const campo = screen.getByLabelText('Nombre de la conversación')
    fireEvent.change(campo, { target: { value: 'Mi semana larga' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar el nombre' }))
    await esperar()

    expect(renameSession).toHaveBeenCalledWith('s1', 'Mi semana larga')
  })
})

describe('El detalle de una conversación sigue al almacén', () => {
  const SESION = {
    started_at: '2026-11-02T17:58:00Z',
    ended_at: '2026-11-02T18:30:00Z',
    topic_hint: 'Lo de la semana',
    checkin_payload: null,
  }

  beforeEach(reiniciar)

  async function abrir() {
    servidor(SESION)
    const { default: SessionDetail } = await import('../SessionDetail')
    renderEnRuta(<SessionDetail />, {
      ruta: '/session/s1/detail',
      patron: '/session/:id/detail',
    })
    await screen.findByText('Cuéntame cómo estuvo tu día')
    await esperar()
  }

  it('el hilo se ve, y `isLoadingMessages` lo cambia por el esqueleto', async () => {
    await abrir()

    act(() => useChatStore.setState({ isLoadingMessages: true }))
    expect(
      screen.queryByText('Cuéntame cómo estuvo tu día'),
      '`isLoadingMessages` dejó de repintar el detalle',
    ).not.toBeInTheDocument()

    act(() => useChatStore.setState({ isLoadingMessages: false }))
    expect(screen.getByText('Cuéntame cómo estuvo tu día')).toBeInTheDocument()
  })

  it('un mensaje que entra en el almacén se ve', async () => {
    await abrir()

    act(() =>
      useChatStore.setState({
        messages: [
          ...useChatStore.getState().messages,
          {
            id: '00000000-0000-4000-8000-000000000003',
            role: 'user',
            content: 'Gracias por escucharme',
            created_at: '2026-11-02T18:01:00Z',
          },
        ],
      }),
    )

    expect(
      screen.getByText('Gracias por escucharme'),
      '`messages` dejó de repintar el detalle',
    ).toBeInTheDocument()
  })
})

describe('La despedida sigue al almacén', () => {
  const SESION = {
    started_at: '2026-11-02T17:58:00Z',
    ended_at: '2026-11-02T18:30:00Z',
    checkin_payload: null,
  }

  beforeEach(reiniciar)

  it('el recuento de mensajes cambia con el hilo del almacén', async () => {
    servidor(SESION)
    const { default: SessionEnd } = await import('../SessionEnd')
    renderEnRuta(<SessionEnd />, {
      ruta: '/session/s1/end',
      patron: '/session/:id/end',
    })
    await esperar()
    await esperar()
    // El valor de «Mensajes» es el `<dd>` que sigue a su `<dt>`.
    const mensajes = () => screen.getByText('Mensajes').closest('dt')?.nextElementSibling
    // Dos mensajes cargados: la ficha lo dice.
    expect(mensajes()?.textContent, 'la despedida no mostró los mensajes cargados').toBe('2')

    act(() =>
      useChatStore.setState({
        messages: [
          ...useChatStore.getState().messages,
          {
            id: '00000000-0000-4000-8000-000000000003',
            role: 'user',
            content: 'Una más',
            created_at: '2026-11-02T18:01:00Z',
          },
        ],
      }),
    )

    expect(mensajes()?.textContent, '`messages` dejó de repintar la despedida').toBe('3')
  })
})
