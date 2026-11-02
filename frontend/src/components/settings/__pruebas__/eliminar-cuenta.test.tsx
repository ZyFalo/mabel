import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

import DeleteAccountModal from '../DeleteAccountModal'
import apiClient from '../../../api/client'
import { useAuthStore } from '../../../stores/authStore'
import ProtectedRoute from '../../../guards/ProtectedRoute'
import PublicRoute from '../../../guards/PublicRoute'
import { responde } from '../../../test/adaptador'
import { guardarBorrador, leerBorrador } from '../../../utils/sesionEnElDispositivo'

/**
 * Borrar la cuenta cierra la sesión de verdad (`openspec/changes/archive/2026-11-02-sesion-y-cabeceras`, D7).
 *
 * Qué protege. El diálogo borraba `mabel_token` y `mabel_user` del
 * almacenamiento y navegaba a la portada, pero no tocaba el store de
 * autenticación: seguía con `isAuthenticated: true`, y la portada, que es una
 * ruta pública, devolvía a quien «ya tenía sesión» a su inicio. Y no borraba
 * la caché del historial que el service worker guarda en el navegador, que
 * es lo que otra persona vería después en un equipo compartido.
 *
 * Ahora pasa por `logout()`, la misma salida que el botón de cerrar sesión.
 * Estas pruebas usan el store y el cliente de verdad.
 */

const ANA = {
  id: 'u-ana',
  email: 'ana@academia.umb.edu.co',
  display_name: 'Ana',
  role: 'student' as const,
}

function montar() {
  return render(
    <MemoryRouter initialEntries={['/home']}>
      {/* Con las guardas de verdad. Al cerrar el store, `ProtectedRoute` manda a
          /login a quien deja de tener sesión, y gana a la navegación a la
          portada: se llega a una pantalla pública y no al inicio. Es lo que
          ya hacen «Salir» de `Consent` y de `ConsentRejected`. */}
      <Routes>
        <Route element={<ProtectedRoute />}>
          <Route path="/home" element={<DeleteAccountModal open onClose={vi.fn()} />} />
        </Route>
        <Route element={<PublicRoute />}>
          <Route path="/" element={<p>Portada pública</p>} />
          <Route path="/login" element={<p>Pantalla de entrada</p>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}

/** Llegó a una pantalla sin sesión: la portada o la de entrada. */
const PANTALLAS_PUBLICAS = /^(Portada pública|Pantalla de entrada)$/
// La espera es larga: con la suite en paralelo y la máquina cargada, el segundo por
// defecto de Testing Library se queda corto.
const pantallaPublica = () => screen.findByText(PANTALLAS_PUBLICAS, {}, { timeout: 15_000 })

async function eliminar() {
  await userEvent.type(screen.getByPlaceholderText('Escribe ELIMINAR para confirmar'), 'ELIMINAR')
  await userEvent.click(screen.getByRole('button', { name: 'Eliminar mi cuenta' }))
}

describe('eliminar la cuenta', () => {
  const adaptadorDeSerie = apiClient.defaults.adapter
  const borradas: string[] = []

  beforeEach(() => {
    localStorage.clear()
    useAuthStore.getState().login('token-ana', ANA)
    // Después de entrar: lo que `login()` purgó no cuenta.
    borradas.length = 0
    vi.stubGlobal('caches', {
      delete: vi.fn(async (nombre: string) => {
        borradas.push(nombre)
        return true
      }),
    })
    guardarBorrador('algo a medio escribir', ANA.id)
  })
  afterEach(() => {
    apiClient.defaults.adapter = adaptadorDeSerie
    vi.unstubAllGlobals()
    cleanup()
  })

  it('borrar la cuenta cierra el store y borra las cachés', async () => {
    apiClient.defaults.adapter = responde(200, 'Cuenta eliminada exitosamente')
    montar()

    await eliminar()

    await waitFor(() =>
      expect(
        useAuthStore.getState().isAuthenticated,
        'el store sigue con sesión: la portada devolvería a la persona a su inicio',
      ).toBe(false),
    )
    expect(await pantallaPublica()).toBeVisible()
    expect(useAuthStore.getState().user).toBeNull()
    expect(localStorage.getItem('mabel_token')).toBeNull()
    expect(localStorage.getItem('mabel_user')).toBeNull()
    expect(
      borradas,
      'la cuenta se borró y su historial siguió en la caché del navegador',
    ).toContain('mabel-sessions-history')
  })

  it('no deja el borrador de una cuenta que ya no existe', async () => {
    apiClient.defaults.adapter = responde(200, 'Cuenta eliminada exitosamente')
    montar()

    await eliminar()

    await pantallaPublica()
    expect(leerBorrador(ANA.id)).toBeNull()
  })

  it('si el servidor no la borra, la sesión y el historial siguen donde estaban', async () => {
    apiClient.defaults.adapter = responde(500, 'Error interno')
    montar()

    await eliminar()

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Eliminar mi cuenta' })).toBeEnabled(),
    )
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
    expect(localStorage.getItem('mabel_token')).toBe('token-ana')
    expect(borradas).toEqual([])
    expect(screen.queryByText(PANTALLAS_PUBLICAS)).toBeNull()
  })
})
