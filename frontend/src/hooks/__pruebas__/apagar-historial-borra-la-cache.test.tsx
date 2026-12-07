import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { useHistorialYAlcance } from '../useHistorialYAlcance'
import { apagarElHistorial } from '../../api/controlDeDatos'
import { useChatStore } from '../../stores/chatStore'

/**
 * Apagar el historial borra las cachés de la API (2026-12-07).
 *
 * Apagarlo oculta o borra las conversaciones en el servidor, pero el navegador
 * seguía guardando sus mensajes hasta siete días: sin red se podían releer. Ahora
 * se borran antes de volver a pedir la lista, y lo único que queda es esa lista
 * nueva. Si apagarlo falla, no se borra nada.
 */

vi.mock('../../api/controlDeDatos', () => ({
  apagarElHistorial: vi.fn(),
  reactivarElHistorial: vi.fn(),
}))
vi.mock('../../api/consentimiento', () => ({
  leerSituacionDelConsentimiento: vi.fn(() => new Promise(() => {})),
}))
vi.mock('../../api/preferencias', () => ({
  leerPreferencias: vi.fn(() => Promise.resolve({ user_id: 'u1', save_history: false })),
  guardarPreferencias: vi.fn(),
}))

const apagar = vi.mocked(apagarElHistorial)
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
    loadSessions: vi.fn(async () => {
      orden.push('pedir la lista')
    }),
  } as never)
})
afterEach(() => vi.unstubAllGlobals())

async function confirmarApagado() {
  const { result } = renderHook(() => useHistorialYAlcance(false))
  await act(async () => {
    await result.current.handleConfirmHideHistory()
  })
}

describe('Apagar el historial', () => {
  it('borra las cachés de la API antes de volver a pedir la lista', async () => {
    apagar.mockResolvedValue({ behavior: 'soft_hide', affected_sessions: 2 } as never)
    await confirmarApagado()
    expect(orden).toEqual(['borrar mabel-sessions-history', 'pedir la lista'])
  })

  it('si apagarlo falla, no borra nada', async () => {
    apagar.mockRejectedValue({ response: { status: 500 } })
    await confirmarApagado()
    expect(orden).toEqual([])
  })
})
