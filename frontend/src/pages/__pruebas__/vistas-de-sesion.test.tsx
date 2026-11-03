import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, screen } from '@testing-library/react'
import { renderEnRuta, violacionesDeAccesibilidad } from '../../test/render'
import apiClient from '../../api/client'
import { useChatStore } from '../../stores/chatStore'

/**
 * Home, fin de sesión y onboarding: las tres vistas que quedaban sin red.
 *
 * Se escriben porque al reestructurarlas quedó a la vista que eran las
 * únicas sin comprobación automática — el resto del flujo público sí la
 * tenía. Justo las tres donde un cambio de maquetación puede mover el
 * diseño sin que nadie se entere hasta que un estudiante lo ve.
 *
 * Necesitan más dobles que las públicas porque leen del almacén y del
 * contexto del armazón; se montan al mínimo para que la vista pinte.
 */

vi.mock('../../api/client', () => ({
  default: {
    get: vi.fn(() => Promise.resolve({ data: {} })),
    post: vi.fn(() => Promise.resolve({ data: {} })),
    put: vi.fn(() => Promise.resolve({ data: {} })),
    patch: vi.fn(),
    delete: vi.fn(),
  },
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

const esperar = () =>
  act(async () => {
    await Promise.resolve()
  })

describe('Vistas de sesión', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('Home no tiene violaciones de accesibilidad', async () => {
    const { default: Home } = await import('../Home')
    const { container } = renderEnRuta(<Home />, { ruta: '/home' })
    await esperar()
    const v = await violacionesDeAccesibilidad(container)
    expect(v, `\n${v.join('\n')}\n`).toEqual([])
  })

  it('Home presenta las sugerencias como una lista con nombre', async () => {
    const { default: Home } = await import('../Home')
    const { container } = renderEnRuta(<Home />, { ruta: '/home' })
    await esperar()
    const ul = container.querySelector('ul')
    expect(ul, 'los chips de sugerencia son hermanos repetidos: son una lista').not.toBeNull()
    expect(ul?.getAttribute('aria-label'), 'una lista sin nombre no orienta').toBeTruthy()
    // Todo hijo directo de una lista debe ser un <li>, o el HTML es inválido.
    expect([...(ul?.children ?? [])].every((c) => c.tagName === 'LI')).toBe(true)
  })

  it('Onboarding no tiene violaciones de accesibilidad', async () => {
    const { default: Onboarding } = await import('../Onboarding')
    const { container } = renderEnRuta(<Onboarding />, { ruta: '/onboarding' })
    await esperar()
    const v = await violacionesDeAccesibilidad(container)
    expect(v, `\n${v.join('\n')}\n`).toEqual([])
  })

  it('Onboarding no mete nada que no sea <li> dentro de sus listas', async () => {
    const { default: Onboarding } = await import('../Onboarding')
    const { container } = renderEnRuta(<Onboarding />, { ruta: '/onboarding' })
    await esperar()
    for (const lista of container.querySelectorAll('ul,ol')) {
      const intrusos = [...lista.children].filter((c) => c.tagName !== 'LI')
      expect(
        intrusos.map((c) => c.tagName),
        'un <ul>/<ol> solo admite <li> como hijo directo',
      ).toEqual([])
    }
  })

  /**
   * Las cinco pantallas que quedaban sin comprobación automática.
   *
   * El flujo del estudiante son siete pantallas y axe solo miraba dos de
   * ellas. Estas cinco —consentimiento, check-in, chat, modo voz y el panel
   * de Ajustes— son justo donde vive lo que se acaba de tocar: etiquetas de
   * formulario, diálogos con foco y regiones vivas.
   *
   * `esperar()` corre dos veces porque estas vistas encadenan dos efectos:
   * el que pide datos y el que pinta con lo que llegó.
   */
  it('Consentimiento no tiene violaciones de accesibilidad', async () => {
    const { default: Consent } = await import('../Consent')
    const { container } = renderEnRuta(<Consent />, { ruta: '/consent' })
    await esperar()
    await esperar()
    const v = await violacionesDeAccesibilidad(container)
    expect(v, `\n${v.join('\n')}\n`).toEqual([])
  })

  it('Check-in no tiene violaciones de accesibilidad', async () => {
    const { default: CheckIn } = await import('../CheckIn')
    const { container } = renderEnRuta(<CheckIn />, { ruta: '/checkin/new' })
    await esperar()
    await esperar()
    const v = await violacionesDeAccesibilidad(container)
    expect(v, `\n${v.join('\n')}\n`).toEqual([])
  })

  it('Chat no tiene violaciones de accesibilidad', async () => {
    const { default: Chat } = await import('../Chat')
    const { container } = renderEnRuta(<Chat />, {
      ruta: '/session/s1/chat',
      patron: '/session/:id/chat',
    })
    await esperar()
    await esperar()
    const v = await violacionesDeAccesibilidad(container)
    expect(v, `\n${v.join('\n')}\n`).toEqual([])
  })

  it('Modo voz no tiene violaciones de accesibilidad', async () => {
    const { default: Voice } = await import('../Voice')
    const { container } = renderEnRuta(<Voice />, {
      ruta: '/session/s1/voice',
      patron: '/session/:id/voice',
    })
    await esperar()
    await esperar()
    const v = await violacionesDeAccesibilidad(container)
    expect(v, `\n${v.join('\n')}\n`).toEqual([])
  })

  it('Ajustes no tiene violaciones de accesibilidad', async () => {
    const { default: Settings } = await import('../../components/settings/Settings')
    const { container } = renderEnRuta(<Settings open onClose={vi.fn()} />, { ruta: '/home' })
    await esperar()
    await esperar()
    const v = await violacionesDeAccesibilidad(container)
    expect(v, `\n${v.join('\n')}\n`).toEqual([])
  })

  /**
   * La despedida, que esta batería decía cubrir desde el principio y no
   * cubría: hasta hoy no había ni una prueba de `SessionEnd`.
   *
   * Lo que se comprueba es que los corazones —los mismos del detalle de
   * sesión— aparecen en el momento en que la conversación termina, que es
   * cuando el estudiante todavía la recuerda. Y que NO aparecen si la
   * sesión se cerró sin mensajes: preguntar «¿cómo fue?» por algo que no
   * ocurrió no tiene respuesta posible, y la que llegara entraría como
   * dato en la medida de la tesis.
   */
  describe('Fin de sesión', () => {
    const SESION = {
      // El `id` es imprescindible y no es decorativo: `loadMessages` trae
      // una guarda contra respuestas que llegan tarde y descarta el hilo
      // si `currentSession.id` no coincide con la sesión pedida. Sin esta
      // línea los mensajes nunca se escriben, la vista cree que no hubo
      // actividad y la prueba mediría la pantalla equivocada.
      id: 's1',
      started_at: '2026-09-19T10:48:00Z',
      ended_at: '2026-09-19T11:30:00Z',
      checkin_payload: null,
    }
    const MENSAJES = [
      { id: 'm1', role: 'user', content: 'Hola', created_at: '2026-09-19T10:48:30Z' },
      {
        id: 'm2',
        role: 'assistant',
        content: 'Hola, soy Mabel',
        created_at: '2026-09-19T10:49:00Z',
      },
    ]

    beforeEach(() => {
      // El almacén es un singleton y sobrevive entre pruebas. Sin este
      // reinicio, el caso de la sesión vacía heredaría los dos mensajes
      // del anterior: `loadMessages` conserva a propósito el hilo que ya
      // tiene cuando el servidor devuelve una lista vacía, así que la
      // prueba pasaría sin llegar a comprobar nada.
      useChatStore.setState({ messages: [], messagesSessionId: null, currentSession: null })
    })

    async function montar(mensajes: unknown[]) {
      vi.mocked(apiClient.get).mockImplementation(((url: string) => {
        if (url === '/sessions/s1') return Promise.resolve({ data: SESION })
        if (url === '/sessions/s1/messages') return Promise.resolve({ data: mensajes })
        // `null` = nunca calificada, que es el estado real de una sesión
        // que se acaba de cerrar.
        if (url === '/sessions/s1/rating') return Promise.resolve({ data: null })
        return Promise.resolve({ data: {} })
      }) as never)
      const { default: SessionEnd } = await import('../SessionEnd')
      const r = renderEnRuta(<SessionEnd />, {
        ruta: '/session/s1/end',
        patron: '/session/:id/end',
      })
      await esperar()
      await esperar()
      return r
    }

    it('ofrece calificar la conversación que acaba de terminar', async () => {
      await montar(MENSAJES)

      expect(
        screen.getByRole('radiogroup', { name: /calificar conversación/i }),
      ).toBeInTheDocument()
      expect(screen.getAllByRole('radio'), 'son cinco corazones').toHaveLength(5)
      // El texto de estrenar, no el de rectificar: esta sesión no tiene
      // calificación previa.
      expect(screen.getByText('¿Cómo fue esta conversación?')).toBeInTheDocument()
    })

    it('no pregunta por una conversación que se cerró vacía', async () => {
      await montar([])

      expect(
        screen.queryByRole('radiogroup'),
        'se pidió calificar una sesión sin un solo mensaje',
      ).not.toBeInTheDocument()
    })

    it('no tiene violaciones de accesibilidad', async () => {
      const { container } = await montar(MENSAJES)
      const v = await violacionesDeAccesibilidad(container)
      expect(v, `\n${v.join('\n')}\n`).toEqual([])
    })
  })

  /**
   * La ficha de una conversación terminada no pinta «Invalid Date» (C-3a).
   *
   * `SessionDetail` formateaba las fechas con su propia función, sin guarda:
   * una fecha que no se pudiera interpretar llegaba a la pantalla como
   * «Sesión del Invalid Date», y la duración como «NaN h NaN min». Ahora usa
   * el formateador compartido de `utils/formatoDeFechas.ts`, con el mismo
   * formato que veía el estudiante.
   */
  describe('Detalle de una conversación terminada', () => {
    beforeEach(() => {
      useChatStore.setState({ messages: [], messagesSessionId: null, currentSession: null })
    })

    async function montar(sesion: Record<string, unknown>) {
      vi.mocked(apiClient.get).mockImplementation(((url: string) => {
        if (url === '/sessions/s1') return Promise.resolve({ data: { id: 's1', ...sesion } })
        if (url === '/sessions/s1/messages') return Promise.resolve({ data: [] })
        if (url === '/sessions/s1/rating') return Promise.resolve({ data: null })
        return Promise.resolve({ data: {} })
      }) as never)
      const { default: SessionDetail } = await import('../SessionDetail')
      const r = renderEnRuta(<SessionDetail />, {
        ruta: '/session/s1/detail',
        patron: '/session/:id/detail',
      })
      await esperar()
      await esperar()
      return r
    }

    it('una fecha inválida se muestra como —', async () => {
      const { container } = await montar({
        started_at: 'no-es-una-fecha',
        ended_at: 'tampoco-es-una-fecha',
        checkin_payload: null,
      })

      const texto = container.textContent ?? ''
      expect(texto, 'la ficha llegó a montarse').toContain('Duración')
      expect(texto, 'se pintó «Invalid Date» en la ficha').not.toContain('Invalid Date')
      expect(texto, 'se pintó una duración con NaN').not.toContain('NaN')
      expect(texto).toContain('Conversación del —')
    })

    it('el formato de una fecha válida no cambia', async () => {
      const inicio = '2026-09-19T15:48:00Z'
      const { container } = await montar({
        started_at: inicio,
        ended_at: '2026-09-19T16:30:00Z',
        checkin_payload: null,
      })

      // Día, mes abreviado, año y hora: el que veía el estudiante antes del
      // arreglo, calculado aquí igual que entonces para no depender de la
      // zona horaria de la máquina que corre la prueba.
      const esperado = new Date(inicio).toLocaleString('es-CO', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
      expect(container.textContent).toContain(`Conversación del ${esperado}`)
      expect(container.textContent).toContain('42 min')
    })
  })
})
