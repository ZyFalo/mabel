import { describe, it, expect } from 'vitest'

// `?raw` trae cada archivo como texto, como en `roles.test.ts`: lo que se mira es
// cómo están escritos, no lo que exportan.
import esquema from '../generado/esquema.d.ts?raw'
import tipos from '../tipos.ts?raw'
import roles from '../../constants/roles.ts?raw'
import motivos from '../../constants/reportReasons.ts?raw'
import estados from '../../constants/estadosDeEventos.ts?raw'
import sesion from '../../stores/authStore.ts?raw'
import etiquetasDeConsentimiento from '../../components/admin/consentLabels.ts?raw'
import tiposDeEventos from '../../components/admin/eventos/tipos.ts?raw'
import reportes from '../../pages/admin/Reports.tsx?raw'
import configuracionDeEslint from '../../../eslint.config.js?raw'

/**
 * Los tipos del cliente salen del contrato de la API (cambio `contratos-en-las-fronteras`, D9 y D10).
 *
 * El servidor publica su contrato (`generado/openapi.json`) y `npm run api:tipos` lo
 * convierte en `generado/esquema.d.ts`; el CI comprueba que está al día
 * (`npm run api:comprobar`). Aquí se vigila que nada de eso llegue al bundle y que lo
 * que el cliente escribía a mano (las uniones de vocabularios, los tipos del listado
 * de cuentas) sea ahora alias de lo generado, para que un valor nuevo en el servidor
 * rompa `tsc` donde falte tratarlo.
 */

/** Las líneas de código de un archivo de TypeScript, sin los comentarios. */
function codigo(fuente: string): string {
  return fuente.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
}

describe('La capa de tipos de la API', () => {
  it('los tipos generados son solo tipos: nada llega al bundle', () => {
    expect(esquema).toContain('export interface components')
    expect(codigo(esquema)).not.toMatch(/\bexport\s+(const|let|var|function|class|enum|default)\b/)
    expect(codigo(tipos)).not.toMatch(/\bexport\s+(const|let|var|function|class|enum|default)\b/)
    expect(codigo(tipos)).toMatch(/^import type \{ components \} from '\.\/generado\/esquema'/m)
  })

  it('no quedan tipos de respuesta escritos a mano', () => {
    // Estos nombres eran copias del contrato (la ficha de la cuenta con dos formas, las
    // respuestas de un modal…). Si vuelve alguno, vuelve una copia que puede divergir.
    const declaradas = Object.entries(FUERA_DE_LA_CAPA).flatMap(([ruta, fuente]) =>
      TIPOS_RETIRADOS.filter((nombre) =>
        new RegExp(`\\binterface\\s+${nombre}\\b|\\btype\\s+${nombre}\\s*=\\s*\\{`).test(
          codigo(fuente),
        ),
      ).map((nombre) => `${ruta.replace('../../', 'src/')}: ${nombre}`),
    )
    expect(declaradas).toEqual([])
    // `types/admin.ts` se retiró: sus dos tipos son ahora alias de `api/tipos.ts`.
    expect(Object.keys(FUERA_DE_LA_CAPA)).not.toContain('../../types/admin.ts')
  })

  it('los mapas de vocabularios cerrados usan el alias generado', () => {
    // Una etiqueta por valor del contrato: un valor nuevo sin etiqueta rompe `tsc`.
    expect(codigo(roles).match(/\} satisfies Record<RolDeActor, string>/g)).toHaveLength(2)
    expect(codigo(motivos)).toMatch(/\} satisfies Record<MotivoDeReporte, string>/)
    expect(codigo(motivos)).toMatch(/\] as const satisfies readonly MotivoDeReporte\[\]/)
    expect(codigo(estados)).toMatch(/import type \{ EstadoDeEvento \} from '\.\.\/api\/tipos'/)
    expect(codigo(estados)).not.toMatch(/type EstadoDeEvento\s*=/)
    expect(codigo(sesion)).toMatch(/export type UserRole = Rol\b/)
    expect(codigo(sesion)).toMatch(/\} satisfies Record<UserRole, true>/)
    // El panel: los estados y alcances del consentimiento, los estados y motivos de los reportes
    // y los estados de los eventos salen del contrato, no de una unión escrita aquí.
    expect(codigo(etiquetasDeConsentimiento)).toMatch(
      /\} satisfies Record<EstadoDeConsentimiento, string>/,
    )
    expect(codigo(etiquetasDeConsentimiento)).toMatch(
      /\} satisfies Record<AlcanceDelConsentimiento, string>/,
    )
    expect(codigo(reportes)).toMatch(/\} satisfies Record<MotivoDeReporte, ColorDeChip>/)
    expect(codigo(reportes)).toMatch(/\} satisfies Record<EstadoDeReporte, string>/)
    expect(codigo(reportes)).not.toMatch(/type Report(Status|Reason)\s*=/)
    expect(codigo(tiposDeEventos)).toMatch(/export type EventStatus = EstadoDeEvento/)
  })
})

/**
 * Las llamadas a la API viven en `src/api/` (cambio `contratos-en-las-fronteras`, D10).
 *
 * Una página, un componente, un almacén o un hook no escriben rutas ni importan el
 * `apiClient`: llaman a una función de su módulo de dominio (`sesiones.ts`,
 * `admin/usuarios.ts`…), que usa el cliente y devuelve datos con los tipos del
 * contrato. Así las rutas no se dispersan por 49 archivos y un cambio del servidor
 * rompe `tsc` en un solo sitio. Lo único que se importa de `api/client` fuera de la
 * capa son sus dos funciones de sesión (`atenderErrorDeSesion`, `setOnSessionExpired`).
 *
 * Lo comprueba también `no-restricted-imports` en `eslint.config.js`; esta prueba lo
 * hace sin depender de la configuración del linter y nombra el archivo.
 */
const FUERA_DE_LA_CAPA = import.meta.glob(
  [
    '../../**/*.{ts,tsx}',
    '!../../api/**',
    '!../../**/__pruebas__/**',
    '!../../**/*.{test,spec}.{ts,tsx}',
    '!../../test/**',
  ],
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>

/** Tipos escritos a mano que se retiraron por duplicar el contrato: no pueden volver a declararse. */
const TIPOS_RETIRADOS = [
  'RawUserDetail',
  'StudentFileDetail',
  'BulkActionResponse',
  'RespuestaDelAlta',
  'ExportData',
  'ConsentStatusValue',
  'SafetyEventAdminItem',
  'SafetyEventNoteEntry',
  'SafetyEventStudent',
  'SafetyEventsListResponse',
  'ReportAdminItem',
  'ReportsListResponse',
  'ReportNoteEntry',
  'AuditLogItem',
  'AuditLogsResponse',
  'ServicesHealth',
  'ServiceCheck',
  'UltimaPrueba',
  'ResultadoDeLaPrueba',
  'DashboardKpis',
  'SessionsSeriesPoint',
  'LatencySeriesPoint',
  'SafetyTypePoint',
  'GuardrailsPoint',
  'UsageResponse',
  'WellbeingResponse',
  'TechnicalResponse',
  'SafetyResponse',
]

/** Lo que `api/client` exporta además del cliente: se puede importar desde cualquier sitio. */
const DE_SESION = new Set(['atenderErrorDeSesion', 'setOnSessionExpired'])

/** Los archivos fuera de `api/` que importan algo de `api/client` aparte de lo de sesión. */
function archivosQueImportanElCliente(): string[] {
  const importa = /import\s+(?:type\s+)?([^;'"]*?)\s+from\s+['"][^'"]*\/api\/client['"]/g
  const archivos: string[] = []
  for (const [ruta, fuente] of Object.entries(FUERA_DE_LA_CAPA)) {
    for (const m of codigo(fuente).matchAll(importa)) {
      const clausula = m[1]
      const nombres = (clausula.match(/\{([^}]*)\}/)?.[1] ?? '')
        .split(',')
        .map((n) => n.trim())
        .filter(Boolean)
      const fueraDeLlaves = clausula
        .replace(/\{[^}]*\}/, '')
        .replace(/,/g, '')
        .trim()
      if (fueraDeLlaves !== '' || nombres.some((n) => !DE_SESION.has(n))) {
        archivos.push(ruta.replace('../../', 'src/'))
        break
      }
    }
  }
  return archivos.sort()
}

describe('La capa de llamadas a la API', () => {
  it('fuera de src/api/ nadie importa el apiClient', () => {
    expect(archivosQueImportanElCliente()).toEqual([])
  })

  it('ESLint lo prohíbe también: no-restricted-imports sobre api/client, salvo lo de sesión', () => {
    // Si alguien quita la regla, esta prueba sigue vigilando, pero el aviso en el editor se pierde.
    expect(configuracionDeEslint).toContain("'no-restricted-imports'")
    expect(configuracionDeEslint).toContain("group: ['**/api/client']")
    expect(configuracionDeEslint).toContain(
      "allowImportNames: ['atenderErrorDeSesion', 'setOnSessionExpired']",
    )
  })
})
