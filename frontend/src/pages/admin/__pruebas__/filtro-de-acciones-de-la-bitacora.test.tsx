import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

// `?raw` trae el archivo como texto, como en `constants/__pruebas__/roles.test.ts`.
import servicioDeAuditoria from '../../../../../backend/app/services/audit_service.py?raw'
import AuditLogs from '../AuditLogs'
import apiClient from '../../../api/client'

/**
 * El filtro «Acción» de la Bitácora solo ofrece acciones del vocabulario del backend.
 *
 * Qué protege (cambio `limpieza-previa`, MUE2-05, 2026-09-27). El filtro
 * ofrecía «Actualizar config» (`update_system_config`), que nada escribió
 * nunca: los cambios de configuración se registran como `change_config`, y
 * quien la elegía veía cero filas en la pantalla que existe para rendir
 * cuentas. Salió a la vez del filtro y de `ALLOWED_ACTIONS`.
 *
 * Esta prueba vigila un tramo: que cada opción del filtro sea una acción de
 * `ALLOWED_ACTIONS` (`backend/app/services/audit_service.py`). El otro lo
 * vigila `backend/tests/test_vocabulario_de_la_bitacora.py`: que cada acción
 * de ese vocabulario tenga quien la escriba. Juntas, ninguna opción del filtro
 * está condenada a salir vacía.
 */

vi.mock('../../../api/client', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(() => Promise.resolve({ data: {} })),
  },
}))

const pedir = vi.mocked(apiClient.get)

/** Las cadenas de `ALLOWED_ACTIONS = frozenset({...})`, sin sus comentarios. */
function vocabularioDelBackend(): string[] {
  const bloque = servicioDeAuditoria.match(/^ALLOWED_ACTIONS = frozenset\(\s*\{([\s\S]*?)\}\s*\)/m)
  expect(bloque, 'no se encontró `ALLOWED_ACTIONS` en audit_service.py').not.toBeNull()
  const sinComentarios = bloque![1].replace(/#.*$/gm, '')
  return [...sinComentarios.matchAll(/"([a-z_]+)"/g)].map((m) => m[1])
}

describe('Bitácora · el filtro de acciones', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    pedir.mockResolvedValue({ data: { items: [], total: 0, page: 1, page_size: 20 } })
  })
  afterEach(() => cleanup())

  it('solo ofrece acciones que el backend tiene en su vocabulario', async () => {
    const vocabulario = vocabularioDelBackend()
    // Que la lectura midió de verdad: con el bloque mal leído, todo parecería ajeno.
    expect(vocabulario.length, 'se leyeron muy pocas acciones de ALLOWED_ACTIONS').toBeGreaterThan(
      20,
    )

    render(
      <MemoryRouter>
        <AuditLogs />
      </MemoryRouter>,
    )
    // Que la carga del listado termine dentro de la prueba.
    await screen.findByText('No hay registros de auditoría todavía.')
    const filtro = screen.getByRole('combobox', { name: 'Acción' })
    const ofrecidas = within(filtro)
      .getAllByRole('option')
      .map((opcion) => (opcion as HTMLOptionElement).value)
      .filter((valor) => valor !== 'todos')
    expect(
      ofrecidas.length,
      'el filtro no ofrece ninguna acción: la prueba no midió nada',
    ).toBeGreaterThan(20)

    const ajenas = ofrecidas.filter((valor) => !vocabulario.includes(valor))
    expect(ajenas, 'el filtro ofrece acciones que no están en ALLOWED_ACTIONS').toEqual([])
  })
})
