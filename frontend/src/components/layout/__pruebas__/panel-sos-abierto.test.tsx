import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useOutletContext } from 'react-router-dom'
import StudentLayout from '../StudentLayout'
import { useChatStore } from '../../../stores/chatStore'
import { usePreferencesStore } from '../../../stores/preferencesStore'
import type { StudentOutletContext } from '../../../types/studentOutlet'

/**
 * El diseño dice si el panel SOS está abierto, lo abra quien lo abra (2026-12-07,
 * MT-21 de las correcciones al manual).
 *
 * El chat y el modo voz solo callaban con `riskDetected`, la señal del turno con
 * riesgo: abierto con el botón, Mabel seguía hablando encima del panel y el modo
 * voz seguía escuchando. Ahora el diseño, que tiene el panel, pone `sosOpen` al
 * abrirlo, por el botón o por un turno, y lo quita al cerrarlo.
 */

vi.mock('../../../api/client', () => ({
  default: {
    get: vi.fn(() => Promise.resolve({ data: [] })),
    post: vi.fn(() => Promise.resolve({ data: {} })),
    patch: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
  },
}))
vi.mock('../../../api/sos', () => ({
  leerLineasDeAyuda: vi.fn(() => Promise.resolve([])),
  registrarPanelMostrado: vi.fn(() => Promise.resolve()),
}))

function PaginaConSos() {
  const { openCrisis } = useOutletContext<StudentOutletContext>()
  return (
    <button type="button" onClick={openCrisis}>
      Abrir SOS desde la página
    </button>
  )
}

beforeEach(() => {
  useChatStore.setState({
    sessions: [],
    isLoadingSessions: false,
    sosOpen: false,
    riskDetected: false,
    loadSessions: vi.fn(async () => {}),
  } as never)
  usePreferencesStore.setState({
    preferences: { user_id: 'u1', save_history: true, accessibility: {} } as never,
    loading: false,
    hasPreferences: true,
  })
})
afterEach(() => cleanup())

async function montar() {
  render(
    <MemoryRouter initialEntries={['/home']}>
      <Routes>
        <Route element={<StudentLayout />}>
          <Route path="/home" element={<PaginaConSos />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0))
  })
}

describe('El panel SOS abierto', () => {
  it('abrirlo con el botón lo dice a las pantallas, y cerrarlo también', async () => {
    await montar()
    expect(useChatStore.getState().sosOpen).toBe(false)

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Abrir SOS desde la página' }))
    })
    expect(useChatStore.getState().sosOpen).toBe(true)

    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: 'Cerrar' })[0])
    })
    expect(useChatStore.getState().sosOpen).toBe(false)
  })

  it('al salir del diseño con el panel abierto, queda cerrado', async () => {
    await montar()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Abrir SOS desde la página' }))
    })
    cleanup()
    expect(useChatStore.getState().sosOpen).toBe(false)
  })
})
