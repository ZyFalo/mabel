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
    useChatStore.setState({ messages: [], currentSession: null, messagesSessionId: null })
    vi.mocked(apiClient.get).mockReset()
  })

  it('conserva la conversación en curso cuando el servidor no guarda nada', async () => {
    vi.mocked(apiClient.get).mockResolvedValue({ data: [] } as never)
    useChatStore.setState({
      messages: [mensaje('m1'), mensaje('m2')],
      currentSession: { id: 's1' } as never,
      messagesSessionId: 's1',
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
      messagesSessionId: 's1',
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
      messagesSessionId: 's1',
    })

    await useChatStore.getState().loadMessages('s1')

    expect(useChatStore.getState().messages.map((m) => m.id)).toEqual(['remoto'])
  })
})

/**
 * Una conversación nueva empieza vacía. Siempre.
 *
 * El PO lo reportó el 2026-09-15: «inicio una nueva conversación sin haber
 * finalizado la anterior, esta se finaliza pero el chat de mi nueva
 * conversación es la del chat que se finalizó».
 *
 * Es una regresión del arreglo de arriba. Aquel guard preguntaba «¿es la
 * misma sesión?» mirando `currentSession`, y `createSession` ya había
 * apuntado `currentSession` a la sesión NUEVA antes de que el chat pidiera
 * sus mensajes. Así que el guard respondía «sí, es la misma» sobre unos
 * mensajes que pertenecían a la conversación anterior, y los dejaba ahí.
 *
 * `currentSession` dice qué conversación se está mirando; no dice de quién
 * son los mensajes que hay en memoria. Hacía falta un dato aparte, y es
 * `messagesSessionId`.
 *
 * El daño no era solo cosmético: `Chat.tsx` decide si Mabel tiene que
 * saludar comprobando si el hilo está vacío, de modo que la sesión nueva
 * heredaba la conversación ajena Y nacía muda.
 */
describe('una conversación nueva empieza vacía', () => {
  beforeEach(() => {
    useChatStore.setState({ messages: [], currentSession: null, messagesSessionId: null })
    vi.mocked(apiClient.get).mockReset()
    vi.mocked(apiClient.post).mockReset()
  })

  it('no hereda los mensajes de la conversación anterior', async () => {
    // El estudiante venía hablando en `vieja`.
    useChatStore.setState({
      messages: [mensaje('de-la-vieja')],
      currentSession: { id: 'vieja' } as never,
      messagesSessionId: 'vieja',
    })

    // Pulsa «nueva conversación»: el backend cierra la anterior y abre otra.
    vi.mocked(apiClient.post).mockResolvedValue({
      data: { id: 'nueva', previous_session_closed: true },
    } as never)
    await useChatStore.getState().createSession()

    // El chat pide el hilo de la nueva, que por supuesto está vacío.
    vi.mocked(apiClient.get).mockResolvedValue({ data: [] } as never)
    await useChatStore.getState().loadMessages('nueva')

    expect(
      useChatStore.getState().messages,
      'la conversación anterior no puede reaparecer dentro de la nueva',
    ).toEqual([])
  })

  it('crear una sesión vacía el hilo en el acto, sin esperar a la carga', async () => {
    // Importa para que no se vea un parpadeo de la conversación anterior
    // mientras la nueva carga.
    useChatStore.setState({
      messages: [mensaje('de-la-vieja')],
      currentSession: { id: 'vieja' } as never,
      messagesSessionId: 'vieja',
    })
    vi.mocked(apiClient.post).mockResolvedValue({
      data: { id: 'nueva', previous_session_closed: true },
    } as never)

    await useChatStore.getState().createSession()

    expect(useChatStore.getState().messages).toEqual([])
    expect(useChatStore.getState().messagesSessionId).toBe('nueva')
  })
})
