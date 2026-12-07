import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { renderEnRuta } from '../../test/render'
import apiClient from '../../api/client'
import { useChatStore } from '../../stores/chatStore'

/**
 * Borrar una conversación desde su detalle borra la caché del historial y
 * vuelve a pedir la lista (2026-12-07).
 *
 * Los mensajes se quedaban en la caché del navegador, y la lista guardada
 * seguía nombrando la conversación porque el detalle no la volvía a pedir: al
 * abrir la aplicación sin red, la conversación borrada aparecía en la barra y se
 * podía releer. Si el borrado falla, no se borra nada.
 */

vi.mock('../../api/client', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(() => Promise.resolve({ data: {} })),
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

const SESION = {
  id: 's1',
  started_at: '2026-10-17T19:44:00Z',
  ended_at: '2026-10-17T19:58:00Z',
  topic_hint: 'Dormir mejor',
  checkin_opt_in: false,
  checkin_completed_at: null,
  avatar_used: false,
}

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
  vi.mocked(apiClient.get).mockImplementation(((url: string) => {
    if (url === '/sessions/s1') return Promise.resolve({ data: SESION })
    if (url === '/sessions/s1/messages') return Promise.resolve({ data: [] })
    return Promise.resolve({ data: null })
  }) as never)
  useChatStore.setState({
    loadSessions: vi.fn(async () => {
      orden.push('pedir la lista')
    }),
  } as never)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function borrarDesdeElDetalle() {
  const { default: SessionDetail } = await import('../SessionDetail')
  renderEnRuta(<SessionDetail />, { ruta: '/session/s1/detail', patron: '/session/:id/detail' })
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0))
  })
  fireEvent.click(screen.getByRole('button', { name: 'Eliminar conversación' }))
  fireEvent.change(screen.getByPlaceholderText('Escribe CONFIRMAR'), {
    target: { value: 'CONFIRMAR' },
  })
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar definitivamente' }))
  })
}

describe('Borrar una conversación desde su detalle', () => {
  it('borra la caché y después vuelve a pedir la lista', async () => {
    await borrarDesdeElDetalle()
    expect(vi.mocked(apiClient.delete)).toHaveBeenCalledWith('/sessions/s1')
    expect(orden).toEqual(['borrar mabel-sessions-history', 'pedir la lista'])
  })

  it('si volver a pedir la lista falla, el borrado sigue y no queda nada sin atender', async () => {
    // Una función simple y no `vi.fn`: el espía atiende la promesa que devuelve
    // (guarda cómo terminó), y así no se vería que el detalle no la atiende.
    // Vitest falla la ejecución ante una promesa rechazada sin atender.
    useChatStore.setState({
      loadSessions: () => Promise.reject(new Error('sin red')),
    } as never)
    await borrarDesdeElDetalle()
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20))
    })
    expect(vi.mocked(apiClient.delete)).toHaveBeenCalledWith('/sessions/s1')
    expect(orden).toEqual(['borrar mabel-sessions-history'])
  })

  it('si no se pudo borrar, no borra nada', async () => {
    vi.mocked(apiClient.delete).mockRejectedValueOnce({ response: { status: 500 } })
    await borrarDesdeElDetalle()
    expect(orden).toEqual([])
  })
})
