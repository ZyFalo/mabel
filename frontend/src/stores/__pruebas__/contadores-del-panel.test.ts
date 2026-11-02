import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

import apiClient from '../../api/client'
import { useAdminStore } from '../adminStore'
import { useAuthStore, type UserRole } from '../authStore'

/**
 * Los contadores del panel nunca afirman que no hay nada pendiente con una
 * medida vieja o fallida (revisión de código de la rama `repaso-del-panel`,
 * hallazgo 3).
 *
 * Qué protege. La cola decía «Nada sin revisar» en verde con un cero que ya no
 * valía: el estado de «medido» solo pasaba de no a sí, así que un sondeo que
 * fallaba después de un cero lo dejaba en pie, y en la misma pestaña la cuenta
 * siguiente heredaba lo medido para la anterior.
 */

vi.mock('../../api/client', () => ({ default: { get: vi.fn() } }))

const pedir = vi.mocked(apiClient.get)

function como(id: string, role: UserRole) {
  useAuthStore.setState({
    token: `token-${id}`,
    isAuthenticated: true,
    user: { id, email: `${id}@academia.umb.edu.co`, display_name: id, role },
  })
}

function responder(datos: Record<string, unknown>) {
  pedir.mockResolvedValueOnce({ data: datos })
}

const estado = () => useAdminStore.getState()

describe('Los contadores del panel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useAuthStore.setState({ token: null, isAuthenticated: false, user: null })
    useAdminStore.getState().reiniciarContadores()
  })
  afterEach(() => {
    useAuthStore.setState({ token: null, isAuthenticated: false, user: null })
  })

  it('una respuesta atrasada no pisa la cifra de la medida más reciente', async () => {
    como('a-1', 'admin')
    let responderLaVieja: (valor: unknown) => void = () => {}
    pedir.mockReturnValueOnce(
      new Promise((resolver) => {
        responderLaVieja = resolver
      }) as never,
    )
    const vieja = estado().fetchOnce()

    responder({ safety_events_active: 0, reports_pending: 0 })
    await estado().fetchOnce()
    expect(estado().activeSafetyEvents).toBe(0)

    responderLaVieja({ data: { safety_events_active: 3, reports_pending: 1 } })
    await vieja

    expect(estado().activeSafetyEvents, 'la respuesta vieja pisó la nueva').toBe(0)
    expect(estado().estadoDeLosContadores).toBe('medidos')
  })

  it('un fallo atrasado tampoco tumba la medida más reciente', async () => {
    como('a-1', 'admin')
    let fallarLaVieja: (error: unknown) => void = () => {}
    pedir.mockReturnValueOnce(
      new Promise((_, rechazar) => {
        fallarLaVieja = rechazar
      }) as never,
    )
    const vieja = estado().fetchOnce()

    responder({ safety_events_active: 2, reports_pending: 0 })
    await estado().fetchOnce()

    fallarLaVieja(new Error('sin red'))
    await vieja

    expect(estado().activeSafetyEvents).toBe(2)
    expect(estado().estadoDeLosContadores).toBe('medidos')
  })

  it('un sondeo que falla después de un cero deja de afirmar el cero', async () => {
    como('a-1', 'admin')
    responder({ safety_events_active: 0, reports_pending: 0 })
    await estado().fetchOnce()
    expect(estado().estadoDeLosContadores).toBe('medidos')

    pedir.mockRejectedValueOnce(new Error('caída simulada'))
    await estado().fetchOnce()
    expect(estado().estadoDeLosContadores).toBe('fallo')
  })

  it('una respuesta sin la cifra no es una medida', async () => {
    como('a-1', 'admin')
    responder({ safety_events_active: null, reports_pending: 0 })
    await estado().fetchOnce()
    expect(estado().estadoDeLosContadores).toBe('fallo')
  })

  it('revisión clínica: el fallo de su contador también se dice', async () => {
    como('r-1', 'clinical_reviewer')
    responder({ count: 0 })
    await estado().fetchOnce()
    expect(estado().estadoDeLosContadores).toBe('medidos')
    pedir.mockRejectedValueOnce(new Error('caída simulada'))
    await estado().fetchOnce()
    expect(estado().estadoDeLosContadores).toBe('fallo')
  })

  it('al entrar otra cuenta o cerrar la sesión, lo medido para la anterior no vale', async () => {
    como('a-1', 'admin')
    responder({ safety_events_active: 3, reports_pending: 1 })
    await estado().fetchOnce()
    expect(estado().activeSafetyEvents).toBe(3)

    como('r-2', 'clinical_reviewer')
    expect(estado().estadoDeLosContadores).toBe('sin-medir')
    expect(estado().activeSafetyEvents).toBe(0)
    expect(estado().pendingReports).toBe(0)

    responder({ count: 5 })
    await estado().fetchOnce()
    expect(estado().activeSafetyEvents).toBe(5)
    useAuthStore.setState({ token: null, isAuthenticated: false, user: null })
    expect(estado().estadoDeLosContadores).toBe('sin-medir')
    expect(estado().activeSafetyEvents).toBe(0)
  })

  it('la respuesta que llega cuando ya entró otra cuenta se descarta', async () => {
    como('a-1', 'admin')
    let soltar: (valor: unknown) => void = () => {}
    pedir.mockImplementationOnce(
      () =>
        new Promise((resolver) => {
          soltar = resolver
        }),
    )
    const enCurso = estado().fetchOnce()
    como('r-2', 'clinical_reviewer')
    soltar({ data: { safety_events_active: 9, reports_pending: 9 } })
    await enCurso
    expect(estado().activeSafetyEvents).toBe(0)
    expect(estado().estadoDeLosContadores).toBe('sin-medir')
  })
})
