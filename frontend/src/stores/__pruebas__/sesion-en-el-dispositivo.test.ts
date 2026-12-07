import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { useAuthStore, type User } from '../authStore'
import { usePreferencesStore } from '../preferencesStore'
import {
  CACHES_DE_LA_API,
  EDAD_MAXIMA_DEL_HISTORIAL_S,
  purgarCachesDeLaApi,
} from '../../utils/sesionEnElDispositivo'

/**
 * Lo que el navegador guarda de una sesión no pasa a otra cuenta
 * (`openspec/changes/archive/2026-11-02-sesion-y-cabeceras`, D7).
 *
 * Qué protege. El service worker guarda `GET /api/v1/sessions*` con
 * `NetworkFirst` durante siete días, y la caché casa por URL: el listado
 * `/api/v1/sessions` es el mismo para todas las cuentas. Con la red lenta
 * (más de cinco segundos) Workbox responde desde la caché, así que en un
 * navegador compartido quien entra después podría ver los títulos de las
 * conversaciones de quien salió. Hasta el 2026-10-17 nada borraba esa caché:
 * `caches.` no aparecía en `frontend/src`.
 *
 * `caches` no existe en jsdom: cada prueba pone el suyo, con las cachés que
 * el navegador tendría, y mira cuáles quedan.
 */

const ANA: User = {
  id: 'u-ana',
  email: 'ana@academia.umb.edu.co',
  display_name: 'Ana',
  role: 'student',
}
const BETO: User = {
  id: 'u-beto',
  email: 'beto@academia.umb.edu.co',
  display_name: 'Beto',
  role: 'student',
}

/** Un `CacheStorage` mínimo, con nombres y todo, que recuerda qué se le borró. */
function ponerCaches(nombres: string[]) {
  const vivas = new Set(nombres)
  const almacen = {
    delete: vi.fn(async (nombre: string) => vivas.delete(nombre)),
  }
  vi.stubGlobal('caches', almacen)
  return { vivas, almacen }
}

const CACHES_DEL_NAVEGADOR = [
  'mabel-sessions-history',
  'mabel-google-fonts',
  'mabel-static-images',
  'workbox-precache-v2-http://localhost/',
]

beforeEach(() => {
  localStorage.clear()
  useAuthStore.setState({ token: null, user: null, isAuthenticated: false })
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('la sesión borra las cachés de la API del navegador', () => {
  it('salir borra las cachés de la API', async () => {
    const { vivas } = ponerCaches(CACHES_DEL_NAVEGADOR)
    useAuthStore.getState().login('token-ana', ANA)
    // `login()` también purga: se vuelve a llenar para ver qué hace SALIR.
    await Promise.resolve()
    vivas.add('mabel-sessions-history')

    useAuthStore.getState().logout()
    await Promise.resolve()

    expect(
      vivas.has('mabel-sessions-history'),
      'salir dejó el historial de la sesión en la caché del navegador',
    ).toBe(false)
  })

  it('entrar borra las cachés de la API', async () => {
    // Quien estaba antes no cerró su sesión: el historial de Ana sigue ahí
    // cuando Beto inicia la suya en el mismo navegador.
    const { vivas } = ponerCaches(CACHES_DEL_NAVEGADOR)

    useAuthStore.getState().login('token-beto', BETO)
    await Promise.resolve()

    expect(
      vivas.has('mabel-sessions-history'),
      'entrar dejó el historial de la cuenta anterior en la caché del navegador',
    ).toBe(false)
  })

  it('entrar y salir reinician las preferencias: las de la cuenta anterior no pasan, ni su modo sin red (2026-12-07)', () => {
    const deAna = () =>
      usePreferencesStore.setState({
        preferences: { user_id: 'ana', save_history: true } as never,
        hasPreferences: true,
        loading: false,
        offlineReread: true,
      })
    const reiniciadas = {
      preferences: null,
      hasPreferences: false,
      loading: true,
      offlineReread: false,
    }
    ponerCaches(CACHES_DEL_NAVEGADOR)
    deAna()
    useAuthStore.getState().login('token-beto', BETO)
    expect(usePreferencesStore.getState()).toEqual(expect.objectContaining(reiniciadas))
    deAna()
    useAuthStore.getState().logout()
    expect(usePreferencesStore.getState()).toEqual(expect.objectContaining(reiniciadas))
  })

  it('solo borra las cachés de la API: las fuentes, las imágenes y el precaché se quedan', async () => {
    const { vivas } = ponerCaches(CACHES_DEL_NAVEGADOR)

    await purgarCachesDeLaApi()

    expect([...vivas].sort()).toEqual(
      ['mabel-google-fonts', 'mabel-static-images', 'workbox-precache-v2-http://localhost/'].sort(),
    )
  })

  it('sin caches la purga no hace nada', async () => {
    // jsdom, HTTP sin contexto seguro, navegadores sin service worker.
    vi.stubGlobal('caches', undefined)

    await expect(purgarCachesDeLaApi()).resolves.toBeUndefined()
    expect(() => useAuthStore.getState().login('token-ana', ANA)).not.toThrow()
    expect(() => useAuthStore.getState().logout()).not.toThrow()
    // Y el flujo sigue igual: la sesión se abrió y se cerró.
    expect(localStorage.getItem('mabel_token')).toBeNull()
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
  })

  it('si el navegador no deja borrar, entrar y salir siguen funcionando', async () => {
    vi.stubGlobal('caches', {
      delete: vi.fn(async () => {
        throw new DOMException('bloqueado', 'SecurityError')
      }),
    })

    await expect(purgarCachesDeLaApi()).resolves.toBeUndefined()
    useAuthStore.getState().login('token-ana', ANA)
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
    expect(localStorage.getItem('mabel_token')).toBe('token-ana')
    useAuthStore.getState().logout()
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
    // Dejar pasar los rechazos pendientes: ninguno debe escaparse como no manejado.
    await Promise.resolve()
  })

  it('si acceder a caches lanza, tampoco se rompe', async () => {
    Object.defineProperty(globalThis, 'caches', {
      configurable: true,
      get() {
        throw new DOMException('almacenamiento bloqueado', 'SecurityError')
      },
    })
    try {
      await expect(purgarCachesDeLaApi()).resolves.toBeUndefined()
      expect(() => useAuthStore.getState().logout()).not.toThrow()
    } finally {
      // `vi.unstubAllGlobals` no deshace un `defineProperty` propio.
      delete (globalThis as { caches?: unknown }).caches
    }
  })
})

/**
 * La regla que no se puede olvidar al añadir una caché: lo que se guarda y no
 * se sabe borrar es justo lo que pasa de una cuenta a otra.
 *
 * Se carga `vite.config.js` de verdad —con los tres complementos sustituidos
 * por nada— y se le pregunta, a cada regla de `runtimeCaching`, si guardaría
 * una respuesta de cada ruta de la API. No se leen sus cadenas de texto: una
 * regla que casara «todo lo del propio origen» guardaría la API sin
 * nombrarla.
 */
interface ReglaDeCache {
  urlPattern: RegExp | string | ((contexto: ContextoDeCache) => boolean)
  handler: string
  options?: { cacheName?: string }
}
interface ContextoDeCache {
  url: URL
  request: { method: string; destination: string }
  sameOrigin: boolean
}

const capturado = vi.hoisted(() => ({
  opciones: null as null | { workbox?: { runtimeCaching?: unknown[] } },
}))
vi.mock('vite-plugin-pwa', () => ({
  VitePWA: (opciones: { workbox?: { runtimeCaching?: unknown[] } }) => {
    capturado.opciones = opciones
    return []
  },
}))
// `vite` carga esbuild, que no arranca en jsdom: la configuración se lee, no se ejecuta.
vi.mock('vite', () => ({ defineConfig: (configuracion: unknown) => configuracion }))
vi.mock('@vitejs/plugin-react', () => ({ default: () => [] }))
vi.mock('@tailwindcss/vite', () => ({ default: () => [] }))

function casa(regla: ReglaDeCache, ruta: string, metodo = 'GET'): boolean {
  const url = new URL(ruta, 'http://localhost')
  const patron = regla.urlPattern
  if (typeof patron === 'function') {
    return patron({
      url,
      request: { method: metodo, destination: '' },
      sameOrigin: true,
    })
  }
  // Workbox compara un RegExp contra la URL entera, y una cadena, por igualdad.
  if (patron instanceof RegExp) return metodo === 'GET' && patron.test(url.href)
  return metodo === 'GET' && patron === url.href
}

describe('toda caché de la API está en la purga', () => {
  // Rutas representativas de lo que la API devuelve a quien tiene sesión.
  const RUTAS_DE_LA_API = [
    '/api/v1/sessions',
    '/api/v1/sessions?limit=20',
    '/api/v1/sessions/0b0d7f42-6a52-4b36-9b6f-0c7a7c9f2a10',
    '/api/v1/sessions/0b0d7f42-6a52-4b36-9b6f-0c7a7c9f2a10/messages',
    '/api/v1/users/me',
    '/api/v1/preferences',
    '/api/v1/auth/login',
    '/api/v1/reports',
    '/api/v1/admin/users',
  ]

  it('cada regla que guarda una ruta de la API usa una caché que la purga conoce', async () => {
    // @ts-expect-error — `vite.config.js` es JavaScript sin declaraciones de tipos.
    await import('../../../vite.config.js')
    const reglas = (capturado.opciones?.workbox?.runtimeCaching ?? []) as ReglaDeCache[]
    expect(
      reglas.length,
      'no se leyó ninguna regla de runtimeCaching de vite.config.js',
    ).toBeGreaterThan(0)

    const desconocidas: string[] = []
    for (const ruta of RUTAS_DE_LA_API) {
      for (const regla of reglas) {
        if (!casa(regla, ruta)) continue
        // `NetworkOnly` no guarda nada: la respuesta no se queda en el navegador.
        if (regla.handler === 'NetworkOnly') continue
        const nombre = regla.options?.cacheName
        if (!nombre || !CACHES_DE_LA_API.includes(nombre)) {
          desconocidas.push(`${ruta} → ${nombre ?? '(la caché de Workbox por defecto)'}`)
        }
      }
    }

    expect(
      desconocidas,
      `\nUna regla del service worker guarda la API en una caché que la purga no borra.\n` +
        `Añade su cacheName a CACHES_DE_LA_API (utils/sesionEnElDispositivo.ts) o no la guardes:\n` +
        desconocidas.join('\n'),
    ).toEqual([])
  })

  it('el plazo con que se lee el historial sin red es el de su regla (2026-12-07)', async () => {
    // `hayHistorialGuardado` no cuenta una lista más vieja que este plazo, porque
    // Workbox ya no la serviría: si la regla cambia su plazo, este tiene que seguirla.
    // @ts-expect-error — ver arriba.
    await import('../../../vite.config.js')
    const reglas = (capturado.opciones?.workbox?.runtimeCaching ?? []) as ReglaDeCache[]
    const delHistorial = reglas.find((r) => casa(r, '/api/v1/sessions')) as ReglaDeCache & {
      options?: { expiration?: { maxAgeSeconds?: number } }
    }
    expect(delHistorial?.options?.expiration?.maxAgeSeconds).toBe(EDAD_MAXIMA_DEL_HISTORIAL_S)
  })

  it('la regla del historial sigue existiendo, y es la que la purga nombra', async () => {
    // @ts-expect-error — ver arriba.
    await import('../../../vite.config.js')
    const reglas = (capturado.opciones?.workbox?.runtimeCaching ?? []) as ReglaDeCache[]
    const delHistorial = reglas.filter((r) => casa(r, '/api/v1/sessions'))

    // Si algún día se deja de guardar el historial (D-15 lo guarda a propósito),
    // esta prueba avisa de que la purga ya no tiene nada que borrar.
    expect(delHistorial.map((r) => r.options?.cacheName)).toEqual(['mabel-sessions-history'])
    // Y una ruta que no es de la API no cae en ninguna caché de la lista.
    expect(reglas.some((r) => casa(r, '/api/v1/sessions', 'POST'))).toBe(false)
  })
})
