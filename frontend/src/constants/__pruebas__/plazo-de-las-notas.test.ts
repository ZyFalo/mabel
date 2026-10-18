import { describe, it, expect } from 'vitest'

// `?raw` trae el archivo como texto, como en `roles.test.ts`: sin meter los
// tipos de Node en el `tsconfig` de la aplicación.
import cronDeRetencion from '../../../../backend/scripts/redact_old_message_ids.py?raw'
import { DIAS_DEL_TEXTO_DE_UNA_NOTA } from '../notasDeRevision'

/**
 * El campo de notas de la cola de crisis avisa de que el texto se borra a los
 * N días (SEG-09b). Quien borra es el cron, con su propia constante. Si las dos
 * se separan, el aviso promete un plazo que no se cumple, y es justo lo que la
 * persona de Bienestar tiene en cuenta al decidir qué escribe.
 */
describe('Plazo de las notas de revisión', () => {
  it('es el mismo que aplica el cron', () => {
    const plazo = cronDeRetencion.match(/^NOTE_RETENTION_DAYS = (\d+)$/m)

    expect(plazo, 'el cron ya no declara NOTE_RETENTION_DAYS').not.toBeNull()
    expect(Number(plazo?.[1])).toBe(DIAS_DEL_TEXTO_DE_UNA_NOTA)
  })
})
