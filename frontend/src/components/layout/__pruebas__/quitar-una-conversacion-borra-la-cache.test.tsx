import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import StudentSidebarV3 from '../StudentSidebarV3'
import apiClient from '../../../api/client'
import { useChatStore } from '../../../stores/chatStore'
import { usePreferencesStore } from '../../../stores/preferencesStore'

/**
 * Quitar o borrar una conversación desde la barra lateral borra la caché del
 * historial (2026-12-07).
 *
 * La lista se volvía a pedir, pero los mensajes de esa conversación se quedaban
 * en la caché del navegador hasta siete días. Al abrir la aplicación sin red se
 * puede releer lo guardado, así que una conversación quitada o borrada seguía
 * ahí para quien la abriera. Ahora se borra la caché antes de volver a pedir la
 * lista, y lo único que queda es esa lista nueva. Si la acción falla, no se
 * borra nada.
 */

vi.mock('../../../api/client', () => ({
  default: {
    get: vi.fn(() => Promise.resolve({ data: [] })),
    post: vi.fn(),
    patch: vi.fn(() => Promise.resolve({ data: {} })),
    delete: vi.fn(() => Promise.resolve({ data: {} })),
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
]

let orden: string[]

beforeEach(() => {
  vi.clearAllMocks()
  orden = []
  vi.stubGlobal('caches', {
    delete: vi.fn(async (nombre: string) => {
      orden.push(`borrar ${nombre}`)
      return true
    }),
  })
  useChatStore.setState({
    sessions: SESIONES as never,
    isLoadingSessions: false,
    saveHistoryEnabled: true,
    loadSessions: vi.fn(async () => {
      orden.push('pedir la lista')
    }),
  } as never)
  usePreferencesStore.setState({
    preferences: { user_id: 'u1', save_history: true, accessibility: {} } as never,
    loading: false,
    hasPreferences: true,
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function montarYAbrirElMenuDe(titulo: string) {
  render(
    <MemoryRouter>
      <StudentSidebarV3 open onToggle={vi.fn()} />
    </MemoryRouter>,
  )
  await act(async () => {})
  orden = [] // La lista que se pide al montar no cuenta.
  const fila = screen.getByText(titulo).closest('div[style*="position: relative"]') as HTMLElement
  fireEvent.mouseEnter(fila)
  fireEvent.click(within(fila).getAllByRole('button', { name: 'Opciones de esta conversación' })[0])
}

describe('Quitar o borrar una conversación desde la barra lateral', () => {
  it('quitarla de la barra borra la caché antes de volver a pedir la lista', async () => {
    await montarYAbrirElMenuDe('Dormir mejor')
    await act(async () => {
      fireEvent.click(screen.getByRole('menuitem', { name: 'Quitar de mi barra lateral' }))
    })
    expect(vi.mocked(apiClient.patch)).toHaveBeenCalledWith('/sessions/s2/hide')
    expect(orden).toEqual(['borrar mabel-sessions-history', 'pedir la lista'])
  })

  it('borrarla para siempre también', async () => {
    await montarYAbrirElMenuDe('Dormir mejor')
    fireEvent.click(screen.getByRole('menuitem', { name: 'Eliminar definitivamente' }))
    fireEvent.change(screen.getByPlaceholderText('Escribe CONFIRMAR'), {
      target: { value: 'CONFIRMAR' },
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Eliminar definitivamente' }))
    })
    expect(vi.mocked(apiClient.delete)).toHaveBeenCalledWith('/sessions/s2')
    expect(orden).toEqual(['borrar mabel-sessions-history', 'pedir la lista'])
  })

  it('si no se pudo quitar, no borra nada', async () => {
    vi.mocked(apiClient.patch).mockRejectedValueOnce({ response: { status: 500 } })
    await montarYAbrirElMenuDe('Dormir mejor')
    await act(async () => {
      fireEvent.click(screen.getByRole('menuitem', { name: 'Quitar de mi barra lateral' }))
    })
    expect(orden).toEqual([])
  })
})
