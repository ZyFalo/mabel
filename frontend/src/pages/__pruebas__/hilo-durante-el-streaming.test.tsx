import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, screen } from '@testing-library/react'
import { renderEnRuta } from '../../test/render'
import apiClient from '../../api/client'
import { useChatStore } from '../../stores/chatStore'
import { usePreferencesStore, type PreferencesData } from '../../stores/preferencesStore'

/**
 * Mientras llega la respuesta, el hilo no vuelve a analizar lo ya escrito (E-5,
 * cambio `rendimiento`).
 *
 * Qué protege. Cada token escribe `streamingText`, y `Chat` pinta de nuevo el
 * hilo entero. Antes, cada mensaje terminado de Mabel volvía a pasar por el
 * tokenizador de `Markdown` en cada token: con 20 mensajes, 21 análisis por
 * token en lugar de 1. Ahora `Markdown` se memoriza por su texto.
 *
 * Lo que se cuenta son análisis, no tiempo: el primer paso del tokenizador
 * parte el texto en párrafos con `split(/\n{2,}/)`, y esa llamada se anota con
 * el texto sobre el que se hizo. El caso de la burbuja en curso es también el
 * control del instrumento: tiene que anotar exactamente un análisis por token,
 * o la cuenta de los mensajes terminados no estaría midiendo nada.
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

const MENSAJES_DE_MABEL = 20
const TOKENS = 50

const SESION = {
  id: 's1',
  started_at: '2026-11-02T17:58:00Z',
  ended_at: null,
  topic_hint: 'Lo de la semana',
  checkin_opt_in: true,
  checkin_completed_at: '2026-11-02T17:59:00Z',
  checkin_payload: { mood: 5 },
  avatar_used: false,
  meta: null,
}

const PREFERENCIAS: PreferencesData = {
  user_id: 'u1',
  save_history: true,
  ui_language: 'es',
  tts_voice: null,
  accessibility: { voice_enabled: true, voice_mode_enabled: true, tts_enabled: false },
  checkin_enabled: true,
  preferred_chat_mode: 'chat',
}

const idDe = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

/** Veinte turnos: la persona escribe y Mabel contesta, cada respuesta con su marca. */
function hilo() {
  const mensajes = []
  for (let i = 1; i <= MENSAJES_DE_MABEL; i += 1) {
    mensajes.push({
      id: idDe(2 * i - 1),
      role: 'user',
      content: `Te cuento algo del día ${i}`,
      created_at: '2026-11-02T18:00:00Z',
    })
    mensajes.push({
      id: idDe(2 * i),
      role: 'assistant',
      content: `Respuesta terminada ${i}: **gracias** por contármelo.\n\nSigo aquí.`,
      created_at: '2026-11-02T18:00:10Z',
    })
  }
  return mensajes
}

function servidor() {
  vi.mocked(apiClient.get).mockImplementation(((url: string) => {
    if (url === '/sessions/s1') return Promise.resolve({ data: SESION })
    if (url === '/sessions/s1/messages') return Promise.resolve({ data: hilo() })
    if (url.startsWith('/llm/health')) return Promise.resolve({ data: { status: 'warm' } })
    if (url.includes('/reports/check'))
      return Promise.resolve({ data: { already_reported: false } })
    return Promise.resolve({ data: null })
  }) as never)
}

/** Los textos sobre los que el tokenizador de `Markdown` partió párrafos. */
let analizados: string[] = []
const partir = String.prototype.split as (this: string, s: string | RegExp, l?: number) => string[]

function contar(marca: string): number {
  return analizados.filter((texto) => texto.includes(marca)).length
}

async function abrirElHilo() {
  servidor()
  const { default: Chat } = await import('../Chat')
  renderEnRuta(<Chat />, { ruta: '/session/s1/chat', patron: '/session/:id/chat' })
  // Con el hilo ya pintado, el chat está en reposo.
  await screen.findByText(/Respuesta terminada 20/)
  await act(async () => {
    await Promise.resolve()
  })
}

/** Los tokens de una respuesta: «p1 p2 p3…», cada uno su propio commit. */
function palabras(hasta: number): string {
  return Array.from({ length: hasta }, (_, i) => `p${i + 1}`).join(' ')
}

const burbujaEnCurso = () =>
  document.querySelector('li[aria-hidden="true"] .chat-bubble--assistant') as HTMLElement | null

describe('El hilo mientras llega la respuesta', () => {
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
    analizados = []
    vi.spyOn(String.prototype, 'split').mockImplementation(function (
      this: string,
      separador: string | RegExp,
      limite?: number,
    ) {
      if (separador instanceof RegExp && separador.source === '\\n{2,}') {
        analizados.push(String(this))
      }
      return partir.call(this, separador, limite)
    } as never)
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('los mensajes terminados no se vuelven a analizar mientras llega la respuesta', async () => {
    await abrirElHilo()
    analizados = []

    act(() => useChatStore.setState({ isStreaming: true }))
    for (let i = 1; i <= TOKENS; i += 1) {
      act(() => useChatStore.setState({ streamingText: `Va ${palabras(i)}` }))
    }

    // El instrumento mide: la burbuja en curso se analiza una vez por token.
    expect(contar('Va p1'), 'el instrumento no cuenta los análisis de la burbuja en curso').toBe(
      TOKENS,
    )
    // Y los veinte mensajes terminados, ninguna.
    expect(
      contar('Respuesta terminada'),
      `los mensajes terminados se analizaron de nuevo durante ${TOKENS} tokens`,
    ).toBe(0)
  })

  it('la burbuja en curso muestra cada token', async () => {
    await abrirElHilo()

    act(() => useChatStore.setState({ isStreaming: true }))
    for (let i = 1; i <= TOKENS; i += 1) {
      act(() => useChatStore.setState({ streamingText: `Va ${palabras(i)}` }))
      const burbuja = burbujaEnCurso()
      expect(burbuja, `no hay burbuja en curso tras el token ${i}`).not.toBeNull()
      expect(
        burbuja?.textContent,
        `la burbuja no mostró el token ${i}: se quedó con lo anterior`,
      ).toContain(`Va ${palabras(i)}`)
    }
  })

  it('al terminar, la respuesta queda en el hilo y se analiza una vez', async () => {
    await abrirElHilo()
    act(() => useChatStore.setState({ isStreaming: true, streamingText: 'Casi lista' }))
    analizados = []

    const mensajes = useChatStore.getState().messages
    act(() =>
      useChatStore.setState({
        isStreaming: false,
        streamingText: '',
        messages: [
          ...mensajes,
          {
            id: idDe(99),
            role: 'assistant',
            content: 'Esta es la respuesta definitiva.',
            created_at: '2026-11-02T18:05:00Z',
          },
        ],
      }),
    )

    expect(screen.getByText('Esta es la respuesta definitiva.')).toBeInTheDocument()
    expect(burbujaEnCurso(), 'la burbuja en curso siguió en pantalla').toBeNull()
    expect(contar('respuesta definitiva')).toBe(1)
  })
})
