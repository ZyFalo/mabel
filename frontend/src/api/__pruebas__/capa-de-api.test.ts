import { describe, it, expect } from 'vitest'

// `?raw` trae cada archivo como texto, como en `roles.test.ts`: lo que se mira es
// cómo están escritos, no lo que exportan.
import esquema from '../generado/esquema.d.ts?raw'
import tipos from '../tipos.ts?raw'
import tiposDelPanel from '../../types/admin.ts?raw'
import roles from '../../constants/roles.ts?raw'
import motivos from '../../constants/reportReasons.ts?raw'
import estados from '../../constants/estadosDeEventos.ts?raw'
import sesion from '../../stores/authStore.ts?raw'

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

  it('no quedan tipos de respuesta escritos a mano en types/admin.ts', () => {
    expect(codigo(tiposDelPanel)).not.toMatch(/\binterface\b/)
    expect(codigo(tiposDelPanel)).toMatch(/from '\.\.\/api\/tipos'/)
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
  })
})
