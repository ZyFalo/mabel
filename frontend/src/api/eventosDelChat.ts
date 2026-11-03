/**
 * Cómo lee el cliente cada evento del stream del chat (cambio `contratos-en-las-fronteras`, D11).
 *
 * El servidor emite cinco formas, que se distinguen por sus claves (`backend/app/schemas/chat.py`):
 * no hay un campo `tipo`, porque sería un cambio de protocolo y la PWA guarda clientes
 * viejos en caché. Esto las reconoce con las reglas con que `chatStore` las despachaba
 * antes de tener tipos —el mismo orden y las mismas comprobaciones— y devuelve cada una
 * con su tipo generado y una etiqueta local para despachar.
 *
 * Es tolerante a propósito, como antes: no valida en ejecución lo que el servidor ya
 * validó al salir. Un cierre parcial (`{done: true, message_id: null}`, el de las e2e)
 * es un cierre, y lo que no reconoce se ignora (`null`). Para los eventos del servidor,
 * este orden da lo mismo que el del discriminador del servidor (cierre, error, texto,
 * riesgo, firma): sus claves no se solapan, salvo `risk_detected`, que el cierre también
 * puede traer, y `firma_usuario`. `__pruebas__/eventos-del-chat.test.ts` lo comprueba
 * con el casete del servidor (`backend/tests/datos/sobre_del_chat.json`).
 */
import type {
  EventoDeCierre,
  EventoDeError,
  EventoDeFirma,
  EventoDeRiesgo,
  EventoDeTexto,
} from './tipos'

export type EventoDelChat =
  | { tipo: 'riesgo'; evento: EventoDeRiesgo }
  | { tipo: 'texto'; evento: EventoDeTexto }
  | { tipo: 'cierre'; evento: EventoDeCierre }
  | { tipo: 'error'; evento: EventoDeError }
  | { tipo: 'firma'; evento: EventoDeFirma }

export function leerEvento(dato: unknown): EventoDelChat | null {
  if (typeof dato !== 'object' || dato === null) return null
  const d = dato as Record<string, unknown>
  // El aviso de riesgo del prefiltro. Un cierre también puede traer `risk_detected`
  // (la respuesta pidió el panel SOS): ese es un cierre, no un aviso.
  if (d.risk_detected && !d.done) return { tipo: 'riesgo', evento: d as EventoDeRiesgo }
  if (d.token) return { tipo: 'texto', evento: d as EventoDeTexto }
  if (d.done) return { tipo: 'cierre', evento: d as EventoDeCierre }
  if (d.error) return { tipo: 'error', evento: d as EventoDeError }
  // Sin historial, lo primero del stream es la firma del mensaje, sola.
  if (typeof d.firma_usuario === 'string') return { tipo: 'firma', evento: d as EventoDeFirma }
  return null
}
