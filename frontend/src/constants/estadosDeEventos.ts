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
import type { EstadoDeEvento } from '../api/tipos'
import type { TonoDeChip } from '../components/admin/paletaDeChip'

/**
 * Los estados, del contrato de la API (`chk_safety_events_status` en el servidor).
 * Hasta el 2026-11-03 la unión se escribía aquí a mano; ahora un estado nuevo en el
 * servidor rompe `tsc` en los mapas de abajo, que tienen que nombrarlos todos.
 */
export type { EstadoDeEvento }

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

/**
 * Qué reclama cada estado de quien mira (cambio `repaso-del-panel`, ⑬): sin
 * revisar es rojo, revisado ámbar y resuelto verde. Vivía dos veces, en la cola
 * y en el Resumen, con el mismo mapa escrito a mano.
 */
export const TONO_DEL_ESTADO: Readonly<Record<EstadoDeEvento, TonoDeChip>> = {
  active: 'pendiente',
  reviewed: 'enCurso',
  resolved: 'resuelto',
}

/** El tono de un estado tal y como llega de la API; uno desconocido, neutro. */
export function tonoDelEstado(estado: string): TonoDeChip {
  return (TONO_DEL_ESTADO as Record<string, TonoDeChip>)[estado] ?? 'neutro'
}
