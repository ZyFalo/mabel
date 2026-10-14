import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import Config from '../Config'
import apiClient from '../../../api/client'

/**
 * El editor de líneas de Configuración guarda lo que el backend admite.
 *
 * Qué protege. El editor exigía de 7 a 12 dígitos mientras el backend ya
 * admitía las líneas cortas de tres: la 123, la 106 y la 155 que nombra el
 * prompt fijo del fine-tune no se podían guardar desde el panel, y el PO
 * decidió (2026-09-26) que las líneas se guardan desde aquí. La regla es la
 * de `utils/lineasMarcables.ts`, la misma del panel SOS y del backend.
 */

vi.mock('../../../api/client', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(() => Promise.resolve({ data: {} })),
    patch: vi.fn(() => Promise.resolve({ data: {} })),
    delete: vi.fn(() => Promise.resolve({ data: {} })),
  },
}))

const pedir = vi.mocked(apiClient.get)
const guardar = vi.mocked(apiClient.patch)

const LINEAS_GUARDADAS = [{ name: 'Línea 106 — Apoyo psicológico', number: '106' }]

const RESPUESTAS: Record<string, unknown> = {
  '/admin/config': [
    { key: 'sos_hotline_numbers', value: LINEAS_GUARDADAS, updated_at: null },
    { key: 'safety_keywords', value: [{ keyword: 'suicidio', critical: true }], updated_at: null },
  ],
  '/admin/consent-versions': [],
}

/** La tarjeta de la sección 03, donde vive el editor de líneas. */
async function seccionDeLineas(): Promise<HTMLElement> {
  const boton = await screen.findByRole('button', { name: /agregar línea/i })
  const seccion = boton.closest('section')
  if (!seccion) throw new Error('no encontré la sección de líneas de crisis')
  return seccion as HTMLElement
}

async function anadirLinea(nombre: string, numero: string) {
  const usuario = userEvent.setup()
  const seccion = await seccionDeLineas()
  await usuario.click(within(seccion).getByRole('button', { name: /agregar línea/i }))
  const nombres = within(seccion).getAllByLabelText('Nombre')
  const numeros = within(seccion).getAllByLabelText('Número')
  await usuario.type(nombres[nombres.length - 1], nombre)
  await usuario.type(numeros[numeros.length - 1], numero)
  await usuario.click(within(seccion).getByRole('button', { name: /guardar líneas/i }))
  return seccion
}

describe('Configuración · editor de líneas de crisis', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // Lo que esta prueba no simula (estado del sistema, motor del modelo)
    // falla como una petición caída: la página ya sabe mostrarlo, y un `{}`
    // haciéndose pasar por datos rompería esas secciones.
    pedir.mockImplementation((url: string) =>
      url in RESPUESTAS
        ? Promise.resolve({ data: RESPUESTAS[url] })
        : Promise.reject(new Error(`sin respuesta simulada para ${url}`)),
    )
  })

  it('acepta una línea corta de tres dígitos', async () => {
    render(<Config />)
    await screen.findByDisplayValue('106')

    const seccion = await anadirLinea('Línea 155', '155')

    // Ni la nueva ni la 106 que ya estaba guardada: el editor viejo marcaba
    // las dos, así que ni siquiera dejaba volver a guardar lo que había.
    expect(
      within(seccion).queryAllByText(/solo dígitos/i),
      'el editor marcó como inválida una línea de tres dígitos',
    ).toHaveLength(0)
    await waitFor(() =>
      expect(guardar).toHaveBeenCalledWith('/admin/config/sos_hotline_numbers', {
        value: [...LINEAS_GUARDADAS, { name: 'Línea 155', number: '155' }],
      }),
    )
  })

  it('rechaza un número de cuatro dígitos y no envía nada', async () => {
    render(<Config />)
    await screen.findByDisplayValue('106')

    const seccion = await anadirLinea('Línea con errata', '1234')

    // Solo la fila nueva: la 106 guardada sigue siendo válida.
    expect(within(seccion).getAllByText(/solo dígitos/i)).toHaveLength(1)
    expect(guardar).not.toHaveBeenCalled()
  })

  it('dice qué números admite', async () => {
    render(<Config />)
    const seccion = await seccionDeLineas()

    expect(within(seccion).getByText(/3 dígitos, o de 7 a 12/)).toBeInTheDocument()
  })
})
