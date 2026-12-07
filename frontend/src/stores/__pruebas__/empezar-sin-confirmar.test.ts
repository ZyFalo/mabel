import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { MensajeNoEnviado, useChatStore } from '../chatStore'
import { usePreferencesStore } from '../preferencesStore'
import { crearSesion } from '../../api/sesiones'
import { leerPreferencias } from '../../api/preferencias'

/**
 * Sin las preferencias confirmadas no se empieza una conversación (2026-12-07).
 *
 * Si se entró sin red a releer el historial (`offlineReread`), las preferencias
 * no están cargadas, y el chat las necesita: si el historial está apagado, el
 * check-in, la voz. Al volver la red, en los segundos hasta el siguiente
 * reintento se podía empezar una conversación con ellas en blanco. Ahora
 * `createSession` las confirma antes; si no puede, falla como sin red, y quien
 * llamó lo dice (en Inicio, lo escrito vuelve a la caja). Con las preferencias
 * cargadas, como siempre: no las vuelve a pedir.
 */

vi.mock('../../api/sesiones', async (original) => ({
  ...(await original<typeof import('../../api/sesiones')>()),
  crearSesion: vi.fn(),
}))
vi.mock('../../api/preferencias', () => ({
  leerPreferencias: vi.fn(),
  guardarPreferencias: vi.fn(),
}))

const crear = vi.mocked(crearSesion)
const leer = vi.mocked(leerPreferencias)
const SIN_RED = { code: 'ERR_NETWORK', message: 'Network Error' }

beforeEach(() => {
  vi.clearAllMocks()
  usePreferencesStore.getState().clear()
  crear.mockResolvedValue({ id: 's-nueva', previous_session_closed: false } as never)
})

afterEach(() => vi.unstubAllGlobals())

function releyendoSinRed() {
  usePreferencesStore.setState({ offlineReread: true, loading: false })
}

describe('Empezar una conversación', () => {
  it('releyendo sin red, confirma las preferencias antes, con tope, y empieza', async () => {
    releyendoSinRed()
    leer.mockResolvedValue({ user_id: 'u1', save_history: true } as never)
    const sesion = await useChatStore.getState().createSession()
    expect(leer).toHaveBeenCalledWith(20_000)
    expect(crear).toHaveBeenCalledTimes(1)
    expect(sesion.id).toBe('s-nueva')
    expect(usePreferencesStore.getState().offlineReread).toBe(false)
  })

  it('si no las puede confirmar, no empieza y falla', async () => {
    releyendoSinRed()
    leer.mockRejectedValue(SIN_RED)
    await expect(useChatStore.getState().createSession()).rejects.toThrow()
    expect(crear).not.toHaveBeenCalled()
  })

  it('si el servidor dice que no las hay (404), tampoco empieza', async () => {
    releyendoSinRed()
    leer.mockRejectedValue({
      response: { status: 404, data: { detail: 'Preferencias no encontradas' } },
    })
    await expect(useChatStore.getState().createSession()).rejects.toThrow()
    expect(crear).not.toHaveBeenCalled()
  })

  it('con las preferencias cargadas, no las vuelve a pedir (como siempre)', async () => {
    usePreferencesStore.setState({
      preferences: { user_id: 'u1', save_history: true } as never,
      hasPreferences: true,
      loading: false,
    })
    await useChatStore.getState().createSession()
    expect(leer).not.toHaveBeenCalled()
    expect(crear).toHaveBeenCalledTimes(1)
  })
})

/**
 * Lo mismo al enviar un mensaje en una conversación ya abierta (2026-12-07): si
 * el historial se apagó desde otro aparato, el aviso de que no se guarda tiene
 * que estar a la vista antes de que el mensaje salga (CU-05 de la Tesis).
 */
describe('Enviar un mensaje', () => {
  const llamada = vi.fn(async () => new Response('', { status: 500 }))

  beforeEach(() => {
    llamada.mockClear()
    vi.stubGlobal('fetch', llamada)
    useChatStore.setState({ messages: [], messagesSessionId: 's1', isStreaming: false } as never)
  })

  it('releyendo sin red, si no puede confirmar las preferencias, no envía ni toca el hilo', async () => {
    releyendoSinRed()
    leer.mockRejectedValue(SIN_RED)
    await expect(useChatStore.getState().sendMessage('s1', 'Hola')).rejects.toBeInstanceOf(
      MensajeNoEnviado,
    )
    expect(leer).toHaveBeenCalledWith(20_000)
    expect(llamada).not.toHaveBeenCalled()
    expect(useChatStore.getState().messages).toEqual([])
  })

  it('releyendo sin red, si las confirma, envía', async () => {
    releyendoSinRed()
    leer.mockResolvedValue({ user_id: 'u1', save_history: false } as never)
    await useChatStore
      .getState()
      .sendMessage('s1', 'Hola')
      .catch(() => {})
    expect(usePreferencesStore.getState().preferences?.save_history).toBe(false)
    expect(llamada).toHaveBeenCalledTimes(1)
  })

  it('con las preferencias cargadas, envía sin pedirlas (como siempre)', async () => {
    usePreferencesStore.setState({
      preferences: { user_id: 'u1', save_history: true } as never,
      hasPreferences: true,
      loading: false,
    })
    await useChatStore
      .getState()
      .sendMessage('s1', 'Hola')
      .catch(() => {})
    expect(leer).not.toHaveBeenCalled()
    expect(llamada).toHaveBeenCalledTimes(1)
  })
})
