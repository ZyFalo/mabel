import { describe, it, expect } from 'vitest'

import { ESTADOS_DE_EVENTO, NOMBRE_DEL_ESTADO, nombreDelEstado } from '../estadosDeEventos'

/**
 * El vocabulario de estados de un evento de seguridad (CON2-01a).
 *
 * Una sola fuente para la cola de crisis y el Resumen, con los tres estados
 * que admite la base (`chk_safety_events_status`) y ninguno de Reportes.
 */
describe('Estados de un evento de seguridad', () => {
  it('solo contiene los tres estados que admite la base', () => {
    expect(Object.keys(NOMBRE_DEL_ESTADO).sort()).toEqual(['active', 'resolved', 'reviewed'])
    expect([...ESTADOS_DE_EVENTO].sort()).toEqual(['active', 'resolved', 'reviewed'])
  })

  it('dice «Sin revisar», «Revisado» y «Resuelto»', () => {
    expect(ESTADOS_DE_EVENTO.map(nombreDelEstado)).toEqual(['Sin revisar', 'Revisado', 'Resuelto'])
  })

  it('no traduce estados de otros dominios: un valor desconocido se muestra tal cual', () => {
    for (const ajeno of ['open', 'triaged', 'dismissed']) {
      expect(nombreDelEstado(ajeno)).toBe(ajeno)
    }
  })
})
