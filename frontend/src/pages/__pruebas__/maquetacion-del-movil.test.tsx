import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { renderEnRuta } from '../../test/render'
import apiClient from '../../api/client'
import { useAuthStore } from '../../stores/authStore'
import { useChatStore } from '../../stores/chatStore'
import { usePreferencesStore, type PreferencesData } from '../../stores/preferencesStore'
import StreamingIndicator from '../../components/chat/StreamingIndicator'
// `?raw` trae la hoja como texto, como en `tokens-de-color.test.ts`.
import cssFuente from '../../index.css?raw'

/**
 * Los defectos de maquetación del móvil (cambio `pulido-del-estudiante`).
 *
 * jsdom no maqueta: lo que se ve en un navegador lo miden las e2e
 * (`inicio-sin-recorte.spec.ts` y la matriz de la decisión 51). Aquí se fija
 * el recurso que arregla cada uno, para que no vuelva por descuido:
 *
 * - DEF-02: Inicio centraba con `justify-content: center` una columna que no
 *   cabe, y lo que sobraba quedaba por encima del borde, donde no se llega
 *   desplazando (la cara de Mabel, a 390 × 844). El cierre de la
 *   conversación hacía lo mismo. Ahora el contenido va en un envoltorio con
 *   `margin: auto 0`: centra cuando cabe y arranca arriba cuando no.
 * - DEF-06: la cuenta atrás de la espera se partía en dos líneas («6» / «s»).
 * - DEF-07: el cuadro de texto decía «Mabel está escribiendo el primer» y se
 *   cortaba.
 * - DEF-08: en el detalle, las tres tarjetas de datos quedaban de 100 px en el
 *   móvil y la fecha ocupaba cinco líneas.
 * - DEF-17: «Voz activa» y «Escucha continua» quedaban pegadas.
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
  checkin_enabled: true,
  preferred_chat_mode: 'chat',
}

const TERMINADA = {
  id: 's1',
  started_at: '2026-10-17T19:44:00Z',
  ended_at: '2026-10-17T19:58:00Z',
  topic_hint: 'Lo de los parciales',
  checkin_opt_in: false,
  checkin_completed_at: null,
  checkin_payload: null,
  avatar_used: false,
  meta: null,
}

const esperar = () =>
  act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })

/** El contenedor que se desplaza y el envoltorio de su contenido. */
function columnaDe(titulo: HTMLElement) {
  let envoltorio: HTMLElement | null = titulo
  while (envoltorio && envoltorio.style.margin !== 'auto 0px') envoltorio = envoltorio.parentElement
  return { envoltorio, columna: envoltorio?.parentElement ?? null }
}

beforeEach(() => {
  usePreferencesStore.setState({ preferences: PREFERENCIAS, loading: false, hasPreferences: true })
  useAuthStore.setState({
    user: { id: 'u1', email: 'a@academia.umb.edu.co', display_name: 'Camila Rojas' } as never,
  })
  useChatStore.setState({
    messages: [],
    messagesSessionId: null,
    currentSession: null,
    sessions: [],
    isStreaming: false,
    streamingText: '',
    riskDetected: false,
  })
  vi.mocked(apiClient.get).mockImplementation(((url: string) => {
    if (url === '/sessions/s1') return Promise.resolve({ data: TERMINADA })
    if (url === '/sessions/s1/messages') return Promise.resolve({ data: [] })
    return Promise.resolve({ data: null })
  }) as never)
})

describe('DEF-02 · lo que no cabe arranca arriba, no por encima del borde', () => {
  it('Inicio: el contenido va en un envoltorio con margen automático, y la columna no centra', async () => {
    const { default: Home } = await import('../Home')
    renderEnRuta(<Home />, { ruta: '/home' })
    await esperar()
    const { envoltorio, columna } = columnaDe(screen.getByRole('heading', { level: 1 }))
    expect(envoltorio, 'el saludo no está en un envoltorio con `margin: auto 0`').not.toBeNull()
    expect(
      columna?.style.justifyContent,
      'la columna sigue centrando con justify-content',
    ).not.toBe('center')
  })

  it('el cierre de la conversación, igual', async () => {
    const { default: SessionEnd } = await import('../SessionEnd')
    renderEnRuta(<SessionEnd />, { ruta: '/session/s1/end', patron: '/session/:id/end' })
    await esperar()
    const { envoltorio, columna } = columnaDe(
      await screen.findByRole('heading', { level: 1, name: 'Gracias por conversar conmigo' }),
    )
    expect(envoltorio).not.toBeNull()
    expect(columna?.style.justifyContent).not.toBe('center')
  })
})

describe('DEF-06 · la cuenta atrás no se parte', () => {
  it('la cifra no se corta y su fila puede bajar entera', () => {
    const { container } = render(
      <StreamingIndicator elapsedSeconds={7} variant="inline" stage="slow" profile="warm" />,
    )
    const cifra = container.querySelector<HTMLElement>('.streaming-countdown')
    expect(cifra, 'en la espera lenta en caliente hay cuenta atrás').not.toBeNull()
    expect(cifra!.style.whiteSpace).toBe('nowrap')
    expect(cifra!.style.flexShrink).toBe('0')
    expect((cifra!.parentElement as HTMLElement).style.flexWrap).toBe('wrap')
  })
})

describe('DEF-07 · el cuadro de texto mientras llega el primer mensaje', () => {
  it('dice «Mabel está escribiendo…», que cabe en el móvil', async () => {
    // El primer mensaje viaja y no vuelve: el chat se queda esperando a Mabel.
    useChatStore.setState({ sendMessage: () => new Promise(() => {}) } as never)
    vi.mocked(apiClient.get).mockImplementation(((url: string) => {
      if (url === '/sessions/s1') return Promise.resolve({ data: { ...TERMINADA, ended_at: null } })
      if (url === '/sessions/s1/messages') return Promise.resolve({ data: [] })
      return Promise.resolve({ data: null })
    }) as never)
    const { default: Chat } = await import('../Chat')
    render(
      <MemoryRouter
        initialEntries={[{ pathname: '/session/s1/chat', state: { pendingMessage: 'Hola Mabel' } }]}
      >
        <Routes>
          <Route path="/session/:id/chat" element={<Chat />} />
        </Routes>
      </MemoryRouter>,
    )
    await esperar()
    await esperar()
    expect(screen.getByRole('textbox', { name: 'Mensaje para Mabel' })).toHaveAttribute(
      'placeholder',
      'Mabel está escribiendo…',
    )
  })
})

describe('DEF-08 · el detalle de una conversación en el móvil', () => {
  it('los datos de la conversación bajan a una columna cuando no caben tres', async () => {
    const { default: SessionDetail } = await import('../SessionDetail')
    renderEnRuta(<SessionDetail />, { ruta: '/session/s1/detail', patron: '/session/:id/detail' })
    const datos = await screen.findByLabelText('Datos de la conversación')
    expect(datos).toHaveClass('detalle-datos')
    const css = cssFuente
    expect(css).toMatch(
      /@media \(max-width: 559px\) \{\s*\.detalle-datos \{\s*grid-template-columns: 1fr !important;/,
    )
  })

  it('sin alto para tres zonas, el artículo entero se desplaza y el pie se queda abajo', async () => {
    const { default: SessionDetail } = await import('../SessionDetail')
    renderEnRuta(<SessionDetail />, { ruta: '/session/s1/detail', patron: '/session/:id/detail' })
    const articulo = await screen.findByRole('article')
    expect(articulo).toHaveClass('detalle-articulo')
    const css = cssFuente
    const bloque = css.slice(css.indexOf('@media (max-width: 767px), (max-height: 620px)'))
    expect(bloque).toMatch(/\.detalle-articulo \{\s*overflow-y: auto !important;/)
    expect(bloque).toMatch(/\.detalle-pie \{\s*position: sticky;/)
  })

  it('las migas dejan sitio al botón SOS', async () => {
    const { default: SessionDetail } = await import('../SessionDetail')
    renderEnRuta(<SessionDetail />, { ruta: '/session/s1/detail', patron: '/session/:id/detail' })
    const migas = await screen.findByRole('navigation', { name: 'Ruta' })
    expect(migas).toHaveClass('detalle-migas')
  })
})

describe('DEF-17 · los controles del modo voz respiran', () => {
  const css = cssFuente
  const valores = [...css.matchAll(/--vc-gap-in:\s*(\d+)px/g)].map((m) => Number(m[1]))

  it('entre «Voz activa» y «Escucha continua» hay 12 px', () => {
    expect(valores[0], 'el valor por defecto').toBe(12)
  })

  it('y en ningún ancho de móvil bajan de 8 px, que con 2 se leían como una sola', () => {
    expect(valores.length).toBeGreaterThan(1)
    for (const v of valores) expect(v).toBeGreaterThanOrEqual(8)
  })
})
