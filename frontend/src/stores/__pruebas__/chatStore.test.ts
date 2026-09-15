import { describe, it, expect, vi, beforeEach } from 'vitest'
import { useChatStore } from '../chatStore'
import apiClient from '../../api/client'

vi.mock('../../api/client', () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))

/**
 * Con el historial desactivado, la conversación en curso solo existe en
 * memoria.
 *
 * `chat_service.send_message` únicamente persiste mensajes cuando
 * `save_history` está activo, así que para la mitad de los usuarios el
 * endpoint de mensajes devuelve SIEMPRE una lista vacía. Escribir esa
 * lista encima del estado borraba lo que se acababa de hablar, y se
 * manifestaba de dos formas que parecían defectos distintos:
 *
 *  - al pasar al modo voz, el panel de la conversación salía vacío;
 *  - al volver al chat, la vista creía que la sesión no tenía mensajes y
 *    mandaba al formulario de check-in inicial.
 *
 * Los dos los reportó el PO el 2026-09-15 y los dos son este mismo fallo.
 */
const mensaje = (id: string) => ({
  id,
  role: 'assistant' as const,
  content: 'Hola',
  created_at: new Date().toISOString(),
})

describe('loadMessages con el historial desactivado', () => {
  beforeEach(() => {
    useChatStore.setState({ messages: [], currentSession: null })
    vi.mocked(apiClient.get).mockReset()
  })

  it('conserva la conversación en curso cuando el servidor no guarda nada', async () => {
    vi.mocked(apiClient.get).mockResolvedValue({ data: [] } as never)
    useChatStore.setState({
      messages: [mensaje('m1'), mensaje('m2')],
      currentSession: { id: 's1' } as never,
    })

    await useChatStore.getState().loadMessages('s1')

    expect(
      useChatStore.getState().messages.map((m) => m.id),
      'la conversación en memoria es lo único que hay: no puede borrarse',
    ).toEqual(['m1', 'm2'])
  })

  it('SÍ vacía al cambiar de conversación', () => {
    // El caso opuesto, y es igual de importante: si se conservaran los
    // mensajes al cambiar de sesión, se mezclarían dos conversaciones.
    vi.mocked(apiClient.get).mockResolvedValue({ data: [] } as never)
    useChatStore.setState({
      messages: [mensaje('m1')],
      currentSession: { id: 's1' } as never,
    })

    return useChatStore
      .getState()
      .loadMessages('OTRA-SESION')
      .then(() => {
        expect(useChatStore.getState().messages).toEqual([])
      })
  })

  it('cuando el servidor sí tiene mensajes, manda el servidor', async () => {
    vi.mocked(apiClient.get).mockResolvedValue({ data: [mensaje('remoto')] } as never)
    useChatStore.setState({
      messages: [mensaje('viejo')],
      currentSession: { id: 's1' } as never,
    })

    await useChatStore.getState().loadMessages('s1')

    expect(useChatStore.getState().messages.map((m) => m.id)).toEqual(['remoto'])
  })
})
