import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { usePreferencesStore } from '../preferencesStore'
import { guardarPreferencias, leerPreferencias } from '../../api/preferencias'

/**
 * Las preferencias sin red (2026-12-07).
 *
 * `offlineReread` deja releer el historial sin poder confirmar las preferencias.
 * Solo se enciende si faltan: con ellas ya cargadas no hay nada que confirmar, y
 * encenderlo ponía a los guardianes a preguntar cada 20 s sin motivo. Y con el
 * historial apagado no queda nada que releer: si la caché aún guarda la lista de
 * antes (se apagó desde otro aparato, o mientras este no tenía red), se borra en
 * cuanto se sabe. Y si mientras una lectura fallida mira la caché llega una
 * respuesta del servidor, manda la respuesta.
 */

vi.mock('../../api/preferencias', () => ({
  leerPreferencias: vi.fn(),
  guardarPreferencias: vi.fn(),
}))

const leer = vi.mocked(leerPreferencias)
const SIN_RED = { code: 'ERR_NETWORK', message: 'Network Error' }
let almacen: { match: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn> }

beforeEach(() => {
  vi.clearAllMocks()
  usePreferencesStore.getState().clear()
  // La lista y los mensajes de una conversación, guardados hoy.
  almacen = {
    match: vi.fn(async (url: string) => {
      const cuerpo = url.endsWith('/messages')
        ? [{ id: 'm1', role: 'assistant', content: 'Hola' }]
        : [{ id: 's1', topic_hint: 'Dormir mejor' }]
      return new Response(JSON.stringify(cuerpo), {
        status: 200,
        headers: { date: new Date().toUTCString() },
      })
    }),
    delete: vi.fn(async () => true),
  }
  vi.stubGlobal('caches', almacen)
})
afterEach(() => vi.unstubAllGlobals())

describe('offlineReread', () => {
  it('sin preferencias y sin red, con historial guardado, se enciende', async () => {
    leer.mockRejectedValue(SIN_RED)
    await usePreferencesStore.getState().loadPreferences()
    expect(usePreferencesStore.getState().offlineReread).toBe(true)
  })

  it('con las preferencias ya cargadas, un fallo de red no lo enciende', async () => {
    leer.mockResolvedValueOnce({ user_id: 'u1', save_history: true } as never)
    await usePreferencesStore.getState().loadPreferences()
    leer.mockRejectedValueOnce(SIN_RED)
    await usePreferencesStore.getState().loadPreferences()
    expect(usePreferencesStore.getState().offlineReread).toBe(false)
    expect(usePreferencesStore.getState().hasPreferences).toBe(true)
    expect(almacen.match).not.toHaveBeenCalled()
  })

  it('sin conocer lo guardado, no guarda nada: el cambio se armó sin conocerlo', async () => {
    usePreferencesStore.setState({ offlineReread: true, loading: false })
    await expect(
      usePreferencesStore.getState().updatePreferences({ accessibility: { voice_enabled: false } }),
    ).rejects.toThrow()
    expect(guardarPreferencias).not.toHaveBeenCalled()
  })

  it('por crear (404), guarda como siempre: es la configuración inicial', async () => {
    leer.mockRejectedValue({ response: { status: 404 } })
    await usePreferencesStore.getState().loadPreferences()
    vi.mocked(guardarPreferencias).mockResolvedValue({ user_id: 'u1', save_history: true } as never)
    await usePreferencesStore.getState().updatePreferences({ save_history: true })
    expect(guardarPreferencias).toHaveBeenCalledTimes(1)
    expect(usePreferencesStore.getState().hasPreferences).toBe(true)
  })

  it('con lo guardado ya a la vista, guardar también lo apaga: es una respuesta del servidor', async () => {
    usePreferencesStore.setState({
      preferences: { user_id: 'u1', save_history: false } as never,
      offlineReread: true,
      loading: false,
    })
    vi.mocked(guardarPreferencias).mockResolvedValue({ user_id: 'u1', save_history: true } as never)
    await usePreferencesStore.getState().updatePreferences({ save_history: true })
    expect(usePreferencesStore.getState().offlineReread).toBe(false)
  })

  it('si mientras mira la caché llega una respuesta del servidor, manda ella', async () => {
    let soltar: () => void = () => {}
    const lenta = new Promise<void>((r) => {
      soltar = r
    })
    const rapida = almacen.match.getMockImplementation()!
    almacen.match.mockImplementation(async (url: string) => {
      await lenta
      return rapida(url)
    })
    leer.mockRejectedValueOnce(SIN_RED)
    const primera = usePreferencesStore.getState().loadPreferences()
    // Otra lectura recibe un 404 mientras la primera sigue mirando la caché.
    leer.mockRejectedValueOnce({ response: { status: 404 } })
    await usePreferencesStore.getState().loadPreferences()
    soltar()
    await primera
    expect(usePreferencesStore.getState().offlineReread).toBe(false)
    expect(usePreferencesStore.getState().hasPreferences).toBe(false)
  })

  it('una respuesta de la cuenta anterior, llegada después de entrar o salir, no se aplica', async () => {
    let responder: (valor: unknown) => void = () => {}
    leer.mockImplementationOnce(
      () =>
        new Promise((r) => {
          responder = r
        }) as never,
    )
    const deLaAnterior = usePreferencesStore.getState().loadPreferences()
    usePreferencesStore.getState().clear() // Entra otra cuenta.
    responder({ user_id: 'anterior', save_history: false })
    await deLaAnterior
    expect(usePreferencesStore.getState().preferences).toBeNull()
    expect(usePreferencesStore.getState().hasPreferences).toBe(false)
    expect(almacen.delete).not.toHaveBeenCalled()
  })

  it('el tope llega a la petición', async () => {
    leer.mockResolvedValue({ user_id: 'u1', save_history: true } as never)
    await usePreferencesStore.getState().loadPreferences(20_000)
    expect(leer).toHaveBeenCalledWith(20_000)
  })
})

describe('con el historial apagado', () => {
  it('al cargarlas borra las cachés de la API', async () => {
    leer.mockResolvedValue({ user_id: 'u1', save_history: false } as never)
    await usePreferencesStore.getState().loadPreferences()
    expect(almacen.delete).toHaveBeenCalledWith('mabel-sessions-history')
  })

  it('con el historial encendido no borra nada', async () => {
    leer.mockResolvedValue({ user_id: 'u1', save_history: true } as never)
    await usePreferencesStore.getState().loadPreferences()
    expect(almacen.delete).not.toHaveBeenCalled()
  })
})
