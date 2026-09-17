import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import type { ReactElement } from 'react'

import SessionExpiredModal from '../ui/SessionExpiredModal'
import DeleteAccountModal from '../settings/DeleteAccountModal'
import RevokeConsentModal from '../settings/RevokeConsentModal'
import ChangePasswordModal from '../settings/ChangePasswordModal'
import ReportModal from '../chat/ReportModal'
import ConfirmHideHistoryModal from '../settings/ConfirmHideHistoryModal'
import ConfirmDeleteSessionModal from '../chat/ConfirmDeleteSessionModal'

vi.mock('../../api/client', () => ({
  default: {
    get: vi.fn().mockResolvedValue({ data: {} }),
    post: vi.fn().mockResolvedValue({ data: {} }),
    patch: vi.fn().mockResolvedValue({ data: {} }),
    delete: vi.fn().mockResolvedValue({ data: {} }),
  },
}))

/**
 * Los modales de la aplicación son diálogos, no capas que lo parecen.
 *
 * Declarar `role="dialog"` con `aria-modal` es una promesa: el resto de la
 * página no responde, se sale con Escape y el foco está dentro. Hasta el
 * 2026-09-17 solo la cumplían dos de los doce. Los de aquí son los que no
 * tenían nada: ninguno se anunciaba como diálogo, ninguno se cerraba con
 * teclado y con el tabulador se recorría la página de detrás — incluidos los
 * de eliminar cuenta y revocar consentimiento, que son irreversibles y tocan
 * datos de salud mental.
 *
 * Todos comparten `useDialogoModal`, así que quitarle la trampa al hook tiene
 * que hacer caer estos casos a la vez: esa es la prueba de que el patrón es
 * uno y no cinco copias que se irán separando.
 */
const cerrar = vi.fn()

interface Caso {
  nombre: string
  pintar: () => ReactElement
  /** Escape cierra. En el de sesión expirada no debe hacerlo. */
  escapeCierra: boolean
}

const CASOS: Caso[] = [
  {
    nombre: 'Sesión expirada',
    pintar: () => <SessionExpiredModal open onLogin={vi.fn()} />,
    // De este no se sale con Escape: cerrarlo dejaría al estudiante en una
    // pantalla que ya no responde, sin saber por qué.
    escapeCierra: false,
  },
  {
    nombre: 'Eliminar cuenta',
    pintar: () => <DeleteAccountModal open onClose={cerrar} />,
    escapeCierra: true,
  },
  {
    nombre: 'Revocar consentimiento',
    pintar: () => <RevokeConsentModal open onClose={cerrar} currentScope="solo_uso" />,
    escapeCierra: true,
  },
  {
    nombre: 'Cambiar contraseña',
    pintar: () => <ChangePasswordModal open onClose={cerrar} />,
    escapeCierra: true,
  },
  {
    // Estos dos ya tenían rol, `aria-modal` y Escape: lo que les faltaba era
    // la trampa del tabulador y devolver el foco. Entran aquí para que la
    // mutación del hook los tumbe junto a los demás.
    nombre: 'Ocultar historial',
    pintar: () => (
      <ConfirmHideHistoryModal
        open
        scope="solo_uso"
        submitting={false}
        onCancel={cerrar}
        onConfirm={vi.fn()}
      />
    ),
    escapeCierra: true,
  },
  {
    nombre: 'Borrar conversación',
    pintar: () => (
      <ConfirmDeleteSessionModal
        open
        submitting={false}
        onCancel={cerrar}
        onConfirm={vi.fn()}
        sessionTitle="Sesión de prueba"
      />
    ),
    escapeCierra: true,
  },
  {
    nombre: 'Reportar mensaje',
    pintar: () => <ReportModal messageId="m1" onClose={cerrar} onReported={vi.fn()} />,
    escapeCierra: true,
  },
]

describe.each(CASOS)('$nombre', ({ pintar, escapeCierra }) => {
  beforeEach(() => cerrar.mockClear())
  afterEach(() => cleanup())

  function montar() {
    return render(<MemoryRouter>{pintar()}</MemoryRouter>)
  }

  it('se anuncia como diálogo y toma su nombre de su propio título', () => {
    montar()
    const dialogo = screen.getByRole('dialog')
    expect(dialogo).toHaveAttribute('aria-modal', 'true')
    expect(dialogo.getAttribute('aria-labelledby'), 'sin título al que apuntar').toBeTruthy()
    const titulo = document.getElementById(dialogo.getAttribute('aria-labelledby')!)
    expect(titulo?.textContent?.trim(), 'el título al que apunta está vacío').toBeTruthy()
  })

  it('al abrirse, el foco entra en el diálogo', () => {
    montar()
    const dialogo = screen.getByRole('dialog')
    expect(dialogo.contains(document.activeElement)).toBe(true)
  })

  it('el tabulador no se escapa a la página de detrás', async () => {
    const usuario = userEvent.setup()
    montar()
    const dialogo = screen.getByRole('dialog')
    for (let i = 0; i < 8; i++) {
      await usuario.tab()
      expect(dialogo.contains(document.activeElement), `se escapó en el tabulador ${i + 1}`).toBe(
        true,
      )
    }
  })

  it('Escape no llega a la pantalla de detrás', async () => {
    // Una pulsación, una capa. El atajo global de Ajustes escucha en
    // `window`, así que un Escape que siguiera subiendo cerraría también el
    // panel que hospeda al sub-modal y dejaría el foco en el documento:
    // medido en producción el 2026-09-17 en los cuatro sub-modales.
    const usuario = userEvent.setup()
    const deDetras = vi.fn()
    window.addEventListener('keydown', deDetras)
    try {
      montar()
      await usuario.keyboard('{Escape}')
      expect(
        deDetras,
        'el Escape del diálogo siguió hasta la pantalla de detrás',
      ).not.toHaveBeenCalled()
    } finally {
      window.removeEventListener('keydown', deDetras)
    }
  })

  it(escapeCierra ? 'Escape cierra' : 'Escape NO cierra, a propósito', async () => {
    const usuario = userEvent.setup()
    montar()
    await usuario.keyboard('{Escape}')
    expect(cerrar).toHaveBeenCalledTimes(escapeCierra ? 1 : 0)
  })
})
