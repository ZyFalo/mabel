import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import MenuDeAcciones from '../MenuDeAcciones'

/**
 * El desplegable de acciones del panel (cambio `repaso-del-panel`, P10).
 *
 * Qué protege. Es el patrón «disclosure» que el panel adoptó el 2026-09-22
 * después de quitar unos `role="menu"` que prometían flechas que no había. Lo
 * usan ahora la ficha de usuario y la barra de acciones en lote. Lo que se
 * pierde fácil al reescribirlo es el foco: que Escape lo devuelva al botón, y
 * que al elegir una opción el foco quede en el botón y no en el `<body>`.
 */
function pintar(onDeshabilitar = vi.fn(), onCorreo = vi.fn()) {
  render(
    <div>
      <MenuDeAcciones
        etiqueta="Acciones sobre la cuenta"
        opciones={[
          { clave: 'correo', etiqueta: 'Cambiar correo', alElegir: onCorreo },
          {
            clave: 'deshabilitar',
            etiqueta: 'Deshabilitar…',
            alElegir: onDeshabilitar,
            tono: 'peligro',
            separadaAntes: true,
          },
        ]}
        nota="Para eliminar una cuenta hay que deshabilitarla primero."
      />
      <button type="button">Fuera</button>
    </div>,
  )
  return screen.getByRole('button', { name: /Acciones sobre la cuenta/ })
}

describe('MenuDeAcciones', () => {
  afterEach(() => cleanup())

  it('empieza cerrado y lo dice', () => {
    const boton = pintar()
    expect(boton).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('button', { name: 'Cambiar correo' })).not.toBeInTheDocument()
  })

  it('se abre con Enter y el tabulador entra en sus opciones', async () => {
    const u = userEvent.setup()
    const boton = pintar()
    boton.focus()
    await u.keyboard('{Enter}')
    expect(boton).toHaveAttribute('aria-expanded', 'true')
    await u.tab()
    expect(screen.getByRole('button', { name: 'Cambiar correo' })).toHaveFocus()
  })

  it('Escape lo cierra y devuelve el foco al botón', async () => {
    const u = userEvent.setup()
    const boton = pintar()
    boton.focus()
    await u.keyboard('{Enter}')
    await u.tab()
    await u.keyboard('{Escape}')
    expect(boton).toHaveAttribute('aria-expanded', 'false')
    expect(boton, 'el foco no volvió al botón que abrió el desplegable').toHaveFocus()
  })

  it('al elegir, el foco queda en el botón y la acción se ejecuta', async () => {
    // La opción desaparece con el desplegable: si el foco se quedara en ella,
    // el diálogo que se abre tomaría el <body> como origen.
    const u = userEvent.setup()
    const deshabilitar = vi.fn()
    const boton = pintar(deshabilitar)
    await u.click(boton)
    await u.click(screen.getByRole('button', { name: 'Deshabilitar…' }))
    expect(deshabilitar).toHaveBeenCalledTimes(1)
    expect(boton).toHaveFocus()
    expect(boton).toHaveAttribute('aria-expanded', 'false')
  })

  it('pulsar fuera lo cierra', async () => {
    const u = userEvent.setup()
    const boton = pintar()
    await u.click(boton)
    await u.click(screen.getByRole('button', { name: 'Fuera' }))
    expect(boton).toHaveAttribute('aria-expanded', 'false')
  })

  it('no promete un menú: ni `role="menu"` ni `menuitem`', async () => {
    const u = userEvent.setup()
    const boton = pintar()
    await u.click(boton)
    expect(document.querySelectorAll('[role="menu"], [role="menuitem"]')).toHaveLength(0)
    expect(boton).toHaveAttribute('aria-controls')
  })

  it('la nota dice por qué falta una opción, dentro del desplegable', async () => {
    const u = userEvent.setup()
    pintar()
    await u.click(screen.getByRole('button', { name: /Acciones sobre la cuenta/ }))
    expect(screen.getByText(/hay que deshabilitarla primero/)).toBeInTheDocument()
  })

  it('lo destructivo va en rojo', async () => {
    const u = userEvent.setup()
    pintar()
    await u.click(screen.getByRole('button', { name: /Acciones sobre la cuenta/ }))
    const peligro = screen.getByRole('button', { name: 'Deshabilitar…' })
    expect(peligro.getAttribute('style')).toMatch(/color:\s*var\(--danger-700\)/)
  })
})
