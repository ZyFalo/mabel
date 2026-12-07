import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { renderEnRuta } from '../../../test/render'
import RevokeConsentModal from '../RevokeConsentModal'
import { revocarConsentimiento } from '../../../api/consentimiento'

/**
 * Revocar el consentimiento borra las cachés de la API (2026-12-07).
 *
 * Lo que guardan (el historial que abrió) solo se obtuvo con consentimiento.
 * Sin red, los guardianes dejan releer el historial guardado; sin borrarlo al
 * revocar, la próxima vez sin red habrían dejado releerlo a quien ya no tiene
 * consentimiento. Si revocar falla, no se borra nada.
 */

vi.mock('../../../api/consentimiento', () => ({
  revocarConsentimiento: vi.fn(),
  reducirAlcanceDelConsentimiento: vi.fn(),
}))

const revocar = vi.mocked(revocarConsentimiento)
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

async function revocarTotalmente() {
  renderEnRuta(<RevokeConsentModal open onClose={vi.fn()} currentScope="solo_uso" />, {
    ruta: '/home',
  })
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /Revocar totalmente/ }))
    await new Promise((r) => setTimeout(r, 0))
  })
}

describe('Revocar el consentimiento', () => {
  it('al revocar, borra las cachés de la API', async () => {
    revocar.mockResolvedValue(undefined)
    await revocarTotalmente()
    expect(almacen.delete).toHaveBeenCalledWith('mabel-sessions-history')
  })

  it('si revocar falla, no borra nada', async () => {
    revocar.mockRejectedValue({ response: { status: 500 } })
    await revocarTotalmente()
    expect(almacen.delete).not.toHaveBeenCalled()
  })
})
