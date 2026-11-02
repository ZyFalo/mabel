import { describe, it, expect, vi, beforeEach } from 'vitest'
import { screen } from '@testing-library/react'
import { renderEnRuta } from '../../test/render'
import apiClient from '../../api/client'
import { useAuthStore, type User } from '../../stores/authStore'
import { useChatStore } from '../../stores/chatStore'
import { usePreferencesStore, type PreferencesData } from '../../stores/preferencesStore'
import { guardarBorrador, leerBorrador } from '../../utils/sesionEnElDispositivo'

/**
 * El borrador que se guarda al caducar la sesión vuelve solo a su cuenta
 * (`openspec/changes/archive/2026-11-02-sesion-y-cabeceras`, D7).
 *
 * Qué protege. Cuando una petición recibe un 401, lo que la persona estaba
 * escribiendo se guarda en `mabel_draft` para devolvérselo al volver a entrar.
 * Se guardaba sin cuenta y el chat lo restauraba sin mirarla: en un navegador
 * compartido, lo que Ana dejó a medias aparecía en el cuadro de texto de
 * quien entrara después. Ahora se guarda con el id de su cuenta, `login()` lo
 * borra si es de otra, y el chat solo lo restaura a la suya.
 *
 * Salir NO lo borra, y es a propósito: el aviso de «sesión caducada» pasa por
 * `logout()` antes de que la misma persona vuelva a entrar.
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

const ANA: User = {
  id: 'u-ana',
  email: 'ana@academia.umb.edu.co',
  display_name: 'Ana',
  role: 'student',
}
const BETO: User = {
  id: 'u-beto',
  email: 'beto@academia.umb.edu.co',
  display_name: 'Beto',
  role: 'student',
}

const BORRADOR = 'Hoy no me sentí bien en el parcial y'

const SESION = {
  id: 's1',
  started_at: '2026-10-17T17:58:00Z',
  ended_at: null,
  topic_hint: null,
  checkin_opt_in: true,
  checkin_completed_at: '2026-10-17T17:59:00Z',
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

/** El servidor de la conversación `s1`: con mensajes, para que no pida saludo. */
function servidor() {
  vi.mocked(apiClient.get).mockImplementation(((url: string) => {
    if (url === '/sessions/s1') return Promise.resolve({ data: SESION })
    if (url === '/sessions/s1/messages')
      return Promise.resolve({
        data: [
          {
            id: 'm1',
            role: 'assistant',
            content: 'Hola, ¿cómo vas?',
            created_at: '2026-10-17T18:00:00Z',
          },
        ],
      })
    if (url.startsWith('/llm/health')) return Promise.resolve({ data: { status: 'warm' } })
    return Promise.resolve({ data: null })
  }) as never)
  vi.mocked(apiClient.post).mockResolvedValue({ data: null } as never)
}

// La espera es larga: con la suite en paralelo y la máquina cargada, el segundo por
// defecto de Testing Library se queda corto.
const cuadro = () =>
  screen.findByPlaceholderText(
    /Cuéntame qué necesitas/,
    {},
    { timeout: 15_000 },
  ) as Promise<HTMLTextAreaElement>

describe('el borrador del chat tras una sesión caducada', () => {
  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    useAuthStore.setState({ token: null, user: null, isAuthenticated: false })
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
    servidor()
  })

  async function abrirElChat() {
    const { default: Chat } = await import('../Chat')
    renderEnRuta(<Chat />, { ruta: '/session/s1/chat', patron: '/session/:id/chat' })
    return cuadro()
  }

  it('el borrador vuelve a su cuenta', async () => {
    // Ana: la sesión caducó, volvió a entrar y abre el chat.
    useAuthStore.getState().login('token-ana', ANA)
    guardarBorrador(BORRADOR, ANA.id)

    const campo = await abrirElChat()

    await vi.waitFor(
      () => expect(campo.value, 'el borrador de la cuenta no volvió al cuadro').toBe(BORRADOR),
      { timeout: 15_000 },
    )
    expect(leerBorrador(ANA.id), 'el borrador se quedó guardado tras devolverlo').toBeNull()
  })

  it('el borrador de otra cuenta no se restaura', async () => {
    // Ana dejó su borrador y no volvió; Beto inicia sesión en el mismo navegador.
    guardarBorrador(BORRADOR, ANA.id)
    useAuthStore.getState().login('token-beto', BETO)

    const campo = await abrirElChat()

    expect(campo.value, 'el borrador de Ana apareció en el chat de Beto').toBe('')
    expect(
      localStorage.getItem('mabel_draft'),
      'el borrador de Ana sigue en el navegador de Beto',
    ).toBeNull()
  })

  it('aunque el borrador siguiera guardado, el chat no se lo da a otra cuenta', async () => {
    // La segunda defensa: sin pasar por `login()` (otra pestaña, un token
    // sembrado), el chat tampoco lo restaura. Y no lo borra: es de Ana.
    guardarBorrador(BORRADOR, ANA.id)
    useAuthStore.setState({ token: 'token-beto', user: BETO, isAuthenticated: true })

    const campo = await abrirElChat()

    expect(campo.value).toBe('')
    expect(leerBorrador(ANA.id)).toBe(BORRADOR)
  })

  it('un borrador sin dueña, de una versión anterior, no se restaura a nadie', async () => {
    localStorage.setItem('mabel_draft', 'texto suelto de antes del cambio')
    useAuthStore.getState().login('token-ana', ANA)

    const campo = await abrirElChat()

    expect(campo.value).toBe('')
    expect(localStorage.getItem('mabel_draft')).toBeNull()
  })

  it('salir no borra el borrador de la cuenta que sale', () => {
    // El aviso de sesión caducada pasa por `logout()` antes de volver a entrar.
    useAuthStore.getState().login('token-ana', ANA)
    guardarBorrador(BORRADOR, ANA.id)

    useAuthStore.getState().logout()

    expect(leerBorrador(ANA.id)).toBe(BORRADOR)
  })
})
