import { describe, it, expect } from 'vitest'

import { formatApiError } from '../apiError'

/**
 * Los errores de validación llegan a la pantalla sin el prefijo del validador.
 *
 * Qué protege. Pydantic antepone «Value error, » a todo `ValueError` lanzado
 * en un validador, y FastAPI lo manda así en el `msg` de cada error 422. Quien
 * se registraba con una contraseña corta leía «Value error, La contraseña debe
 * tener al menos 8 caracteres» (auditoría del 2026-09-27, §3).
 */

function error422(...mensajes: string[]) {
  return {
    response: {
      status: 422,
      data: { detail: mensajes.map((msg) => ({ type: 'value_error', msg })) },
    },
  }
}

describe('formatApiError con errores de validación', () => {
  it('quita el prefijo del validador', () => {
    const err = error422('Value error, La contraseña debe tener al menos 8 caracteres')

    expect(formatApiError(err, 'respaldo')).toBe('La contraseña debe tener al menos 8 caracteres')
  })

  it('lo quita de cada mensaje cuando hay varios', () => {
    const err = error422(
      'Value error, El email es demasiado largo',
      'Value error, El nombre es obligatorio',
    )

    expect(formatApiError(err, 'respaldo')).toBe(
      'El email es demasiado largo; El nombre es obligatorio',
    )
  })

  it('deja igual un mensaje que no lo lleva', () => {
    expect(formatApiError(error422('Field required'), 'respaldo')).toBe('Field required')
  })

  it('no toca ese texto si aparece en medio de la frase', () => {
    const mensaje = 'El servidor respondió «Value error, algo» al validar'

    expect(formatApiError(error422(mensaje), 'respaldo')).toBe(mensaje)
  })

  it('no toca un error que llega como texto', () => {
    const err = {
      response: { status: 400, data: { detail: 'Value error, tal cual lo escribió el servidor' } },
    }

    expect(formatApiError(err, 'respaldo')).toBe('Value error, tal cual lo escribió el servidor')
  })
})
