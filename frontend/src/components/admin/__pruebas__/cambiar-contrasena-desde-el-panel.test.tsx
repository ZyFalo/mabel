import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

import AdminLayout from '../AdminLayout'
import apiClient from '../../../api/client'
import { useAdminStore } from '../../../stores/adminStore'
import { useAuthStore, type UserRole } from '../../../stores/authStore'
import { useToastStore } from '../../../stores/toastStore'

/**
 * «Cambiar contraseña» en el panel de administración (2026-10-13).
 *
 * Qué protege. El diálogo solo existía en los Ajustes del estudiante, y el
 * personal no entra ahí: `RoleGuard` lo devuelve al panel. Un administrador o
 * un revisor clínico que quisiera cambiar su contraseña tenía que pedir el
 * enlace por correo desde el inicio de sesión —y la cuenta sembrada puede no
 * tener un buzón real— o esperar a un despliegue con `ADMIN_RESET_PASSWORD`.
 *
 * El botón vive en el pie del menú, pero el diálogo lo pinta `AdminLayout`: en
 * móvil el menú es un cajón con `transform`, y dentro de él un `position:
 * fixed` se mide contra el cajón. Lo que jsdom no puede medir —que el cajón no
 * tape el diálogo, y que el foco vuelva a un botón que se ve— está en
 * `e2e/panel-estados.spec.ts`.
 */

vi.mock('../../../api/client', () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn() },
}))

const guardar = vi.mocked(apiClient.put)

// Valores de prueba: nunca salen del navegador simulado.
const ACTUAL = 'Actual-de-prueba-1'
const NUEVA = 'Nueva-de-prueba-2!'

function montar(rol: UserRole = 'admin') {
  useAuthStore.setState({
    user: { id: 'p1', email: 'personal@umb.edu.co', display_name: 'Personal', role: rol },
  })
  render(
    <MemoryRouter initialEntries={['/admin/safety-events']}>
      <Routes>
        <Route element={<AdminLayout />}>
          <Route path="/admin/safety-events" element={<h1>Eventos de seguridad</h1>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
  // Antes de abrir el diálogo hay un solo «Cambiar contraseña»; después hay
  // dos, porque el botón de guardar se llama igual.
  return screen.getByRole('button', { name: 'Cambiar contraseña' })
}

async function rellenar(dialogo: HTMLElement) {
  await userEvent.type(within(dialogo).getByLabelText('Contraseña actual'), ACTUAL)
  await userEvent.type(within(dialogo).getByLabelText('Nueva contraseña'), NUEVA)
  await userEvent.type(within(dialogo).getByLabelText('Confirmar nueva contraseña'), NUEVA)
}

describe('Cambiar contraseña desde el panel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // El menú pide sus contadores al montarse.
    vi.mocked(apiClient.get).mockResolvedValue({ data: {} } as never)
    useAdminStore.setState({ mobileNavOpen: false })
    useToastStore.setState({ toasts: [] })
  })
  afterEach(() => cleanup())

  it.each<UserRole>(['admin', 'clinical_reviewer'])(
    'el pie del menú se lo ofrece a «%s», y abre el diálogo',
    async (rol) => {
      const boton = montar(rol)
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

      await userEvent.click(boton)

      const dialogo = screen.getByRole('dialog', { name: 'Cambiar contraseña' })
      expect(within(dialogo).getByLabelText('Contraseña actual')).toBeInTheDocument()
    },
  )

  it('el diálogo se pinta fuera del menú', async () => {
    const boton = montar()
    const menu = screen.getByRole('complementary')
    expect(menu).toContainElement(boton)

    await userEvent.click(boton)

    expect(menu).not.toContainElement(screen.getByRole('dialog'))
  })

  it('Escape lo cierra y el foco vuelve al botón del pie', async () => {
    const boton = montar()
    await userEvent.click(boton)
    expect(screen.getByRole('dialog')).toBeInTheDocument()

    await userEvent.keyboard('{Escape}')

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(boton).toHaveFocus()
  })

  it('con el cajón del móvil abierto, lo cierra y el foco vuelve al botón que abre el menú', async () => {
    const boton = montar()
    act(() => useAdminStore.setState({ mobileNavOpen: true }))

    await userEvent.click(boton)

    // El cajón va en la capa 60 y el diálogo en la 50: abierto, lo taparía.
    expect(useAdminStore.getState().mobileNavOpen).toBe(false)
    expect(screen.getByRole('dialog', { name: 'Cambiar contraseña' })).toBeInTheDocument()

    await userEvent.keyboard('{Escape}')

    // Por su etiqueta y no por su rol: fuera de un móvil este botón lleva
    // `display: none`, jsdom no aplica la consulta de medios que lo enseña, y
    // un elemento oculto no tiene nombre accesible por el que buscarlo.
    expect(screen.getByLabelText('Abrir menú lateral')).toHaveFocus()
  })

  it('al guardar llama al cambio de contraseña, avisa y se cierra', async () => {
    guardar.mockResolvedValue({ data: { message: 'ok' } } as never)
    const boton = montar()
    await userEvent.click(boton)
    const dialogo = screen.getByRole('dialog', { name: 'Cambiar contraseña' })
    await rellenar(dialogo)

    await userEvent.click(within(dialogo).getByRole('button', { name: 'Cambiar contraseña' }))

    expect(guardar).toHaveBeenCalledWith(
      '/auth/change-password',
      { current_password: ACTUAL, new_password: NUEVA },
      { timeout: 30_000 },
    )
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(useToastStore.getState().toasts.map((t) => t.message)).toEqual([
      'Contraseña actualizada',
    ])
  })

  it('si la actual no es correcta, lo dice y no se cierra', async () => {
    // 403, no 401: un 401 lo toma el interceptor del cliente por sesión
    // caducada. Aquí el cliente está sustituido, así que la costura entera
    // —servidor, interceptor y diálogo— se mide en las e2e
    // (`contrasena-actual-incorrecta.spec.ts`).
    guardar.mockRejectedValue({ response: { status: 403 } })
    const boton = montar()
    await userEvent.click(boton)
    const dialogo = screen.getByRole('dialog', { name: 'Cambiar contraseña' })
    await rellenar(dialogo)

    await userEvent.click(within(dialogo).getByRole('button', { name: 'Cambiar contraseña' }))

    expect(await within(dialogo).findByText(/La contraseña actual no es correcta/)).toBeVisible()
    expect(useToastStore.getState().toasts).toEqual([])
  })

  it('al cancelar no deja escritas las contraseñas para quien lo reabra', async () => {
    // El panel tiene el diálogo montado toda la sesión. Conservaba lo
    // tecleado al cerrarse, a un clic del ojo que enseña cada campo.
    const boton = montar()
    await userEvent.click(boton)
    await rellenar(screen.getByRole('dialog', { name: 'Cambiar contraseña' }))

    await userEvent.keyboard('{Escape}')
    await userEvent.click(boton)

    const dialogo = screen.getByRole('dialog', { name: 'Cambiar contraseña' })
    for (const campo of ['Contraseña actual', 'Nueva contraseña', 'Confirmar nueva contraseña']) {
      expect(within(dialogo).getByLabelText(campo), campo).toHaveValue('')
    }
  })
})
