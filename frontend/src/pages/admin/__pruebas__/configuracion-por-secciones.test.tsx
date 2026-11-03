import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import Config from '../Config'
import apiClient from '../../../api/client'

/**
 * Configuración conserva lo que hace cada bloque al partirse en secciones
 * (A-7, cambio `archivos-grandes`).
 *
 * Qué protege. `Config.tsx` tenía 2 564 líneas con cinco secciones que no comparten
 * estado, y se partió en una página que carga `/admin/config` y compone las
 * secciones de `components/admin/config/`. Una sección que dejara de avisar a la
 * página tras guardar, o que perdiera la cabecera de anulación del bloqueo del
 * estudio, no daría ningún error de tipos: el panel seguiría mostrando el valor
 * viejo, o guardaría una anulación sin que nadie la hubiera confirmado. Estos
 * casos se escribieron sobre el código sin partir y pasan igual sobre el partido.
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
const publicar = vi.mocked(apiClient.post)

const BORRADOR = {
  id: 'v-4',
  version: '4.0',
  title: 'Consentimiento informado',
  body: 'Texto del borrador.',
  status: 'draft',
  published_at: null,
  created_at: '2026-10-01T15:00:00Z',
}

function responder(
  config: Array<{ key: string; value: unknown }>,
  extra: Record<string, unknown> = {},
) {
  const respuestas: Record<string, unknown> = {
    '/admin/config': config.map((c) => ({ ...c, updated_at: null })),
    '/admin/consent-versions': [],
    ...extra,
  }
  pedir.mockImplementation((url: string) =>
    url in respuestas
      ? Promise.resolve({ data: respuestas[url] })
      : Promise.reject(new Error(`sin respuesta simulada para ${url}`)),
  )
}

/** Cuántas veces ha pedido la página `/admin/config`. */
function lecturasDeLaConfiguracion() {
  return pedir.mock.calls.filter(([url]) => url === '/admin/config').length
}

describe('Configuración · cada sección guarda lo suyo y la página relee', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    responder([
      { key: 'safety_keywords', value: [{ keyword: 'hola', critical: false }] },
      { key: 'sos_severity_threshold', value: 3 },
      { key: 'guardrails_enabled', value: true },
    ])
  })
  afterEach(() => cleanup())

  it('guardar las palabras de riesgo relee la configuración', async () => {
    const usuario = userEvent.setup()
    render(<Config />)
    const campo = await screen.findByLabelText('Agregar palabra clave de seguridad')
    await usuario.type(campo, 'Nueva')
    await usuario.click(screen.getByRole('button', { name: 'Agregar' }))
    expect(lecturasDeLaConfiguracion()).toBe(1)

    await usuario.click(screen.getByRole('button', { name: 'Guardar lista' }))

    await waitFor(() => expect(guardar).toHaveBeenCalledTimes(1))
    expect(guardar).toHaveBeenCalledWith(
      '/admin/config/safety_keywords',
      {
        value: [
          { keyword: 'hola', critical: false },
          { keyword: 'nueva', critical: false },
        ],
      },
      undefined,
    )
    await waitFor(() => expect(lecturasDeLaConfiguracion()).toBe(2))
  })

  it('guardar el umbral manda solo el umbral y relee la configuración', async () => {
    const usuario = userEvent.setup()
    render(<Config />)
    const control = await screen.findByRole('slider', { name: 'Umbral de severidad' })
    fireEvent.change(control, { target: { value: '4' } })
    await usuario.click(screen.getByRole('button', { name: 'Aplicar umbral' }))

    await waitFor(() => expect(guardar).toHaveBeenCalledTimes(1))
    expect(guardar).toHaveBeenCalledWith(
      '/admin/config/sos_severity_threshold',
      { value: 4 },
      undefined,
    )
    await waitFor(() => expect(lecturasDeLaConfiguracion()).toBe(2))
  })

  it('sin bloqueo, guarda sin confirmar y sin la cabecera de anulación', async () => {
    const usuario = userEvent.setup()
    render(<Config />)
    const campo = await screen.findByLabelText('Agregar palabra clave de seguridad')
    await usuario.type(campo, 'otra')
    await usuario.click(screen.getByRole('button', { name: 'Agregar' }))
    await usuario.click(screen.getByRole('button', { name: 'Guardar lista' }))

    await waitFor(() => expect(guardar).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(guardar.mock.calls[0][2], 'salió una anulación sin bloqueo').toBeUndefined()
  })
})

describe('Configuración · con el bloqueo del estudio', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    responder([
      { key: 'study_lock_enabled', value: true },
      { key: 'guardrails_enabled', value: false },
      { key: 'safety_keywords', value: [{ keyword: 'hola', critical: false }] },
    ])
  })
  afterEach(() => cleanup())

  it('los controles de la detección quedan deshabilitados', async () => {
    render(<Config />)
    const interruptor = await screen.findByRole(
      'switch',
      { name: 'Detección de riesgo y filtro de respuestas' },
      { timeout: 5000 },
    )
    expect(interruptor).toBeDisabled()
    expect(screen.getByRole('slider', { name: 'Umbral de severidad' })).toBeDisabled()
    expect(screen.getByLabelText('Agregar palabra clave de seguridad')).toBeDisabled()
    expect(interruptor.parentElement?.parentElement).toHaveAttribute('aria-disabled', 'true')
  })

  it('reactivar desde el aviso no envía nada sin confirmar, y confirmado lleva la cabecera de anulación', async () => {
    const usuario = userEvent.setup()
    render(<Config />)
    await usuario.click(
      await screen.findByRole(
        'button',
        { name: 'Volver a activar la detección' },
        { timeout: 5000 },
      ),
    )

    const dialogo = await screen.findByRole('dialog')
    expect(guardar, 'salió un PATCH antes de confirmar').not.toHaveBeenCalled()

    await usuario.click(
      within(dialogo).getByRole('button', { name: /confirmar|continuar|aplicar/i }),
    )

    await waitFor(() => expect(guardar).toHaveBeenCalledTimes(1))
    expect(guardar).toHaveBeenCalledWith(
      '/admin/config/guardrails_enabled',
      { value: true },
      { headers: { 'X-Study-Lock-Override': 'true' } },
    )
  })
})

describe('Configuración · versiones del consentimiento', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    responder([], { '/admin/consent-versions': [BORRADOR] })
  })
  afterEach(() => cleanup())

  it('publicar una versión llama a su ruta y recarga la lista', async () => {
    const usuario = userEvent.setup()
    render(<Config />)
    await usuario.click(await screen.findByRole('button', { name: 'Publicar versión' }))
    const lecturasAntes = pedir.mock.calls.filter(([u]) => u === '/admin/consent-versions').length

    await usuario.click(screen.getByRole('button', { name: 'Confirmar publicación' }))

    await waitFor(() =>
      expect(publicar).toHaveBeenCalledWith('/admin/consent-versions/v-4/publish'),
    )
    await waitFor(() =>
      expect(pedir.mock.calls.filter(([u]) => u === '/admin/consent-versions').length).toBe(
        lecturasAntes + 1,
      ),
    )
  })
})

describe('Configuración · estado del sistema', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    responder([])
  })
  afterEach(() => cleanup())

  it('avisa si no se pudo consultar, en vez de pintar el estado como correcto', async () => {
    render(<Config />)
    expect(
      await screen.findByText(
        'No se pudo cargar el estado de servicios del backend.',
        {},
        { timeout: 5000 },
      ),
    ).toBeInTheDocument()
  })
})
