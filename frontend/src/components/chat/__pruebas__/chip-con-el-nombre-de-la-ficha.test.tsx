import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, render, renderHook, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import LlmStatusChip from '../LlmStatusChip'
import useLlmPrewarm from '../../../hooks/useLlmPrewarm'
import apiClient from '../../../api/client'

/**
 * El chip de estado del Resumen dice el motor activo con el nombre de su ficha
 * (cambio `motores-declarados`).
 *
 * Qué protege. Hasta el 2026-10-17 el chip tenía su propia tabla de nombres
 * (`PROVIDER_LABEL`), con los dos motores de entonces: un motor nuevo se habría
 * pintado sin nombre, y el sondeo descartaba cualquier id que no conociera. Ahora
 * el servidor manda, solo al administrador, el nombre que declara la ficha
 * (`provider_label` de `/llm/health`), y el cliente lo pinta tal cual.
 */

vi.mock('../../../api/client', () => ({
  default: { get: vi.fn() },
}))

const pedir = vi.mocked(apiClient.get)

describe('El chip con el nombre de la ficha', () => {
  beforeEach(() => {
    pedir.mockReset()
    localStorage.setItem('mabel_token', 'token')
  })

  afterEach(() => {
    cleanup()
    localStorage.clear()
  })

  it('el sondeo toma el nombre que declara la ficha, no el id', async () => {
    pedir.mockResolvedValue({
      data: { status: 'warm', provider: 'motor_zeta', provider_label: 'Motor Zeta de prueba' },
    })

    const { result } = renderHook(() => useLlmPrewarm())

    await waitFor(() => expect(result.current.provider).toBe('Motor Zeta de prueba'))
  })

  it('sin nombre de la ficha, no inventa ninguno', async () => {
    pedir.mockResolvedValue({ data: { status: 'warm', provider: 'motor_zeta' } })

    const { result } = renderHook(() => useLlmPrewarm())

    await waitFor(() => expect(result.current.status).toBe('warm'))
    expect(result.current.provider).toBeNull()
  })

  it('el chip dice «Motor activo» con ese nombre', async () => {
    const usuario = userEvent.setup()
    render(<LlmStatusChip status="warm" provider="Motor Zeta de prueba" />)

    const boton = screen.getByRole('button')
    expect(boton).toHaveAccessibleName(
      expect.stringContaining('Motor activo: Motor Zeta de prueba.'),
    )
    await usuario.click(boton)

    expect(screen.getByRole('dialog')).toHaveTextContent('Motor activo: Motor Zeta de prueba')
  })
})
