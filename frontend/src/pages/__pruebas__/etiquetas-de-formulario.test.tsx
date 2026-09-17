import { describe, it, expect, vi } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { ReactElement } from 'react'

import Login from '../Login'
import Register from '../Register'
import ForgotPassword from '../ForgotPassword'
import ChangePasswordModal from '../../components/settings/ChangePasswordModal'

vi.mock('../../api/client', () => ({
  default: {
    get: vi.fn().mockResolvedValue({ data: {} }),
    post: vi.fn().mockResolvedValue({ data: {} }),
  },
}))

/**
 * El campo se llama como dice la etiqueta que se ve.
 *
 * Hasta el 2026-09-17 las etiquetas de estos formularios eran decoración: no
 * estaban atadas a ningún campo (`<label>` sin `htmlFor`, `<input>` sin `id`)
 * y el nombre accesible venía de un `aria-label` que decía otra cosa. En el
 * inicio de sesión se leía «Correo institucional» y el campo se llamaba
 * «Correo electrónico».
 *
 * A quien no ve la pantalla eso le da igual, pero a quien maneja la
 * aplicación **dictando** no: pide lo que lee, y no pasa nada. Es el criterio
 * de WCAG 2.5.3, «la etiqueta está en el nombre», y es de los pocos que se
 * rompen sin que nadie lo note hasta que alguien lo sufre.
 *
 * `getByLabelText` recorre exactamente ese camino: encuentra el campo **a
 * través de su etiqueta visible**. Si alguien vuelve a poner un `aria-label`
 * distinto, o desata la etiqueta, estos casos caen.
 */
interface Caso {
  nombre: string
  pintar: () => ReactElement
  etiquetas: string[]
}

const CASOS: Caso[] = [
  {
    nombre: 'Entrar',
    pintar: () => <Login />,
    etiquetas: ['Correo institucional', 'Contraseña'],
  },
  {
    nombre: 'Crear cuenta',
    pintar: () => <Register />,
    etiquetas: ['Correo institucional'],
  },
  {
    nombre: 'Recuperar contraseña',
    pintar: () => <ForgotPassword />,
    etiquetas: ['Correo institucional'],
  },
  {
    nombre: 'Cambiar contraseña',
    pintar: () => <ChangePasswordModal open onClose={vi.fn()} />,
    etiquetas: ['Contraseña actual'],
  },
]

describe.each(CASOS)('$nombre', ({ pintar, etiquetas }) => {
  it('cada campo se alcanza por la etiqueta que se ve', () => {
    cleanup()
    render(<MemoryRouter>{pintar()}</MemoryRouter>)
    for (const etiqueta of etiquetas) {
      // Texto exacto y solo campos: «Contraseña» a secas también casa con el
      // botón «Mostrar contraseña» que vive dentro del mismo campo, y la
      // búsqueda devolvería dos elementos.
      const campo = screen.getByLabelText(etiqueta, { selector: 'input' })
      expect(campo.tagName, `«${etiqueta}» no apunta a un campo`).toBe('INPUT')
    }
  })

  it('ningún campo se llama distinto de lo que se lee', () => {
    cleanup()
    const { container } = render(<MemoryRouter>{pintar()}</MemoryRouter>)
    const desajustes = [...container.querySelectorAll('input')]
      .filter((campo) => {
        const aria = campo.getAttribute('aria-label')
        if (!aria) return false
        const etiqueta = campo.id ? container.querySelector(`label[for="${campo.id}"]`) : null
        return !!etiqueta && etiqueta.textContent?.trim() !== aria
      })
      .map(
        (campo) =>
          `${campo.id}: se lee «${container
            .querySelector(`label[for="${campo.id}"]`)
            ?.textContent?.trim()}» y se llama «${campo.getAttribute('aria-label')}»`,
      )

    expect(desajustes, desajustes.join(' · ')).toEqual([])
  })
})
