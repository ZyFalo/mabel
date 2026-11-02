import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, screen } from '@testing-library/react'
import { renderEnRuta } from '../../test/render'
import apiClient from '../../api/client'
import { useChatStore } from '../../stores/chatStore'
import { usePreferencesStore, type PreferencesData } from '../../stores/preferencesStore'
import { useToastStore } from '../../stores/toastStore'

/**
 * Sin historial, Mabel saluda una sola vez por conversación (ARQ2-01).
 *
 * Con `save_history` apagado el servidor no guarda el saludo: lo devuelve con
 * `id: null` y ya está. El cliente lo pedía y, al llegar, recargaba el hilo
 * del servidor, que para la mitad de los estudiantes está vacío por diseño.
 * El saludo se generaba —una llamada a la GPU, que puede despertar Modal y
 * gasta cupo de R-4— y se tiraba sin que nadie lo viera, en cada entrada.
 *
 * Ahora el cliente lo añade al hilo en memoria y no lo vuelve a pedir
 * mientras ese hilo siga ahí. Flujo aprobado por el PO el 2026-09-26.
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

const SALUDO_TEXTO = 'Hola, qué bueno verte. Veo que hoy llegas con el ánimo a medias.'

/**
 * La respuesta de `POST /sessions/{id}/greeting` como la da el servidor desde el
 * cambio `saludo-con-latido`: un stream de eventos, con un latido delante y un
 * solo evento con el saludo. axios la entrega entera, como texto.
 */
const comoFlujo = (saludo: unknown) => ({
  data: `: keepalive\n\ndata: ${JSON.stringify({ greeting: saludo })}\n\n`,
})

const SESION = {
  id: 's1',
  started_at: '2026-09-26T17:58:00Z',
  ended_at: null,
  topic_hint: null,
  checkin_opt_in: true,
  checkin_completed_at: '2026-09-26T17:59:00Z',
  checkin_payload: { mood: 5 },
  avatar_used: false,
  meta: null,
}

const PREFERENCIAS: PreferencesData = {
  user_id: 'u1',
  save_history: false,
  ui_language: 'es',
  tts_voice: null,
  accessibility: { voice_enabled: true, voice_mode_enabled: true, tts_enabled: false },
  checkin_enabled: true,
  preferred_chat_mode: 'chat',
}

/** El servidor de la conversación `s1`, que no guarda nada. Cuenta los saludos pedidos. */
function servidor(saludo: unknown) {
  const pedidos = { saludo: 0 }
  vi.mocked(apiClient.get).mockImplementation(((url: string) => {
    if (url === '/sessions/s1') return Promise.resolve({ data: SESION })
    if (url === '/sessions/s1/messages') return Promise.resolve({ data: [] })
    if (url.startsWith('/llm/health')) return Promise.resolve({ data: { status: 'warm' } })
    return Promise.resolve({ data: null })
  }) as never)
  vi.mocked(apiClient.post).mockImplementation(((url: string) => {
    if (url.startsWith('/sessions/s1/greeting')) {
      pedidos.saludo += 1
      return Promise.resolve(comoFlujo(saludo))
    }
    return Promise.resolve({ data: null })
  }) as never)
  return pedidos
}

const SIN_GUARDAR = {
  id: null,
  role: 'assistant',
  content: SALUDO_TEXTO,
  created_at: '2026-09-26T18:00:00Z',
}

const esperar = () =>
  act(async () => {
    await Promise.resolve()
  })

/**
 * ¿Llega a pintarse el saludo? Devuelve sí o no en vez de lanzar: así la
 * prueba falla con su propio mensaje, que dice qué se rompió, y no con el
 * genérico de Testing Library.
 */
const apareceElSaludo = () =>
  screen.findByText(SALUDO_TEXTO).then(
    () => true,
    () => false,
  )

function almacenadoEnElNavegador(): string[] {
  const valores: string[] = []
  for (const almacen of [localStorage, sessionStorage]) {
    for (let i = 0; i < almacen.length; i++) {
      valores.push(almacen.getItem(almacen.key(i) ?? '') ?? '')
    }
  }
  return valores
}

describe('saludo sin historial', () => {
  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    useChatStore.setState({
      messages: [],
      messagesSessionId: null,
      currentSession: null,
      sessions: [],
      isStreaming: false,
      streamingText: '',
      riskDetected: false,
      saludosPendientes: {},
    })
    usePreferencesStore.setState({
      preferences: PREFERENCIAS,
      loading: false,
      hasPreferences: true,
    })
  })

  it('muestra el saludo cuando no se guardó', async () => {
    servidor(SIN_GUARDAR)
    const { default: Chat } = await import('../Chat')

    renderEnRuta(<Chat />, { ruta: '/session/s1/chat', patron: '/session/:id/chat' })

    expect(await apareceElSaludo(), 'el saludo llegó sin id y se perdió al recargar el hilo').toBe(
      true,
    )
    expect(
      almacenadoEnElNavegador().some((v) => v.includes(SALUDO_TEXTO)),
      'el saludo se guardó en el navegador de quien pidió no guardar',
    ).toBe(false)
  })

  it('no vuelve a pedir el saludo al volver a entrar', async () => {
    const pedidos = servidor(SIN_GUARDAR)
    const { default: Chat } = await import('../Chat')

    const primera = renderEnRuta(<Chat />, {
      ruta: '/session/s1/chat',
      patron: '/session/:id/chat',
    })
    expect(await apareceElSaludo(), 'la primera entrada no llegó a mostrar el saludo').toBe(true)
    primera.unmount()

    // Sale a otra pantalla y vuelve a la misma conversación, sin recargar:
    // el almacén sigue en memoria.
    renderEnRuta(<Chat />, { ruta: '/session/s1/chat', patron: '/session/:id/chat' })
    await esperar()
    await esperar()

    expect(screen.getByText(SALUDO_TEXTO)).toBeInTheDocument()
    expect(pedidos.saludo, 'se volvió a pedir un saludo que el hilo ya tenía').toBe(1)
  })

  it('en modo voz también se muestra', async () => {
    servidor(SIN_GUARDAR)
    const { default: Voice } = await import('../Voice')

    renderEnRuta(<Voice />, { ruta: '/session/s1/voice', patron: '/session/:id/voice' })

    expect(
      await apareceElSaludo(),
      'en el modo voz el saludo sin guardar se perdió al recargar el hilo',
    ).toBe(true)
  })

  it('en modo voz, si se sale con el saludo en vuelo, está en el hilo al volver', async () => {
    // El servidor da el saludo por dado al responder. Si Voz lo tiraba por
    // haberse desmontado, esa conversación se quedaba sin saludo para
    // siempre: al volver, el servidor responde que ya saludó (validación, C2).
    const pedidos = servidor(SIN_GUARDAR)
    let responder: (valor: unknown) => void = () => undefined
    vi.mocked(apiClient.post).mockImplementation(((url: string) => {
      if (!url.startsWith('/sessions/s1/greeting')) return Promise.resolve({ data: null })
      pedidos.saludo += 1
      if (pedidos.saludo > 1) return Promise.resolve(comoFlujo(null))
      return new Promise((resolver) => {
        responder = resolver
      })
    }) as never)
    const { default: Voice } = await import('../Voice')

    const primera = renderEnRuta(<Voice />, {
      ruta: '/session/s1/voice',
      patron: '/session/:id/voice',
    })
    await vi.waitFor(() => expect(pedidos.saludo).toBe(1))
    primera.unmount() // sale a Inicio mientras Mabel piensa el saludo
    await act(async () => {
      responder(comoFlujo(SIN_GUARDAR))
      await Promise.resolve()
    })

    renderEnRuta(<Voice />, { ruta: '/session/s1/voice', patron: '/session/:id/voice' })

    expect(
      await apareceElSaludo(),
      'el saludo que llegó con Voz desmontada se tiró: el servidor ya no lo vuelve a dar',
    ).toBe(true)
  })

  it('si se abre otra conversación mientras llega el saludo, está en el hilo al volver', async () => {
    // El servidor lo dio por dado al entregarlo: tirarlo porque ya se miraba
    // otra conversación dejaba esta sin saludo para siempre (segunda
    // validación, C3).
    const pedidos = servidor(SIN_GUARDAR)
    let responder: (valor: unknown) => void = () => undefined
    vi.mocked(apiClient.post).mockImplementation(((url: string) => {
      if (!url.startsWith('/sessions/s1/greeting')) return Promise.resolve({ data: null })
      pedidos.saludo += 1
      if (pedidos.saludo > 1) return Promise.resolve(comoFlujo(null))
      return new Promise((resolver) => {
        responder = resolver
      })
    }) as never)
    const { default: Chat } = await import('../Chat')

    const primera = renderEnRuta(<Chat />, {
      ruta: '/session/s1/chat',
      patron: '/session/:id/chat',
    })
    await vi.waitFor(() => expect(pedidos.saludo).toBe(1))
    primera.unmount()
    // Abre otra conversación desde la barra lateral: pasa a ser la que se mira.
    useChatStore.setState({
      currentSession: { ...SESION, id: 's2' } as never,
      messagesSessionId: 's2',
      messages: [],
    })
    await act(async () => {
      responder(comoFlujo(SIN_GUARDAR))
      await Promise.resolve()
    })

    renderEnRuta(<Chat />, { ruta: '/session/s1/chat', patron: '/session/:id/chat' })

    expect(
      await apareceElSaludo(),
      'el saludo que llegó con otra conversación abierta se perdió',
    ).toBe(true)
    expect(pedidos.saludo, 'se volvió a pedir un saludo que ya había llegado').toBe(1)
  })

  it('un saludo guardado se lee del hilo del servidor, sin duplicarse', async () => {
    // El otro camino, que no cambia: con historial el saludo tiene id, está
    // en el servidor y se lee de allí.
    const guardado = { ...SIN_GUARDAR, id: 'm-saludo' }
    const pedidos = servidor(guardado)
    vi.mocked(apiClient.get).mockImplementation(((url: string) => {
      if (url === '/sessions/s1') return Promise.resolve({ data: SESION })
      if (url === '/sessions/s1/messages') {
        return Promise.resolve({ data: pedidos.saludo > 0 ? [guardado] : [] })
      }
      return Promise.resolve({ data: null })
    }) as never)
    const { default: Chat } = await import('../Chat')

    renderEnRuta(<Chat />, { ruta: '/session/s1/chat', patron: '/session/:id/chat' })

    expect(await screen.findAllByText(SALUDO_TEXTO)).toHaveLength(1)
    expect(useChatStore.getState().messages.map((m) => m.id)).toEqual(['m-saludo'])
  })
})

/**
 * El stream del saludo se corta sin el saludo (cambio `saludo-con-latido`).
 *
 * Con latido, el proxy ya no corta un saludo en frío, pero la conexión se puede
 * caer igual tras unos latidos. Lo que llega entonces no es «no hay saludo»: la
 * espera tiene que terminar con el aviso de siempre, como con un 524.
 */
describe('el stream del saludo se corta', () => {
  beforeEach(() => {
    localStorage.clear()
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
    })
    usePreferencesStore.setState({
      preferences: PREFERENCIAS,
      loading: false,
      hasPreferences: true,
    })
    servidor(SIN_GUARDAR)
    vi.mocked(apiClient.post).mockImplementation(((url: string) => {
      if (url.startsWith('/sessions/s1/greeting')) {
        return Promise.resolve({ data: ': keepalive\n\n: keepalive\n\n' })
      }
      return Promise.resolve({ data: null })
    }) as never)
  })

  const avisos = () => useToastStore.getState().toasts.map((t) => t.message)

  it('si el stream del saludo se corta, la espera termina con el aviso', async () => {
    const { default: Chat } = await import('../Chat')

    renderEnRuta(<Chat />, { ruta: '/session/s1/chat', patron: '/session/:id/chat' })

    await vi.waitFor(() =>
      expect(avisos(), 'el stream cortado no avisó').toContain(
        'Mabel no pudo iniciar el saludo. Escríbele un mensaje para comenzar.',
      ),
    )
    expect(screen.queryByText(SALUDO_TEXTO)).toBeNull()
    await vi.waitFor(() =>
      expect(
        screen.getByRole('textbox', { name: /mensaje/i }),
        'la caja de texto sigue esperando un saludo que no va a llegar',
      ).toBeEnabled(),
    )
  })

  it('en modo voz, si el stream del saludo se corta, avisa y deja hablar', async () => {
    const { default: Voice } = await import('../Voice')

    renderEnRuta(<Voice />, { ruta: '/session/s1/voice', patron: '/session/:id/voice' })

    await vi.waitFor(() =>
      expect(avisos(), 'el stream cortado no avisó en Voz').toContain(
        'Mabel no pudo iniciar el saludo. Toca «Hablar» para comenzar.',
      ),
    )
    expect(screen.queryByText(SALUDO_TEXTO)).toBeNull()
    await vi.waitFor(() =>
      expect(
        screen.getByRole('button', { name: /^hablar$/i }),
        'el micrófono sigue esperando un saludo que no va a llegar',
      ).toBeEnabled(),
    )
  })
})

/**
 * El proveedor falla al saludar (tercera revisión de código, 2026-10-18).
 *
 * El servidor respondía `{"greeting": null}`, «ya se dio», y la espera terminaba
 * sin saludo y sin aviso. Ahora el evento es `{"error": …}`: con `null`, cada
 * pantalla da su aviso de siempre; con el motor activo sin configurar, el
 * servidor manda el del chat, porque «escríbele un mensaje» sería falso.
 */
describe('el proveedor falla al saludar', () => {
  const CONFIGURACION =
    'Configuración del modelo no válida. Avisa al administrador. Si necesitas ayuda ahora mismo, pulsa el botón SOS.'

  beforeEach(() => {
    localStorage.clear()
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
    })
    usePreferencesStore.setState({
      preferences: PREFERENCIAS,
      loading: false,
      hasPreferences: true,
    })
    servidor(SIN_GUARDAR)
  })

  /** El stream del saludo con un latido y el evento de fallo. */
  function fallaConAviso(aviso: string | null) {
    vi.mocked(apiClient.post).mockImplementation(((url: string) => {
      if (url.startsWith('/sessions/s1/greeting')) {
        return Promise.resolve({
          data: `: keepalive\n\ndata: ${JSON.stringify({ error: aviso })}\n\n`,
        })
      }
      return Promise.resolve({ data: null })
    }) as never)
  }

  const avisos = () => useToastStore.getState().toasts.map((t) => t.message)

  it('en el chat termina la espera con el aviso de siempre', async () => {
    fallaConAviso(null)
    const { default: Chat } = await import('../Chat')

    renderEnRuta(<Chat />, { ruta: '/session/s1/chat', patron: '/session/:id/chat' })

    await vi.waitFor(() =>
      expect(avisos(), 'un saludo que falló en el proveedor no avisó').toContain(
        'Mabel no pudo iniciar el saludo. Escríbele un mensaje para comenzar.',
      ),
    )
    await vi.waitFor(() => expect(screen.getByRole('textbox', { name: /mensaje/i })).toBeEnabled())
  })

  it('en el chat, con el motor sin configurar, dice lo mismo que el chat', async () => {
    fallaConAviso(CONFIGURACION)
    const { default: Chat } = await import('../Chat')

    renderEnRuta(<Chat />, { ruta: '/session/s1/chat', patron: '/session/:id/chat' })

    await vi.waitFor(() =>
      expect(avisos(), 'el aviso del servidor no llegó a la pantalla').toEqual([CONFIGURACION]),
    )
    await vi.waitFor(() => expect(screen.getByRole('textbox', { name: /mensaje/i })).toBeEnabled())
  })

  it('en modo voz termina la espera con el aviso de siempre y deja hablar', async () => {
    fallaConAviso(null)
    const { default: Voice } = await import('../Voice')

    renderEnRuta(<Voice />, { ruta: '/session/s1/voice', patron: '/session/:id/voice' })

    await vi.waitFor(() =>
      expect(avisos(), 'un saludo que falló en el proveedor no avisó en Voz').toContain(
        'Mabel no pudo iniciar el saludo. Toca «Hablar» para comenzar.',
      ),
    )
    await vi.waitFor(() =>
      expect(
        screen.getByRole('button', { name: /^hablar$/i }),
        'el micrófono sigue esperando un saludo que no va a llegar',
      ).toBeEnabled(),
    )
  })

  it('en modo voz, con el motor sin configurar, dice lo mismo que el chat', async () => {
    fallaConAviso(CONFIGURACION)
    const { default: Voice } = await import('../Voice')

    renderEnRuta(<Voice />, { ruta: '/session/s1/voice', patron: '/session/:id/voice' })

    await vi.waitFor(() =>
      expect(avisos(), 'el aviso del servidor no llegó a Voz').toEqual([CONFIGURACION]),
    )
  })
})
