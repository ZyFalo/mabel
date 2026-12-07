import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { REINTENTO_SIN_RED_MS, useReintentoSinRed } from '../useReintentoSinRed'

/**
 * El reintento de lo que no se pudo comprobar sin red (2026-12-07).
 *
 * Un solo intento al volver la red no bastaba: el evento llega a menudo antes
 * de que la conexión funcione, ese intento falla y la comprobación se quedaba
 * pendiente hasta recargar. Ahora se reintenta al volver la red y, mientras hay
 * red, cada 20 s; sin red no se pide nada, no se empieza otro intento mientras
 * el anterior siga en curso, y al dejar de estar activo se para.
 */

let enLinea = true

beforeEach(() => {
  vi.useFakeTimers()
  enLinea = true
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => enLinea)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const resuelto = () => vi.fn(() => Promise.resolve())

describe('useReintentoSinRed', () => {
  it('reintenta al volver la red', () => {
    const reintentar = resuelto()
    renderHook(() => useReintentoSinRed(true, reintentar))
    window.dispatchEvent(new Event('online'))
    expect(reintentar).toHaveBeenCalledTimes(1)
  })

  it('con red, reintenta cada 20 s aunque el evento ya haya pasado', async () => {
    const reintentar = resuelto()
    renderHook(() => useReintentoSinRed(true, reintentar))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(REINTENTO_SIN_RED_MS)
      await vi.advanceTimersByTimeAsync(REINTENTO_SIN_RED_MS)
    })
    expect(reintentar).toHaveBeenCalledTimes(2)
  })

  it('no empieza otro intento mientras el anterior sigue en curso', async () => {
    let terminar: () => void = () => {}
    const reintentar = vi.fn(
      () =>
        new Promise<void>((r) => {
          terminar = r
        }),
    )
    renderHook(() => useReintentoSinRed(true, reintentar))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(REINTENTO_SIN_RED_MS * 3)
    })
    expect(reintentar).toHaveBeenCalledTimes(1)
    await act(async () => {
      terminar()
      await vi.advanceTimersByTimeAsync(REINTENTO_SIN_RED_MS)
    })
    expect(reintentar).toHaveBeenCalledTimes(2)
  })

  it('un intento que falla no detiene los siguientes', async () => {
    const reintentar = vi.fn(() => Promise.reject(new Error('sin red')))
    renderHook(() => useReintentoSinRed(true, reintentar))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(REINTENTO_SIN_RED_MS * 2)
    })
    expect(reintentar).toHaveBeenCalledTimes(2)
  })

  it('sin red no pide nada', async () => {
    enLinea = false
    const reintentar = resuelto()
    renderHook(() => useReintentoSinRed(true, reintentar))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(REINTENTO_SIN_RED_MS * 3)
    })
    expect(reintentar).not.toHaveBeenCalled()
  })

  it('inactivo, o al dejar de estarlo, no reintenta', async () => {
    const reintentar = resuelto()
    const { rerender } = renderHook(({ activo }) => useReintentoSinRed(activo, reintentar), {
      initialProps: { activo: true },
    })
    rerender({ activo: false })
    window.dispatchEvent(new Event('online'))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(REINTENTO_SIN_RED_MS * 2)
    })
    expect(reintentar).not.toHaveBeenCalled()
  })
})
