import { describe, it, expect, vi, beforeEach } from 'vitest'
import apiClient from '../client'
import { rutaEstaEnElContrato } from './contrato'
import { RUTA_DE_LA_BITACORA, RUTA_DEL_CSV_DE_LA_BITACORA } from '../admin/bitacora'
import {
  cambiarMotorActivo,
  crearBorradorDeConsentimiento,
  eliminarBorradorDeConsentimiento,
  guardarConfiguracion,
  leerConfiguracion,
  leerEstadoDelSistema,
  leerInfoDelModelo,
  leerVersionesDeConsentimiento,
  probarElModelo,
  publicarVersionDeConsentimiento,
} from '../admin/configuracion'
import { descargarCsv } from '../admin/exportaciones'
import {
  RUTA_DE_EVENTOS,
  RUTA_DEL_CSV_DE_EVENTOS,
  cambiarEstadoDeEvento,
  contarEventosSinRevisar,
} from '../admin/eventos'
import {
  RUTA_DE_METRICAS_DE_BIENESTAR,
  RUTA_DE_METRICAS_DE_SEGURIDAD,
  RUTA_DE_METRICAS_DE_USO,
  RUTA_DE_METRICAS_TECNICAS,
  RUTA_DEL_CSV_DE_METRICAS,
  leerMetricas,
  leerResumenDelPanel,
} from '../admin/metricas'
import {
  RUTA_DE_REPORTES,
  RUTA_DEL_CSV_DE_REPORTES,
  cambiarEstadoDeReporte,
  leerPaginaDeReportes,
} from '../admin/reportes'
import { leerListado } from '../admin/listados'
import {
  RUTA_DE_USUARIOS,
  aplicarAccionEnLote,
  asignarGrupoAUsuario,
  asignarGrupoEnLote,
  cambiarCorreoDeUsuario,
  cambiarRolDeUsuario,
  darDeAltaRevisionClinica,
  deshabilitarUsuario,
  habilitarUsuario,
  leerFichaDeUsuario,
  leerGrupos,
} from '../admin/usuarios'

vi.mock('../client', () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))

/**
 * Cada función del panel hace exactamente la llamada que hacía la pantalla que ahora la
 * usa (cambio `contratos-en-las-fronteras`, tareas 9.1 a 9.5): método, ruta, cuerpo y
 * opciones, con su número de argumentos, y lo que devuelve (los datos de la respuesta, o
 * nada si nadie los leía). Una ruta que cambia sin querer cae aquí, con el nombre de la
 * función, y no en la pantalla del panel que la usaba.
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

const ID = '11111111-1111-4111-8111-111111111111'

const CASOS: Caso[] = [
  // admin/listados.ts
  {
    funcion: 'leerListado',
    llamar: () => leerListado('/admin/users', { page: 2, q: 'ana' }),
    metodo: 'get',
    args: ['/admin/users', { params: { page: 2, q: 'ana' } }],
    devuelveDatos: true,
  },
  // admin/usuarios.ts
  {
    funcion: 'leerGrupos',
    llamar: () => leerGrupos(),
    metodo: 'get',
    args: ['/admin/users/cohorts'],
    devuelveDatos: true,
  },
  {
    funcion: 'leerFichaDeUsuario',
    llamar: () => leerFichaDeUsuario(ID),
    metodo: 'get',
    args: [`/admin/users/${ID}`],
    devuelveDatos: true,
  },
  {
    funcion: 'leerFichaDeUsuario (el id de la URL va codificado)',
    llamar: () => leerFichaDeUsuario('../config'),
    metodo: 'get',
    args: ['/admin/users/..%2Fconfig'],
    devuelveDatos: true,
  },
  {
    funcion: 'deshabilitarUsuario',
    llamar: () => deshabilitarUsuario(ID, 'Pidió la baja por escrito'),
    metodo: 'patch',
    args: [`/admin/users/${ID}/disable`, { reason: 'Pidió la baja por escrito' }],
    devuelveDatos: false,
  },
  {
    funcion: 'habilitarUsuario',
    llamar: () => habilitarUsuario(ID),
    metodo: 'patch',
    args: [`/admin/users/${ID}/enable`],
    devuelveDatos: false,
  },
  {
    funcion: 'cambiarRolDeUsuario',
    llamar: () => cambiarRolDeUsuario(ID, 'clinical_reviewer', 'Entra a bienestar'),
    metodo: 'patch',
    args: [`/admin/users/${ID}/role`, { role: 'clinical_reviewer', reason: 'Entra a bienestar' }],
    devuelveDatos: true,
  },
  {
    funcion: 'cambiarCorreoDeUsuario',
    llamar: () => cambiarCorreoDeUsuario(ID, 'ana@academia.umb.edu.co', 'Cambió de correo'),
    metodo: 'patch',
    args: [
      `/admin/users/${ID}/email`,
      { email: 'ana@academia.umb.edu.co', reason: 'Cambió de correo' },
    ],
    devuelveDatos: true,
  },
  {
    funcion: 'asignarGrupoAUsuario',
    llamar: () => asignarGrupoAUsuario(ID, 'piloto-1'),
    metodo: 'patch',
    args: [`/admin/users/${ID}/cohort`, { cohort: 'piloto-1' }],
    devuelveDatos: false,
  },
  {
    funcion: 'asignarGrupoAUsuario sin grupo',
    llamar: () => asignarGrupoAUsuario(ID, null),
    metodo: 'patch',
    args: [`/admin/users/${ID}/cohort`, { cohort: null }],
    devuelveDatos: false,
  },
  {
    funcion: 'asignarGrupoEnLote',
    llamar: () => asignarGrupoEnLote([ID, 'otro'], 'piloto-1'),
    metodo: 'patch',
    args: ['/admin/users/cohort/bulk', { user_ids: [ID, 'otro'], cohort: 'piloto-1' }],
    devuelveDatos: true,
  },
  {
    funcion: 'aplicarAccionEnLote al deshabilitar lleva el motivo',
    llamar: () => aplicarAccionEnLote([ID], 'disable', 'Baja solicitada por la persona'),
    metodo: 'post',
    args: [
      '/admin/users/bulk-action',
      { user_ids: [ID], action: 'disable', reason: 'Baja solicitada por la persona' },
    ],
    devuelveDatos: true,
  },
  {
    funcion: 'aplicarAccionEnLote al reactivar no lleva motivo',
    llamar: () => aplicarAccionEnLote([ID], 'enable', 'se ignora'),
    metodo: 'post',
    args: ['/admin/users/bulk-action', { user_ids: [ID], action: 'enable' }],
    devuelveDatos: true,
  },
  {
    funcion: 'aplicarAccionEnLote al eliminar no lleva motivo',
    llamar: () => aplicarAccionEnLote([ID], 'delete', 'se ignora'),
    metodo: 'post',
    args: ['/admin/users/bulk-action', { user_ids: [ID], action: 'delete' }],
    devuelveDatos: true,
  },
  {
    funcion: 'darDeAltaRevisionClinica',
    llamar: () =>
      darDeAltaRevisionClinica({
        email: 'revisora@umb.edu.co',
        display_name: 'Marta Ríos',
        reason: 'Nueva revisora de bienestar',
      }),
    metodo: 'post',
    args: [
      '/admin/users/clinical-reviewers',
      {
        email: 'revisora@umb.edu.co',
        display_name: 'Marta Ríos',
        reason: 'Nueva revisora de bienestar',
      },
    ],
    devuelveDatos: true,
  },
  // admin/reportes.ts
  {
    funcion: 'leerPaginaDeReportes',
    llamar: () => leerPaginaDeReportes({ status: 'open', page: 1, page_size: 1 }),
    metodo: 'get',
    args: ['/admin/reports', { params: { status: 'open', page: 1, page_size: 1 } }],
    devuelveDatos: true,
  },
  {
    funcion: 'leerPaginaDeReportes sin estado',
    llamar: () => leerPaginaDeReportes({ page: 1, page_size: 100 }),
    metodo: 'get',
    args: ['/admin/reports', { params: { page: 1, page_size: 100 } }],
    devuelveDatos: true,
  },
  {
    funcion: 'cambiarEstadoDeReporte',
    llamar: () => cambiarEstadoDeReporte('r1', 'triaged', 'Empiezo a revisarlo'),
    metodo: 'patch',
    args: ['/admin/reports/r1', { status: 'triaged', notes: 'Empiezo a revisarlo' }],
    devuelveDatos: true,
  },
  // admin/eventos.ts
  {
    funcion: 'contarEventosSinRevisar',
    llamar: () => contarEventosSinRevisar(),
    metodo: 'get',
    args: ['/admin/safety-events/pending-count'],
    devuelveDatos: true,
  },
  {
    funcion: 'cambiarEstadoDeEvento',
    llamar: () => cambiarEstadoDeEvento('e1', 'reviewed', undefined),
    metodo: 'patch',
    args: ['/admin/safety-events/e1', { status: 'reviewed', notes: undefined }],
    devuelveDatos: true,
  },
  {
    funcion: 'cambiarEstadoDeEvento con nota',
    llamar: () => cambiarEstadoDeEvento('e1', 'resolved', 'Se contactó a la persona'),
    metodo: 'patch',
    args: ['/admin/safety-events/e1', { status: 'resolved', notes: 'Se contactó a la persona' }],
    devuelveDatos: true,
  },
  // admin/metricas.ts
  {
    funcion: 'leerResumenDelPanel',
    llamar: () => leerResumenDelPanel(),
    metodo: 'get',
    args: ['/admin/dashboard'],
    devuelveDatos: true,
  },
  {
    funcion: 'leerMetricas',
    llamar: () =>
      leerMetricas(RUTA_DE_METRICAS_DE_USO, {
        from: '2026-10-01',
        to: '2026-10-17',
        cohort: 'piloto-1',
      }),
    metodo: 'get',
    args: [
      '/admin/metrics/usage',
      { params: { from: '2026-10-01', to: '2026-10-17', cohort: 'piloto-1' } },
    ],
    devuelveDatos: true,
  },
  // admin/configuracion.ts
  {
    funcion: 'leerConfiguracion',
    llamar: () => leerConfiguracion(),
    metodo: 'get',
    args: ['/admin/config'],
    devuelveDatos: true,
  },
  {
    funcion: 'guardarConfiguracion sin bloqueo en juego va con dos argumentos',
    llamar: () => guardarConfiguracion('study_lock_enabled', true),
    metodo: 'patch',
    args: ['/admin/config/study_lock_enabled', { value: true }],
    devuelveDatos: false,
  },
  {
    funcion: 'guardarConfiguracion sin saltar el bloqueo',
    llamar: () => guardarConfiguracion('sos_severity_threshold', 3, false),
    metodo: 'patch',
    args: ['/admin/config/sos_severity_threshold', { value: 3 }, undefined],
    devuelveDatos: false,
  },
  {
    funcion: 'guardarConfiguracion saltando el bloqueo',
    llamar: () => guardarConfiguracion('guardrails_enabled', false, true),
    metodo: 'patch',
    args: [
      '/admin/config/guardrails_enabled',
      { value: false },
      { headers: { 'X-Study-Lock-Override': 'true' } },
    ],
    devuelveDatos: false,
  },
  {
    funcion: 'leerVersionesDeConsentimiento',
    llamar: () => leerVersionesDeConsentimiento(),
    metodo: 'get',
    args: ['/admin/consent-versions'],
    devuelveDatos: true,
  },
  {
    funcion: 'crearBorradorDeConsentimiento',
    llamar: () => crearBorradorDeConsentimiento({ version: '4.0', title: 'T', body: 'Texto' }),
    metodo: 'post',
    args: ['/admin/consent-versions', { version: '4.0', title: 'T', body: 'Texto' }],
    devuelveDatos: true,
  },
  {
    funcion: 'publicarVersionDeConsentimiento',
    llamar: () => publicarVersionDeConsentimiento('v1'),
    metodo: 'post',
    args: ['/admin/consent-versions/v1/publish'],
    devuelveDatos: false,
  },
  {
    funcion: 'eliminarBorradorDeConsentimiento',
    llamar: () => eliminarBorradorDeConsentimiento('v1'),
    metodo: 'delete',
    args: ['/admin/consent-versions/v1'],
    devuelveDatos: false,
  },
  {
    funcion: 'leerEstadoDelSistema',
    llamar: () => leerEstadoDelSistema(),
    metodo: 'get',
    args: ['/admin/services-health'],
    devuelveDatos: true,
  },
  {
    funcion: 'leerInfoDelModelo',
    llamar: () => leerInfoDelModelo(),
    metodo: 'get',
    args: ['/admin/llm-info'],
    devuelveDatos: true,
  },
  {
    funcion: 'cambiarMotorActivo',
    llamar: () => cambiarMotorActivo('motor_zeta'),
    metodo: 'patch',
    args: ['/admin/config/llm_provider_active', { value: 'motor_zeta' }],
    devuelveDatos: false,
  },
  {
    funcion: 'probarElModelo',
    llamar: () => probarElModelo(),
    metodo: 'post',
    args: ['/admin/config/llm/test'],
    devuelveDatos: true,
  },
  // admin/exportaciones.ts
  {
    funcion: 'descargarCsv',
    llamar: () => descargarCsv('/admin/reports/export.csv', { status: 'open' }),
    metodo: 'get',
    args: ['/admin/reports/export.csv', { params: { status: 'open' }, responseType: 'blob' }],
    devuelveDatos: true,
  },
  {
    funcion: 'descargarCsv sin filtros',
    llamar: () => descargarCsv('/admin/logs/export.csv', undefined),
    metodo: 'get',
    args: ['/admin/logs/export.csv', { params: undefined, responseType: 'blob' }],
    devuelveDatos: true,
  },
]

describe('Las llamadas del panel, una por función', () => {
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

  it('las rutas que las páginas piden al hook y al botón de exportar son las del contrato', () => {
    // Las pasan `Users`, `Reportes`, la cola de crisis, la bitácora y Métricas: no las escriben ellas.
    for (const ruta of [RUTA_DE_USUARIOS, RUTA_DE_REPORTES, RUTA_DE_EVENTOS, RUTA_DE_LA_BITACORA]) {
      expect(rutaEstaEnElContrato('get', ruta), ruta).toBe(true)
    }
    for (const ruta of [
      RUTA_DE_METRICAS_DE_USO,
      RUTA_DE_METRICAS_DE_BIENESTAR,
      RUTA_DE_METRICAS_TECNICAS,
      RUTA_DE_METRICAS_DE_SEGURIDAD,
      RUTA_DEL_CSV_DE_REPORTES,
      RUTA_DEL_CSV_DE_EVENTOS,
      RUTA_DEL_CSV_DE_LA_BITACORA,
      RUTA_DEL_CSV_DE_METRICAS,
    ]) {
      expect(rutaEstaEnElContrato('get', ruta), ruta).toBe(true)
    }
  })

  it('un error de la petición llega a quien llama, sin capturar', async () => {
    const fallo = Object.assign(new Error('409'), { response: { status: 409 } })
    vi.mocked(apiClient.patch).mockRejectedValue(fallo)
    await expect(deshabilitarUsuario(ID, 'Motivo de al menos diez')).rejects.toBe(fallo)
  })
})
