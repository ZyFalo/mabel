import { StrictMode } from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import apiClient from '../../api/client'
import { useChatStore } from '../../stores/chatStore'
import { useToastStore } from '../../stores/toastStore'
import { usePreferencesStore, type PreferencesData } from '../../stores/preferencesStore'
import {
  AVISO_CONVERSACION_NO_ENCONTRADA,
  AVISO_CONVERSACION_SIN_CONEXION,
  avisoDeConversacionInaccesible,
} from '../guardianDeConversacion'

/**
 * Un enlace a una conversación que no se puede abrir avisa y lleva a Inicio
 * (DEF-14, cambio `pulido-del-estudiante`).
 *
 * Con un id inexistente (404), ajeno (403) o mal formado (422), el chat volvía
 * a Inicio sin decir nada, y el modo voz y el cierre se quedaban en su
 * pantalla con otra persona, o nadie, detrás: el cierre decía «Gracias por
 * conversar conmigo» ante un id ajeno. El detalle mandaba a `/403` («Acceso
 * denegado») con cualquier fallo. Ahora los cuatro usan el mismo guardián.
 */

vi.mock('../../api/client', () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))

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

const PREFERENCIAS: PreferencesData = {
  user_id: 'u1',
  save_history: true,
  ui_language: 'es',
  tts_voice: null,
  accessibility: { voice_enabled: true, voice_mode_enabled: true, tts_enabled: false },
  checkin_enabled: false,
  preferred_chat_mode: 'chat',
}

const error = (status?: number, detail: unknown = 'x') =>
  Object.assign(new Error('fallo'), status ? { response: { status, data: { detail } } } : {})

describe('qué se dice cuando una conversación no se puede abrir', () => {
  it.each([404, 403, 422])('con %i: «No encontramos esa conversación»', (estado) => {
    expect(avisoDeConversacionInaccesible(error(estado))).toBe(AVISO_CONVERSACION_NO_ENCONTRADA)
  })

  it('sin respuesta del servidor: que no se pudo abrir, y que revise la conexión', () => {
    expect(avisoDeConversacionInaccesible(error())).toBe(AVISO_CONVERSACION_SIN_CONEXION)
  })

  it('con un 401 no dice nada: «Sesión expirada» ya lo dice', () => {
    expect(avisoDeConversacionInaccesible(error(401))).toBeNull()
  })

  it('con el 403 del consentimiento no dice nada: el cliente ya lleva a aceptarlo', () => {
    expect(
      avisoDeConversacionInaccesible(error(403, { message: 'x', consent_status: 'revoked' })),
    ).toBeNull()
  })
})

describe.each([
  ['el cierre', 'SessionEnd', '/session/s9/end', '/session/:id/end', 403],
  ['el chat', 'Chat', '/session/s9/chat', '/session/:id/chat', 404],
  ['el modo voz', 'Voice', '/session/s9/voice', '/session/:id/voice', 422],
  ['el detalle', 'SessionDetail', '/session/s9/detail', '/session/:id/detail', 404],
] as const)('en %s', (_d, pagina, ruta, patron, estado) => {
  beforeEach(() => {
    useToastStore.setState({ toasts: [] })
    usePreferencesStore.setState({
      preferences: PREFERENCIAS,
      loading: false,
      hasPreferences: true,
    })
    useChatStore.setState({ messages: [], currentSession: null, messagesSessionId: null })
    vi.mocked(apiClient.get).mockImplementation((() => Promise.reject(error(estado))) as never)
  })

  it(`un enlace con un ${estado} avisa y lleva a Inicio`, async () => {
    const { default: Pagina } = await import(`../../pages/${pagina}.tsx`)
    render(
      <MemoryRouter initialEntries={[ruta]}>
        <Routes>
          <Route path={patron} element={<Pagina />} />
          <Route path="/home" element={<p>Pantalla de inicio</p>} />
        </Routes>
      </MemoryRouter>,
    )
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(await screen.findByText('Pantalla de inicio')).toBeInTheDocument()
    expect(useToastStore.getState().toasts.map((t) => t.message)).toContain(
      AVISO_CONVERSACION_NO_ENCONTRADA,
    )
    expect(screen.queryByText('Gracias por conversar conmigo')).toBeNull()
  })
})

/**
 * Con StrictMode (desarrollo), React monta los efectos dos veces: el primero
 * falla también, y el detalle avisaba dos veces (barrido del 2026-12-02). El
 * cierre, el modo voz y el detalle descartan el efecto anterior con una marca.
 * El chat no está aquí, y no es un olvido: carga una sola vez por conversación
 * (`initRef`), y bajo StrictMode esa carga queda en el efecto descartado, así
 * que en desarrollo un enlace roto al chat no avisa. En la compilación de
 * producción no hay doble montaje y avisa, como fija el bloque de arriba.
 */
describe.each([
  ['el cierre', 'SessionEnd', '/session/s9/end', '/session/:id/end', 403],
  ['el modo voz', 'Voice', '/session/s9/voice', '/session/:id/voice', 422],
  ['el detalle', 'SessionDetail', '/session/s9/detail', '/session/:id/detail', 404],
] as const)('en %s, con StrictMode', (_d, pagina, ruta, patron, estado) => {
  beforeEach(() => {
    useToastStore.setState({ toasts: [] })
    usePreferencesStore.setState({
      preferences: PREFERENCIAS,
      loading: false,
      hasPreferences: true,
    })
    useChatStore.setState({ messages: [], currentSession: null, messagesSessionId: null })
    vi.mocked(apiClient.get).mockImplementation((() => Promise.reject(error(estado))) as never)
  })

  it('avisa una sola vez aunque los efectos se monten dos veces', async () => {
    const { default: Pagina } = await import(`../../pages/${pagina}.tsx`)
    render(
      <StrictMode>
        <MemoryRouter initialEntries={[ruta]}>
          <Routes>
            <Route path={patron} element={<Pagina />} />
            <Route path="/home" element={<p>Pantalla de inicio</p>} />
          </Routes>
        </MemoryRouter>
      </StrictMode>,
    )
    expect(await screen.findByText('Pantalla de inicio')).toBeInTheDocument()
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    const avisos = useToastStore
      .getState()
      .toasts.filter((t) => t.message === AVISO_CONVERSACION_NO_ENCONTRADA)
    expect(avisos).toHaveLength(1)
  })
})
