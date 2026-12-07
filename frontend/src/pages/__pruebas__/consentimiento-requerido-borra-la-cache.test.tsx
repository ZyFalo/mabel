import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, cleanup } from '@testing-library/react'
import { renderEnRuta } from '../../test/render'
import { leerSituacionDelConsentimiento } from '../../api/consentimiento'

/**
 * La pantalla de «consentimiento requerido» borra otra vez las cachés de la API
 * (2026-12-07).
 *
 * Se llega a ella al revocar, ante el 403 de consentimiento y con una versión
 * nueva por aceptar, y en esos caminos ya se borran. Pero una petición que iba en
 * vuelo puede volver a guardar la lista justo después, y sin red esa lista
 * dejaría releer el historial a quien no tiene un consentimiento vigente. Con el
 * consentimiento vigente no borra nada y vuelve a Inicio, como antes.
 */

vi.mock('../../api/consentimiento', () => ({ leerSituacionDelConsentimiento: vi.fn() }))

const navegar = vi.fn()
vi.mock('react-router-dom', async () => {
  const real = await vi.importActual<typeof import('react-router-dom')>('react-router-dom')
  return { ...real, useNavigate: () => navegar }
})

const situacion = vi.mocked(leerSituacionDelConsentimiento)
let almacen: { delete: ReturnType<typeof vi.fn> }

beforeEach(() => {
  vi.clearAllMocks()
  almacen = { delete: vi.fn(async () => true) }
  vi.stubGlobal('caches', almacen)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function montar() {
  const { default: ConsentRequired } = await import('../ConsentRequired')
  renderEnRuta(<ConsentRequired />, { ruta: '/consent-required' })
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0))
  })
}

describe('Consentimiento requerido', () => {
  it.each(['revoked', 'no_consent', 'new_version_required'])(
    'con «%s», borra las cachés de la API',
    async (estado) => {
      situacion.mockResolvedValue({ status: estado } as never)
      await montar()
      expect(almacen.delete).toHaveBeenCalledWith('mabel-sessions-history')
    },
  )

  it('con el consentimiento vigente no borra nada y vuelve a Inicio (como antes)', async () => {
    situacion.mockResolvedValue({ status: 'ok' } as never)
    await montar()
    expect(almacen.delete).not.toHaveBeenCalled()
    expect(navegar).toHaveBeenCalledWith('/home', { replace: true })
  })
})
