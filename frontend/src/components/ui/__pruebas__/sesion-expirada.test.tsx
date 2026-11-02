import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import SessionExpiredModal from '../SessionExpiredModal'
// `?raw` trae la hoja como texto, como en `tokens-de-color.test.ts`.
import cssFuente from '../../../index.css?raw'

/**
 * «Sesión expirada» (DEF-19, cambio `pulido-del-estudiante`).
 *
 * El botón decía «Ir al login», la única palabra en inglés de la pantalla. Y
 * el cuadro, que recibe el foco al abrirse (`tabindex="-1"`), salía con el
 * anillo azul del navegador: la regla global del anillo rojo excluye los
 * contenedores a propósito, y entonces mandaba el del sistema. Un cuadro
 * enfocado no es un control: no lleva anillo; su botón sí.
 */
describe('Sesión expirada', () => {
  it('ofrece «Iniciar sesión»', () => {
    render(<SessionExpiredModal open onLogin={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Iniciar sesión' })).toBeInTheDocument()
    expect(screen.queryByText(/login/i)).toBeNull()
  })

  it('el cuadro enfocado no dibuja el anillo del navegador', () => {
    render(<SessionExpiredModal open onLogin={vi.fn()} />)
    expect(screen.getByRole('dialog')).toHaveClass('dialogo-sin-anillo')
    expect(cssFuente).toMatch(/\.dialogo-sin-anillo:focus-visible \{\s*outline: none;/)
  })
})
