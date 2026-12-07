import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import StudentSidebarV3 from '../StudentSidebarV3'
import { useChatStore } from '../../../stores/chatStore'
import { usePreferencesStore } from '../../../stores/preferencesStore'

/**
 * El aviso «Sin conexión» no tapa el pie de la barra lateral (2026-12-07).
 *
 * `OfflineBanner` va fijo abajo, por encima de todo, y publica su alto en
 * `--offline-banner-h`. El <main> lo reservaba, pero la barra no: en el
 * computador el aviso tapaba el menú de la cuenta (Ajustes, Cerrar sesión) y no
 * se podía pulsar con el ratón. Ahora la barra lo reserva igual. Con red la
 * variable no existe y vale 0, así que nada se mueve. Que el aviso deje el
 * botón a la vista lo mide un navegador real (la ronda PWA); aquí, que la barra
 * reserve el espacio en las dos formas en que se pinta.
 */

vi.mock('../../../api/client', () => ({
  default: {
    get: vi.fn(() => Promise.resolve({ data: [] })),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}))

beforeEach(() => {
  useChatStore.setState({
    sessions: [],
    isLoadingSessions: false,
    saveHistoryEnabled: true,
    isStreaming: false,
    streamingText: '',
    loadSessions: vi.fn(async () => {}),
  } as never)
  usePreferencesStore.setState({
    preferences: { user_id: 'u1', accessibility: {} } as never,
    loading: false,
    hasPreferences: true,
  })
})

function barra(mobileDrawer: boolean) {
  render(
    <MemoryRouter>
      <StudentSidebarV3 open onToggle={vi.fn()} mobileDrawer={mobileDrawer} />
    </MemoryRouter>,
  )
  const boton = screen.getByRole('button', { name: 'Abrir menú de cuenta' })
  return boton.closest('aside') as HTMLElement
}

describe('Sin red, la barra muestra la lista que guarda el navegador', () => {
  // Al abrir la aplicación sin red, las preferencias no se pueden leer: antes la
  // barra decía «Historial desactivado» y escondía la lista que el aviso promete.
  function lista({
    offlineReread,
    waitingForServer = false,
  }: {
    offlineReread: boolean
    waitingForServer?: boolean
  }) {
    useChatStore.setState({
      sessions: [
        {
          id: 's1',
          started_at: '2026-12-01T15:00:00Z',
          ended_at: '2026-12-01T15:20:00Z',
          topic_hint: 'Dormir mejor',
        },
      ],
      saveHistoryEnabled: false,
    } as never)
    usePreferencesStore.setState({
      preferences: null,
      loading: false,
      hasPreferences: false,
      offlineReread,
      waitingForServer,
    })
    render(
      <MemoryRouter>
        <StudentSidebarV3 open onToggle={vi.fn()} />
      </MemoryRouter>,
    )
  }

  it('sin red y con la lista guardada, la muestra', () => {
    lista({ offlineReread: true })
    expect(screen.getByText('Dormir mejor')).toBeInTheDocument()
    expect(screen.queryByText('Historial desactivado')).not.toBeInTheDocument()
  })

  it('esperando al servidor no dice «Historial desactivado»: no se sabe (2026-12-07)', () => {
    lista({ offlineReread: false, waitingForServer: true })
    expect(screen.queryByText('Historial desactivado')).not.toBeInTheDocument()
  })

  it('sin saber nada de las preferencias, sigue como antes', () => {
    lista({ offlineReread: false })
    expect(screen.getByText('Historial desactivado')).toBeInTheDocument()
  })

  it('con las preferencias leídas, manda la preferencia aunque haya lista', () => {
    useChatStore.setState({
      sessions: [
        {
          id: 's1',
          started_at: '2026-12-01T15:00:00Z',
          ended_at: null,
          topic_hint: 'Dormir mejor',
        },
      ],
    } as never)
    usePreferencesStore.setState({
      preferences: { user_id: 'u1', save_history: false, accessibility: {} } as never,
      loading: false,
      hasPreferences: true,
      offlineReread: true,
    })
    render(
      <MemoryRouter>
        <StudentSidebarV3 open onToggle={vi.fn()} />
      </MemoryRouter>,
    )
    expect(screen.getByText('Historial desactivado')).toBeInTheDocument()
  })
})

describe('La barra lateral reserva el alto del aviso sin conexión', () => {
  it('en el computador', () => {
    expect(barra(false).style.paddingBottom).toBe('var(--offline-banner-h, 0px)')
  })

  it('en el cajón del celular', () => {
    expect(barra(true).style.paddingBottom).toBe('var(--offline-banner-h, 0px)')
  })
})
