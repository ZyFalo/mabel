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
    leer.mockRejectedValue({
      response: { status: 404, data: { detail: 'Preferencias no encontradas' } },
    })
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
    leer.mockRejectedValueOnce({
      response: { status: 404, data: { detail: 'Preferencias no encontradas' } },
    })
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

/**
 * Sin respuesta que decida (2026-12-07): un error del servidor, o no poder
 * preguntar sin nada que releer, deja esperando (`waitingForServer`) en vez de
 * decir que no hay preferencias; solo un 404 lo dice. Antes, un 5xx en un
 * despliegue mandaba a la configuración inicial a quien ya las tenía, y
 * completarla las sobrescribía. Cualquier fallo que no sea un 404 (sin red, el
 * tope, un 5xx) es sin respuesta: con historial se relee, sin él se espera. La
 * primera carga no se corta: a los 20 s sin respuesta se decide igual, y si
 * contesta después manda lo que conteste. Tras una respuesta, un fallo no cambia
 * nada; y mientras se espera, o se carga, no se guarda nada.
 */
describe('sin respuesta que decida', () => {
  const CAIDO = { response: { status: 502 } }

  it('un error del servidor sin preferencias ni historial deja esperando, sin decir que no las hay', async () => {
    almacen.match.mockResolvedValue(undefined)
    leer.mockRejectedValue(CAIDO)
    await usePreferencesStore.getState().loadPreferences()
    expect(usePreferencesStore.getState()).toEqual(
      expect.objectContaining({
        waitingForServer: true,
        hasPreferences: false,
        offlineReread: false,
        loading: false,
      }),
    )
  })

  it('un error del servidor con historial guardado deja releerlo, como sin red', async () => {
    leer.mockRejectedValue(CAIDO)
    await usePreferencesStore.getState().loadPreferences()
    expect(usePreferencesStore.getState().offlineReread).toBe(true)
    expect(usePreferencesStore.getState().waitingForServer).toBe(false)
  })

  it('tras un 404, un fallo posterior no la pone a esperar: la configuración inicial sigue', async () => {
    leer.mockRejectedValueOnce({
      response: { status: 404, data: { detail: 'Preferencias no encontradas' } },
    })
    await usePreferencesStore.getState().loadPreferences()
    leer.mockRejectedValueOnce(CAIDO)
    await usePreferencesStore.getState().loadPreferences()
    expect(usePreferencesStore.getState()).toEqual(
      expect.objectContaining({ waitingForServer: false, offlineReread: false, loading: false }),
    )
    vi.mocked(guardarPreferencias).mockResolvedValue({ user_id: 'u1', save_history: true } as never)
    await usePreferencesStore.getState().updatePreferences({ save_history: true })
    expect(guardarPreferencias).toHaveBeenCalledTimes(1)
  })

  it('la primera carga no se corta: a los 20 s sin respuesta decide, y si contesta después manda lo que conteste', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      let soltar: (valor: unknown) => void = () => {}
      leer.mockReturnValueOnce(
        new Promise((r) => {
          soltar = r
        }) as never,
      )
      const carga = usePreferencesStore.getState().loadPreferences()
      expect(leer).toHaveBeenCalledWith(undefined)
      await vi.advanceTimersByTimeAsync(20_000)
      expect(usePreferencesStore.getState().offlineReread).toBe(true)
      expect(usePreferencesStore.getState().loading).toBe(false)
      soltar({ user_id: 'u1', save_history: true })
      await carga
      expect(usePreferencesStore.getState().hasPreferences).toBe(true)
      expect(usePreferencesStore.getState().offlineReread).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('otro 4xx de la API deja de cargar, como antes (el servidor tampoco deja guardar), sin releer ni esperar', async () => {
    leer.mockRejectedValue({ response: { status: 403, data: { detail: 'Cuenta deshabilitada' } } })
    await usePreferencesStore.getState().loadPreferences()
    expect(usePreferencesStore.getState()).toEqual(
      expect.objectContaining({ offlineReread: false, waitingForServer: false, loading: false }),
    )
  })

  it('un 404 que no viene de la API (el del borde, en HTML) no dice que no las haya: es sin respuesta', async () => {
    leer.mockRejectedValueOnce({ response: { status: 404, data: '<html>Not Found</html>' } })
    await usePreferencesStore.getState().loadPreferences()
    expect(usePreferencesStore.getState().offlineReread).toBe(true)
    leer.mockRejectedValueOnce({
      response: { status: 404, data: { detail: 'Preferencias no encontradas' } },
    })
    await usePreferencesStore.getState().loadPreferences(20_000)
    expect(usePreferencesStore.getState().offlineReread).toBe(false)
    expect(usePreferencesStore.getState().hasPreferences).toBe(false)
  })

  it('un 4xx que no viene de la API cuenta como sin respuesta: con historial, a releer', async () => {
    leer.mockRejectedValue({ response: { status: 429, data: '<html>Demasiadas</html>' } })
    await usePreferencesStore.getState().loadPreferences()
    expect(usePreferencesStore.getState().offlineReread).toBe(true)
  })

  it('una lectura que sale después de empezar a guardar, y contesta después, no pisa lo guardado', async () => {
    leer.mockResolvedValueOnce({ user_id: 'u1', save_history: true } as never)
    await usePreferencesStore.getState().loadPreferences()
    let terminarGuardado: (valor: unknown) => void = () => {}
    vi.mocked(guardarPreferencias).mockReturnValueOnce(
      new Promise((r) => {
        terminarGuardado = r
      }) as never,
    )
    const guardado = usePreferencesStore.getState().updatePreferences({ save_history: false })
    let soltar: (valor: unknown) => void = () => {}
    leer.mockReturnValueOnce(
      new Promise((r) => {
        soltar = r
      }) as never,
    )
    const lectura = usePreferencesStore.getState().loadPreferences(20_000)
    terminarGuardado({ user_id: 'u1', save_history: false })
    await guardado
    soltar({ user_id: 'u1', save_history: true })
    await lectura
    expect(usePreferencesStore.getState().preferences?.save_history).toBe(false)
  })

  it('una respuesta vieja de la primera carga no pisa la de un reintento ni la de un guardado', async () => {
    let soltar: (valor: unknown) => void = () => {}
    leer.mockReturnValueOnce(
      new Promise((r) => {
        soltar = r
      }) as never,
    )
    const primera = usePreferencesStore.getState().loadPreferences()
    leer.mockResolvedValueOnce({ user_id: 'u1', save_history: true } as never)
    await usePreferencesStore.getState().loadPreferences(20_000)
    vi.mocked(guardarPreferencias).mockResolvedValue({
      user_id: 'u1',
      save_history: false,
    } as never)
    await usePreferencesStore.getState().updatePreferences({ save_history: false })
    soltar({ user_id: 'u1', save_history: true })
    await primera
    expect(usePreferencesStore.getState().preferences?.save_history).toBe(false)
  })

  it('una lectura que salió antes de guardar y contesta después no pisa lo guardado', async () => {
    leer.mockResolvedValueOnce({ user_id: 'u1', save_history: true } as never)
    await usePreferencesStore.getState().loadPreferences()
    let soltar: (valor: unknown) => void = () => {}
    leer.mockReturnValueOnce(
      new Promise((r) => {
        soltar = r
      }) as never,
    )
    const lenta = usePreferencesStore.getState().loadPreferences(20_000)
    vi.mocked(guardarPreferencias).mockResolvedValue({
      user_id: 'u1',
      save_history: false,
    } as never)
    await usePreferencesStore.getState().updatePreferences({ save_history: false })
    soltar({ user_id: 'u1', save_history: true })
    await lenta
    expect(usePreferencesStore.getState().preferences?.save_history).toBe(false)
  })

  it('con las preferencias ya cargadas, un error del servidor no cambia nada', async () => {
    leer.mockResolvedValueOnce({ user_id: 'u1', save_history: true } as never)
    await usePreferencesStore.getState().loadPreferences()
    leer.mockRejectedValueOnce(CAIDO)
    await usePreferencesStore.getState().loadPreferences()
    expect(usePreferencesStore.getState().waitingForServer).toBe(false)
    expect(usePreferencesStore.getState().hasPreferences).toBe(true)
  })

  it('un tope agotado es no haber podido preguntar: con historial, a releer; sin él, a esperar', async () => {
    leer.mockRejectedValue({ code: 'ECONNABORTED', message: 'timeout of 20000ms exceeded' })
    await usePreferencesStore.getState().loadPreferences()
    expect(usePreferencesStore.getState().offlineReread).toBe(true)
    expect(usePreferencesStore.getState().waitingForServer).toBe(false)
    usePreferencesStore.getState().clear()
    almacen.match.mockResolvedValue(undefined)
    await usePreferencesStore.getState().loadPreferences()
    expect(usePreferencesStore.getState().offlineReread).toBe(false)
    expect(usePreferencesStore.getState().waitingForServer).toBe(true)
  })

  it('cuando llega la respuesta deja de esperar: con las preferencias, o con un 404', async () => {
    leer.mockRejectedValueOnce(CAIDO)
    await usePreferencesStore.getState().loadPreferences()
    leer.mockRejectedValueOnce({
      response: { status: 404, data: { detail: 'Preferencias no encontradas' } },
    })
    await usePreferencesStore.getState().loadPreferences()
    expect(usePreferencesStore.getState().waitingForServer).toBe(false)
    expect(usePreferencesStore.getState().hasPreferences).toBe(false)
    leer.mockRejectedValueOnce(CAIDO)
    await usePreferencesStore.getState().loadPreferences()
    leer.mockResolvedValueOnce({ user_id: 'u1', save_history: true } as never)
    await usePreferencesStore.getState().loadPreferences()
    expect(usePreferencesStore.getState().waitingForServer).toBe(false)
    expect(usePreferencesStore.getState().hasPreferences).toBe(true)
  })

  it('todavía cargando, o esperando al servidor, no guarda nada', async () => {
    await expect(
      usePreferencesStore.getState().updatePreferences({ save_history: true }),
    ).rejects.toThrow()
    leer.mockRejectedValue(CAIDO)
    await usePreferencesStore.getState().loadPreferences()
    await expect(
      usePreferencesStore.getState().updatePreferences({ save_history: true }),
    ).rejects.toThrow()
    expect(guardarPreferencias).not.toHaveBeenCalled()
  })
})
