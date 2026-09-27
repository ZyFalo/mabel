import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'

import SosPanel from '../SosPanel'
import { FALLBACK_NUMBERS } from '../lineasDeRespaldo'
import apiClient from '../../../api/client'

/**
 * El panel SOS enseña las líneas que Mabel nombra.
 *
 * Qué protege. El panel descartaba todo número de menos de siete dígitos,
 * con un comentario que decía que el editor ya no dejaba guardarlos. Dejó de
 * ser cierto cuando el backend admitió las líneas de tres dígitos: con la
 * configuración que decidió el PO (123, 106, 155 y Bienestar UMB), Mabel
 * nombraba las cuatro y el panel enseñaba solo la de Bienestar. El panel
 * tiene que seguir descartando lo que no se puede marcar, como el marcador
 * `POR_DEFINIR` de la migración semilla.
 *
 * Se afirma también sobre `lines_shown` del evento `redirect_shown`: es lo que
 * la bandeja clínica guarda como la ayuda que se le ofreció al estudiante, y
 * solo se envía cuando el panel ya resolvió qué enseñar.
 */

vi.mock('../../../api/client', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(() => Promise.resolve({ data: {} })),
  },
}))

const pedir = vi.mocked(apiClient.get)
const registrar = vi.mocked(apiClient.post)

function configurar(hotline_numbers: unknown) {
  pedir.mockImplementation(() =>
    Promise.resolve({ data: { hotline_numbers, guardrails_enabled: true } }),
  )
}

/** Los enlaces «Llamar» que el estudiante tiene delante. */
function enlaces(): string[] {
  return screen
    .queryAllByRole('link', { name: /^Llamar a / })
    .map((a) => a.getAttribute('href') ?? '')
}

/** Lo que el panel registró como mostrado, cuando ya resolvió las líneas. */
async function lineasRegistradas(): Promise<string[]> {
  await waitFor(() => expect(registrar).toHaveBeenCalledTimes(1))
  const [ruta, cuerpo] = registrar.mock.calls[0] as [string, { payload: { lines_shown: string[] } }]
  expect(ruta).toBe('/safety-events')
  return cuerpo.payload.lines_shown
}

function abrir() {
  render(<SosPanel open trigger="manual" onClose={() => {}} />)
}

describe('Panel SOS · qué líneas enseña', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('muestra las líneas de tres dígitos configuradas', async () => {
    configurar([
      { name: 'Línea 123 — Emergencias', number: '123' },
      { name: 'Línea 106 — Apoyo psicológico', number: '106' },
      { name: 'Línea 155', number: '155' },
      // Un número de diez dígitos cualquiera: el de Bienestar UMB aún no existe.
      { name: 'Línea de prueba de diez dígitos', number: '3000000000' },
    ])

    abrir()

    expect(await lineasRegistradas()).toEqual([
      'Línea 123 — Emergencias',
      'Línea 106 — Apoyo psicológico',
      'Línea 155',
      'Línea de prueba de diez dígitos',
    ])
    expect(enlaces(), 'cada línea configurada lleva su enlace para llamar').toEqual([
      'tel:123',
      'tel:106',
      'tel:155',
      'tel:3000000000',
    ])
  })

  it('descarta un número que no se puede marcar', async () => {
    configurar([
      { name: 'Línea 123 — Emergencias', number: '123' },
      { name: 'Bienestar UMB', number: 'POR_DEFINIR' },
    ])

    abrir()

    expect(await lineasRegistradas()).toEqual(['Línea 123 — Emergencias'])
    expect(enlaces()).toEqual(['tel:123'])
  })

  it('si ninguna se puede marcar, enseña el respaldo', async () => {
    configurar([{ name: 'Bienestar UMB', number: 'POR_DEFINIR' }])

    abrir()

    expect(await lineasRegistradas()).toEqual(FALLBACK_NUMBERS.map((l) => l.name))
    expect(enlaces()).toEqual(FALLBACK_NUMBERS.map((l) => `tel:${l.number}`))
  })

  it('si la configuración no llega, enseña el respaldo', async () => {
    pedir.mockImplementation(() => Promise.reject(new Error('sin red')))

    abrir()

    expect(await lineasRegistradas()).toEqual(FALLBACK_NUMBERS.map((l) => l.name))
    expect(enlaces()).toEqual(FALLBACK_NUMBERS.map((l) => `tel:${l.number}`))
  })

  it('al reabrirse con la configuración caída, registra lo que enseña', async () => {
    // El panel se monta una sola vez en el layout y conserva su estado entre
    // aperturas. Hasta el 2026-09-26, si la segunda apertura no conseguía la
    // configuración, seguía pintando las líneas de la primera y registraba
    // las del respaldo: la bandeja clínica recibía una lista que el
    // estudiante no tenía delante.
    configurar([
      { name: 'Línea 123 — Emergencias', number: '123' },
      { name: 'Línea de prueba de diez dígitos', number: '3000000000' },
    ])
    const { rerender } = render(<SosPanel open trigger="manual" onClose={() => {}} />)
    await lineasRegistradas()
    rerender(<SosPanel open={false} trigger="manual" onClose={() => {}} />)

    pedir.mockImplementation(() => Promise.reject(new Error('sin red')))
    rerender(<SosPanel open trigger="auto" onClose={() => {}} />)

    await waitFor(() => expect(registrar).toHaveBeenCalledTimes(2))
    const [, cuerpo] = registrar.mock.calls[1] as [string, { payload: { lines_shown: string[] } }]
    const mostradas = screen
      .queryAllByRole('link', { name: /^Llamar a / })
      .map((a) => (a.getAttribute('aria-label') ?? '').replace(/^Llamar a /, ''))
    expect(mostradas, 'lo que el estudiante tiene delante').toEqual(cuerpo.payload.lines_shown)
    expect(cuerpo.payload.lines_shown).toEqual(FALLBACK_NUMBERS.map((l) => l.name))
  })
})

/**
 * Una respuesta vieja no cuenta (validación de ⑦, C5 y P3).
 *
 * El cliente no tiene tiempo de espera y el panel vive montado en el layout:
 * con la red lenta, la respuesta de una apertura ya cerrada llega durante la
 * siguiente, o con el panel cerrado. Hasta el 2026-09-26 pintaba y registraba
 * igual. La primera prueba es la de la carrera que escribió el validador.
 */
describe('Panel SOS · una respuesta de una apertura anterior', () => {
  const CONFIG = [
    { name: 'Línea 123 — Emergencias', number: '123' },
    { name: 'Línea 106 — Apoyo psicológico', number: '106' },
    { name: 'Línea 155', number: '155' },
    { name: 'Bienestar UMB', number: '6012345678' },
  ]

  beforeEach(() => {
    vi.clearAllMocks()
  })

  /** Una petición que se resuelve o falla cuando la prueba lo dice. */
  function colgada() {
    let resolver: (valor: unknown) => void = () => {}
    let fallar: (error: Error) => void = () => {}
    const promesa = new Promise((si, no) => {
      resolver = si
      fallar = no
    })
    pedir.mockImplementationOnce(() => promesa as ReturnType<typeof apiClient.get>)
    return { resolver, fallar }
  }

  function pintadas(): string[] {
    return screen
      .queryAllByRole('link', { name: /^Llamar a / })
      .map((a) => (a.getAttribute('aria-label') ?? '').replace(/^Llamar a /, ''))
  }

  function registradas(llamada: number): { trigger: string; lines_shown: string[] } {
    const [, cuerpo] = registrar.mock.calls[llamada] as [
      string,
      { payload: { trigger: string; lines_shown: string[] } },
    ]
    return cuerpo.payload
  }

  it('la de la apertura anterior que falla tarde no repinta el respaldo', async () => {
    const primera = colgada()
    const { rerender } = render(<SosPanel open trigger="manual" onClose={() => {}} />)
    rerender(<SosPanel open={false} trigger="manual" onClose={() => {}} />)
    configurar(CONFIG)
    rerender(<SosPanel open trigger="manual" onClose={() => {}} />)
    await waitFor(() => expect(registrar).toHaveBeenCalledTimes(1))

    await act(async () => primera.fallar(new Error('sin red')))

    expect(registradas(0).lines_shown).toEqual(CONFIG.map((l) => l.name))
    expect(pintadas(), 'lo que el estudiante tiene delante').toEqual(registradas(0).lines_shown)
    expect(registrar).toHaveBeenCalledTimes(1)
  })

  it('la de la apertura anterior que llega bien tarde no pinta sobre el respaldo registrado', async () => {
    const primera = colgada()
    const { rerender } = render(<SosPanel open trigger="manual" onClose={() => {}} />)
    rerender(<SosPanel open={false} trigger="manual" onClose={() => {}} />)
    pedir.mockImplementation(() => Promise.reject(new Error('sin red')))
    rerender(<SosPanel open trigger="manual" onClose={() => {}} />)
    await waitFor(() => expect(registrar).toHaveBeenCalledTimes(1))

    await act(async () => primera.resolver({ data: { hotline_numbers: CONFIG } }))

    expect(registradas(0).lines_shown).toEqual(FALLBACK_NUMBERS.map((l) => l.name))
    expect(pintadas(), 'lo que el estudiante tiene delante').toEqual(registradas(0).lines_shown)
    expect(registrar).toHaveBeenCalledTimes(1)
  })

  it('la que llega con el panel cerrado no se registra, y la apertura siguiente sí', async () => {
    const primera = colgada()
    const { rerender } = render(<SosPanel open trigger="manual" onClose={() => {}} />)
    rerender(<SosPanel open={false} trigger="manual" onClose={() => {}} />)

    await act(async () => primera.resolver({ data: { hotline_numbers: CONFIG } }))
    expect(registrar, 'se registró una apertura que ya estaba cerrada').not.toHaveBeenCalled()

    configurar(CONFIG)
    rerender(<SosPanel open trigger="auto" onClose={() => {}} />)
    await waitFor(() => expect(registrar).toHaveBeenCalledTimes(1))
    expect(registradas(0)).toEqual({ trigger: 'auto', lines_shown: CONFIG.map((l) => l.name) })
  })
})
