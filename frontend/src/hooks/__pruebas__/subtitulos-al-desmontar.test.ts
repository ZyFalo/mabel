import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import useSubtitles from '../useSubtitles'

/**
 * Al desmontarse, `useSubtitles` no deja ningún temporizador vivo.
 *
 * El intervalo de la estimación (cada 60 ms) y la cola del final seguían
 * corriendo cuando se cerraba la pantalla mientras Mabel leía, y llamaban a
 * `setCurrentWordIndex` sobre un componente que ya no existía. En las pruebas
 * eso salía como «window is not defined» después de cerrar el entorno, y
 * vitest terminaba con código 1 aunque todas las pruebas pasaran.
 */
describe('useSubtitles al desmontarse', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('cancela el intervalo de la estimación', () => {
    const { result, unmount } = renderHook(() => useSubtitles())
    act(() => {
      result.current.startSubtitles('hola, ¿cómo te sientes hoy después de clase?')
    })
    expect(vi.getTimerCount()).toBe(1)

    unmount()

    expect(vi.getTimerCount()).toBe(0)
  })

  it('cancela la cola del final', () => {
    const { result, unmount } = renderHook(() => useSubtitles())
    act(() => {
      result.current.startSubtitles('una respuesta corta')
      result.current.finishSubtitles()
    })
    expect(vi.getTimerCount()).toBe(1)

    unmount()

    expect(vi.getTimerCount()).toBe(0)
  })
})
