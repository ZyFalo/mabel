import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { renderEnRuta } from '../../test/render'
import apiClient from '../../api/client'
import { useAuthStore } from '../../stores/authStore'
import { useChatStore } from '../../stores/chatStore'
import { usePreferencesStore } from '../../stores/preferencesStore'
import { INSTITUCION, type Institucion } from '../institucion'

/**
 * Las pantallas del estudiante dicen la institución del archivo, no la UMB
 * (cambio `institucion-en-un-sitio`, segunda fase, 2026-11-02).
 *
 * Qué protege. El guardián (`backend/tests/test_institucion_en_un_sitio.py`)
 * prueba que la universidad no se ESCRIBE fuera de `constants/institucion.ts`;
 * lo que no puede probar es que los usos LEAN el archivo: un texto podría estar
 * escrito sin la palabra («Bienestar» a secas) o con otra forma. Esta prueba es
 * la del cliente de «otra institución»: sustituye el contenido de `INSTITUCION`
 * por el de un instituto —artículo «el», otra sigla, dos dominios de correo,
 * otro escudo y otras líneas— y monta cada pantalla que antes nombraba a la
 * universidad. Ninguna puede decir ya «UMB», «Manuela» ni «Beltrán», y todas
 * dicen al instituto. Es la prueba de que adaptar la plataforma funciona en el
 * cliente del estudiante, como `TestUnaInstitucionDistinta` lo prueba en el
 * servidor.
 *
 * Cómo. El objeto `INSTITUCION` se cambia en su sitio ANTES de importar ninguna
 * pantalla (todas se importan dentro de las pruebas): lo que se calcula al
 * cargar un módulo —las líneas de respaldo del panel, los dominios del
 * almacén— ya nace con la otra institución. Cada archivo de prueba tiene su
 * propio registro de módulos, así que el cambio no sale de aquí.
 */

const OTRA: Institucion = {
  nombreCorto: 'ITM',
  nombreLargo: 'Instituto Tecnológico Metropolitano',
  articulo: 'el',
  oficinaDeBienestar: 'Bienestar ITM',
  dominiosDeCorreo: ['itm.edu.co', 'correo.itm.edu.co'],
  colorDeMarca: '#0b5fa5',
  lineasDeRespaldo: [
    { nombre: 'Línea 106 — Apoyo psicológico', numero: '106' },
    { nombre: 'Línea 192 — Bienestar del instituto', numero: '192' },
  ],
  escudo: { color: '/brand/itm-escudo.png', blanco: '/brand/itm-escudo-blanco.png' },
  pieDeLaPortada: 'Proyecto de grado - Ingeniería de Sistemas, ITM, Medellín, 2027.',
}

/** Lo que identifica a la universidad de hoy; la misma lectura que el guardián, sobre el HTML que se ve. */
const LA_UNIVERSIDAD_DE_HOY = /(?<![A-Za-z0-9])umb(?![A-Za-z0-9])|manuela|beltr(?:á|a|&aacute;)n/i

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

const SESION = {
  id: 's1',
  started_at: '2026-10-17T19:44:00Z',
  ended_at: null,
  topic_hint: 'Lo de los parciales',
  checkin_opt_in: false,
  checkin_completed_at: null,
  checkin_payload: null,
  avatar_used: false,
  meta: null,
}

const MENSAJES = [
  {
    id: 'm1',
    session_id: 's1',
    role: 'user',
    content: 'Hola Mabel',
    created_at: '2026-10-17T19:44:10Z',
    safety_flags: null,
    meta: null,
  },
  {
    id: 'm2',
    session_id: 's1',
    role: 'assistant',
    content: 'Hola, soy Mabel. Cuéntame cómo estás.',
    created_at: '2026-10-17T19:44:20Z',
    safety_flags: null,
    meta: null,
  },
]

const esperar = () =>
  act(async () => {
    for (let i = 0; i < 8; i++) await Promise.resolve()
  })

const original = structuredClone(INSTITUCION)

beforeAll(() => {
  Object.assign(INSTITUCION, structuredClone(OTRA))
})

afterAll(() => {
  Object.assign(INSTITUCION, original)
})

beforeEach(() => {
  localStorage.clear()
  usePreferencesStore.setState({
    preferences: {
      user_id: 'u1',
      save_history: true,
      ui_language: 'es',
      tts_voice: null,
      accessibility: { voice_enabled: true, voice_mode_enabled: true, tts_enabled: false },
      checkin_enabled: true,
      preferred_chat_mode: 'chat',
    },
    loading: false,
    hasPreferences: true,
  })
  useAuthStore.setState({
    user: { id: 'u1', email: 'a@itm.edu.co', display_name: 'Camila Rojas' } as never,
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
    if (url === '/sessions/s1') return Promise.resolve({ data: SESION })
    if (url === '/sessions/s1/messages') return Promise.resolve({ data: MENSAJES })
    return Promise.resolve({ data: null })
  }) as never)
})

/** Que no quede ni rastro de la universidad de hoy en lo que se ve, y que el escudo sea el de la otra. */
function esLaOtraInstitucion(html: string) {
  expect(
    html.match(LA_UNIVERSIDAD_DE_HOY)?.[0] ?? null,
    'sigue nombrando a la universidad de hoy',
  ).toBeNull()
  expect(html).not.toContain('umb-shield')
}

describe('el archivo cambiado llega a las pantallas de entrada', () => {
  it('la portada dice la institución, su artículo, su pie y el correo que vale', async () => {
    const { default: Landing } = await import('../../pages/Landing')
    const { container } = renderEnRuta(<Landing />, { ruta: '/' })
    await esperar()
    esLaOtraInstitucion(container.innerHTML)
    expect(screen.getByText('Bienestar emocional ITM')).toBeInTheDocument()
    expect(
      screen.getByText(
        /Mabel es tu asistente de bienestar en el Instituto Tecnológico Metropolitano\./,
      ),
    ).toBeInTheDocument()
    expect(screen.getByText(OTRA.pieDeLaPortada)).toBeInTheDocument()
    // Los dos dominios que el archivo declara, como los nombra el error de registro.
    expect(
      screen.getByText('Crea tu cuenta con tu correo @itm.edu.co o @correo.itm.edu.co.'),
    ).toBeInTheDocument()
  })

  it('el armazón nombra a la institución en su etiqueta, su firma y su franja del móvil, con el escudo blanco', async () => {
    const { default: Landing } = await import('../../pages/Landing')
    const { container } = renderEnRuta(<Landing />, { ruta: '/' })
    await esperar()
    expect(
      container.querySelector('aside')?.getAttribute('aria-label'),
      'la etiqueta del armazón',
    ).toBe('Mabel IA, Instituto Tecnológico Metropolitano')
    expect(screen.getAllByText('Instituto Tecnológico Metropolitano').length).toBeGreaterThan(0)
    expect(screen.getAllByText('ITM').length).toBeGreaterThan(0)
    // Las capas del retrato de Mabel también son imágenes: aquí solo cuenta el escudo.
    const escudos = [...container.querySelectorAll('img')]
      .map((i) => i.getAttribute('src'))
      .filter((src) => src?.startsWith('/brand/'))
    // El blanco de la columna roja y de la franja del móvil, y el de color encima del
    // título (decisión 79): los tres, del archivo de la institución.
    expect(escudos, 'el de la columna, el de la franja del móvil y el del título').toEqual([
      OTRA.escudo.blanco,
      OTRA.escudo.blanco,
      OTRA.escudo.color,
    ])
  })

  it.each([
    ['inicio de sesión', 'Login', '/login'],
    ['recuperación de la contraseña', 'ForgotPassword', '/forgot-password'],
    ['registro', 'Register', '/register'],
  ])('%s: el ejemplo de correo es del primer dominio', async (_nombre, modulo, ruta) => {
    const Componente = (await import(`../../pages/${modulo}.tsx`)).default
    const { container } = renderEnRuta(<Componente />, { ruta })
    await esperar()
    esLaOtraInstitucion(container.innerHTML)
    expect(container.querySelector('input[type="email"]')).toHaveAttribute(
      'placeholder',
      'tu.nombre@itm.edu.co',
    )
  })

  it('el registro rechaza un correo de la universidad de hoy y nombra los dominios del archivo', async () => {
    const { default: Register } = await import('../../pages/Register')
    const { container } = renderEnRuta(<Register />, { ruta: '/register' })
    await esperar()
    expect(screen.getByText('@itm.edu.co o @correo.itm.edu.co')).toBeInTheDocument()
    fireEvent.change(container.querySelector('input[type="email"]') as HTMLInputElement, {
      target: { value: 'ana@academia.umb.edu.co' },
    })
    fireEvent.submit(container.querySelector('form') as HTMLFormElement)
    await esperar()
    expect(
      screen.getByText('Usa tu correo institucional @itm.edu.co o @correo.itm.edu.co'),
    ).toBeInTheDocument()
    expect(apiClient.post).not.toHaveBeenCalled()
  })

  it('el rechazo del consentimiento remite a los canales de la institución, con «del»', async () => {
    const { default: ConsentRejected } = await import('../../pages/ConsentRejected')
    const { container } = renderEnRuta(<ConsentRejected />, { ruta: '/consent-rejected' })
    await esperar()
    esLaOtraInstitucion(container.innerHTML)
    expect(screen.getByText(/canales\s+institucionales del ITM\./)).toBeInTheDocument()
  })
})

describe('el archivo cambiado llega a las pantallas de la sesión', () => {
  it('el inicio se presenta «en el» instituto, con su escudo cuando no hay retrato', async () => {
    localStorage.setItem('mabel_avatar_visible', 'false')
    const { default: Home } = await import('../../pages/Home')
    const { container } = renderEnRuta(<Home />, { ruta: '/home' })
    await esperar()
    esLaOtraInstitucion(container.innerHTML)
    expect(screen.getByText(/Soy Mabel, tu asistente de bienestar en el ITM\./)).toBeInTheDocument()
    expect(container.querySelector('img')).toHaveAttribute('src', OTRA.escudo.color)
  })

  it('el lateral firma con la sigla y lleva el escudo de color', async () => {
    const { default: StudentSidebarV3 } = await import('../../components/layout/StudentSidebarV3')
    useChatStore.setState({
      sessions: [SESION] as never,
      isLoadingSessions: false,
      saveHistoryEnabled: true,
      loadSessions: vi.fn(async () => {}),
    } as never)
    const { container } = render(
      <MemoryRouter>
        <StudentSidebarV3 open onToggle={vi.fn()} />
      </MemoryRouter>,
    )
    await esperar()
    esLaOtraInstitucion(container.innerHTML)
    expect(screen.getByText('ITM · Bienestar')).toBeInTheDocument()
    expect(container.querySelector('img')).toHaveAttribute('src', OTRA.escudo.color)
    expect(container.querySelector('img')).toHaveAttribute(
      'alt',
      'Escudo Instituto Tecnológico Metropolitano',
    )
  })

  it('el chat, su cabecera y cada grupo de mensajes de Mabel llevan el escudo del instituto', async () => {
    const { default: Chat } = await import('../../pages/Chat')
    const { container } = render(
      <MemoryRouter initialEntries={['/session/s1/chat']}>
        <Routes>
          <Route path="/session/:id/chat" element={<Chat />} />
        </Routes>
      </MemoryRouter>,
    )
    await esperar()
    await esperar()
    esLaOtraInstitucion(container.innerHTML)
    const escudos = [...container.querySelectorAll('img')].filter(
      (i) => i.getAttribute('src') === OTRA.escudo.color,
    )
    expect(escudos.length, 'la cabecera y el grupo de mensajes de Mabel').toBeGreaterThanOrEqual(2)
  })

  it('la cabecera de la conversación lleva el escudo del instituto', async () => {
    const { default: SessionHeader } = await import('../../components/chat/SessionHeader')
    const { container } = render(
      <MemoryRouter>
        <SessionHeader
          modo="chat"
          titulo="Lo de mi mamá"
          sesionTerminada={false}
          mostrarEstado
          estadoLlm="warm"
          compacto
          vozDisponible
          onCambiarModo={vi.fn()}
          onFinalizar={vi.fn()}
          checkin={
            {
              payload: { mood: 6 },
              completedAt: '2026-10-17T08:01:00Z',
              startedAt: '2026-10-17T08:00:00Z',
              sessionId: 's1',
            } as never
          }
        />
      </MemoryRouter>,
    )
    await esperar()
    esLaOtraInstitucion(container.innerHTML)
    expect(container.querySelector('img')).toHaveAttribute('src', OTRA.escudo.color)
  })

  it('el check-in y el detalle de una conversación llevan el escudo del instituto', async () => {
    const { default: CheckIn } = await import('../../pages/CheckIn')
    const checkin = renderEnRuta(<CheckIn />, { ruta: '/checkin/new' })
    await esperar()
    esLaOtraInstitucion(checkin.container.innerHTML)
    expect(checkin.container.querySelector('img')).toHaveAttribute('src', OTRA.escudo.color)
    checkin.unmount()

    vi.mocked(apiClient.get).mockImplementation(((url: string) => {
      if (url === '/sessions/s1')
        return Promise.resolve({ data: { ...SESION, ended_at: '2026-10-17T19:58:00Z' } })
      if (url === '/sessions/s1/messages') return Promise.resolve({ data: MENSAJES })
      return Promise.resolve({ data: null })
    }) as never)
    const { default: SessionDetail } = await import('../../pages/SessionDetail')
    const detalle = renderEnRuta(<SessionDetail />, {
      ruta: '/session/s1/detail',
      patron: '/session/:id/detail',
    })
    await esperar()
    esLaOtraInstitucion(detalle.container.innerHTML)
    expect(detalle.container.querySelector('img')).toHaveAttribute('src', OTRA.escudo.color)
  })
})

describe('el archivo cambiado llega al panel de ayuda', () => {
  it('las líneas de respaldo del panel SOS son las del archivo, en su orden y con su rótulo', async () => {
    const { FALLBACK_NUMBERS } = await import('../../components/sos/lineasDeRespaldo')
    expect(FALLBACK_NUMBERS).toEqual([
      { name: 'Línea 106 — Apoyo psicológico', number: '106' },
      { name: 'Línea 192 — Bienestar del instituto', number: '192' },
    ])
  })
})
