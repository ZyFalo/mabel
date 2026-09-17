import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ConfirmModal from '../ConfirmModal'

/**
 * La confirmación de «Finalizar sesión» es un diálogo.
 *
 * Medido en producción el 2026-09-15: no se anunciaba como diálogo, no se
 * cerraba con Escape y dejaba el foco en el documento, así que con el teclado
 * se recorría la página de detrás. El panel SOS, justo al lado, sí se cerraba
 * con Escape: la diferencia entre los dos se notaba al usarlos.
 */
describe('ConfirmModal', () => {
  beforeEach(() => cleanup())

  function pintar(props: Partial<React.ComponentProps<typeof ConfirmModal>> = {}) {
    const onCancel = vi.fn()
    const onConfirm = vi.fn()
    render(
      <ConfirmModal
        open
        title="¿Finalizar sesión?"
        message="Podrás ver esta conversación en tu historial."
        confirmLabel="Finalizar"
        onConfirm={onConfirm}
        onCancel={onCancel}
        {...props}
      />,
    )
    return { onCancel, onConfirm }
  }

  it('se anuncia como diálogo y toma su nombre del título', () => {
    pintar()
    const dialogo = screen.getByRole('dialog')
    expect(dialogo).toHaveAttribute('aria-modal', 'true')
    expect(dialogo).toHaveAccessibleName('¿Finalizar sesión?')
  })

  it('al abrirse, el foco entra en el diálogo', () => {
    pintar()
    const dialogo = screen.getByRole('dialog')
    expect(dialogo.contains(document.activeElement)).toBe(true)
  })

  it('Escape cancela, sin confirmar nada', async () => {
    const usuario = userEvent.setup()
    const { onCancel, onConfirm } = pintar()
    await usuario.keyboard('{Escape}')
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('el tabulador no se escapa a la página de detrás', async () => {
    const usuario = userEvent.setup()
    pintar()
    const dialogo = screen.getByRole('dialog')
    const confirmar = screen.getByRole('button', { name: 'Finalizar' })
    confirmar.focus()
    await usuario.tab()
    expect(dialogo.contains(document.activeElement)).toBe(true)
    await usuario.tab({ shift: true })
    expect(dialogo.contains(document.activeElement)).toBe(true)
  })

  it('cerrado no pinta nada', () => {
    pintar({ open: false })
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
