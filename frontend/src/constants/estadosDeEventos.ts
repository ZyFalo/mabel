/**
 * Cómo se llaman los estados de un evento de seguridad en todo el panel.
 *
 * Única fuente, como `roles.ts` lo es de los roles (CON2-01a). Hasta el
 * 2026-09-26 cada pantalla tenía su mapa y no coincidían: el mismo evento
 * era «Revisado» en la cola de crisis y «En revisión» en el Resumen, que
 * además mezclaba cinco estados de Reportes (`open`, `triaged`…) que un
 * evento no puede tener: el CHECK `chk_safety_events_status` solo admite
 * `active`, `reviewed` y `resolved`.
 *
 * Reportes conserva su propio vocabulario a propósito: allí `triaged` sí es
 * «En revisión».
 */
export type EstadoDeEvento = 'active' | 'reviewed' | 'resolved'

export const NOMBRE_DEL_ESTADO: Record<EstadoDeEvento, string> = {
  active: 'Sin revisar',
  reviewed: 'Revisado',
  resolved: 'Resuelto',
}

/** Los estados en el orden en que avanza un evento. */
export const ESTADOS_DE_EVENTO: readonly EstadoDeEvento[] = ['active', 'reviewed', 'resolved']

/** El nombre de un estado tal y como llega de la API; uno desconocido se muestra tal cual. */
export function nombreDelEstado(estado: string): string {
  return (NOMBRE_DEL_ESTADO as Record<string, string>)[estado] ?? estado
}
