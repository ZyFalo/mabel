import { describe, it, expect, vi, afterEach } from 'vitest'
import { act, fireEvent, screen } from '@testing-library/react'
import { renderEnRuta } from '../../test/render'
import apiClient from '../../api/client'
import { useChatStore } from '../../stores/chatStore'
import { usePreferencesStore, type PreferencesData } from '../../stores/preferencesStore'
import { useToastStore } from '../../stores/toastStore'

/**
 * Finalizar y renombrar una conversación funcionan igual en el chat y en el modo
 * voz (MUE2-06, cambio `archivos-grandes`).
 *
 * Qué protege. `Chat.tsx` y `Voice.tsx` tenían copiados el diálogo de finalizar
 * (con su aviso según `save_history`), el fallo al finalizar y el renombrado, y el
 * modo voz, además, callaba a Mabel y soltaba el micrófono antes de terminar. Al
 * llevarlos al hook `useFinalizarYRenombrar`, lo que cada pantalla hace de más no
 * puede perderse: nada da error de tipos si el modo voz deja de callar, y la
 * pantalla de cierre llegaría con la voz todavía sonando. Estos casos se
 * escribieron sobre las dos copias y pasan igual sobre el hook.
 */

vi.mock('../../api/client', () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))

const navegar = vi.fn()

vi.mock('react-router-dom', async () => {
  const real = await vi.importActual<typeof import('react-router-dom')>('react-router-dom')
  return {
    ...real,
    useNavigate: () => navegar,
    useOutletContext: () => ({
      openCrisis: vi.fn(),
      openCrisisAuto: vi.fn(),
      openSettings: vi.fn(),
    }),
  }
})

const SESION = {
  id: 's1',
  started_at: '2026-11-03T17:58:00Z',
  ended_at: null,
  topic_hint: 'Lo de la semana',
  checkin_opt_in: false,
  checkin_completed_at: null,
  checkin_payload: null,
  avatar_used: false,
  meta: null,
}

const MENSAJES = [
  {
    id: '00000000-0000-4000-8000-000000000001',
    role: 'user',
    content: 'Hola, tuve un día largo',
    created_at: '2026-11-03T18:00:00Z',
  },
  {
    id: '00000000-0000-4000-8000-000000000002',
    role: 'assistant',
    content: 'Cuéntame cómo estuvo tu día',
    created_at: '2026-11-03T18:00:10Z',
  },
]

function preferencias(saveHistory: boolean): PreferencesData {
  return {
    user_id: 'u1',
    save_history: saveHistory,
    ui_language: 'es',
    tts_voice: null,
    accessibility: { voice_enabled: true, voice_mode_enabled: true, tts_enabled: false },
    checkin_enabled: false,
    preferred_chat_mode: 'chat',
  }
}

/** Un reconocedor que anota cuándo lo sueltan. */
const orden: string[] = []
class ReconocimientoFalso {
  lang = ''
  continuous = false
  interimResults = false
  maxAlternatives = 1
  onstart: (() => void) | null = null
  onend: (() => void) | null = null
  onresult: (() => void) | null = null
  onerror: (() => void) | null = null
  start() {
    this.onstart?.()
  }
  stop() {
    this.onend?.()
  }
  abort() {
    orden.push('soltar el micrófono')
    this.onend?.()
  }
}

const esperar = () =>
  act(async () => {
    await Promise.resolve()
  })

const endSession = vi.fn()
const renameSession = vi.fn()

function preparar(saveHistory: boolean) {
  vi.clearAllMocks()
  orden.length = 0
  localStorage.clear()
  ;(window as unknown as Record<string, unknown>).SpeechRecognition = ReconocimientoFalso
  window.HTMLElement.prototype.scrollTo = vi.fn() as never
  usePreferencesStore.setState({
    preferences: preferencias(saveHistory),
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
    isLoadingMessages: false,
    riskDetected: false,
    saludosPendientes: {},
    endSession: endSession.mockResolvedValue(undefined),
    renameSession: renameSession.mockResolvedValue(undefined),
  })
  vi.mocked(apiClient.get).mockImplementation(((url: string) => {
    if (url === '/sessions/s1') return Promise.resolve({ data: SESION })
    if (url === '/sessions/s1/messages') return Promise.resolve({ data: MENSAJES })
    if (url === '/sessions/s1/rating') return Promise.resolve({ data: null })
    if (url.startsWith('/llm/health')) return Promise.resolve({ data: { status: 'warm' } })
    if (url.includes('/reports/check'))
      return Promise.resolve({ data: { already_reported: false } })
    return Promise.resolve({ data: null })
  }) as never)
}

const PANTALLAS = [
  { nombre: 'el chat', ruta: '/session/s1/chat', patron: '/session/:id/chat', modulo: 'chat' },
  { nombre: 'el modo voz', ruta: '/session/s1/voice', patron: '/session/:id/voice', modulo: 'voz' },
] as const

async function abrir(modulo: 'chat' | 'voz') {
  const { default: Pantalla } =
    modulo === 'chat' ? await import('../Chat') : await import('../Voice')
  const pantalla = PANTALLAS.find((p) => p.modulo === modulo)!
  renderEnRuta(<Pantalla />, { ruta: pantalla.ruta, patron: pantalla.patron })
  await esperar()
  await esperar()
}

function pedirFinalizar() {
  fireEvent.click(screen.getByRole('button', { name: 'Más opciones' }))
  fireEvent.click(screen.getByRole('menuitem', { name: /finalizar conversación/i }))
}

describe.each(PANTALLAS)('Finalizar y renombrar · $nombre', ({ modulo }) => {
  afterEach(() => {
    delete (window as unknown as Record<string, unknown>).SpeechRecognition
  })

  it('el aviso de finalizar dice si la conversación se guardará', async () => {
    preparar(false)
    await abrir(modulo)
    pedirFinalizar()
    expect(
      await screen.findByText(
        'Tienes el historial apagado, así que esta conversación no se guardará.',
      ),
    ).toBeInTheDocument()

    // Con el historial encendido, otro texto.
    act(() => {
      usePreferencesStore.setState({ preferences: preferencias(true) })
    })
    expect(screen.getByText('Podrás ver esta conversación en tu historial.')).toBeInTheDocument()
  })

  it('finalizar termina la conversación y lleva a su cierre', async () => {
    preparar(true)
    await abrir(modulo)
    pedirFinalizar()
    fireEvent.click(await screen.findByRole('button', { name: 'Finalizar' }))
    await esperar()

    expect(endSession).toHaveBeenCalledWith('s1')
    expect(navegar).toHaveBeenCalledWith('/session/s1/end')
  })

  it('si finalizar falla, avisa y no navega', async () => {
    preparar(true)
    endSession.mockRejectedValueOnce(new Error('sin red'))
    await abrir(modulo)
    pedirFinalizar()
    fireEvent.click(await screen.findByRole('button', { name: 'Finalizar' }))
    await esperar()

    expect(useToastStore.getState().toasts.map((t) => t.message)).toContain(
      'No pudimos finalizar la conversación. Inténtalo de nuevo.',
    )
    expect(navegar).not.toHaveBeenCalledWith('/session/s1/end')
    expect(screen.getByText('¿Finalizar la conversación?')).toBeInTheDocument()
  })

  it('renombrar guarda el nombre y avisa si falla', async () => {
    preparar(true)
    await abrir(modulo)

    fireEvent.click(screen.getByRole('button', { name: 'Más opciones' }))
    fireEvent.click(screen.getByRole('menuitem', { name: /cambiar el nombre/i }))
    fireEvent.change(screen.getByRole('textbox', { name: /nombre de la conversación/i }), {
      target: { value: 'Nombre nuevo' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar el nombre' }))
    await esperar()
    expect(renameSession).toHaveBeenCalledWith('s1', 'Nombre nuevo')

    renameSession.mockRejectedValueOnce(new Error('sin red'))
    fireEvent.click(screen.getByRole('button', { name: 'Más opciones' }))
    fireEvent.click(screen.getByRole('menuitem', { name: /cambiar el nombre/i }))
    fireEvent.change(screen.getByRole('textbox', { name: /nombre de la conversación/i }), {
      target: { value: 'Otro nombre' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar el nombre' }))
    await esperar()
    expect(useToastStore.getState().toasts.map((t) => t.message)).toContain(
      'No pudimos cambiar el nombre. Inténtalo de nuevo.',
    )
  })
})

describe.each(PANTALLAS)('Renombrar sin conversación · $nombre', ({ modulo }) => {
  afterEach(() => {
    delete (window as unknown as Record<string, unknown>).SpeechRecognition
  })

  it('sin una conversación abierta no se ofrece renombrar', async () => {
    preparar(true)
    const { default: Pantalla } =
      modulo === 'chat' ? await import('../Chat') : await import('../Voice')
    // Sin `patron`, `useParams()` no trae `id`: es la pantalla sin conversación.
    renderEnRuta(<Pantalla />, { ruta: '/sin-conversacion' })
    await esperar()

    fireEvent.click(screen.getByRole('button', { name: 'Más opciones' }))
    expect(screen.queryByRole('menuitem', { name: /cambiar el nombre/i })).not.toBeInTheDocument()
  })
})

describe('Finalizar · solo el modo voz', () => {
  afterEach(() => {
    delete (window as unknown as Record<string, unknown>).SpeechRecognition
  })

  it('calla a Mabel y suelta el micrófono antes de finalizar', async () => {
    preparar(true)
    await abrir('voz')
    // El micrófono abierto: sin él no hay nada que soltar.
    fireEvent.click(screen.getByRole('button', { name: 'Hablar' }))
    pedirFinalizar()
    const confirmar = await screen.findByRole('button', { name: 'Finalizar' })

    vi.mocked(window.speechSynthesis.cancel).mockImplementation(() => {
      orden.push('callar a Mabel')
    })
    endSession.mockImplementation(async () => {
      orden.push('terminar la conversación')
    })
    fireEvent.click(confirmar)
    await esperar()

    expect(orden).toContain('callar a Mabel')
    expect(orden).toContain('soltar el micrófono')
    expect(orden.indexOf('callar a Mabel')).toBeLessThan(orden.indexOf('terminar la conversación'))
    expect(orden.indexOf('soltar el micrófono')).toBeLessThan(
      orden.indexOf('terminar la conversación'),
    )
  })
})
