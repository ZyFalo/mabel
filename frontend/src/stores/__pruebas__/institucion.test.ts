import { describe, it, expect, vi, beforeEach } from 'vitest'

import apiClient from '../../api/client'
import { INSTITUCION } from '../../constants/institucion'
import { useInstitucionStore } from '../institucionStore'

/**
 * El almacén de los dominios de correo (cambio `institucion-en-un-sitio`, D4).
 *
 * Qué protege. `INSTITUTIONAL_EMAIL_DOMAINS` existe para cambiar por despliegue,
 * así que el cliente toma los dominios de la API; y como la pantalla de registro
 * no puede esperar ni mostrar un error por esto, parte de los del archivo y los
 * conserva si la API falla. Aquí: se toma lo que contesta el servidor, se pide
 * una sola vez, y NADA de lo que pueda salir mal (red, 500, una respuesta rara)
 * se vuelve una excepción ni un mensaje.
 */

vi.mock('../../api/client', () => ({
  default: { get: vi.fn() },
}))

const DEL_ARCHIVO = [...INSTITUCION.dominiosDeCorreo]

function reiniciar() {
  useInstitucionStore.setState({ dominiosDeCorreo: [...DEL_ARCHIVO], estado: 'sin_cargar' })
}

describe('institucionStore', () => {
  beforeEach(() => {
    reiniciar()
    vi.mocked(apiClient.get).mockReset()
  })

  it('parte de los dominios del archivo de la institución', () => {
    expect(useInstitucionStore.getState().dominiosDeCorreo).toEqual(DEL_ARCHIVO)
  })

  it('toma los dominios que contesta la API', async () => {
    vi.mocked(apiClient.get).mockResolvedValue({
      data: { email_domains: ['academia.umb.edu.co', 'Otra.edu.co'] },
    } as never)

    await useInstitucionStore.getState().cargar()

    expect(apiClient.get).toHaveBeenCalledWith('/system-config/institution')
    expect(useInstitucionStore.getState().dominiosDeCorreo).toEqual([
      'academia.umb.edu.co',
      'otra.edu.co',
    ])
    expect(useInstitucionStore.getState().estado).toBe('lista')
  })

  it('pide los dominios una sola vez, aunque se llame varias', async () => {
    vi.mocked(apiClient.get).mockResolvedValue({ data: { email_domains: ['a.edu.co'] } } as never)

    await Promise.all([
      useInstitucionStore.getState().cargar(),
      useInstitucionStore.getState().cargar(),
    ])
    await useInstitucionStore.getState().cargar()

    expect(apiClient.get).toHaveBeenCalledTimes(1)
  })

  it('tras un fallo, la siguiente pantalla vuelve a preguntar y toma los del servidor', async () => {
    vi.mocked(apiClient.get).mockRejectedValueOnce(new Error('sin red'))
    await useInstitucionStore.getState().cargar()
    expect(useInstitucionStore.getState().dominiosDeCorreo).toEqual(DEL_ARCHIVO)

    vi.mocked(apiClient.get).mockResolvedValueOnce({
      data: { email_domains: ['a.edu.co', 'b.edu.co'] },
    })
    await useInstitucionStore.getState().cargar()

    expect(apiClient.get).toHaveBeenCalledTimes(2)
    expect(useInstitucionStore.getState().dominiosDeCorreo).toEqual(['a.edu.co', 'b.edu.co'])
    expect(useInstitucionStore.getState().estado).toBe('lista')
  })

  it('si la API falla, conserva los del archivo y no lanza nada', async () => {
    vi.mocked(apiClient.get).mockRejectedValue(new Error('sin red'))

    await expect(useInstitucionStore.getState().cargar()).resolves.toBeUndefined()

    expect(useInstitucionStore.getState().dominiosDeCorreo).toEqual(DEL_ARCHIVO)
    expect(useInstitucionStore.getState().estado).toBe('sin_cargar')
  })

  it.each([
    ['una lista vacía', { email_domains: [] }],
    ['algo que no es una lista', { email_domains: 'a.edu.co' }],
    ['una lista con algo que no es texto', { email_domains: ['a.edu.co', 3] }],
    ['una lista con un texto vacío', { email_domains: ['a.edu.co', '  '] }],
    ['sin el campo', {}],
    ['sin cuerpo', null],
  ])('si la API responde %s, conserva los del archivo', async (_nombre, cuerpo) => {
    vi.mocked(apiClient.get).mockResolvedValue({ data: cuerpo } as never)

    await useInstitucionStore.getState().cargar()

    expect(useInstitucionStore.getState().dominiosDeCorreo).toEqual(DEL_ARCHIVO)
  })

  it('si el cliente HTTP ni siquiera tiene la función, tampoco se rompe', async () => {
    // Como en las pruebas de pantallas que simulan `apiClient` solo con `patch`.
    const original = apiClient.get
    ;(apiClient as { get?: unknown }).get = undefined
    try {
      await expect(useInstitucionStore.getState().cargar()).resolves.toBeUndefined()
      expect(useInstitucionStore.getState().dominiosDeCorreo).toEqual(DEL_ARCHIVO)
    } finally {
      apiClient.get = original
    }
  })
})
