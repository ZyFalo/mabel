import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { AxiosError } from 'axios'
import apiClient, { setOnSessionExpired } from '../client'
import { responde } from '../../test/adaptador'

/**
 * El interceptor de axios ante un error de sesión.
 *
 * No tenía ninguna prueba, y el 2026-09-26 su lógica salió a
 * `atenderErrorDeSesion` para que la compartiera la ruta `fetch` del chat
 * (A-6). Estas pruebas pasan por axios de verdad —con un adaptador que
 * responde el estado que se le pide, sin red— para que el interceptor siga
 * atendiendo lo que atendía.
 */

describe('el interceptor atiende los errores de sesión', () => {
  const aviso = vi.fn()

  beforeEach(() => {
    localStorage.clear()
    localStorage.setItem('mabel_token', 'token')
    localStorage.setItem('mabel_user', '{"id":"u1"}')
    aviso.mockReset()
    setOnSessionExpired(aviso)
    document.body.innerHTML = ''
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })

  it('un 401 guarda el borrador del chat, limpia la sesión y avisa', async () => {
    const cuadro = document.createElement('textarea')
    cuadro.placeholder = 'Mabel está escribiendo el primer mensaje…'
    cuadro.value = 'a medio escribir'
    document.body.appendChild(cuadro)

    await apiClient.get('/sessions', { adapter: responde(401, 'Token expirado') }).catch(() => {})

    expect(localStorage.getItem('mabel_draft')).toBe('a medio escribir')
    expect(localStorage.getItem('mabel_token')).toBeNull()
    expect(localStorage.getItem('mabel_user')).toBeNull()
    expect(aviso, 'no se abrió el aviso de sesión caducada').toHaveBeenCalledTimes(1)
  })

  it('un 401 al iniciar sesión es una contraseña mala, no una sesión caducada', async () => {
    const error = await apiClient
      .post('/auth/login', {}, { adapter: responde(401, 'Credenciales inválidas') })
      .catch((e: unknown) => e)

    // Que de verdad llegó como error: si el adaptador lo diera por bueno, esta
    // prueba pasaría sin haber pasado por el interceptor.
    expect((error as AxiosError).response?.status).toBe(401)
    expect(localStorage.getItem('mabel_token')).toBe('token')
    expect(aviso).not.toHaveBeenCalled()
  })

  it('un 403 de consentimiento manda a re-aceptar sin cerrar la sesión', async () => {
    vi.useFakeTimers()
    const destino = { pathname: '/home', href: '/home' }
    vi.stubGlobal('location', destino)

    await apiClient
      .get('/sessions', {
        adapter: responde(403, { message: 'Consentimiento requerido', consent_status: 'outdated' }),
      })
      .catch(() => {})
    vi.advanceTimersByTime(0)

    expect(destino.href, 'no se mandó a re-aceptar el consentimiento').toBe('/consent-required')
    expect(localStorage.getItem('mabel_token')).toBe('token')
    // La redirección se rearma a los 5 s: se deja rearmada para la siguiente.
    vi.advanceTimersByTime(5000)
  })
})
