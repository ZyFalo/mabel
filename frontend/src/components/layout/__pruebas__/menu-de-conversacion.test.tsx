import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import StudentSidebarV3 from '../StudentSidebarV3'
import { useChatStore } from '../../../stores/chatStore'
import { usePreferencesStore } from '../../../stores/preferencesStore'

/**
 * El menú de una conversación de la barra lateral se abre en el flujo
 * (DEF-21, cambio `pulido-del-estudiante`).
 *
 * Flotaba (`position: absolute`) encima de las filas de debajo y las dejaba
 * tapadas a medias: axe `target-size`, serio, con 18 × 54 px y 243 × 16,5 px
 * libres de dos filas, menos de los 24 px que pide WCAG 2.5.8. Abierto bajo su
 * fila, las de debajo bajan y nada queda tapado.
 */

vi.mock('../../../api/client', () => ({
  default: {
    get: vi.fn(() => Promise.resolve({ data: [] })),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}))

const SESIONES = [
  {
    id: 's1',
    started_at: '2026-10-17T19:44:00Z',
    ended_at: null,
    topic_hint: 'Lo de los parciales',
  },
  {
    id: 's2',
    started_at: '2026-10-17T18:10:00Z',
    ended_at: '2026-10-17T18:30:00Z',
    topic_hint: 'Dormir mejor',
  },
  {
    id: 's3',
    started_at: '2026-10-17T17:00:00Z',
    ended_at: '2026-10-17T17:20:00Z',
    topic_hint: 'Mi mamá',
  },
]

beforeEach(() => {
  useChatStore.setState({
    sessions: SESIONES as never,
    isLoadingSessions: false,
    saveHistoryEnabled: true,
    loadSessions: vi.fn(async () => {}),
  } as never)
  usePreferencesStore.setState({
    preferences: {
      user_id: 'u1',
      save_history: true,
      ui_language: 'es',
      tts_voice: null,
      accessibility: {},
      checkin_enabled: true,
      preferred_chat_mode: 'chat',
    },
    loading: false,
    hasPreferences: true,
  })
})

describe('El menú de una conversación', () => {
  it('se abre bajo su fila, en el flujo, sin flotar encima de las vecinas', () => {
    render(
      <MemoryRouter>
        <StudentSidebarV3 open onToggle={vi.fn()} />
      </MemoryRouter>,
    )
    const fila = screen
      .getByText('Dormir mejor')
      .closest('div[style*="position: relative"]') as HTMLElement
    fireEvent.mouseEnter(fila)
    fireEvent.click(screen.getAllByRole('button', { name: 'Opciones de esta conversación' })[0])

    const menu = screen.getByRole('menu')
    expect(menu.style.position, 'el menú vuelve a flotar sobre las filas de debajo').not.toBe(
      'absolute',
    )
    expect(fila.contains(menu), 'el menú no está bajo su fila').toBe(true)
    // Sus tres opciones siguen ahí.
    expect(screen.getAllByRole('menuitem').map((b) => b.textContent)).toEqual([
      'Cambiar el nombre',
      'Quitar de mi barra lateral',
      'Eliminar definitivamente',
    ])
  })
})
