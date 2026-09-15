import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { useAutoguardado } from '../useAutoguardado'

/**
 * Las cuatro trampas del guardado sin botón, una por prueba. Ninguna se
 * ve probando el hook «a ojo» en el navegador: las tres primeras piden
 * pulsar dos controles en menos de un segundo, y la cuarta pide cerrar
 * el panel justo en ese hueco.
 */
describe('useAutoguardado', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('agrupa lo que se toca seguido en una sola petición', async () => {
    const persistir = vi.fn().mockResolvedValue(undefined)
    const { result } = renderHook(() => useAutoguardado({ persistir, esperaMs: 700 }))

    act(() => {
      result.current.programar({ a: 1 })
      result.current.programar({ b: 2 })
      result.current.programar({ c: 3 })
    })
    await act(async () => {
      vi.advanceTimersByTime(700)
    })

    expect(persistir).toHaveBeenCalledTimes(1)
    expect(persistir).toHaveBeenCalledWith({ a: 1, b: 2, c: 3 })
  })

  it('el último valor de un mismo campo es el que se guarda', async () => {
    // Encender y apagar el mismo interruptor deprisa no puede acabar
    // guardando el estado intermedio.
    const persistir = vi.fn().mockResolvedValue(undefined)
    const { result } = renderHook(() => useAutoguardado({ persistir, esperaMs: 700 }))

    act(() => {
      result.current.programar({ voz: true })
      result.current.programar({ voz: false })
    })
    await act(async () => {
      vi.advanceTimersByTime(700)
    })

    expect(persistir).toHaveBeenCalledWith({ voz: false })
  })

  it('nunca hay dos peticiones en vuelo, y lo de en medio no se pierde', async () => {
    // Es la carrera que dejaría guardado lo contrario de lo que se ve:
    // si la primera petición aún vuela, la segunda tiene que esperarla.
    let resolverPrimera: () => void = () => {}
    const persistir = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<void>((r) => {
            resolverPrimera = r
          }),
      )
      .mockResolvedValue(undefined)

    const { result } = renderHook(() => useAutoguardado({ persistir, esperaMs: 700 }))

    act(() => result.current.programar({ a: 1 }))
    await act(async () => {
      vi.advanceTimersByTime(700)
    })
    expect(persistir).toHaveBeenCalledTimes(1)

    // El estudiante toca otro control mientras la primera sigue en vuelo.
    act(() => result.current.programar({ b: 2 }))
    await act(async () => {
      vi.advanceTimersByTime(700)
    })
    expect(persistir, 'la segunda no puede salir mientras vuela la primera').toHaveBeenCalledTimes(
      1,
    )

    await act(async () => {
      resolverPrimera()
    })

    expect(persistir).toHaveBeenCalledTimes(2)
    expect(persistir).toHaveBeenLastCalledWith({ b: 2 })
  })

  it('cerrar el panel no se traga el cambio recién hecho', async () => {
    const persistir = vi.fn().mockResolvedValue(undefined)
    const { result } = renderHook(() => useAutoguardado({ persistir, esperaMs: 700 }))

    act(() => result.current.programar({ a: 1 }))
    // Sin llegar a los 700 ms: se cierra Ajustes.
    await act(async () => {
      result.current.vaciar()
    })

    expect(persistir).toHaveBeenCalledWith({ a: 1 })
  })

  it('avisa una sola vez por lote, no una por control', async () => {
    const persistir = vi.fn().mockResolvedValue(undefined)
    const alGuardar = vi.fn()
    const { result } = renderHook(() => useAutoguardado({ persistir, alGuardar, esperaMs: 700 }))

    act(() => {
      result.current.programar({ a: 1 })
      result.current.programar({ b: 2 })
    })
    await act(async () => {
      vi.advanceTimersByTime(700)
    })

    expect(alGuardar).toHaveBeenCalledTimes(1)
  })

  it('un fallo se reporta y no bloquea los guardados siguientes', async () => {
    const persistir = vi
      .fn()
      .mockRejectedValueOnce(new Error('sin red'))
      .mockResolvedValue(undefined)
    const alFallar = vi.fn()
    const { result } = renderHook(() => useAutoguardado({ persistir, alFallar, esperaMs: 700 }))

    act(() => result.current.programar({ a: 1 }))
    await act(async () => {
      vi.advanceTimersByTime(700)
    })
    expect(alFallar).toHaveBeenCalledTimes(1)

    act(() => result.current.programar({ a: 2 }))
    await act(async () => {
      vi.advanceTimersByTime(700)
    })
    expect(persistir).toHaveBeenCalledTimes(2)
  })
})
