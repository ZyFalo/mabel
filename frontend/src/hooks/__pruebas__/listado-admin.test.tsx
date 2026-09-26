import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, waitFor, act } from '@testing-library/react'
import { useCallback, useState } from 'react'

import { useListadoAdmin, useValorRetrasado } from '../useListadoAdmin'
import apiClient from '../../api/client'

/**
 * La máquina de listado del panel.
 *
 * Qué protege. Sustituye a cuatro copias (Users, Reports, AuditLogs,
 * SafetyEvents) que ya habían divergido: solo una tenía el retraso del campo
 * de texto, y las cuatro confunden «falló» con «no hay nada». Las pruebas de
 * aquí fijan justo esas dos cosas, porque son las que se pierden al copiar.
 */

vi.mock('../../api/client', () => ({
  default: { get: vi.fn() },
}))

const pedir = vi.mocked(apiClient.get)

describe('useListadoAdmin', () => {
  beforeEach(() => vi.clearAllMocks())

  function montar(mensaje = 'No se pudo cargar la lista.') {
    return renderHook(() => {
      // Envuelto como debe hacerlo quien lo consuma: identidad estable.
      const construirParametros = useCallback(() => ({ page: 1, page_size: 20 }), [])
      return useListadoAdmin<{ items: string[] }>({
        ruta: '/admin/users',
        construirParametros,
        mensajeDeError: mensaje,
      })
    })
  }

  it('pide al montar y entrega lo que responde el servidor', async () => {
    pedir.mockResolvedValueOnce({ data: { items: ['a', 'b'] } })
    const { result } = montar()

    await waitFor(() => expect(result.current.cargando).toBe(false))
    expect(result.current.datos).toEqual({ items: ['a', 'b'] })
    expect(result.current.error).toBeNull()
    expect(pedir).toHaveBeenCalledWith('/admin/users', { params: { page: 1, page_size: 20 } })
  })

  it('cuando falla, «no se pudo preguntar» NO se confunde con «no hay nada»', async () => {
    // Este es el defecto que arrastran las cuatro páginas: hacen
    // `rows={data?.items ?? []}` y la tabla pinta «Todavía no hay ninguna
    // cuenta registrada» debajo del banner rojo. Quien mira concluye que la
    // plataforma está vacía cuando en realidad el servidor no contestó.
    //
    // OJO al montaje: hay que cargar datos BUENOS primero y fallar después.
    // La primera versión de esta prueba fallaba en la carga inicial y daba
    // verde igual, porque `datos` ya nacía en `null` — no comprobaba nada.
    // Lo cazó la mutación de `setDatos(null)`, que no tumbó ni un caso.
    pedir.mockResolvedValueOnce({ data: { items: ['a', 'b'] } })
    const { result } = montar('No se pudo cargar la lista de usuarios.')
    await waitFor(() => expect(result.current.datos).not.toBeNull())

    pedir.mockRejectedValueOnce(new Error('caído'))
    await act(async () => {
      await result.current.recargar()
    })

    expect(result.current.error).toBe('No se pudo cargar la lista de usuarios.')
    expect(
      result.current.datos,
      'conservó los datos viejos tras fallar: la pantalla mostraría una lista que ya no es cierta',
    ).toBeNull()
  })

  it('un 422 de FastAPI no llega en crudo a la pantalla', async () => {
    // `detail` como array de objetos es lo que tumbaba la aplicación entera
    // a blanco: React no renderiza un array de objetos en un nodo de texto.
    pedir.mockRejectedValueOnce({
      response: { status: 422, data: { detail: [{ loc: ['query', 'page'], msg: 'no válido' }] } },
    })
    const { result } = montar()

    await waitFor(() => expect(result.current.error).not.toBeNull())
    expect(typeof result.current.error, 'el error no es una cadena de texto').toBe('string')
  })

  it('descarta una respuesta que llega después de otra más nueva', async () => {
    // Escribir en un filtro y cambiar otro acto seguido deja dos peticiones
    // en vuelo. Si la PRIMERA responde la última, su respuesta no puede
    // pisar a la fresca: la tabla enseñaría filas de filtros que ya no se
    // ven. Lo vigila `generacionRef` (PER2-06, auditoría del 2026-09-24).
    let resolverPrimera: (valor: unknown) => void = () => {}
    let resolverSegunda: (valor: unknown) => void = () => {}
    pedir
      .mockImplementationOnce(() => new Promise((r) => (resolverPrimera = r)) as never)
      .mockImplementationOnce(() => new Promise((r) => (resolverSegunda = r)) as never)

    const { result } = renderHook(() => {
      const [filtro, setFiltro] = useState('a')
      const construirParametros = useCallback(() => ({ q: filtro }), [filtro])
      const listado = useListadoAdmin<{ items: string[] }>({
        ruta: '/admin/users',
        construirParametros,
        mensajeDeError: 'No se pudo cargar la lista.',
      })
      return { ...listado, setFiltro }
    })

    act(() => result.current.setFiltro('b'))
    await waitFor(() => expect(pedir).toHaveBeenCalledTimes(2))

    await act(async () => resolverSegunda({ data: { items: ['de b'] } }))
    await act(async () => resolverPrimera({ data: { items: ['de a'] } }))

    expect(result.current.datos, 'la respuesta vieja pisó a la nueva').toEqual({ items: ['de b'] })
  })

  it('recargar vuelve a pedir, para después de una acción', async () => {
    pedir.mockResolvedValue({ data: { items: [] } })
    const { result } = montar()
    await waitFor(() => expect(result.current.cargando).toBe(false))
    expect(pedir).toHaveBeenCalledTimes(1)

    await act(async () => {
      await result.current.recargar()
    })
    expect(pedir).toHaveBeenCalledTimes(2)
  })

  it('con parámetros estables NO pide una vez por cada render', async () => {
    // Si `construirParametros` entra en las dependencias sin envolver, esto
    // se convierte en un bucle de peticiones. Es la trampa que documenta
    // AuditLogs y la razón de que el contrato exija `useCallback`.
    pedir.mockResolvedValue({ data: { items: [] } })
    const { result, rerender } = montar()
    await waitFor(() => expect(result.current.cargando).toBe(false))

    rerender()
    rerender()
    rerender()

    expect(pedir, 'repitió la consulta en cada render').toHaveBeenCalledTimes(1)
  })

  describe('fusionar — la fila que acaba de cambiar, sin esperar al servidor', () => {
    it('cambia lo que hay en pantalla al momento', async () => {
      pedir.mockResolvedValueOnce({ data: { items: ['viejo', 'otro'] } })
      const { result } = montar()
      await waitFor(() => expect(result.current.datos).not.toBeNull())

      act(() => {
        result.current.fusionar((anterior) => ({
          items: anterior.items.map((i) => (i === 'viejo' ? 'nuevo' : i)),
        }))
      })

      expect(result.current.datos).toEqual({ items: ['nuevo', 'otro'] })
    })

    it('NO pide al servidor: de eso se encarga `recargar`', async () => {
      pedir.mockResolvedValueOnce({ data: { items: ['a'] } })
      const { result } = montar()
      await waitFor(() => expect(result.current.datos).not.toBeNull())
      expect(pedir).toHaveBeenCalledTimes(1)

      act(() => {
        result.current.fusionar((a) => a)
      })
      expect(pedir).toHaveBeenCalledTimes(1)
    })

    it('sin datos todavía, se ignora en silencio', async () => {
      // Puede llegar antes de la primera respuesta, o después de un fallo.
      // Inventarse un objeto aquí pintaría una fila suelta sin su total ni
      // su paginación.
      pedir.mockRejectedValueOnce(new Error('caído'))
      const { result } = montar()
      await waitFor(() => expect(result.current.error).not.toBeNull())

      act(() => {
        result.current.fusionar(() => ({ items: ['inventado'] }))
      })

      expect(result.current.datos, 'se inventó datos donde no los había').toBeNull()
    })
  })

  it('con `activo` en falso no pide nada', async () => {
    const { result } = renderHook(() => {
      const construirParametros = useCallback(() => ({}), [])
      return useListadoAdmin({
        ruta: '/admin/users',
        construirParametros,
        mensajeDeError: 'x',
        activo: false,
      })
    })

    await waitFor(() => expect(result.current.cargando).toBe(false))
    expect(pedir).not.toHaveBeenCalled()
  })
})

describe('useValorRetrasado', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('devuelve el valor inicial de inmediato', () => {
    const { result } = renderHook(() => useValorRetrasado('inicial', 350))
    expect(result.current).toBe('inicial')
  })

  it('no propaga mientras se sigue escribiendo, y al parar entrega lo último', () => {
    // Nueve teclas, una consulta. Sin esto son diez: el número que AuditLogs
    // midió antes de ponerle el retraso.
    const { result } = renderHook(() => {
      const [texto, setTexto] = useState('')
      const retrasado = useValorRetrasado(texto, 350)
      return { retrasado, setTexto }
    })

    for (const letra of 'andrea@u') {
      act(() => result.current.setTexto((v: string) => v + letra))
      act(() => {
        vi.advanceTimersByTime(100) // sigue escribiendo: nunca llega a 350
      })
    }
    expect(result.current.retrasado, 'propagó a media escritura').toBe('')

    act(() => {
      vi.advanceTimersByTime(350)
    })
    expect(result.current.retrasado).toBe('andrea@u')
  })
})
