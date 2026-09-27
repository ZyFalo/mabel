import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, screen } from '@testing-library/react'
import { renderEnRuta } from '../../test/render'
import apiClient from '../../api/client'
import { useChatStore } from '../../stores/chatStore'
import { usePreferencesStore, type PreferencesData } from '../../stores/preferencesStore'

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
      return Promise.resolve({ data: { greeting: saludo } })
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
      if (pedidos.saludo > 1) return Promise.resolve({ data: { greeting: null } })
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
      responder({ data: { greeting: SIN_GUARDAR } })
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
      if (pedidos.saludo > 1) return Promise.resolve({ data: { greeting: null } })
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
      responder({ data: { greeting: SIN_GUARDAR } })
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
