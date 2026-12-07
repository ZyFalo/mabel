import { describe, it, expect, vi, beforeEach } from 'vitest'
import apiClient from '../client'
import { rutaEstaEnElContrato } from './contrato'
import {
  eliminarSesion,
  guardarCheckin,
  guardarValoracion,
  crearSesion,
  leerMensajes,
  leerSesion,
  leerValoracion,
  listarSesiones,
  ocultarSesion,
  renombrarSesion,
  terminarSesion,
} from '../sesiones'
import { consultarReporte, reportarMensaje } from '../reportes'
import {
  cambiarContrasena,
  cambiarNombre,
  comprobarEnlaceDeRecuperacion,
  iniciarSesion,
  pedirEnlaceDeRecuperacion,
  registrarCuenta,
  restablecerContrasena,
} from '../cuenta'
import {
  aceptarConsentimiento,
  leerConsentimientoVigente,
  leerSituacionDelConsentimiento,
  reaceptarConsentimiento,
  reducirAlcanceDelConsentimiento,
  revocarConsentimiento,
} from '../consentimiento'
import { guardarPreferencias, leerPreferencias } from '../preferencias'
import {
  apagarElHistorial,
  borrarTodasLasConversaciones,
  eliminarCuenta,
  exportarMisDatos,
  exportarMisDatosEnCsv,
  reactivarElHistorial,
} from '../controlDeDatos'
import { leerLineasDeAyuda, registrarPanelMostrado } from '../sos'
import { leerSaludDelModelo } from '../salud'
import { leerInstitucion } from '../institucion'

vi.mock('../client', () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))

/**
 * Cada función del lado del estudiante hace exactamente la llamada que hacía la
 * pantalla que ahora la usa (cambio `contratos-en-las-fronteras`, tareas 8.2 y 8.3).
 *
 * Se fija el método, la ruta, el cuerpo y las opciones —con su número de argumentos, que
 * las pruebas de las pantallas comparan tal cual— y lo que devuelve: los datos de la
 * respuesta, o nada si nadie los leía. Una ruta que cambia sin querer cae aquí, con el
 * nombre de la función, y no en la pantalla que la usaba.
 */

type Metodo = 'get' | 'post' | 'put' | 'patch' | 'delete'

interface Caso {
  funcion: string
  llamar: () => Promise<unknown>
  metodo: Metodo
  /** Los argumentos de `apiClient[metodo]`, tal cual y en orden. */
  args: unknown[]
  /** `true` si la función devuelve `res.data`; `false` si no devuelve nada. */
  devuelveDatos: boolean
}

const CASOS: Caso[] = [
  // sesiones.ts
  {
    funcion: 'listarSesiones',
    llamar: () => listarSesiones(),
    metodo: 'get',
    args: ['/sessions'],
    devuelveDatos: true,
  },
  {
    funcion: 'crearSesion',
    llamar: () => crearSesion({ topic_hint: 'Ansiedad' }),
    metodo: 'post',
    args: ['/sessions', { topic_hint: 'Ansiedad' }],
    devuelveDatos: true,
  },
  {
    funcion: 'leerSesion',
    llamar: () => leerSesion('s1'),
    metodo: 'get',
    args: ['/sessions/s1'],
    devuelveDatos: true,
  },
  {
    funcion: 'leerSesion con tope',
    llamar: () => leerSesion('s1', 5000),
    metodo: 'get',
    args: ['/sessions/s1', { timeout: 5000 }],
    devuelveDatos: true,
  },
  {
    funcion: 'leerSesion (el id va codificado)',
    llamar: () => leerSesion('a b/c'),
    metodo: 'get',
    args: ['/sessions/a%20b%2Fc'],
    devuelveDatos: true,
  },
  {
    funcion: 'leerMensajes',
    llamar: () => leerMensajes('s1', 7000),
    metodo: 'get',
    args: ['/sessions/s1/messages', { timeout: 7000 }],
    devuelveDatos: true,
  },
  {
    funcion: 'renombrarSesion',
    llamar: () => renombrarSesion('s1', 'Mi nombre'),
    metodo: 'patch',
    args: ['/sessions/s1', { topic_hint: 'Mi nombre' }],
    devuelveDatos: false,
  },
  {
    funcion: 'terminarSesion',
    llamar: () => terminarSesion('s1'),
    metodo: 'patch',
    args: ['/sessions/s1', { action: 'end' }],
    devuelveDatos: false,
  },
  {
    funcion: 'guardarCheckin',
    llamar: () => guardarCheckin('s1', { mood: 5 }),
    metodo: 'patch',
    args: ['/sessions/s1', { checkin_payload: { mood: 5 } }],
    devuelveDatos: false,
  },
  {
    funcion: 'ocultarSesion',
    llamar: () => ocultarSesion('s1'),
    metodo: 'patch',
    args: ['/sessions/s1/hide'],
    devuelveDatos: false,
  },
  {
    funcion: 'eliminarSesion',
    llamar: () => eliminarSesion('s1'),
    metodo: 'delete',
    args: ['/sessions/s1'],
    devuelveDatos: false,
  },
  {
    funcion: 'leerValoracion',
    llamar: () => leerValoracion('s1'),
    metodo: 'get',
    args: ['/sessions/s1/rating'],
    devuelveDatos: true,
  },
  {
    funcion: 'guardarValoracion',
    llamar: () => guardarValoracion('s1', 4),
    metodo: 'put',
    args: ['/sessions/s1/rating', { rating: 4 }],
    devuelveDatos: false,
  },
  // reportes.ts
  {
    funcion: 'reportarMensaje',
    llamar: () => reportarMensaje('m1', { reason: 'other', details: 'x' }),
    metodo: 'post',
    args: ['/messages/m1/reports', { reason: 'other', details: 'x' }],
    devuelveDatos: false,
  },
  {
    funcion: 'consultarReporte',
    llamar: () => consultarReporte('m1'),
    metodo: 'get',
    args: ['/messages/m1/reports/check'],
    devuelveDatos: true,
  },
  // cuenta.ts
  {
    funcion: 'iniciarSesion',
    llamar: () => iniciarSesion({ email: 'a@b.co', password: 'x', remember_me: true }),
    metodo: 'post',
    args: ['/auth/login', { email: 'a@b.co', password: 'x', remember_me: true }],
    devuelveDatos: true,
  },
  {
    funcion: 'registrarCuenta',
    llamar: () => registrarCuenta({ email: 'a@b.co', password: 'x', display_name: 'Ana' }),
    metodo: 'post',
    args: ['/auth/register', { email: 'a@b.co', password: 'x', display_name: 'Ana' }],
    devuelveDatos: false,
  },
  {
    funcion: 'pedirEnlaceDeRecuperacion',
    llamar: () => pedirEnlaceDeRecuperacion('a@b.co'),
    metodo: 'post',
    args: ['/auth/forgot-password', { email: 'a@b.co' }],
    devuelveDatos: false,
  },
  {
    funcion: 'pedirEnlaceDeRecuperacion con tope',
    llamar: () => pedirEnlaceDeRecuperacion('a@b.co', 9000),
    metodo: 'post',
    args: ['/auth/forgot-password', { email: 'a@b.co' }, { timeout: 9000 }],
    devuelveDatos: false,
  },
  {
    funcion: 'comprobarEnlaceDeRecuperacion',
    llamar: () => comprobarEnlaceDeRecuperacion('tok'),
    metodo: 'get',
    args: ['/auth/reset-password/tok'],
    devuelveDatos: true,
  },
  {
    funcion: 'restablecerContrasena',
    llamar: () => restablecerContrasena('tok', 'Nueva-1234'),
    metodo: 'post',
    args: ['/auth/reset-password', { token: 'tok', new_password: 'Nueva-1234' }],
    devuelveDatos: false,
  },
  {
    funcion: 'cambiarContrasena',
    llamar: () => cambiarContrasena('vieja', 'nueva', 9000),
    metodo: 'put',
    args: [
      '/auth/change-password',
      { current_password: 'vieja', new_password: 'nueva' },
      { timeout: 9000 },
    ],
    devuelveDatos: true,
  },
  {
    funcion: 'cambiarNombre',
    llamar: () => cambiarNombre('Ana María'),
    metodo: 'patch',
    args: ['/users/me', { display_name: 'Ana María' }],
    devuelveDatos: true,
  },
  // consentimiento.ts
  {
    funcion: 'leerConsentimientoVigente',
    llamar: () => leerConsentimientoVigente(),
    metodo: 'get',
    args: ['/consent-versions/active'],
    devuelveDatos: true,
  },
  {
    funcion: 'leerSituacionDelConsentimiento',
    llamar: () => leerSituacionDelConsentimiento(),
    metodo: 'get',
    args: ['/users/me/consent-status'],
    devuelveDatos: true,
  },
  {
    funcion: 'leerSituacionDelConsentimiento con tope',
    llamar: () => leerSituacionDelConsentimiento(6000),
    metodo: 'get',
    args: ['/users/me/consent-status', { timeout: 6000 }],
    devuelveDatos: true,
  },
  {
    funcion: 'aceptarConsentimiento',
    llamar: () => aceptarConsentimiento('v1', 'solo_uso'),
    metodo: 'post',
    args: ['/consents', { consent_version_id: 'v1', scope: 'solo_uso' }],
    devuelveDatos: false,
  },
  {
    funcion: 'reaceptarConsentimiento',
    llamar: () => reaceptarConsentimiento('uso_mejora_anon'),
    metodo: 'patch',
    args: ['/consents/current', { action: 're-accept', scope: 'uso_mejora_anon' }],
    devuelveDatos: false,
  },
  {
    funcion: 'reducirAlcanceDelConsentimiento',
    llamar: () => reducirAlcanceDelConsentimiento(),
    metodo: 'patch',
    args: ['/consents/current', { action: 'reduce-scope' }],
    devuelveDatos: false,
  },
  {
    funcion: 'revocarConsentimiento',
    llamar: () => revocarConsentimiento(),
    metodo: 'patch',
    args: ['/consents/current', { action: 'revoke' }],
    devuelveDatos: false,
  },
  // preferencias.ts
  {
    funcion: 'leerPreferencias',
    llamar: () => leerPreferencias(),
    metodo: 'get',
    args: ['/preferences/me'],
    devuelveDatos: true,
  },
  {
    funcion: 'leerPreferencias con tope',
    llamar: () => leerPreferencias(20000),
    metodo: 'get',
    args: ['/preferences/me', { timeout: 20000 }],
    devuelveDatos: true,
  },
  {
    funcion: 'guardarPreferencias',
    llamar: () => guardarPreferencias({ save_history: false }),
    metodo: 'put',
    args: ['/preferences', { save_history: false }],
    devuelveDatos: true,
  },
  // controlDeDatos.ts
  {
    funcion: 'reactivarElHistorial',
    llamar: () => reactivarElHistorial(),
    metodo: 'post',
    args: ['/users/me/history/toggle-on'],
    devuelveDatos: false,
  },
  {
    funcion: 'apagarElHistorial',
    llamar: () => apagarElHistorial(),
    metodo: 'post',
    args: ['/users/me/history/toggle-off'],
    devuelveDatos: true,
  },
  {
    funcion: 'borrarTodasLasConversaciones',
    llamar: () => borrarTodasLasConversaciones('CONFIRMAR'),
    metodo: 'delete',
    args: ['/users/me/messages', { data: { confirmation: 'CONFIRMAR' } }],
    devuelveDatos: true,
  },
  {
    funcion: 'eliminarCuenta',
    llamar: () => eliminarCuenta('ELIMINAR'),
    metodo: 'delete',
    args: ['/users/me', { data: { confirmation: 'ELIMINAR' } }],
    devuelveDatos: false,
  },
  {
    funcion: 'exportarMisDatos',
    llamar: () => exportarMisDatos(),
    metodo: 'get',
    args: ['/users/me/export', { params: { format: 'json' } }],
    devuelveDatos: true,
  },
  {
    funcion: 'exportarMisDatosEnCsv',
    llamar: () => exportarMisDatosEnCsv(),
    metodo: 'get',
    args: ['/users/me/export', { params: { format: 'csv' }, responseType: 'blob' }],
    devuelveDatos: true,
  },
  // sos.ts, salud.ts, institucion.ts
  {
    funcion: 'leerLineasDeAyuda',
    llamar: () => leerLineasDeAyuda(),
    metodo: 'get',
    args: ['/system-config/sos'],
    devuelveDatos: true,
  },
  {
    funcion: 'registrarPanelMostrado',
    llamar: () => registrarPanelMostrado('auto', ['Línea 106', 'Línea 123'], null),
    metodo: 'post',
    args: [
      '/safety-events',
      {
        event_type: 'redirect_shown',
        payload: { trigger: 'auto', lines_shown: ['Línea 106', 'Línea 123'] },
        session_id: null,
      },
    ],
    devuelveDatos: false,
  },
  {
    funcion: 'leerSaludDelModelo',
    llamar: () => leerSaludDelModelo(20000),
    metodo: 'get',
    args: ['/llm/health', { timeout: 20000 }],
    devuelveDatos: true,
  },
  {
    funcion: 'leerInstitucion',
    llamar: () => leerInstitucion(),
    metodo: 'get',
    args: ['/system-config/institution'],
    devuelveDatos: true,
  },
]

describe('Las llamadas del estudiante, una por función', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it.each(CASOS)('$funcion hace la llamada de siempre', async (caso) => {
    const datos = { marca: caso.funcion }
    vi.mocked(apiClient[caso.metodo]).mockResolvedValue({ data: datos })

    const devuelto = await caso.llamar()

    expect(apiClient[caso.metodo]).toHaveBeenCalledTimes(1)
    expect(apiClient[caso.metodo]).toHaveBeenCalledWith(...caso.args)
    // Los datos de la respuesta, o nada: una función cuya respuesta nadie lee no la toca.
    expect(devuelto).toEqual(caso.devuelveDatos ? datos : undefined)
  })

  it.each(CASOS)('$funcion pide una ruta que está en el contrato', (caso) => {
    // La ruta se escribe a mano en cada función: una errata solo se vería usando la pantalla.
    expect(rutaEstaEnElContrato(caso.metodo, String(caso.args[0]))).toBe(true)
  })

  it('un error de la petición llega a quien llama, sin capturar', async () => {
    const fallo = Object.assign(new Error('409'), { response: { status: 409 } })
    vi.mocked(apiClient.post).mockRejectedValue(fallo)
    await expect(reportarMensaje('m1', { reason: 'other' })).rejects.toBe(fallo)
  })

  it('una función sin datos que leer sigue sirviendo con una respuesta vacía', async () => {
    // Las pantallas la usaban con `await apiClient.patch(...)` y no miraban la respuesta.
    vi.mocked(apiClient.patch).mockResolvedValue(undefined)
    await expect(ocultarSesion('s1')).resolves.toBeUndefined()
    await expect(revocarConsentimiento()).resolves.toBeUndefined()
  })
})
