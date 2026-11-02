import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { conRecargaSiFaltaElTrozo, ESPERA_DEL_SW_MS } from '../cargaDiferida'
import fuenteDeApp from '../../App.tsx?raw'

/**
 * Tras un despliegue, un trozo del panel que ya no existe recarga la página una vez (C8).
 *
 * El panel llega en trozos con el hash del build en el nombre, fuera del
 * precache. Una pestaña abierta desde antes del despliegue pide los viejos, el
 * servidor responde 404 y `React.lazy` recuerda el fallo: el panel no abría
 * hasta recargar a mano. Ahora, ante un fallo de CARGA, se pide al service
 * worker la versión nueva, se espera a que tome el control y se recarga; una
 * vez por trozo y por minuto, así que si vuelve a fallar enseguida el error
 * llega a la barrera de errores, sin bucles. Un error al ejecutar el trozo va
 * directo a la barrera.
 */

const CLAVE = 'mabel_recarga_por_trozo'
const MARCO = { default: 'el marco del panel' }
const MODULO = { default: 'la página del panel' }
const trozoQueFalta = () =>
  Promise.reject(new TypeError('Failed to fetch dynamically imported module: /assets/panel-x.js'))

/** Cómo acabó la carga, sin esperar a que acabe si se quedó esperando. */
async function como(promesa: Promise<unknown>): Promise<'cargó' | 'falló' | 'esperando'> {
  const pendiente = Symbol('pendiente')
  const gana = await Promise.race([
    promesa.then(
      () => 'cargó' as const,
      () => 'falló' as const,
    ),
    new Promise((resolver) => setTimeout(() => resolver(pendiente), 0)),
  ])
  return gana === pendiente ? 'esperando' : (gana as 'cargó' | 'falló')
}

/** Un service worker de mentira: `update()` y, si se le pide, `controllerchange`. */
function serviceWorker(o: { tomaElControl: boolean; registrado?: boolean }) {
  const contenedor = new EventTarget()
  const update = vi.fn(async () => {
    if (o.tomaElControl)
      setTimeout(() => contenedor.dispatchEvent(new Event('controllerchange')), 50)
  })
  const getRegistration = vi.fn(async () => (o.registrado === false ? undefined : { update }))
  Object.assign(contenedor, { getRegistration })
  vi.stubGlobal('navigator', { serviceWorker: contenedor })
  return { update, getRegistration }
}

describe('carga diferida de los trozos del panel', () => {
  const recargar = vi.fn()

  beforeEach(() => {
    sessionStorage.clear()
    recargar.mockReset()
    vi.stubGlobal('location', { reload: recargar, href: '/admin/safety-events' })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('si falta el trozo, recarga la página una vez y se queda esperando', async () => {
    const carga = conRecargaSiFaltaElTrozo('Metrics', trozoQueFalta)()

    await vi.waitFor(() =>
      expect(recargar, 'un trozo que ya no existe no recargó la página').toHaveBeenCalledTimes(1),
    )
    expect(sessionStorage.getItem(CLAVE), 'no quedó la guarda contra los bucles').not.toBeNull()
    expect(await como(carga), 'mientras recarga, el panel no debe caer en la barrera').toBe(
      'esperando',
    )
  })

  it('si vuelve a faltar justo después de recargar, no recarga otra vez: el error sigue', async () => {
    const cargar = conRecargaSiFaltaElTrozo('Metrics', trozoQueFalta)
    cargar()
    await vi.waitFor(() => expect(recargar).toHaveBeenCalledTimes(1))

    await expect(cargar()).rejects.toThrow('dynamically imported module')
    expect(recargar, 'recargó en bucle').toHaveBeenCalledTimes(1)
  })

  it('el marco que carga bien no borra la guarda de la página que falla: no hay bucle', async () => {
    // Cada página del panel se pinta dentro de `AdminLayout`, otro trozo
    // diferido que carga siempre antes. Si su carga buena borraba la guarda
    // de todos, la página recargaba en cada carga, sin fin (segunda
    // validación, P1). Tres cargas de la pestaña; `sessionStorage` sobrevive
    // a la recarga, como en el navegador.
    const marco = conRecargaSiFaltaElTrozo('AdminLayout', () => Promise.resolve(MARCO))
    const pagina = conRecargaSiFaltaElTrozo('Metrics', trozoQueFalta)
    const cargas: string[] = []

    for (let carga = 1; carga <= 3; carga++) {
      await expect(marco()).resolves.toBe(MARCO)
      cargas.push(await como(pagina()))
    }

    expect(recargar, 'la pestaña recargó en bucle').toHaveBeenCalledTimes(1)
    expect(cargas, 'tras la recarga, el fallo no llegó a la barrera de errores').toEqual([
      'esperando',
      'falló',
      'falló',
    ])
  })

  it('un error al ejecutar el trozo no recarga: va directo a la barrera', async () => {
    const roto = () => Promise.reject(new ReferenceError('Metrics is not defined'))

    const carga = conRecargaSiFaltaElTrozo('Metrics', roto)()
    expect(await como(carga), 'un error al ejecutar el trozo no llegó a la barrera').toBe('falló')
    await expect(carga).rejects.toThrow('is not defined')
    expect(recargar, 'recargó por un error que recargar no arregla').not.toHaveBeenCalled()
  })

  it('una guarda vieja no bloquea la recarga de un despliegue posterior', async () => {
    sessionStorage.setItem(CLAVE, JSON.stringify({ Metrics: Date.now() - 5 * 60_000 }))

    conRecargaSiFaltaElTrozo('Metrics', trozoQueFalta)()

    await vi.waitFor(() => expect(recargar).toHaveBeenCalledTimes(1))
  })

  it('una carga buena devuelve el módulo y borra solo su guarda', async () => {
    sessionStorage.setItem(CLAVE, JSON.stringify({ Metrics: Date.now(), Users: Date.now() }))

    await expect(
      conRecargaSiFaltaElTrozo('Metrics', () => Promise.resolve(MODULO))(),
    ).resolves.toBe(MODULO)
    expect(Object.keys(JSON.parse(sessionStorage.getItem(CLAVE) ?? '{}'))).toEqual(['Users'])
    expect(recargar).not.toHaveBeenCalled()
  })

  it('sin almacenamiento no hay guarda, así que no recarga sola', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('bloqueado', 'SecurityError')
    })

    await expect(conRecargaSiFaltaElTrozo('Metrics', trozoQueFalta)()).rejects.toThrow()
    expect(recargar).not.toHaveBeenCalled()
  })

  describe('con service worker', () => {
    // El service worker viejo atiende la recarga con el `index.html` de su
    // precache: sin pedirle antes la versión nueva, el trozo viejo volvía a
    // dar 404 y se acababa en la barrera (segunda validación, C1).
    it('pide la versión nueva y recarga cuando el nuevo toma el control', async () => {
      const { update } = serviceWorker({ tomaElControl: true })

      conRecargaSiFaltaElTrozo('Metrics', trozoQueFalta)()

      await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(1))
      expect(
        recargar,
        'recargó sin esperar a que el service worker nuevo tomara el control',
      ).not.toHaveBeenCalled()
      await vi.waitFor(() => expect(recargar).toHaveBeenCalledTimes(1))
      expect(update.mock.invocationCallOrder[0]).toBeLessThan(recargar.mock.invocationCallOrder[0])
    })

    it('si el nuevo no toma el control, recarga al llegar al tope', async () => {
      vi.useFakeTimers()
      const { update } = serviceWorker({ tomaElControl: false })

      conRecargaSiFaltaElTrozo('Metrics', trozoQueFalta)()
      await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(1))
      await vi.advanceTimersByTimeAsync(ESPERA_DEL_SW_MS - 100)
      expect(recargar, 'no esperó al service worker').not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(200)

      expect(
        recargar,
        'se quedó esperando al service worker más allá del tope',
      ).toHaveBeenCalledTimes(1)
    })

    it('sin registro, recarga directamente', async () => {
      const { getRegistration } = serviceWorker({ tomaElControl: false, registrado: false })

      conRecargaSiFaltaElTrozo('Metrics', trozoQueFalta)()

      await vi.waitFor(() => expect(recargar).toHaveBeenCalledTimes(1))
      expect(getRegistration).toHaveBeenCalled()
    })
  })

  it('todas las páginas diferidas de App.tsx van envueltas, cada una con su nombre', () => {
    const diferidas = fuenteDeApp.match(/lazy\(/g) ?? []
    const nombres = [
      ...fuenteDeApp.matchAll(
        /lazy\(\s*conRecargaSiFaltaElTrozo\(\s*'([^']+)',\s*\(\) => import\(/g,
      ),
    ].map((m) => m[1])
    // El marco y las siete páginas del panel. Eran nueve hasta que se retiró
    // «Cargar datos del estudio» (decisión 63, 2026-10-18).
    expect(diferidas.length, 'App.tsx ya no difiere el panel').toBeGreaterThanOrEqual(8)
    expect(nombres.length, 'una página diferida no se recupera tras un despliegue').toBe(
      diferidas.length,
    )
    expect(new Set(nombres).size, 'dos trozos comparten guarda: uno borraría la del otro').toBe(
      nombres.length,
    )
  })
})
