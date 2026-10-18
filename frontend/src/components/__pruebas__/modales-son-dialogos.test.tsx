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
import DisableUserModal from '../admin/DisableUserModal'
import EnableUserModal from '../admin/EnableUserModal'
import ChangeEmailModal from '../admin/ChangeEmailModal'
import ChangeRoleModal from '../admin/ChangeRoleModal'
import CreateReviewerModal from '../admin/CreateReviewerModal'
import BulkActionModal, { type BulkActionUser } from '../admin/BulkActionModal'
import UserDetailDrawer from '../admin/UserDetailDrawer'
import StudentFilePanel from '../admin/StudentFilePanel'
import DisableGuardrailsModal from '../admin/DisableGuardrailsModal'
import OverrideConfirmModal from '../admin/OverrideConfirmModal'
import apiClient from '../../api/client'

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

const ID_FALSO = '11111111-1111-4111-8111-111111111111'

/** Una cuenta elegible: si no lo fuera, el modal masivo pintaría otra cosa. */
const SELECCION_FALSA: BulkActionUser[] = [
  {
    id: ID_FALSO,
    email_masked: 'a***@academia.umb.edu.co',
    display_name: 'Andrea Estudiante',
    role: 'student',
    disabled_at: null,
  },
]

interface Caso {
  nombre: string
  pintar: () => ReactElement
  /** Escape cierra. En el de sesión expirada no debe hacerlo. */
  escapeCierra: boolean
}

const CASOS: Caso[] = [
  // Las dos fichas laterales del panel. Se declaraban diálogo y no lo eran:
  // hasta el 2026-09-22 el tabulador recorría la tabla de detrás.
  {
    nombre: 'Ficha de usuario (panel)',
    pintar: () => <UserDetailDrawer userId={ID_FALSO} onClose={cerrar} />,
    escapeCierra: true,
  },
  {
    nombre: 'Ficha del estudiante (revisión clínica)',
    pintar: () => <StudentFilePanel userId={ID_FALSO} onClose={cerrar} />,
    escapeCierra: true,
  },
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

  // ── Panel de administración ──────────────────────────────────────────
  //
  // Los cinco declaraban `role="dialog"` y `aria-modal="true"` sin nada
  // detrás: ni `ref`, ni `tabIndex`, ni una línea de teclado. Con el
  // tabulador se recorría la página de debajo y Escape no hacía nada. Entran
  // aquí, y no en cinco pruebas sueltas, por la razón que explica la cabecera
  // de este archivo: comparten `useDialogoModal`, así que una mutación del
  // hook tiene que tumbarlos a la vez.
  //
  // Y no son modales decorativos: dos de ellos deshabilitan y ELIMINAN
  // cuentas de estudiantes del piloto.
  {
    nombre: 'Admin · Deshabilitar cuenta',
    pintar: () => <DisableUserModal open userId={ID_FALSO} onClose={cerrar} onDisabled={vi.fn()} />,
    escapeCierra: true,
  },
  {
    nombre: 'Admin · Rehabilitar cuenta',
    pintar: () => (
      <EnableUserModal
        open
        userId={ID_FALSO}
        userLabel="Andrea Estudiante"
        previousReason="Uso inapropiado del chat."
        onClose={cerrar}
        onEnabled={vi.fn()}
      />
    ),
    escapeCierra: true,
  },
  {
    nombre: 'Admin · Cambiar correo',
    pintar: () => (
      <ChangeEmailModal
        open
        userId={ID_FALSO}
        userLabel="Andrea Estudiante"
        currentEmailMasked="a***@academia.umb.edu.co"
        onClose={cerrar}
        onChanged={vi.fn()}
      />
    ),
    escapeCierra: true,
  },
  {
    nombre: 'Admin · Cambiar rol',
    pintar: () => (
      <ChangeRoleModal
        open
        userId={ID_FALSO}
        userLabel="Andrea Estudiante"
        currentRole="student"
        onClose={cerrar}
        onChanged={vi.fn()}
      />
    ),
    escapeCierra: true,
  },
  {
    nombre: 'Admin · Dar de alta a revisión clínica',
    pintar: () => <CreateReviewerModal open onClose={cerrar} onCreated={vi.fn()} />,
    escapeCierra: true,
  },
  {
    nombre: 'Admin · Acción sobre varias cuentas',
    pintar: () => (
      <BulkActionModal
        open
        action="disable"
        selected={SELECCION_FALSA}
        onClose={cerrar}
        onApplied={vi.fn()}
      />
    ),
    escapeCierra: true,
  },
  // Los dos de la detección de riesgo, en Configuración (⑬ C-4, 2026-10-17):
  // declaraban `aria-modal` sin trampa de foco.
  {
    nombre: 'Admin · Apagar la detección de riesgo',
    pintar: () => (
      <DisableGuardrailsModal
        open
        studyLock={false}
        pending={false}
        onConfirm={vi.fn()}
        onCancel={cerrar}
      />
    ),
    escapeCierra: true,
  },
  {
    nombre: 'Admin · Override del bloqueo de estudio',
    pintar: () => (
      <OverrideConfirmModal open pending={false} onConfirm={vi.fn()} onCancel={cerrar} />
    ),
    escapeCierra: true,
  },
]

describe.each(CASOS)('$nombre', ({ pintar, escapeCierra }) => {
  beforeEach(() => {
    cerrar.mockClear()
    // `restoreMocks` (vitest.config.ts) borra antes de cada prueba la
    // respuesta de la API simulada. Las fichas laterales piden datos al
    // abrirse, así que hay que devolvérsela aquí; los modales solo llaman a
    // la API al confirmar y nunca lo notaron.
    vi.mocked(apiClient.get).mockResolvedValue({ data: {} } as never)
  })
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
