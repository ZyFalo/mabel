import { Profiler } from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import StudentSidebarV3 from '../StudentSidebarV3'
import { useChatStore } from '../../../stores/chatStore'
import { usePreferencesStore } from '../../../stores/preferencesStore'

/**
 * Un token de la respuesta no repinta la barra lateral (E-5, cambio
 * `rendimiento`).
 *
 * Qué protege. La barra lateral está montada durante toda la conversación y se
 * suscribía al almacén del chat entero: cada token, que escribe
 * `streamingText`, la repintaba aunque no pinte nada de la respuesta. La
 * auditoría midió 300 repintados por cada 300 tokens. Ahora toma solo los
 * campos que pinta, con `useShallow`.
 *
 * Lo que se cuenta son los commits de React (`Profiler`), no el tiempo. Los
 * demás casos son los controles del otro lado: cada campo que la barra SÍ toma
 * tiene que seguir repintándola. Un selector al que se le cae un campo no da
 * ningún error, solo una pantalla que deja de actualizarse.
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
]

const PREFERENCIAS = {
  user_id: 'u1',
  save_history: true,
  ui_language: 'es',
  tts_voice: null,
  accessibility: {},
  checkin_enabled: true,
  preferred_chat_mode: 'chat',
}

let loadSessions: ReturnType<typeof vi.fn>
let renameSession: ReturnType<typeof vi.fn>

beforeEach(() => {
  loadSessions = vi.fn(async () => {})
  renameSession = vi.fn(async () => {})
  useChatStore.setState({
    sessions: SESIONES as never,
    isLoadingSessions: false,
    saveHistoryEnabled: true,
    isStreaming: false,
    streamingText: '',
    loadSessions,
    renameSession,
  } as never)
  usePreferencesStore.setState({
    preferences: PREFERENCIAS as never,
    loading: false,
    hasPreferences: true,
  })
})

/** Monta la barra dentro de un `Profiler` y cuenta los commits que le llegan. */
function montar() {
  const commits = { n: 0 }
  render(
    <MemoryRouter>
      <Profiler id="barra" onRender={() => (commits.n += 1)}>
        <StudentSidebarV3 open onToggle={vi.fn()} />
      </Profiler>
    </MemoryRouter>,
  )
  return commits
}

describe('La barra lateral durante una respuesta', () => {
  it('300 tokens no repintan la barra lateral', () => {
    const commits = montar()
    commits.n = 0

    // Una respuesta: empieza, llegan 300 tokens (uno por tarea, como por la
    // red: cada uno es su propio commit) y termina.
    act(() => useChatStore.setState({ isStreaming: true }))
    let texto = ''
    for (let i = 0; i < 300; i += 1) {
      texto += `palabra${i} `
      act(() => useChatStore.setState({ streamingText: texto }))
    }
    act(() => useChatStore.setState({ isStreaming: false, streamingText: '' }))

    expect(commits.n, 'la barra lateral se repintó con los tokens de la respuesta').toBe(0)
  })

  it('un título nuevo tras la respuesta llega a la barra lateral', () => {
    const commits = montar()
    expect(screen.queryByText('Nos pusimos al día')).not.toBeInTheDocument()
    commits.n = 0

    // El cierre de la respuesta trae `topic_hint` y el almacén reescribe la lista.
    act(() =>
      useChatStore.setState({
        sessions: [{ ...SESIONES[0], topic_hint: 'Nos pusimos al día' }, SESIONES[1]] as never,
      }),
    )

    expect(screen.getByText('Nos pusimos al día')).toBeInTheDocument()
    expect(commits.n, 'el título nuevo no repintó la barra').toBeGreaterThan(0)
  })

  it('la lista que aún se está cargando se ve, y se retira al llegar', () => {
    useChatStore.setState({ sessions: [], isLoadingSessions: false } as never)
    montar()
    expect(screen.getByText('Aún no tienes conversaciones.')).toBeInTheDocument()

    // Cargando y sin nada todavía: el aviso de «vacía» cede el sitio al esqueleto.
    act(() => useChatStore.setState({ isLoadingSessions: true }))
    expect(
      screen.queryByText('Aún no tienes conversaciones.'),
      '`isLoadingSessions` dejó de repintar la barra',
    ).not.toBeInTheDocument()

    act(() => useChatStore.setState({ isLoadingSessions: false }))
    expect(screen.getByText('Aún no tienes conversaciones.')).toBeInTheDocument()
  })

  it('apagar el historial se nota en la barra sin recargar', () => {
    // Sin preferencias cargadas, manda el valor del almacén del chat.
    usePreferencesStore.setState({ preferences: null, hasPreferences: false } as never)
    montar()
    expect(screen.queryByText('Historial desactivado')).not.toBeInTheDocument()

    act(() => useChatStore.setState({ saveHistoryEnabled: false }))
    expect(
      screen.getByText('Historial desactivado'),
      '`saveHistoryEnabled` dejó de repintar la barra',
    ).toBeInTheDocument()
  })

  it('pide la lista al montarse', () => {
    montar()
    expect(loadSessions, 'la barra no pidió sus conversaciones').toHaveBeenCalled()
  })

  it('cambiar el nombre de una conversación llama a la acción del almacén', () => {
    montar()
    const fila = screen
      .getByText('Dormir mejor')
      .closest('div[style*="position: relative"]') as HTMLElement
    fireEvent.mouseEnter(fila)
    fireEvent.click(screen.getAllByRole('button', { name: 'Opciones de esta conversación' })[0])
    fireEvent.click(screen.getByRole('menuitem', { name: 'Cambiar el nombre' }))

    const campo = screen.getByLabelText(/Nombre de la conversación/)
    fireEvent.change(campo, { target: { value: 'Dormir sin pantallas' } })
    fireEvent.submit(campo.closest('form') as HTMLFormElement)

    expect(renameSession).toHaveBeenCalledWith('s2', 'Dormir sin pantallas')
  })
})
