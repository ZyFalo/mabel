import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { AxiosError } from 'axios'
import apiClient, { setOnSessionExpired } from '../client'
import { responde } from '../../test/adaptador'
import { leerBorrador } from '../../utils/sesionEnElDispositivo'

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
    // El cuadro del chat se encuentra por su nombre accesible, con el texto de
    // siempre: hasta el 2026-10-17 se buscaba por un `placeholder` con
    // «mensaje», que solo tenía el de la espera del primer mensaje, y con este
    // el borrador se perdía.
    const cuadro = document.createElement('textarea')
    cuadro.setAttribute('aria-label', 'Mensaje para Mabel')
    cuadro.placeholder = 'Cuéntame qué necesitas hoy…'
    cuadro.value = 'a medio escribir'
    document.body.appendChild(cuadro)

    await apiClient.get('/sessions', { adapter: responde(401, 'Token expirado') }).catch(() => {})

    // El borrador queda a nombre de la cuenta cuya sesión caducó (`u1`).
    expect(leerBorrador('u1')).toBe('a medio escribir')
    expect(leerBorrador('otra-cuenta')).toBeNull()
    expect(localStorage.getItem('mabel_token')).toBeNull()
    expect(localStorage.getItem('mabel_user')).toBeNull()
    expect(aviso, 'no se abrió el aviso de sesión caducada').toHaveBeenCalledTimes(1)
  })

  it('un 401 borra las cachés de la API', async () => {
    // El historial guardado por el service worker es de la sesión que acaba de
    // caducar: la siguiente cuenta que entre en este navegador no debe verlo.
    const borradas: string[] = []
    vi.stubGlobal('caches', {
      delete: vi.fn(async (nombre: string) => {
        borradas.push(nombre)
        return true
      }),
    })

    await apiClient.get('/sessions', { adapter: responde(401, 'Token expirado') }).catch(() => {})

    expect(borradas, 'el 401 dejó el historial en la caché del navegador').toContain(
      'mabel-sessions-history',
    )
  })

  it('un 401 al iniciar sesión no toca las cachés', async () => {
    // Credenciales malas, no sesión caducada: no hay sesión que limpiar y la
    // persona de antes, si la hay, sigue dentro.
    const borrar = vi.fn(async () => true)
    vi.stubGlobal('caches', { delete: borrar })

    await apiClient
      .post('/auth/login', {}, { adapter: responde(401, 'Credenciales inválidas') })
      .catch(() => {})

    expect(borrar).not.toHaveBeenCalled()
  })

  it('un 401 sin API de cachés sigue su camino', async () => {
    vi.stubGlobal('caches', undefined)

    await apiClient.get('/sessions', { adapter: responde(401, 'Token expirado') }).catch(() => {})

    expect(localStorage.getItem('mabel_token')).toBeNull()
    expect(aviso).toHaveBeenCalledTimes(1)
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

  it('un 403 de consentimiento borra las cachés de la API (2026-12-07)', async () => {
    // Lo que guardan solo se obtuvo con consentimiento: sin borrarlas, la
    // próxima vez sin red dejarían releerlo a quien ya no lo tiene vigente.
    vi.useFakeTimers()
    vi.stubGlobal('location', { pathname: '/home', href: '/home' })
    const almacen = { delete: vi.fn(async () => true) }
    vi.stubGlobal('caches', almacen)

    await apiClient
      .get('/sessions', {
        adapter: responde(403, { message: 'Consentimiento requerido', consent_status: 'revoked' }),
      })
      .catch(() => {})

    expect(almacen.delete).toHaveBeenCalledWith('mabel-sessions-history')
    vi.advanceTimersByTime(5000)
  })

  it('otro 403 (rol, cuenta deshabilitada) no borra las cachés', async () => {
    const almacen = { delete: vi.fn(async () => true) }
    vi.stubGlobal('caches', almacen)

    await apiClient.get('/sessions', { adapter: responde(403, 'Acceso denegado') }).catch(() => {})

    expect(almacen.delete).not.toHaveBeenCalled()
  })
})
