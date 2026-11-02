import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import useSondeoVisible from '../useSondeoVisible'
import {
  abrirLaPestanaOculta,
  mostrarLaPestana,
  ocultarLaPestana,
  restaurarLaPestana,
} from '../../test/pestana-visible'

/**
 * `useSondeoVisible`: el panel solo consulta por su cuenta con la pestaña
 * visible (PER2-05, cambio `rendimiento`).
 *
 * Qué protege. El Resumen refrescaba sus cifras cada 30 s y el contador del
 * menú cada 60 s con un `setInterval` que no miraba la visibilidad: con el panel
 * abierto en una pestaña de fondo salían unas 16 consultas agregadas por
 * minuto a la base de datos, para nadie. El gancho mantiene el intervalo solo
 * mientras la pestaña está visible, y al volver consulta en el acto.
 *
 * No consulta al montarse: la carga con la que cada pantalla se abre es suya y
 * no cambia.
 */

const INTERVALO = 30_000
const CINCO_MINUTOS = 5 * 60 * 1000

const avanzar = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

describe('useSondeoVisible', () => {
  let consulta: ReturnType<typeof vi.fn>

  beforeEach(() => {
    vi.useFakeTimers()
    consulta = vi.fn()
  })
  afterEach(() => {
    restaurarLaPestana()
    vi.useRealTimers()
  })

  it('con la pestaña visible consulta en cada intervalo', async () => {
    renderHook(() => useSondeoVisible(consulta, INTERVALO))

    await avanzar(CINCO_MINUTOS)

    expect(consulta).toHaveBeenCalledTimes(CINCO_MINUTOS / INTERVALO)
  })

  it('no consulta al montarse: la carga inicial es de quien lo usa', async () => {
    renderHook(() => useSondeoVisible(consulta, INTERVALO))

    await avanzar(INTERVALO - 1)

    expect(consulta).not.toHaveBeenCalled()
  })

  it('con la pestaña oculta no consulta', async () => {
    renderHook(() => useSondeoVisible(consulta, INTERVALO))
    await avanzar(INTERVALO)
    expect(consulta).toHaveBeenCalledTimes(1)

    act(() => ocultarLaPestana())
    await avanzar(CINCO_MINUTOS)

    expect(consulta, 'siguió consultando con la pestaña oculta').toHaveBeenCalledTimes(1)
  })

  it('una pantalla que se abre ya oculta no consulta hasta que se ve', async () => {
    abrirLaPestanaOculta()
    renderHook(() => useSondeoVisible(consulta, INTERVALO))

    await avanzar(CINCO_MINUTOS)

    expect(consulta, 'consultó con la pestaña oculta desde que se abrió').not.toHaveBeenCalled()
  })

  it('al volver refresca en el acto y reanuda', async () => {
    renderHook(() => useSondeoVisible(consulta, INTERVALO))
    act(() => ocultarLaPestana())
    await avanzar(CINCO_MINUTOS)
    expect(consulta).not.toHaveBeenCalled()

    act(() => mostrarLaPestana())
    expect(consulta, 'al volver no consultó en el acto').toHaveBeenCalledTimes(1)

    // Y reanuda su intervalo desde ahí.
    await avanzar(INTERVALO)
    expect(consulta, 'no reanudó el intervalo al volver').toHaveBeenCalledTimes(2)
    await avanzar(INTERVALO)
    expect(consulta).toHaveBeenCalledTimes(3)
  })

  it('una pantalla abierta oculta empieza a consultar cuando se ve', async () => {
    abrirLaPestanaOculta()
    renderHook(() => useSondeoVisible(consulta, INTERVALO))
    await avanzar(INTERVALO * 2)

    act(() => mostrarLaPestana())
    expect(consulta).toHaveBeenCalledTimes(1)
    await avanzar(INTERVALO * 2)
    expect(consulta).toHaveBeenCalledTimes(3)
  })

  it('un aviso de «visible» con la pestaña ya visible no duplica el intervalo', async () => {
    renderHook(() => useSondeoVisible(consulta, INTERVALO))

    // El navegador puede repetir el aviso; no hay nada que reanudar.
    act(() => mostrarLaPestana())
    act(() => mostrarLaPestana())
    expect(consulta, 'consultó sin haberse ocultado antes').not.toHaveBeenCalled()

    await avanzar(INTERVALO * 4)
    expect(consulta, 'dos intervalos corriendo a la vez').toHaveBeenCalledTimes(4)
  })

  it('volver antes de medio intervalo no consulta, y después sí', async () => {
    renderHook(() => useSondeoVisible(consulta, INTERVALO))
    await avanzar(INTERVALO / 3)

    act(() => ocultarLaPestana())
    await avanzar(1_000)
    act(() => mostrarLaPestana())
    expect(consulta, 'alternar de pestaña no debe consultar cada vez').not.toHaveBeenCalled()

    act(() => ocultarLaPestana())
    await avanzar(INTERVALO / 2)
    act(() => mostrarLaPestana())
    expect(consulta).toHaveBeenCalledTimes(1)
  })

  it('alternar de pestaña cada 5 s durante un minuto no multiplica las consultas', async () => {
    renderHook(() => useSondeoVisible(consulta, INTERVALO))
    for (let vuelta = 0; vuelta < 6; vuelta += 1) {
      act(() => ocultarLaPestana())
      await avanzar(5_000)
      act(() => mostrarLaPestana())
      await avanzar(5_000)
    }
    expect(consulta.mock.calls.length, 'una por vuelta serían 6').toBeLessThanOrEqual(3)
  })

  it('avisa al volver solo si estuvo oculta más de un intervalo, y antes de consultar', async () => {
    const orden: string[] = []
    const aviso = vi.fn(() => orden.push('aviso'))
    consulta.mockImplementation(() => orden.push('consulta'))
    renderHook(() => useSondeoVisible(consulta, INTERVALO, aviso))

    act(() => ocultarLaPestana())
    await avanzar(INTERVALO)
    act(() => mostrarLaPestana())
    expect(aviso, 'un intervalo justo aún no es tarde').not.toHaveBeenCalled()

    act(() => ocultarLaPestana())
    await avanzar(INTERVALO + 1)
    act(() => mostrarLaPestana())
    expect(aviso).toHaveBeenCalledTimes(1)
    expect(orden.slice(-2)).toEqual(['aviso', 'consulta'])
  })

  it('una consulta que falla al volver no detiene el sondeo', async () => {
    const errorEnConsola = vi.spyOn(console, 'error').mockImplementation(() => {})
    const falla = vi.fn(() => {
      throw new Error('fallo')
    })
    renderHook(() => useSondeoVisible(falla, INTERVALO))

    act(() => ocultarLaPestana())
    await avanzar(INTERVALO)
    act(() => mostrarLaPestana())
    expect(falla).toHaveBeenCalledTimes(1)

    await avanzar(INTERVALO)
    expect(falla, 'el sondeo se paró tras el fallo').toHaveBeenCalledTimes(2)
    errorEnConsola.mockRestore()
  })

  it('una promesa rechazada no queda sin atender', async () => {
    const errorEnConsola = vi.spyOn(console, 'error').mockImplementation(() => {})
    const falla = vi.fn(() => Promise.reject(new Error('fallo')))
    renderHook(() => useSondeoVisible(falla, INTERVALO))

    await avanzar(INTERVALO)

    expect(falla).toHaveBeenCalledTimes(1)
    expect(errorEnConsola).toHaveBeenCalled()
    errorEnConsola.mockRestore()
  })

  it('usa siempre la consulta más reciente, sin reiniciar el intervalo', async () => {
    const primera = vi.fn()
    const segunda = vi.fn()
    const { rerender } = renderHook(({ c }) => useSondeoVisible(c, INTERVALO), {
      initialProps: { c: primera as () => void },
    })
    await avanzar(INTERVALO / 2)

    // Una consulta nueva en medio de la espera (un callback que cambia de
    // identidad en cada pintado) ni reinicia la cuenta ni se pierde.
    rerender({ c: segunda as () => void })
    await avanzar(INTERVALO / 2)

    expect(primera).not.toHaveBeenCalled()
    expect(segunda, 'el intervalo se reinició al cambiar la consulta').toHaveBeenCalledTimes(1)
  })

  it('al desmontarse deja de consultar y de escuchar la pestaña', async () => {
    const { unmount } = renderHook(() => useSondeoVisible(consulta, INTERVALO))
    await avanzar(INTERVALO)
    expect(consulta).toHaveBeenCalledTimes(1)

    unmount()
    await avanzar(CINCO_MINUTOS)
    act(() => ocultarLaPestana())
    act(() => mostrarLaPestana())

    expect(consulta, 'siguió consultando después de desmontarse').toHaveBeenCalledTimes(1)
  })
})
